import { diffDocuments, parseGherkin } from '../src/index.ts';

const before = parseGherkin('features/expense.feature', `# language: ja
機能: 経費申請
  シナリオ: 高額申請
    前提 申請額が10万円以上である
    もし 申請を提出する
    ならば 支店長が承認する
`);
const after = parseGherkin('features/expense.feature', `# language: ja
機能: 経費申請
  シナリオ: 高額申請
    前提 申請額が10万円以上である
    もし 申請を提出する
    ならば 取締役が承認する
`);

if (!before.ok || !after.ok) throw new Error('サンプルのGherkinを解析できませんでした。');
const diff = diffDocuments(before.document, after.document);
console.log(`変更種別: ${diff.kind}`);
for (const change of diff.feature?.scenarios ?? []) {
  const scenario = 'after' in change ? change.after.scenario : change.before.scenario;
  console.log(`${scenario.name}: ${change.kind}`);
  for (const step of change.steps) {
    if (step.kind === 'unchanged') continue;
    const value = step.kind === 'added' ? step.after : step.before;
    console.log(`${step.kind === 'added' ? '+' : '-'} ${value.keyword} ${value.text}`);
  }
}
