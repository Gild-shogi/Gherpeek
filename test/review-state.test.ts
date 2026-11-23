import { expect, test } from 'vitest';
import { matchScenarios } from '../src/core/identity.ts';
import { createSnapshot, reviewScenarios, snapshotKey } from '../src/core/snapshot.ts';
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
  const records = [{ kind: 'present' as const, snapshot: createSnapshot(context(reviewed)), baselineKey: snapshotKey(context(base)) }];
  const current = document([scenario('Submit', [step('director')])]);
  const result = reviewScenarios(diffDocuments(base, current), records)[0];
  expect(result).toMatchObject({ state: 'changed-again', diff: { before: { scenario: { steps: [{ text: 'manager' }] } } } });
  expect(reviewScenarios(diffDocuments(base, reviewed), records)[0]?.state).toBe('reviewed');
});

test('[R-REVIEW-03] 一意な改名だけ対応付け曖昧なStep列と空Step列を対応付けない', () => {
  const base = document([scenario('Submit')]);
  const records = [{ kind: 'present' as const, snapshot: createSnapshot(context(base)), baselineKey: snapshotKey(context(base)) }];
  expect(reviewScenarios(diffDocuments(base, document([scenario('Send')])), records)[0]).toMatchObject({ state: 'changed-again', diff: { fields: ['name'] } });
  expect(reviewScenarios(diffDocuments(base, document([scenario('A'), scenario('B')])), records).map(item => item.state)).toEqual(['deleted', 'unreviewed', 'unreviewed']);
  const empty = document([scenario('Empty', [])]);
  expect(reviewScenarios(diffDocuments(empty, document([scenario('Renamed', [])])), [{ kind: 'present', snapshot: createSnapshot(context(empty)), baselineKey: snapshotKey(context(empty)) }]).map(item => item.state)).toEqual(['deleted', 'unreviewed']);
});

test('[R-REVIEW-04] 削除の確認後の再追加を未確認にし基準になかったScenarioの削除も保持する', () => {
  const base = document([scenario('Submit')]);
  const record = { kind: 'deleted' as const, snapshot: createSnapshot(context(base)), baselineKey: snapshotKey(context(base)) };
  expect(reviewScenarios(diffDocuments(base, document([])), [record])[0]?.state).toBe('reviewed');
  expect(reviewScenarios(diffDocuments(base, base), [record])[0]?.state).toBe('changed-again');
  expect(reviewScenarios(diffDocuments(document([]), document([])), [{ ...record, kind: 'present' }])[0]?.state).toBe('deleted');
});

test('[R-REVIEW-04] 同名Scenarioの削除確認を別のStep列の削除へ適用しない', () => {
  const base = document([scenario('Same', [step('first')]), scenario('Same', [step('second')])]);
  const second = matchScenarios(document([]), base)[1];
  if (!second || second.kind !== 'added') throw new Error('missing scenario');
  const record = { kind: 'deleted' as const, snapshot: createSnapshot(second.after), baselineKey: snapshotKey(second.after) };
  const reviews = reviewScenarios(diffDocuments(base, document([])), [record]);
  expect(reviews.map(review => ({
    text: 'before' in review.diff ? review.diff.before.scenario.steps[0]?.text : null,
    state: review.state,
  }))).toEqual([{ text: 'first', state: 'deleted' }, { text: 'second', state: 'reviewed' }]);
});

test('[R-REVIEW-04] 残存する同名Scenarioのレビューで別の削除を隠さない', () => {
  const first = scenario('Same', [step('first')]);
  const base = document([first, scenario('Same', [step('second')])]);
  const record = { kind: 'present' as const, snapshot: createSnapshot(context(base)), baselineKey: snapshotKey(context(base)) };
  const reviews = reviewScenarios(diffDocuments(base, document([first])), [record]);
  expect(reviews.map(review => ({
    text: ('after' in review.diff ? review.diff.after : review.diff.before).scenario.steps[0]?.text,
    state: review.state,
  }))).toEqual([{ text: 'first', state: 'reviewed' }, { text: 'second', state: 'deleted' }]);
});

test('[R-REVIEW-03] 同名Scenarioの片方だけStep列で対応付く場合にレビューを共有しない', () => {
  const base = document([scenario('Old', [step('unique')])]);
  const record = { kind: 'present' as const, snapshot: createSnapshot(context(base)), baselineKey: snapshotKey(context(base)) };
  const current = document([scenario('Same', [step('unique')]), scenario('Same', [step('other')])]);
  const reviews = reviewScenarios(diffDocuments(base, current), [record]);
  expect(reviews.map(review => ({ state: review.state, record: review.record }))).toEqual([
    { state: 'changed-again', record },
    { state: 'unreviewed', record: null },
  ]);
});

test('[R-REVIEW-03] 基準で別のScenarioと対応済みの項目をレビューの改名先にしない', () => {
  const base = document([scenario('A'), scenario('B')]);
  const record = { kind: 'present' as const, snapshot: createSnapshot(context(base)), baselineKey: snapshotKey(context(base)) };
  const reviews = reviewScenarios(diffDocuments(base, document([scenario('B')])), [record]);
  expect(reviews.map(review => ({ name: ('after' in review.diff ? review.diff.after : review.diff.before).scenario.name, state: review.state })))
    .toEqual([{ name: 'B', state: 'unchanged' }, { name: 'A', state: 'deleted' }]);
});

test('[R-REVIEW-04] 同名Scenarioの削除確認を基準で対応済みの残存Scenarioへ移さない', () => {
  const base = document([scenario('Same', [step('first')]), scenario('Same', [step('second')])]);
  const second = matchScenarios(document([]), base)[1];
  if (!second || second.kind !== 'added') throw new Error('missing scenario');
  const record = { kind: 'deleted' as const, snapshot: createSnapshot(second.after), baselineKey: snapshotKey(second.after) };
  const reviews = reviewScenarios(diffDocuments(base, document([scenario('Same', [step('first')])])), [record]);
  expect(reviews.map(review => ({
    text: ('after' in review.diff ? review.diff.after : review.diff.before).scenario.steps[0]?.text, state: review.state,
  }))).toEqual([{ text: 'first', state: 'unchanged' }, { text: 'second', state: 'reviewed' }]);
});

test.each([
  { name: 'Step列', base: document([scenario('A'), scenario('B')]), current: document([scenario('C')]), saved: 0, kind: 'present' as const, states: ['deleted', 'deleted', 'unreviewed'] },
  { name: '同名', base: document([scenario('Same', [step('first')]), scenario('Same', [step('second')])]), current: document([scenario('Same', [step('edited')])]), saved: 1, kind: 'deleted' as const, states: ['deleted', 'reviewed', 'unreviewed'] },
])('[R-REVIEW-03] 基準に $name の別候補が残る曖昧な追加へレビューを移さない', ({ base, current, saved, kind, states }) => {
  const pair = matchScenarios(document([]), base)[saved];
  if (!pair || pair.kind !== 'added') throw new Error('missing scenario');
  const record = { kind, snapshot: createSnapshot(pair.after), baselineKey: snapshotKey(pair.after) };
  expect(reviewScenarios(diffDocuments(base, current), [record]).map(review => review.state)).toEqual(states);
});

test('[R-REVIEW-02] 明示確認した追加Scenarioは基準の対応候補が変わってもreviewedを保つ', () => {
  const base = document([scenario('A'), scenario('B')]);
  const confirmed = document([scenario('C')]);
  const record = { kind: 'present' as const, snapshot: createSnapshot(context(confirmed)) };
  const reviews = reviewScenarios(diffDocuments(base, document([scenario('C'), scenario('B')])), [record]);
  expect(reviews.map(review => ({ name: ('after' in review.diff ? review.diff.after : review.diff.before).scenario.name, state: review.state })))
    .toEqual([{ name: 'B', state: 'unchanged' }, { name: 'C', state: 'reviewed' }]);
});

test.each([
  { name: '内容不変', currentStep: 'x', expected: { text: 'x', state: 'reviewed', kind: 'unchanged' }, otherKind: 'added' },
  { name: '再変更', currentStep: 'edited', expected: { text: 'edited', state: 'changed-again', kind: 'modified' }, otherKind: 'modified' },
  { name: '再削除', currentStep: null, expected: { text: 'x', state: 'deleted', kind: 'deleted' }, otherKind: 'modified' },
])('[R-REVIEW-04] 同名の削除確認と現在の $name を別の対象として保持する', ({ currentStep, expected, otherKind }) => {
  const base = document([scenario('A', [step('x')]), scenario('A', [step('y')])]);
  const current = document([...(currentStep === null ? [] : [scenario('A', [step(currentStep)])]), scenario('B', [step('x')])]);
  const saved = createSnapshot(context(base));
  const records = [{ kind: 'deleted' as const, snapshot: saved, baselineKey: snapshotKey(context(base)) }, { kind: 'present' as const, snapshot: saved }];
  const reviews = reviewScenarios(diffDocuments(base, current), records);
  expect(reviews).toHaveLength(4);
  expect(reviews.map(review => ({ text: ('after' in review.diff ? review.diff.after : review.diff.before).scenario.steps[0]?.text, state: review.state, kind: review.diff.kind })))
    .toEqual(expect.arrayContaining([
      { text: 'x', state: 'reviewed', kind: 'deleted' }, { text: 'y', state: 'deleted', kind: 'deleted' },
      expected, { text: 'x', state: 'unreviewed', kind: otherKind },
    ]));
});

test('[R-REVIEW-04] 同名の削除確認2件から再追加した方だけを再浮上させる', () => {
  const base = document([scenario('Same', [step('first')]), scenario('Same', [step('second')])]);
  const records = matchScenarios(document([]), base).flatMap(pair => pair.kind === 'added'
    ? [{ kind: 'deleted' as const, snapshot: createSnapshot(pair.after), baselineKey: snapshotKey(pair.after) }] : []);
  const current = document([scenario('Same', [step('first')])]);
  expect(reviewScenarios(diffDocuments(base, current), records).map(review => ({
    text: ('after' in review.diff ? review.diff.after : review.diff.before).scenario.steps[0]?.text, state: review.state,
  }))).toEqual([{ text: 'first', state: 'changed-again' }, { text: 'second', state: 'reviewed' }]);
});
