import type { Step } from './model.ts';
import { stepValue } from './semantic.ts';

export type StepChange =
  | Readonly<{ kind: 'added'; after: Step }>
  | Readonly<{ kind: 'deleted'; before: Step }>
  | Readonly<{ kind: 'unchanged'; before: Step; after: Step }>;

export function diffSteps(before: readonly Step[], after: readonly Step[]): readonly StepChange[] {
  const oldKeys = before.map(value => JSON.stringify(stepValue(value)));
  const newKeys = after.map(value => JSON.stringify(stepValue(value)));
  const lengths = Array.from({ length: before.length + 1 }, () => new Uint32Array(after.length + 1));
  const length = (i: number, j: number) => lengths[i]?.[j] ?? 0;
  for (let i = before.length - 1; i >= 0; i--) {
    const row = lengths[i];
    if (!row) continue;
    for (let j = after.length - 1; j >= 0; j--) {
      row[j] = oldKeys[i] === newKeys[j] ? length(i + 1, j + 1) + 1 : Math.max(length(i + 1, j), length(i, j + 1));
    }
  }
  const changes: StepChange[] = [];
  let i = 0;
  let j = 0;
  while (i < before.length || j < after.length) {
    const previous = before[i];
    const current = after[j];
    if (previous && current && oldKeys[i] === newKeys[j]) {
      changes.push({ kind: 'unchanged', before: previous, after: current });
      i++;
      j++;
    } else if (current && (!previous || length(i, j + 1) > length(i + 1, j))) {
      changes.push({ kind: 'added', after: current });
      j++;
    } else if (previous) {
      changes.push({ kind: 'deleted', before: previous });
      i++;
    }
  }
  return changes;
}
