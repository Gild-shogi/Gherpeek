import { expect, test } from 'vitest';
import { matchScenarios } from '../src/core/identity.ts';
import { createSnapshot, reviewScenarios } from '../src/core/snapshot.ts';
import { diffDocuments } from '../src/core/diff.ts';
import { document, scenario, step } from './helpers.ts';

function context(doc: ReturnType<typeof document>) {
  const pair = matchScenarios(document([]), doc)[0];
  if (!pair || pair.kind !== 'added') throw new Error('missing scenario');
  return pair.after;
}

test('[R-REVIEW-01] 親コンテキストを含めて確定し兄弟の変更を含めない', () => {
  const base = document([scenario('Submit')]);
  const saved = createSnapshot(context(base));
  const current = document([scenario('Submit'), scenario('Other')]);
  const reviews = reviewScenarios(diffDocuments(document([]), current), [{ kind: 'present', snapshot: saved }]);
  expect(reviews.map(review => review.state)).toEqual(['reviewed', 'unreviewed']);
  const parentChanged = { ...base, feature: { ...base.feature, description: 'new parent' } };
  expect(reviewScenarios(diffDocuments(base, parentChanged), [{ kind: 'present', snapshot: saved }])[0]).toMatchObject({ state: 'changed-again', diff: { kind: 'affected', affectedBy: ['feature'] } });
});

test('[R-REVIEW-02] レビュー後の差分を比較し意味的に戻すとreviewedに復帰する', () => {
  const base = document([scenario('Submit', [step('old')])]);
  const reviewed = document([scenario('Submit', [step('manager')])]);
  const records = [{ kind: 'present' as const, snapshot: createSnapshot(context(reviewed)) }];
  const current = document([scenario('Submit', [step('director')])]);
  const result = reviewScenarios(diffDocuments(base, current), records)[0];
  expect(result).toMatchObject({ state: 'changed-again', diff: { before: { scenario: { steps: [{ text: 'manager' }] } } } });
  expect(reviewScenarios(diffDocuments(base, reviewed), records)[0]?.state).toBe('reviewed');
});

test('[R-REVIEW-03] 一意な改名だけ対応付け曖昧なStep列と空Step列を対応付けない', () => {
  const base = document([scenario('Submit')]);
  const records = [{ kind: 'present' as const, snapshot: createSnapshot(context(base)) }];
  expect(reviewScenarios(diffDocuments(base, document([scenario('Send')])), records)[0]).toMatchObject({ state: 'changed-again', diff: { fields: ['name'] } });
  expect(reviewScenarios(diffDocuments(base, document([scenario('A'), scenario('B')])), records).map(item => item.state)).toEqual(['deleted', 'unreviewed', 'unreviewed']);
  const empty = document([scenario('Empty', [])]);
  expect(reviewScenarios(diffDocuments(empty, document([scenario('Renamed', [])])), [{ kind: 'present', snapshot: createSnapshot(context(empty)) }]).map(item => item.state)).toEqual(['deleted', 'unreviewed']);
});

test('[R-REVIEW-04] 削除の確認後の再追加を未確認にし基準になかったScenarioの削除も保持する', () => {
  const base = document([scenario('Submit')]);
  const record = { kind: 'deleted' as const, snapshot: createSnapshot(context(base)) };
  expect(reviewScenarios(diffDocuments(base, document([])), [record])[0]?.state).toBe('reviewed');
  expect(reviewScenarios(diffDocuments(base, base), [record])[0]?.state).toBe('changed-again');
  expect(reviewScenarios(diffDocuments(document([]), document([])), [{ ...record, kind: 'present' }])[0]?.state).toBe('deleted');
});

test('[R-REVIEW-03] 同名Scenarioの片方だけStep列で対応付く場合にレビューを共有しない', () => {
  const base = document([scenario('Old', [step('unique')])]);
  const record = { kind: 'present' as const, snapshot: createSnapshot(context(base)) };
  const current = document([scenario('Same', [step('unique')]), scenario('Same', [step('other')])]);
  const reviews = reviewScenarios(diffDocuments(base, current), [record]);
  expect(reviews.map(review => ({ state: review.state, record: review.record }))).toEqual([
    { state: 'changed-again', record },
    { state: 'unreviewed', record: null },
  ]);
});
