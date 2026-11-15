import { expect, test } from 'vitest';
import { parseGherkin } from '../src/infrastructure/gherkin/parse.ts';

test('[R-PARSE-01] 日本語Gherkinの構造とStepをレビュー用モデルへ変換する', () => {
  const result = parseGherkin('features/expense.feature', `# language: ja
機能: 経費申請
  シナリオ: 高額申請
    前提 申請額が10万円である
    もし 申請する
    ならば 取締役が承認する
`);
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error('解析失敗');
  expect(result.document.feature).toMatchObject({
    name: '経費申請',
    children: [{
      name: '高額申請',
      steps: [
        { keyword: '前提', type: 'context', text: '申請額が10万円である' },
        { keyword: 'もし', type: 'action', text: '申請する' },
        { keyword: 'ならば', type: 'outcome', text: '取締役が承認する' },
      ],
    }],
  });
});

test('[R-PARSE-02] 不正なGherkinは空の仕様ではなく位置付きの解析失敗になる', () => {
  const result = parseGherkin('features/expense.feature', `Feature: Expenses
  Scenario: Submit
    Given a signed-in employee
      | amount |
      | 1 | 2 |
`);
  expect(result.ok).toBe(false);
  if (result.ok) throw new Error('不正な構文が成功した');
  expect(result.errors[0]).toMatchObject({ filePath: 'features/expense.feature', line: 5 });
  expect(result.errors[0].message).not.toBe('');
});

test('[R-PARSE-01] Rule・共有前提・タグ・具体例・Step引数を落とさない', () => {
  const result = parseGherkin('features/expense.feature', `@expense
Feature: 経費申請
  申請全体の仕様
  Background: ログイン済み
    Given 一般社員である
  @approval
  Rule: 高額申請
    高額申請の条件
    Background: 承認者が在席中
      Given 取締役が在席中
    @urgent
    Scenario Outline: 金額別の承認
      申請金額の具体例
      When <amount>円を申請する
        | 添付 | 領収書 |
        """text/plain
        承認待ち
        """
      Then 承認される
      @cases
      Examples: 高額
        承認対象
        | amount | approver |
        | 100000 | 取締役   |
`);
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error('解析失敗');
  expect(result.document.feature).toMatchObject({
    name: '経費申請', description: '申請全体の仕様', tags: ['@expense'],
    background: { name: 'ログイン済み', steps: [{ text: '一般社員である' }] },
    children: [{
      kind: 'rule', name: '高額申請', description: '高額申請の条件', tags: ['@approval'],
      background: { name: '承認者が在席中', steps: [{ text: '取締役が在席中' }] },
      scenarios: [{
        keyword: 'Scenario Outline', name: '金額別の承認', description: '申請金額の具体例', tags: ['@urgent'],
        steps: [{
          text: '<amount>円を申請する',
          arguments: [
            { kind: 'table', rows: [['添付', '領収書']] },
            { kind: 'docString', content: '承認待ち', mediaType: 'text/plain' },
          ],
        }, { text: '承認される' }],
        examples: [{
          name: '高額', description: '承認対象', tags: ['@cases'],
          header: ['amount', 'approver'], rows: [['100000', '取締役']],
        }],
      }],
    }],
  });
});
