import { expect, test } from 'vitest';
import { diffSteps } from '../src/core/steps.ts';
import { step } from './helpers.ts';

test('[R-DIFF-02] Stepを中間に挿入しても後続は未変更のままになる', () => {
  const first = step('ログイン済み');
  const before = [first, step('申請する', 'action'), step('受付済み', 'outcome')];
  const inserted = step('領収書を添付済み', 'conjunction');
  const after = [first, inserted, ...before.slice(1)];
  const changes = diffSteps(before, after);
  expect(changes.map(change => change.kind)).toEqual(['unchanged', 'added', 'unchanged', 'unchanged']);
  expect(changes[1]).toEqual({ kind: 'added', after: inserted });
});

test('[R-DIFF-02] Stepの入れ替えを検出し変更前後の順序を復元できる', () => {
  const before = [step('ログイン済み'), step('申請する', 'action'), step('受付済み', 'outcome')];
  const after = [before[0]!, before[2]!, before[1]!];
  const changes = diffSteps(before, after);
  expect(changes.some(change => change.kind !== 'unchanged')).toBe(true);
  expect(changes.flatMap(change => 'before' in change ? [change.before] : [])).toEqual(before);
  expect(changes.flatMap(change => 'after' in change ? [change.after] : [])).toEqual(after);
});
