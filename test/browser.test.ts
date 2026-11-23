import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, onTestFinished, test } from 'vitest';
import { createElement } from 'react';
import { renderToString } from 'ink';
import { ReviewBrowser } from '../src/application/browser.ts';
import { ReviewSession } from '../src/application/session.ts';
import { Workspace } from '../src/infrastructure/files/workspace.ts';
import { App } from '../src/tui/app.tsx';

test('[R-VIEW-04] 保存で詳細が短くなってもPageUpが表示中のページから戻る', async () => {
  const root = await mkdtemp(join(tmpdir(), 'gherpeek-browser-'));
  onTestFinished(() => rm(root, { recursive: true, force: true }));
  const source = (length: number) => ['Feature: Example', ...Array.from({ length }, (_, index) => `  line ${index + 1}`)].join('\n');
  await writeFile(join(root, 'example.feature'), source(59));
  const session = await ReviewSession.open(await Workspace.open(root, []), { label: 'empty', sources: new Map() });
  const browser = new ReviewBrowser(session);
  onTestFinished(async () => { browser.close(); await session.close(); });
  browser.toggleDiff();
  for (let page = 0; page < 5; page += 1) browser.scroll(1, 10, 60);
  await writeFile(join(root, 'example.feature'), source(25));
  await session.reload();
  const content = browser.getSnapshot().items[0]?.current ?? [];
  browser.scroll(-1, 10, content.length);
  const page = content.slice(browser.getSnapshot().offset, browser.getSnapshot().offset + 10);
  expect(page[0]).toBe('  line 6');
});

test('[R-REVIEW-06] フィルタで未確認変更と親を残し最後の確定で選択をnullにする', async () => {
  const root = await mkdtemp(join(tmpdir(), 'gherpeek-filter-'));
  onTestFinished(() => rm(root, { recursive: true, force: true }));
  const base = 'Feature: Example\n  Rule: Review\n    Scenario: Unchanged\n      Given same\n    Scenario: Changed\n      Given old\n';
  await writeFile(join(root, 'example.feature'), base.replace('Given old', 'Given new'));
  const session = await ReviewSession.open(await Workspace.open(root, []), { label: 'base', sources: new Map([['example.feature', base]]) });
  const browser = new ReviewBrowser(session);
  onTestFinished(async () => { browser.close(); await session.close(); });
  await browser.markReviewed();
  expect(browser.getSnapshot().notice).toContain('Scenario');
  browser.toggleFilter();
  expect(browser.getSnapshot().items.map(item => item.name)).toEqual(['example.feature', 'Example', 'Review', 'Changed']);
  expect(browser.getSnapshot().unreviewedCount).toBe(1);
  browser.move(3);
  await browser.markReviewed();
  expect(browser.getSnapshot()).toMatchObject({ items: [], selected: null, unreviewedCount: 0 });
  browser.toggleFilter();
  expect(browser.getSnapshot().items.some(item => item.status === 'reviewed')).toBe(true);
});

test('未変更を通常表示で確定できエラーファイルをフィルタから落とさない', async () => {
  const root = await mkdtemp(join(tmpdir(), 'gherpeek-filter-error-'));
  onTestFinished(() => rm(root, { recursive: true, force: true }));
  const source = 'Feature: Example\n  Scenario: Unchanged\n    Given same\n';
  await writeFile(join(root, 'example.feature'), source);
  await writeFile(join(root, 'invalid.feature'), 'Feature: Invalid\n  Scenario: Bad\n    Given table\n      | a |\n      | a | b |\n');
  const session = await ReviewSession.open(await Workspace.open(root, []), { label: 'base', sources: new Map([['example.feature', source]]) });
  const browser = new ReviewBrowser(session);
  onTestFinished(async () => { browser.close(); await session.close(); });
  browser.move(2);
  await browser.markReviewed();
  expect(browser.getSnapshot().items.find(item => item.name === 'Unchanged')?.reviewState).toBe('reviewed');
  browser.toggleFilter();
  expect(browser.getSnapshot().items.map(item => item.name)).toEqual(['invalid.feature']);
  await browser.markReviewed();
  expect(browser.getSnapshot().notice).toContain('INVALID');
  await browser.unmarkReviewed();
  expect(browser.getSnapshot().notice).toBe('INVALID のファイルはレビュー操作できません。');
  browser.toggleFilter();
  browser.move(-1);
  await browser.unmarkReviewed();
  expect(browser.getSnapshot().items.find(item => item.name === 'Unchanged')?.reviewState).toBe('unchanged');
});

test.each(['move', 'show', 'toggleDiff'] as const)('%s操作でレビュー通知を消す', async action => {
  const root = await mkdtemp(join(tmpdir(), 'gherpeek-notice-'));
  onTestFinished(() => rm(root, { recursive: true, force: true }));
  await writeFile(join(root, 'example.feature'), 'Feature: Example\n  Scenario: Submit\n    Given ready\n');
  const session = await ReviewSession.open(await Workspace.open(root, []), { label: 'empty', sources: new Map() });
  const browser = new ReviewBrowser(session);
  onTestFinished(async () => { browser.close(); await session.close(); });
  await browser.markReviewed();
  expect(browser.getSnapshot().notice).toBe('Scenarioを選択してください。');
  if (action === 'move') browser.move(2);
  else if (action === 'show') browser.show('detail');
  else browser.toggleDiff();
  expect(browser.getSnapshot().notice).toBeNull();
});

test('[R-REVIEW-05] ストア警告があってもSTALE確定拒否の通知を画面に優先表示する', async () => {
  const root = await mkdtemp(join(tmpdir(), 'gherpeek-notice-priority-'));
  onTestFinished(() => rm(root, { recursive: true, force: true }));
  const path = join(root, 'example.feature');
  await writeFile(path, 'Feature: Example\n  Scenario: Submit\n    Given ready\n');
  const session = await ReviewSession.open(await Workspace.open(root, []), { label: 'empty', sources: new Map() }, {
    load: async () => ({ records: [], warning: 'レビュー状態の読み込みに失敗しました' }),
    save: async () => {},
  });
  const browser = new ReviewBrowser(session);
  onTestFinished(async () => { browser.close(); await session.close(); });
  browser.move(2);
  await writeFile(path, 'Feature: Example\n  Scenario: Submit\n    Given table\n      | a |\n      | a | b |\n');
  await session.reload();
  await browser.markReviewed();
  expect(browser.getSnapshot().errors).toHaveLength(1);
  const output = renderToString(createElement(App, { browser }));
  expect(output.split('\n')[2]).toContain('STALE / INVALID のファイルはレビュー確定できません。');
});
