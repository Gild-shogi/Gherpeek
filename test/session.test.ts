import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { promisify } from 'node:util';
import { expect, test, vi } from 'vitest';
import { ReviewSession } from '../src/application/session.ts';
import { Workspace } from '../src/infrastructure/files/workspace.ts';

test.each([{ name: 'LF', newline: '\n' }, { name: 'CRLF', newline: '\r\n' }])('--git-path出力から末尾の$nameだけを除去して空白を保持する', async ({ newline }) => {
  const root = await mkdtemp(join(tmpdir(), 'gherpeek-git-path-'));
  const path = join(root, 'review-state.json \t');
  const execute = vi.fn(async (_command: string, args: readonly string[]) => ({
    stdout: args.includes('--git-path') ? `${path}${newline}`
      : args.includes('symbolic-ref') ? `refs/heads/main${newline}` : `test-oid${newline}`,
    stderr: '',
  }));
  vi.resetModules();
  vi.doMock('node:child_process', () => ({ execFile: Object.assign(vi.fn(), { [promisify.custom]: execute }) }));
  try {
    const { reviewLocation } = await import('../src/infrastructure/git/baseline.ts');
    expect((await reviewLocation(root))?.path).toBe(path);
  } finally {
    vi.doUnmock('node:child_process');
    vi.resetModules();
    await rm(root, { recursive: true, force: true });
  }
});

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

test('[R-REVIEW-05] STALEの確定を拒否しレビューを再起動で復元して解除する', async () => {
  const root = await mkdtemp(join(tmpdir(), 'gherpeek-review-session-'));
  let session: ReviewSession | undefined;
  try {
    const source = 'Feature: Expense\n  Scenario: Submit\n    Then manager approves\n';
    const path = join(root, 'expense.feature');
    await writeFile(path, source);
    const { ReviewStore } = await import('../src/infrastructure/storage/review-store.ts');
    const store = await ReviewStore.open(root, 'empty', join(root, 'state'));
    const workspace = await Workspace.open(root, []);
    const baseline = { label: 'empty', sources: new Map<string, string>() };
    session = await ReviewSession.open(workspace, baseline, store);
    const item = () => session?.getSnapshot().files[0];
    const target = item();
    if (!target || target.state === 'invalid') throw new Error('missing scenario');
    await session.markReviewed(target.path, target.scenarios[0]!);
    expect(item()).toMatchObject({ scenarios: [{ state: 'reviewed' }] });
    await session.close();
    session = await ReviewSession.open(workspace, baseline, store);
    expect(item()).toMatchObject({ scenarios: [{ state: 'reviewed' }] });
    await writeFile(path, 'Feature: Expense\n  Scenario: Submit\n    Given table\n      | a |\n      | a | b |\n');
    await session.reload();
    const stale = item();
    if (!stale || stale.state !== 'stale') throw new Error('not stale');
    expect(await session.markReviewed(stale.path, stale.scenarios[0]!)).toContain('STALE');
    expect(item()).toMatchObject({ scenarios: [{ state: 'reviewed' }] });
    await session.unmarkReviewed(stale.path, stale.scenarios[0]!);
    expect((await store.load()).records).toEqual([]);
  } finally {
    await session?.close();
    await rm(root, { recursive: true, force: true });
  }
});

test('改名を確定後にStepを再編集しても旧名の削除を再浮上させない', async () => {
  const root = await mkdtemp(join(tmpdir(), 'gherpeek-review-rename-'));
  let session: ReviewSession | undefined;
  try {
    const base = 'Feature: Example\n  Scenario: Old\n    Given same\n';
    const path = join(root, 'example.feature');
    await writeFile(path, base.replace('Old', 'New'));
    session = await ReviewSession.open(await Workspace.open(root, []), { label: 'base', sources: new Map([['example.feature', base]]) });
    const file = session.getSnapshot().files[0];
    if (!file || file.state === 'invalid') throw new Error('missing file');
    await session.markReviewed(file.path, file.scenarios[0]!);
    await writeFile(path, base.replace('Old', 'New').replace('Given same', 'Given changed'));
    await session.reload();
    const next = session.getSnapshot().files[0];
    expect(next && next.state !== 'invalid' ? next.scenarios.map(item => item.state) : []).toEqual(['changed-again']);
  } finally { await session?.close(); await rm(root, { recursive: true, force: true }); }
});

test('[R-REVIEW-03] 同名Scenarioの改名元を再確定後も保持し別の削除を隠さない', async () => {
  const root = await mkdtemp(join(tmpdir(), 'gherpeek-review-origin-'));
  let session: ReviewSession | undefined;
  try {
    const base = 'Feature: Example\n  Scenario: Same\n    Given first\n  Scenario: Same\n    Given second\n';
    const path = join(root, 'example.feature');
    const renamed = base.replace('Scenario: Same', 'Scenario: Renamed');
    await writeFile(path, renamed);
    session = await ReviewSession.open(await Workspace.open(root, []), { label: 'base', sources: new Map([['example.feature', base]]) });
    const confirm = async () => {
      const file = session!.getSnapshot().files[0];
      if (!file || file.state !== 'ready') throw new Error('missing file');
      const target = file.scenarios.find(review => 'after' in review.diff && review.diff.after.scenario.name === 'Renamed');
      if (!target) throw new Error('missing renamed scenario');
      await session!.markReviewed(file.path, target);
    };
    await confirm();
    await writeFile(path, renamed.replace('Given first', 'Given edited'));
    await session.reload();
    await confirm();
    await writeFile(path, 'Feature: Example\n  Scenario: Renamed\n    Given edited again\n');
    await session.reload();
    const file = session.getSnapshot().files[0];
    expect(file && file.state === 'ready' ? file.scenarios.map(review => ({
      text: ('after' in review.diff ? review.diff.after : review.diff.before).scenario.steps[0]?.text,
      state: review.state,
    })) : []).toEqual([{ text: 'second', state: 'deleted' }, { text: 'edited again', state: 'changed-again' }]);
  } finally { await session?.close(); await rm(root, { recursive: true, force: true }); }
});

test.each(['first', 'edited'])('[R-REVIEW-07] 旧形式の改名元を%sのStep列から移行し曖昧な対応は警告する', async reviewedStep => {
  const root = await mkdtemp(join(tmpdir(), 'gherpeek-migrate-'));
  let session: ReviewSession | undefined;
  try {
    const { ReviewStore } = await import('../src/infrastructure/storage/review-store.ts');
    const { parseGherkin } = await import('../src/infrastructure/gherkin/parse.ts');
    const { matchScenarios } = await import('../src/core/identity.ts');
    const { createSnapshot } = await import('../src/core/snapshot.ts');
    const base = 'Feature: Example\n  Scenario: Same\n    Given first\n  Scenario: Same\n    Given second\n';
    const source = base.replace('Scenario: Same', 'Scenario: Renamed').replace('Given first', `Given ${reviewedStep}`);
    const path = join(root, 'example.feature');
    await writeFile(path, source);
    const parsed = parseGherkin('example.feature', source);
    if (!parsed.ok) throw new Error('invalid fixture');
    const pair = matchScenarios({ filePath: 'example.feature', source: '', feature: null }, parsed.document)[0];
    if (!pair || pair.kind !== 'added') throw new Error('missing scenario');
    const store = await ReviewStore.open(root, 'base', join(root, 'state'));
    await store.save([]);
    await writeFile(store.path, JSON.stringify({ schemaVersion: 1, buckets: { [store.scope]: [{
      kind: 'present', snapshot: createSnapshot(pair.after), baselineKey: JSON.stringify(['example.feature', 'Example', null, 'Same']),
    }] } }));
    session = await ReviewSession.open(await Workspace.open(root, []), { label: 'base', sources: new Map([['example.feature', base]]) }, store);
    expect(session.getSnapshot().errors.length).toBe(reviewedStep === 'first' ? 0 : 1);
    if (reviewedStep === 'edited') expect(session.getSnapshot().errors.join()).toContain('一意');
    await writeFile(path, source.replace(`Given ${reviewedStep}`, 'Given next'));
    await session.reload();
    const file = session.getSnapshot().files[0];
    if (!file || file.state !== 'ready') throw new Error('missing file');
    expect(file.scenarios.filter(review => review.state === 'deleted')).toHaveLength(reviewedStep === 'first' ? 0 : 1);
    const target = file.scenarios.find(review => 'after' in review.diff && review.diff.after.scenario.name === 'Renamed');
    if (!target) throw new Error('missing scenario');
    await session.markReviewed(file.path, target);
    expect((await store.load()).legacyIdentity).toBeUndefined();
  } finally { await session?.close(); await rm(root, { recursive: true, force: true }); }
});

test('[R-REVIEW-03] 同名Scenarioの追加確定で別Scenarioの削除を確認済みにしない', async () => {
  const root = await mkdtemp(join(tmpdir(), 'gherpeek-same-name-'));
  let session: ReviewSession | undefined;
  try {
    const base = 'Feature: Example\n  Scenario: Old\n    Given original\n';
    const source = 'Feature: Example\n  Scenario: Same\n    Given original\n  Scenario: Same\n    Given added\n';
    const path = join(root, 'example.feature');
    await writeFile(path, source);
    session = await ReviewSession.open(await Workspace.open(root, []), { label: 'base', sources: new Map([['example.feature', base]]) });
    const file = session.getSnapshot().files[0];
    if (!file || file.state !== 'ready') throw new Error('missing file');
    const target = file.scenarios.find(item => 'after' in item.diff && item.diff.after.scenario.steps[0]?.text === 'added');
    if (!target) throw new Error('missing added scenario');
    expect(await session.markReviewed(file.path, target)).toBeNull();
    await writeFile(path, source.replace('Scenario: Same\n    Given original', 'Scenario: Different\n    Given changed'));
    await session.reload();
    const next = session.getSnapshot().files[0];
    expect(next && next.state === 'ready' ? next.scenarios.map(item => ({
      name: ('after' in item.diff ? item.diff.after : item.diff.before).scenario.name,
      state: item.state,
    })) : []).toEqual([
      { name: 'Old', state: 'deleted' },
      { name: 'Different', state: 'unreviewed' },
      { name: 'Same', state: 'reviewed' },
    ]);
  } finally { await session?.close(); await rm(root, { recursive: true, force: true }); }
});

test.each([
  { name: '同名Rule', source: 'Feature: Example\n  Rule: Same\n    Scenario: First\n      Given first\n  Rule: Same\n    Scenario: Second\n      Given second\n', deleted: false },
  { name: '同名かつ同Step列', source: 'Feature: Example\n  Scenario: Same\n    Given same\n  Scenario: Same\n    Given same\n', deleted: false },
  { name: '削除済みの同名かつ同Step列', source: 'Feature: Example\n  Scenario: Same\n    Given same\n  Scenario: Same\n    Given same\n', deleted: true },
  { name: '同名かつ空Step列', source: 'Feature: Example\n  Scenario: Same\n  Scenario: Same\n', deleted: false },
  { name: '削除済みの同名Rule', source: 'Feature: Example\n  Rule: Same\n    Scenario: First\n      Given first\n  Rule: Same\n    Scenario: Second\n      Given second\n', deleted: true },
])('[R-REVIEW-01] $name の曖昧なScenarioは確定を繰り返しても保存・削除項目を増やさない', async ({ source, deleted }) => {
  const root = await mkdtemp(join(tmpdir(), 'gherpeek-ambiguous-'));
  let session: ReviewSession | undefined;
  try {
    await writeFile(join(root, 'example.feature'), deleted ? 'Feature: Example\n' : source);
    const save = vi.fn(async () => {});
    session = await ReviewSession.open(await Workspace.open(root, []), {
      label: 'base', sources: new Map(deleted ? [['example.feature', source]] : []),
    }, { load: async () => ({ records: [], warning: null }), save });
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const file = session.getSnapshot().files[0];
      if (!file || file.state !== 'ready') throw new Error('missing file');
      expect(await session.markReviewed(file.path, file.scenarios[0]!)).toContain('一意');
      const next = session.getSnapshot().files[0];
      expect(next && next.state === 'ready' ? next.scenarios.map(item => item.state) : []).toEqual(deleted ? ['deleted', 'deleted'] : ['unreviewed', 'unreviewed']);
    }
    expect(save).not.toHaveBeenCalled();
  } finally { await session?.close(); await rm(root, { recursive: true, force: true }); }
});

test('[R-REVIEW-04] 未レビューScenarioの解除では永続化しない', async () => {
  const root = await mkdtemp(join(tmpdir(), 'gherpeek-unmark-noop-'));
  let session: ReviewSession | undefined;
  try {
    await writeFile(join(root, 'example.feature'), 'Feature: Example\n  Scenario: Submit\n    Given ready\n');
    const save = vi.fn(async () => {});
    session = await ReviewSession.open(await Workspace.open(root, []), { label: 'empty', sources: new Map() }, {
      load: async () => ({ records: [], warning: null }), save,
    });
    const file = session.getSnapshot().files[0];
    if (!file || file.state !== 'ready') throw new Error('missing file');
    await session.unmarkReviewed(file.path, file.scenarios[0]!);
    expect(save).not.toHaveBeenCalled();
    expect(session.getSnapshot().files[0]).toMatchObject({ scenarios: [{ state: 'unreviewed', record: null }] });
  } finally { await session?.close(); await rm(root, { recursive: true, force: true }); }
});

test.each(['deleted', 'comment', 'empty'])('[R-REVIEW-04] %s の追加ファイルは実際の削除時だけ最後のレビュー解除で一覧から消す', async state => {
  const root = await mkdtemp(join(tmpdir(), 'gherpeek-unmark-file-'));
  let session: ReviewSession | undefined;
  try {
    const path = join(root, 'example.feature');
    await writeFile(path, 'Feature: Example\n  Scenario: Submit\n    Given ready\n');
    session = await ReviewSession.open(await Workspace.open(root, []), { label: 'empty', sources: new Map() });
    let file = session.getSnapshot().files[0];
    if (!file || file.state !== 'ready') throw new Error('missing file');
    await session.markReviewed(file.path, file.scenarios[0]!);
    const source = state === 'comment' ? '# Keep this file\n' : '';
    if (state === 'deleted') await rm(path);
    else await writeFile(path, source);
    await session.reload();
    file = session.getSnapshot().files[0];
    if (!file || file.state !== 'ready') throw new Error('missing file');
    expect(file.scenarios[0]?.state).toBe('deleted');
    await session.unmarkReviewed(file.path, file.scenarios[0]!);
    if (state === 'deleted') expect(session.getSnapshot().files).toEqual([]);
    else expect(session.getSnapshot().files).toMatchObject([{ path: 'example.feature', document: { source, feature: null }, scenarios: [] }]);
  } finally { await session?.close(); await rm(root, { recursive: true, force: true }); }
});

test('保存・読込エラーを通知して継続し保存成功後に警告を解除する', async () => {
  const root = await mkdtemp(join(tmpdir(), 'gherpeek-store-warning-'));
  let session: ReviewSession | undefined;
  try {
    const { ReviewStore } = await import('../src/infrastructure/storage/review-store.ts');
    const store = await ReviewStore.open(root, 'empty', join(root, 'state'));
    await mkdir(store.path, { recursive: true });
    await writeFile(join(root, 'example.feature'), 'Feature: Example\n  Scenario: Submit\n    Given ready\n');
    session = await ReviewSession.open(await Workspace.open(root, []), { label: 'empty', sources: new Map() }, store);
    expect(session.getSnapshot().errors.join()).toContain('読み込みに失敗');
    let file = session.getSnapshot().files[0];
    if (!file || file.state === 'invalid') throw new Error('missing file');
    await session.markReviewed(file.path, file.scenarios[0]!);
    expect(session.getSnapshot().errors.join()).toContain('保存に失敗');
    await rm(store.path, { recursive: true });
    file = session.getSnapshot().files[0];
    if (!file || file.state === 'invalid') throw new Error('missing file');
    await session.unmarkReviewed(file.path, file.scenarios[0]!);
    expect(session.getSnapshot().errors).toEqual([]);
    expect((await store.load()).records).toEqual([]);
  } finally { await session?.close(); await rm(root, { recursive: true, force: true }); }
});

test('非Gitでレビューした追加Scenarioの削除を復元し確認と再追加を追跡する', async () => {
  const root = await mkdtemp(join(tmpdir(), 'gherpeek-deleted-'));
  let session: ReviewSession | undefined;
  try {
    const { ReviewStore } = await import('../src/infrastructure/storage/review-store.ts');
    const { reviewItems, filterItems } = await import('../src/application/presentation.ts');
    const store = await ReviewStore.open(root, 'empty', join(root, 'state'));
    const source = 'Feature: Added\n  Rule: Review\n    Scenario: Submit\n      Given ready\n';
    const path = join(root, 'example.feature');
    await writeFile(path, source);
    const workspace = await Workspace.open(root, []);
    const baseline = { label: 'empty', sources: new Map<string, string>() };
    session = await ReviewSession.open(workspace, baseline, store);
    let file = session.getSnapshot().files[0];
    if (!file || file.state === 'invalid') throw new Error('missing file');
    await session.markReviewed(file.path, file.scenarios[0]!);
    await session.close();
    await rm(path);
    session = await ReviewSession.open(workspace, baseline, store);
    file = session.getSnapshot().files[0];
    if (!file || file.state === 'invalid') throw new Error('missing file');
    expect(file.scenarios[0]?.state).toBe('deleted');
    expect(reviewItems([file]).map(item => item.kind)).toEqual(['file', 'feature', 'rule', 'scenario']);
    await session.markReviewed(file.path, file.scenarios[0]!);
    expect(filterItems(reviewItems(session.getSnapshot().files), 'unreviewed')).toEqual([]);
    await writeFile(path, source);
    await session.reload();
    file = session.getSnapshot().files[0];
    if (!file || file.state === 'invalid') throw new Error('missing file');
    expect(file.scenarios[0]?.state).toBe('changed-again');
    await session.unmarkReviewed(file.path, file.scenarios[0]!);
    expect(session.getSnapshot().files[0]).toMatchObject({ scenarios: [{ state: 'unreviewed' }] });
  } finally { await session?.close(); await rm(root, { recursive: true, force: true }); }
});

test('保存済みScenarioの復元でも除外ディレクトリを表示せずレコードは保持する', async () => {
  const root = await mkdtemp(join(tmpdir(), 'gherpeek-excluded-review-'));
  let session: ReviewSession | undefined;
  try {
    const { ReviewStore } = await import('../src/infrastructure/storage/review-store.ts');
    const store = await ReviewStore.open(root, 'empty', join(root, 'state'));
    await mkdir(join(root, 'vendor'));
    await writeFile(join(root, 'vendor/example.feature'), 'Feature: Example\n  Scenario: Submit\n    Given ready\n');
    const baseline = { label: 'empty', sources: new Map<string, string>() };
    session = await ReviewSession.open(await Workspace.open(root, []), baseline, store);
    const file = session.getSnapshot().files[0];
    if (!file || file.state === 'invalid') throw new Error('missing file');
    await session.markReviewed(file.path, file.scenarios[0]!);
    await session.close();
    session = await ReviewSession.open(await Workspace.open(root, ['vendor']), baseline, store);
    expect(session.getSnapshot().files).toEqual([]);
    expect((await store.load()).records).toHaveLength(1);
  } finally { await session?.close(); await rm(root, { recursive: true, force: true }); }
});

test('再読み込み中に監視通知が届いてもreloadは最新内容の反映を待つ', async () => {
  const root = await mkdtemp(join(tmpdir(), 'gherpeek-reload-version-'));
  let session: ReviewSession | undefined;
  try {
    const source = 'Feature: Example\n  Scenario: Submit\n    Given old\n';
    const path = join(root, 'example.feature');
    await writeFile(path, source);
    const workspace = await Workspace.open(root, []);
    const watch = workspace.watch.bind(workspace);
    let notify: (path: string) => void = () => {};
    vi.spyOn(workspace, 'watch').mockImplementation((onChange, onError) => { notify = onChange; return watch(onChange, onError); });
    session = await ReviewSession.open(workspace, { label: 'empty', sources: new Map() });
    const read = workspace.read.bind(workspace);
    let changed = false;
    vi.spyOn(workspace, 'read').mockImplementation(async name => {
      const content = await read(name);
      if (!changed) {
        changed = true;
        await writeFile(path, source.replace('old', 'latest'));
        notify('example.feature');
      }
      return content;
    });
    await session.reload();
    const file = session.getSnapshot().files[0];
    expect(file && file.state !== 'invalid' ? file.document.source : '').toContain('Given latest');
  } finally { await session?.close(); await rm(root, { recursive: true, force: true }); }
});
