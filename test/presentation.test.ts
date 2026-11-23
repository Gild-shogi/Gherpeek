import { expect, test } from 'vitest';
import { retainSelection, reviewItems } from '../src/application/presentation.ts';
import { updateReview, withReviews } from '../src/application/review.ts';
import { parseGherkin } from '../src/infrastructure/gherkin/parse.ts';
import { createSnapshot } from '../src/core/snapshot.ts';

function file(source: string, before = '') {
  return updateReview('expense.feature', before ? parseGherkin('expense.feature', before) : null, undefined, {
    kind: 'parsed', source, result: parseGherkin('expense.feature', source),
  });
}

test('[R-VIEW-01] Feature・空のRule・Scenarioを階層と変更種別付きで一覧にする', () => {
  const source = 'Feature: 経費申請\n  Rule: 承認権限\n    取締役が承認する\n  Rule: 通常申請\n    Scenario: 高額申請\n      Then 取締役が承認する\n';
  expect(reviewItems([file(source)]).map(item => [item.kind, item.name, item.depth, item.status])).toEqual([
    ['file', 'expense.feature', 0, 'semantic'],
    ['feature', '経費申請', 1, 'added'],
    ['rule', '承認権限', 2, 'added'],
    ['rule', '通常申請', 2, 'added'],
    ['scenario', '高額申請', 3, 'added'],
  ]);
});

test('[R-REVIEW-06] 同名Ruleが複数になっても保存済みScenarioの削除を一覧に残す', () => {
  const before = file('Feature: Example\n  Rule: Same\n    Scenario: Saved\n      Given saved\n');
  if (before.state !== 'ready') throw new Error('missing file');
  const change = before.scenarios[0]?.diff;
  if (!change || !('after' in change)) throw new Error('missing scenario');
  const record = { kind: 'present' as const, snapshot: createSnapshot(change.after) };
  const current = file('Feature: Example\n  Rule: Same\n    Scenario: First\n      Given first\n  Rule: Same\n    Scenario: Second\n      Given second\n');
  const items = reviewItems([withReviews(current, [record])]);
  expect(items.filter(item => item.kind === 'scenario').map(item => [item.name, item.reviewState])).toEqual([
    ['First', 'unreviewed'], ['Second', 'unreviewed'], ['Saved', 'deleted'],
  ]);
});

test('[R-REVIEW-06] 同名Ruleを整理した後の確定Scenarioを実在するRuleの配下へ表示する', () => {
  const base = 'Feature: Example\n  Rule: Same\n    Scenario: First\n      Given first\n  Rule: Same\n    Scenario: Second\n      Given second\n';
  const current = file('Feature: Example\n  Rule: Same\n    Scenario: First\n      Given first\n', base);
  if (current.state !== 'ready') throw new Error('missing file');
  const target = current.scenarios.find(review => 'after' in review.diff && review.diff.after.scenario.name === 'First');
  if (!target || !('after' in target.diff)) throw new Error('missing scenario');
  const record = { kind: 'present' as const, snapshot: createSnapshot(target.diff.after) };
  const items = reviewItems([withReviews(current, [record])]);
  const selected = items.findIndex(item => item.name === 'First' && item.reviewState === 'reviewed');
  expect(items[selected - 1]).toMatchObject({ kind: 'rule', name: 'Same', status: 'added' });
});

test('[R-VIEW-02] Step・タグ・具体例・引数と共有前提の変更前後を確認できる', () => {
  const before = `Feature: 経費申請
  Background: ログイン
    Given 一般社員である
  @normal
  Scenario Outline: 高額申請
    Then 支店長が承認する
      | 添付 | 領収書 |
      """text/plain
      承認待ち
      """
    Examples: 金額
      | amount |
      | 100000 |
`;
  const after = before.replace('一般社員', '管理者').replace('@normal', '@urgent').replace('支店長', '取締役').replace('100000', '200000').replace('承認待ち', '承認済み');
  const items = reviewItems([file(after, before)]);
  const details = items.find(item => item.kind === 'scenario')?.changes.join('\n') ?? '';
  expect(details).toContain('- Then 支店長が承認する');
  expect(details).toContain('+ Then 取締役が承認する');
  expect(details).toContain('FeatureのBackground');
  for (const text of ['@normal', '@urgent', '100000', '200000', '承認待ち', '承認済み', '領収書', '管理者']) expect(details).toContain(text);
});

test('[R-VIEW-03] 前方への追加と一意な改名でも選択したScenarioを追跡する', () => {
  const source = 'Feature: 経費申請\n  Scenario: 高額申請\n    Then 取締役が承認する\n';
  const previous = reviewItems([file(source)]);
  const selected = previous.find(item => item.kind === 'scenario');
  if (!selected) throw new Error('Scenarioがない');
  const inserted = 'Feature: 経費申請\n  Scenario: 通常申請\n    Then 支店長が承認する\n  Scenario: 高額申請\n    Then 取締役が承認する\n';
  const next = reviewItems([file(inserted)]);
  expect(retainSelection(previous, next, selected.id)).toBe(next.find(item => item.name === '高額申請')?.id);
  const renamed = reviewItems([file(inserted.replace('高額申請', '10万円以上の申請'))]);
  expect(retainSelection(next, renamed, selected.id)).toBe(renamed.find(item => item.name === '10万円以上の申請')?.id);
});

test('[R-VIEW-03] 改名後にStepを編集しても削除された旧Scenarioへ選択を移さない', () => {
  const baseline = 'Feature: 経費申請\n  Scenario: 高額申請\n    Then 支店長が承認する\n';
  const renamed = baseline.replace('高額申請', '10万円以上の申請');
  const previous = reviewItems([file(renamed, baseline)]);
  const selected = previous.find(item => item.kind === 'scenario');
  const next = reviewItems([file(renamed.replace('支店長', '取締役'), baseline)]);
  const retained = next.find(item => item.id === retainSelection(previous, next, selected?.id ?? null));
  expect(retained?.name).toBe('10万円以上の申請');
});

test('[R-VIEW-02] 初回から解析できないファイルの診断を重複させない', () => {
  const invalid = file('Feature: Expense\n  Scenario: Submit\n    Given a table\n      | amount |\n      | 1 | 2 |\n');
  if (invalid.state !== 'invalid') throw new Error('解析エラーがない');
  const item = reviewItems([invalid])[0];
  for (const diagnostic of invalid.errors) {
    expect(item?.changes.filter(line => line === diagnostic)).toHaveLength(1);
    expect(item?.current.filter(line => line === diagnostic)).toHaveLength(1);
  }
});
