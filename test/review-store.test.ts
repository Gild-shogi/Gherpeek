import { execFileSync } from 'node:child_process';
import { mkdtemp, realpath, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as fs from 'node:fs/promises';
import { expect, onTestFinished, test, vi } from 'vitest';
import { ReviewStore } from '../src/infrastructure/storage/review-store.ts';
import { createSnapshot } from '../src/core/snapshot.ts';
import { matchScenarios } from '../src/core/identity.ts';
import { document, scenario } from './helpers.ts';

async function fixture() {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'gherpeek-store-')));
  onTestFinished(() => rm(root, { recursive: true, force: true }));
  const pair = matchScenarios(document([]), document([scenario('Submit')]))[0];
  if (!pair || pair.kind !== 'added') throw new Error('missing scenario');
  return { root, records: [{ kind: 'present' as const, snapshot: createSnapshot(pair.after) }] };
}

test('[R-REVIEW-07] Git worktreeにアトミック保存しブランチと比較基準ごとに復元する', async () => {
  const { root, records } = await fixture();
  const git = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
  git('init', '-q', '-b', 'first');
  const first = await ReviewStore.open(root, 'empty');
  expect(first.path).toBe(join(root, '.git/gherpeek/review-state.json'));
  await first.save(records);
  expect((await first.load()).records).toEqual(records);
  git('symbolic-ref', 'HEAD', 'refs/heads/second');
  const second = await ReviewStore.open(root, 'empty');
  expect((await second.load()).records).toEqual([]);
  await second.save([]);
  expect((await (await ReviewStore.open(root, 'other-base')).load()).records).toEqual([]);
  git('symbolic-ref', 'HEAD', 'refs/heads/first');
  expect((await (await ReviewStore.open(root, 'empty')).load()).records).toEqual(records);
  expect(await readdir(join(root, '.git/gherpeek'))).toEqual(['review-state.json']);
  expect(JSON.parse(await readFile(first.path, 'utf8')).schemaVersion).toBe(1);
});

test('非GitはXDGのworkspaceハッシュに保存し破損や未知schemaを警告して空で継続する', async () => {
  const { root, records } = await fixture();
  const home = join(root, 'state');
  const store = await ReviewStore.open(root, 'empty', home);
  expect(store.path).toMatch(/\/state\/gherpeek\/[a-f0-9]{64}\.json$/);
  expect(await store.load()).toEqual({ records: [], warning: null });
  await store.save(records);
  for (const source of ['{', '{"schemaVersion":2,"buckets":{}}', '{"schemaVersion":1,"buckets":{"x":[{"kind":"present","snapshot":{}}]}}']) {
    await writeFile(store.path, source);
    expect(await store.load()).toMatchObject({ records: [], warning: expect.any(String) });
  }
  await store.save(records);
  expect(await store.load()).toEqual({ records, warning: null });
});

test('連続保存は最後の操作を保持し失敗後も保存を再試行できる', async () => {
  const { root, records } = await fixture();
  const store = await ReviewStore.open(root, 'empty', join(root, 'state'));
  await Promise.all([store.save(records), store.save([]), store.save(records)]);
  expect((await store.load()).records).toEqual(records);
  const blocked = join(root, 'blocked');
  await writeFile(blocked, 'not a directory');
  const failing = await ReviewStore.open(root, 'empty', blocked);
  await expect(failing.save(records)).rejects.toThrow();
  await rm(blocked);
  await failing.save(records);
  expect((await failing.load()).records).toEqual(records);
});

test('[R-REVIEW-07] 別スコープの同時保存は競合を通知し既存の確認を失わない', async () => {
  const { root, records } = await fixture();
  execFileSync('git', ['init', '-q'], { cwd: root });
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const pending = vi.fn(fs.rename).mockImplementationOnce(async (...args) => {
    entered.resolve();
    await release.promise;
    await fs.rename(...args);
  });
  vi.resetModules();
  vi.doMock('node:fs/promises', () => ({ ...fs, rename: pending }));
  onTestFinished(() => { vi.doUnmock('node:fs/promises'); vi.resetModules(); });
  const { ReviewStore: ConcurrentStore } = await import('../src/infrastructure/storage/review-store.ts');
  const first = await ConcurrentStore.open(root, 'first');
  const second = await ConcurrentStore.open(root, 'second');
  const saving = first.save(records);
  try {
    await entered.promise;
    await expect(second.save(records)).rejects.toThrow();
  } finally {
    release.resolve();
    await saving;
  }
  await second.save(records);
  expect((await first.load()).records).toEqual(records);
  expect((await second.load()).records).toEqual(records);
});

test('linked worktreeは主worktreeと異なる保存領域を使う', async () => {
  const { root, records } = await fixture();
  const git = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
  git('init', '-q', '-b', 'main');
  git('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '--allow-empty', '-qm', 'fixture');
  const linked = join(root, 'linked');
  git('worktree', 'add', '-qb', 'review', linked);
  const main = await ReviewStore.open(root, 'base');
  const worktree = await ReviewStore.open(linked, 'base');
  expect(worktree.path).toBe(join(root, '.git/worktrees/linked/gherpeek/review-state.json'));
  await worktree.save(records);
  expect((await main.load()).records).toEqual([]);
  git('-C', linked, 'checkout', '--detach', '-q');
  expect((await (await ReviewStore.open(linked, 'base')).load()).records).toEqual([]);
});

test('明示baseは解決OIDが一致する別名で復元し異なるコミットでは引き継がない', async () => {
  const { root, records } = await fixture();
  const { loadBaseline } = await import('../src/infrastructure/git/baseline.ts');
  const git = (...args: string[]) => execFileSync('git', args, { cwd: root });
  git('init', '-q', '-b', 'review');
  git('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '--allow-empty', '-qm', 'first');
  git('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '--allow-empty', '-qm', 'second');
  const baseline = await loadBaseline(root, 'HEAD');
  const store = await ReviewStore.open(root, baseline.label);
  await store.save(records);
  const same = await loadBaseline(root, 'refs/heads/review');
  expect((await (await ReviewStore.open(root, same.label)).load()).records).toEqual(records);
  const previous = await loadBaseline(root, 'HEAD~1');
  expect((await (await ReviewStore.open(root, previous.label)).load()).records).toEqual([]);
});
