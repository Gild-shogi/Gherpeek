import type { Feature, ReviewDocument, Scenario, Step } from '../src/core/model.ts';

export function step(text: string, type: Step['type'] = 'context'): Step {
  return { keyword: type === 'outcome' ? 'Then' : type === 'action' ? 'When' : 'Given', type, text, arguments: [] };
}

export function scenario(name: string, steps: readonly Step[] = [step('ログイン済み')]): Scenario {
  return { kind: 'scenario', keyword: 'Scenario', name, description: '', tags: [], steps, examples: [] };
}

export function document(children: Feature['children'], filePath = 'features/expense.feature'): ReviewDocument {
  return { filePath, source: '', feature: { name: '経費申請', description: '', tags: [], background: null, children } };
}
