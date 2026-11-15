import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { expect, test, vi } from 'vitest';
import { ReviewSession } from '../src/application/session.ts';
import { Workspace } from '../src/infrastructure/files/workspace.ts';

test('[R-WATCH-01] ネストした仕様の追加・変更・削除を自動反映し除外を守る', async () => {
  const root = await mkdtemp(join(tmpdir(), 'gherpeek-watch-'));
  let session: ReviewSession | undefined;
  try {
    const source = 'Feature: Expense\n  Scenario: Submit\n    Then branch manager approves\n';
    await mkdir(join(root, 'nested'));
    await mkdir(join(root, 'vendor'));
    await mkdir(join(root, 'folder.feature'));
    await writeFile(join(root, 'expense.feature'), source);
    const workspace = await Workspace.open(root, ['vendor']);
    session = await ReviewSession.open(workspace, { label: 'test-baseline', sources: new Map([['expense.feature', source]]) });
    const active = session;
    await writeFile(join(root, 'nested/added.feature'), 'Feature: Added\n');
    await writeFile(join(root, 'vendor/ignored.feature'), 'Feature: Ignored\n');
    await writeFile(join(root, 'expense.feature'), source.replace('branch manager', 'director'));
    await expect.poll(() => active.getSnapshot().files.some(file => file.path === 'expense.feature' && file.state === 'ready' && file.diff.kind === 'semantic')).toBe(true);
    await expect.poll(() => active.getSnapshot().files.map(file => file.path)).toEqual(['expense.feature', 'nested/added.feature']);
    await rm(join(root, 'expense.feature'));
    await expect.poll(() => active.getSnapshot().files.find(file => file.path === 'expense.feature')).toMatchObject({ state: 'ready', diff: { feature: { kind: 'deleted' } } });
  } finally {
    await session?.close();
    await rm(root, { recursive: true, force: true });
  }
});

test('再読み込みの一時的な走査エラーは再試行成功時に解除する', async () => {
  const root = await mkdtemp(join(tmpdir(), 'gherpeek-reload-'));
  let session: ReviewSession | undefined;
  try {
    const workspace = await Workspace.open(root, []);
    session = await ReviewSession.open(workspace, { label: 'empty', sources: new Map() });
    const scan = vi.spyOn(workspace, 'scan').mockRejectedValueOnce(new Error('scan denied'));
    await session.reload();
    expect(session.getSnapshot().errors).toContain('scan denied');
    scan.mockRestore();
    await session.reload();
    expect(session.getSnapshot().errors).toEqual([]);
  } finally {
    await session?.close();
    await rm(root, { recursive: true, force: true });
  }
});

test('[R-WATCH-02] 古い読み込みの遅延結果で最新保存を上書きせず無関係なファイルを読まない', async () => {
  const root = await mkdtemp(join(tmpdir(), 'gherpeek-race-'));
  let session: ReviewSession | undefined;
  const release = Promise.withResolvers<void>();
  try {
    const source = 'Feature: Expense\n  Scenario: Submit\n    Then branch manager approves\n';
    await writeFile(join(root, 'expense.feature'), source);
    await writeFile(join(root, 'other.feature'), 'Feature: Other\n');
    const workspace = await Workspace.open(root, []);
    session = await ReviewSession.open(workspace, { label: 'empty', sources: new Map() });
    const active = session;
    const read = workspace.read.bind(workspace);
    let delayed = false;
    const spy = vi.spyOn(workspace, 'read').mockImplementation(async path => {
      const content = await read(path);
      if (!delayed && path === 'expense.feature') {
        delayed = true;
        await release.promise;
      }
      return content;
    });
    await writeFile(join(root, 'expense.feature'), source.replace('branch manager', 'manager'));
    await expect.poll(() => delayed, { timeout: 3000 }).toBe(true);
    await writeFile(join(root, 'expense.feature'), source.replace('branch manager', 'director'));
    const current = () => {
      const file = active.getSnapshot().files.find(file => file.path === 'expense.feature');
      return file && file.state !== 'invalid' ? file.document.source : '';
    };
    await expect.poll(current, { timeout: 3000 }).toContain('director');
    release.resolve();
    await new Promise<void>(resolve => setImmediate(resolve));
    expect(current()).toContain('director');
    expect(spy.mock.calls.every(([path]) => path === 'expense.feature')).toBe(true);
  } finally {
    release.resolve();
    await session?.close();
    await rm(root, { recursive: true, force: true });
  }
});
