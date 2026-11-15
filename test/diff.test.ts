import { expect, test } from 'vitest';
import { diffDocuments } from '../src/core/diff.ts';
import type { Scenario } from '../src/core/model.ts';
import { parseGherkin } from '../src/infrastructure/gherkin/parse.ts';
import { document, rule, scenario, step } from './helpers.ts';

test('[R-DIFF-01] Scenarioの追加・削除・内容変更を内容付きで区別する', () => {
  const before = document([scenario('高額申請', [step('支店長が承認', 'outcome')]), scenario('代理申請')]);
  const after = document([scenario('高額申請', [step('取締役が承認', 'outcome')]), scenario('通常申請', [step('受付済み', 'outcome')])]);
  const result = diffDocuments(before, after);
  expect(result.kind).toBe('semantic');
  expect(result.feature?.scenarios.map(change => change.kind)).toEqual(['modified', 'deleted', 'added']);
  expect(result.feature?.scenarios).toMatchObject([
    { fields: ['steps'], before: { scenario: { name: '高額申請' } }, after: { scenario: { name: '高額申請' } }, steps: [
      { kind: 'deleted', before: { text: '支店長が承認' } },
      { kind: 'added', after: { text: '取締役が承認' } },
    ] },
    { before: { scenario: { name: '代理申請' } } },
    { after: { scenario: { name: '通常申請' } } },
  ]);
});

test('[R-DIFF-04] RuleのBackgroundの影響を他のRuleへ広げない', () => {
  const oldBackground = { name: '在席', description: '', steps: [step('支店長が在席中')] };
  const newBackground = { ...oldBackground, steps: [step('取締役が在席中')] };
  const before = document([{ ...rule('高額申請', [scenario('取締役承認')]), background: oldBackground }, rule('通常申請', [scenario('支店長承認')])]);
  const after = document([{ ...rule('高額申請', [scenario('取締役承認')]), background: newBackground }, rule('通常申請', [scenario('支店長承認')])]);
  const result = diffDocuments(before, after);
  expect(result.feature?.scenarios).toEqual([]);
  expect(result.feature?.rules.map(change => change.scenarios.map(scenario => ({ kind: scenario.kind, affectedBy: scenario.affectedBy })))).toEqual([
    [{ kind: 'affected', affectedBy: ['ruleBackground'] }],
    [{ kind: 'unchanged', affectedBy: [] }],
  ]);
});

const approval: Scenario = {
  ...scenario('金額別の承認'),
  keyword: 'Scenario Outline', tags: ['@normal'], description: '通常の申請',
  steps: [
    { ...step('<amount>円を申請する', 'action'), arguments: [{ kind: 'table', rows: [['支店長']] }, { kind: 'docString', content: '承認待ち', mediaType: 'text/plain' }] },
  ],
  examples: [{ name: '金額', description: '', tags: [], header: ['amount'], rows: [['100000']] }],
};

test.each<{ name: string; field: string; update: (value: Scenario) => Scenario }>([
  { name: 'Scenario名', field: 'name', update: value => ({ ...value, name: '申請金額別の承認' }) },
  { name: 'Scenarioの説明', field: 'description', update: value => ({ ...value, description: '代理を含む申請' }) },
  { name: 'Scenarioのタグ', field: 'tags', update: value => ({ ...value, tags: ['@urgent'] }) },
  { name: 'Stepのキーワード種別', field: 'steps', update: value => ({ ...value, steps: value.steps.map(step => ({ ...step, type: 'context' })) }) },
  { name: 'Stepの自然言語の言い換え', field: 'steps', update: value => ({ ...value, steps: value.steps.map(step => ({ ...step, text: '金額<amount>円で申請する' })) }) },
  { name: 'Examplesのヘッダー', field: 'examples', update: value => ({ ...value, examples: value.examples.map(example => ({ ...example, header: ['total'] })) }) },
  { name: 'Examplesの値', field: 'examples', update: value => ({ ...value, examples: value.examples.map(example => ({ ...example, rows: [['200000']] })) }) },
  { name: 'Examplesの行追加', field: 'examples', update: value => ({ ...value, examples: value.examples.map(example => ({ ...example, rows: [...example.rows, ['200000']] })) }) },
  { name: 'Data Tableのセル', field: 'steps', update: value => ({ ...value, steps: value.steps.map(step => ({ ...step, arguments: step.arguments.map(arg => arg.kind === 'table' ? { ...arg, rows: [['取締役']] } : arg) })) }) },
  { name: 'Doc Stringの本文', field: 'steps', update: value => ({ ...value, steps: value.steps.map(step => ({ ...step, arguments: step.arguments.map(arg => arg.kind === 'docString' ? { ...arg, content: '承認済み' } : arg) })) }) },
  { name: 'Doc Stringの種別', field: 'steps', update: value => ({ ...value, steps: value.steps.map(step => ({ ...step, arguments: step.arguments.map(arg => arg.kind === 'docString' ? { ...arg, mediaType: 'text/markdown' } : arg) })) }) },
])('[R-DIFF-03] $name の変更を見落とさない', ({ field, update }) => {
  const result = diffDocuments(document([approval]), document([update(approval)]));
  expect(result.kind).toBe('semantic');
  expect(result.feature?.scenarios[0]).toMatchObject({ kind: 'modified', fields: [field] });
});

test('[R-DIFF-05] コメントとインデントの変更はテキスト変更として区別する', () => {
  const before = parseGherkin('features/expense.feature', 'Feature: Expenses\n  # 通常の申請\n  Scenario: Submit\n    Given signed in\n');
  const after = parseGherkin('features/expense.feature', 'Feature: Expenses\n    # 一般社員の申請\n    Scenario: Submit\n      Given signed in\n');
  if (!before.ok || !after.ok) throw new Error('テスト用の仕様が不正');
  const result = diffDocuments(before.document, after.document);
  expect(result.kind).toBe('textual');
  expect(result.feature?.scenarios[0]?.kind).toBe('unchanged');
  expect(diffDocuments(after.document, after.document).kind).toBe('unchanged');
});

test('[R-DIFF-06] Scenarioを持たないFeatureの追加と削除を検出する', () => {
  const empty = { filePath: 'features/expense.feature', source: '', feature: null };
  const feature = document([]);
  expect(diffDocuments(empty, feature).feature).toMatchObject({ kind: 'added', after: { name: '経費申請' } });
  expect(diffDocuments(feature, empty).feature).toMatchObject({ kind: 'deleted', before: { name: '経費申請' } });
});

test('[R-DIFF-04] FeatureのBackground変更がRule内外のScenarioに伝わる', () => {
  const base = document([scenario('通常申請'), rule('高額申請', [scenario('取締役承認')]), rule('代理申請', [scenario('代理承認')])]);
  const before = { ...base, feature: { ...base.feature, background: { name: 'ログイン', description: '', steps: [step('一般社員でログイン')] } } };
  const after = { ...base, feature: { ...base.feature, background: { name: 'ログイン', description: '', steps: [step('管理者でログイン')] } } };
  const result = diffDocuments(before, after);
  const changes = [...(result.feature?.scenarios ?? []), ...(result.feature?.rules.flatMap(rule => rule.scenarios) ?? [])];
  expect(changes).toHaveLength(3);
  expect(changes.map(change => change.kind)).toEqual(['affected', 'affected', 'affected']);
  expect(changes.every(change => change.fields.length === 0 && change.affectedBy.includes('featureBackground'))).toBe(true);
  expect(result.feature?.fields).toEqual(['background']);
});

test('[R-DIFF-06] Scenarioを持たないRuleの追加・削除・説明変更を保持する', () => {
  const before = document([{ ...rule('承認権限'), description: '支店長が承認する' }, rule('旧規定')]);
  const after = document([{ ...rule('承認権限'), description: '取締役が承認する' }, rule('新規定')]);
  const result = diffDocuments(before, after);
  expect(result.kind).toBe('semantic');
  expect(result.feature?.rules.map(change => change.kind)).toEqual(['modified', 'deleted', 'added']);
  expect(result.feature?.rules[0]).toMatchObject({ fields: ['description'], scenarios: [] });
});
