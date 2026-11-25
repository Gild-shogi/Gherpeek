import type { Background, Feature, ReviewDocument, Rule, Scenario } from './model.ts';
import { stepValue } from './semantic.ts';

export type Pair<T> =
  | Readonly<{ kind: 'added'; after: T }>
  | Readonly<{ kind: 'deleted'; before: T }>
  | Readonly<{ kind: 'matched'; before: T; after: T }>;

export type ScenarioContext = Readonly<{
  filePath: string;
  feature: Feature;
  rule: Rule | null;
  featureBackground: Background | null;
  ruleBackground: Background | null;
  scenario: Scenario;
}>;

export function matchScenarios(before: ReviewDocument, after: ReviewDocument): readonly Pair<ScenarioContext>[] {
  const named = pairUnique(contexts(before), contexts(after), value => scopedKey(value, value.scenario.name));
  const renamed = pairUnique(named.deleted, named.added, value => value.scenario.steps.length
    ? scopedKey(value, value.scenario.steps.map(stepValue))
    : null);
  return [
    ...named.matched,
    ...renamed.matched,
    ...renamed.deleted.map(value => ({ kind: 'deleted' as const, before: value })),
    ...renamed.added.map(value => ({ kind: 'added' as const, after: value })),
  ];
}

function scopedKey(value: ScenarioContext, content: unknown): string | null {
  if (value.rule && value.feature.children.filter(child => child.kind === 'rule' && child.name === value.rule?.name).length !== 1) return null;
  return JSON.stringify([value.filePath, value.feature.name, value.rule?.name ?? null, content]);
}

function contexts(document: ReviewDocument): ScenarioContext[] {
  const feature = document.feature;
  if (!feature) return [];
  return feature.children.flatMap((child): ScenarioContext[] => {
    const common = { filePath: document.filePath, feature, featureBackground: feature.background };
    if (child.kind === 'scenario') return [{ ...common, rule: null, ruleBackground: null, scenario: child }];
    return child.scenarios.map(scenario => ({ ...common, rule: child, ruleBackground: child.background, scenario }));
  });
}

export function pairUnique<T>(before: readonly T[], after: readonly T[], key: (value: T) => string | null, canMatch?: (before: T, after: T) => boolean) {
  const group = (values: readonly T[]) => {
    const buckets = new Map<string, T[]>();
    for (const value of values) {
      const name = key(value);
      if (name === null) continue;
      const bucket = buckets.get(name) ?? [];
      bucket.push(value);
      buckets.set(name, bucket);
    }
    return buckets;
  };
  const oldGroups = group(before);
  const newGroups = group(after);
  const matched: Extract<Pair<T>, { kind: 'matched' }>[] = [];
  const matchedBefore = new Set<T>();
  const matchedAfter = new Set<T>();
  for (const [name, values] of oldGroups) {
    const candidates = newGroups.get(name) ?? [];
    for (const previous of values) {
      const eligible = candidates.filter(current => canMatch?.(previous, current) ?? true);
      const current = eligible.length === 1 ? eligible[0] : undefined;
      if (current === undefined || values.filter(value => canMatch?.(value, current) ?? true).length !== 1) continue;
      matched.push({ kind: 'matched', before: previous, after: current });
      matchedBefore.add(previous);
      matchedAfter.add(current);
    }
  }
  return { matched, deleted: before.filter(value => !matchedBefore.has(value)), added: after.filter(value => !matchedAfter.has(value)) };
}
