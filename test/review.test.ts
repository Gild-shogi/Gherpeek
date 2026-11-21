import { expect, test } from 'vitest';
import { updateReview } from '../src/application/review.ts';
import { parseGherkin } from '../src/infrastructure/gherkin/parse.ts';

test('[R-WATCH-03] 解析失敗や読込失敗で正常な表示を失わず修正後に復旧する', () => {
  const path = 'expense.feature';
  const source = 'Feature: Expense\n  Scenario: Submit\n    Then branch manager approves\n';
  const base = parseGherkin(path, source);
  const read = (source: string) => ({ kind: 'parsed' as const, source, result: parseGherkin(path, source) });
  const good = updateReview(path, base, undefined, read(source));
  expect(good.state).toBe('ready');
  const broken = 'Feature: Expense\n  Scenario: Submit\n    Given a table\n      | amount |\n      | 1 | 2 |\n';
  const stale = updateReview(path, base, good, read(broken));
  expect(stale.state).toBe('stale');
  if (stale.state !== 'stale' || good.state !== 'ready') throw new Error('正常な内容を保持していない');
  expect(stale.document.source).toBe(source);
  expect(stale.errors.join('\n')).toContain('expense.feature:5');
  const fixed = updateReview(path, base, stale, read(source.replace('branch manager', 'director')));
  expect(fixed.state).toBe('ready');
  if (fixed.state !== 'ready') throw new Error('復旧していない');
  expect(fixed.diff.kind).toBe('semantic');
  expect(updateReview(path, base, fixed, { kind: 'failed', message: 'read denied' }).state).toBe('stale');
  expect(updateReview(path, base, undefined, read(broken)).state).toBe('invalid');
});
