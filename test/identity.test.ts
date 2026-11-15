import { expect, test } from 'vitest';
import { matchScenarios } from '../src/core/identity.ts';
import { document, rule, scenario, step } from './helpers.ts';

test('[R-IDENTITY-01] 一意な同名Scenarioを順序や内容に依存せず対応付ける', () => {
  const before = document([scenario('通常申請'), scenario('高額申請', [step('支店長が承認', 'outcome')])]);
  const after = document([scenario('高額申請', [step('取締役が承認', 'outcome')]), scenario('通常申請')]);
  const matches = matchScenarios(before, after);
  expect(matches).toHaveLength(2);
  expect(matches.map(match => match.kind)).toEqual(['matched', 'matched']);
  for (const match of matches) {
    if (match.kind !== 'matched') throw new Error('対応付け失敗');
    expect(match.before.scenario.name).toBe(match.after.scenario.name);
  }
});

test('[R-IDENTITY-03] 同名Ruleが複数ある曖昧な階層では対応付けを確定しない', () => {
  const before = document([rule('承認', [scenario('通常申請')]), rule('承認', [scenario('高額申請')])]);
  const after = document([rule('承認', [scenario('高額申請')]), rule('承認', [scenario('通常申請')])]);
  expect(matchScenarios(before, after).map(pair => pair.kind)).toEqual(['deleted', 'deleted', 'added', 'added']);
});

test('[R-IDENTITY-03] 同じStep列の候補が複数ある場合は無理に対応付けない', () => {
  const pairs = matchScenarios(document([scenario('申請A'), scenario('申請B')]), document([scenario('代理申請')]));
  expect(pairs.map(pair => pair.kind)).toEqual(['deleted', 'deleted', 'added']);
});

test.each([
  { name: '名前とStepの同時変更', before: document([scenario('高額申請')]), after: document([scenario('特別申請', [step('取締役が承認', 'outcome')])]) },
  { name: '別ファイルへの移動', before: document([scenario('通常申請')]), after: document([scenario('通常申請')], 'features/travel.feature') },
  { name: '空のStep列の改名', before: document([scenario('申請A', [])]), after: document([scenario('申請B', [])]) },
  { name: '別Ruleへの移動', before: document([scenario('通常申請')]), after: document([{ kind: 'rule', name: '承認', description: '', tags: [], background: null, scenarios: [scenario('通常申請')] }]) },
])('[R-IDENTITY-03] $name は削除と追加に分ける', ({ before, after }) => {
  expect(matchScenarios(before, after).map(pair => pair.kind)).toEqual(['deleted', 'added']);
});

test('[R-IDENTITY-02] 一意な空でないStep列を使って名前だけの変更を対応付ける', () => {
  const before = document([scenario('高額申請')]);
  const after = document([scenario('10万円以上の申請')]);
  expect(matchScenarios(before, after)).toMatchObject([{
    kind: 'matched', before: { scenario: { name: '高額申請' } }, after: { scenario: { name: '10万円以上の申請' } },
  }]);
});
