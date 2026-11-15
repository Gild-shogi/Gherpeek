import type { Background, Feature, Metadata, ReviewDocument, Rule } from './model.ts';
import { matchScenarios, pairUnique, type Pair, type ScenarioContext } from './identity.ts';
import { backgroundValue, metadataValue, scenarioValue } from './semantic.ts';
import { diffSteps, type StepChange } from './steps.ts';

type Compared<T> =
  | Readonly<{ kind: 'added'; after: T }>
  | Readonly<{ kind: 'deleted'; before: T }>
  | Readonly<{ kind: 'modified' | 'unchanged'; before: T; after: T }>;

export type ScenarioField = 'name' | 'description' | 'tags' | 'keyword' | 'steps' | 'examples';
export type ParentField = 'name' | 'description' | 'tags' | 'background';
export type Impact = 'feature' | 'rule' | 'featureBackground' | 'ruleBackground';

export type ScenarioDiff = (
  | Compared<ScenarioContext>
  | Readonly<{ kind: 'affected'; before: ScenarioContext; after: ScenarioContext }>
) & Readonly<{ fields: readonly ScenarioField[]; steps: readonly StepChange[]; affectedBy: readonly Impact[] }>;

export type RuleDiff = Compared<Rule> & Readonly<{
  fields: readonly ParentField[];
  scenarios: readonly ScenarioDiff[];
}>;

export type FeatureDiff = Compared<Feature> & Readonly<{
  fields: readonly ParentField[];
  scenarios: readonly ScenarioDiff[];
  rules: readonly RuleDiff[];
}>;

export type DocumentDiff = Readonly<{
  kind: 'unchanged' | 'textual' | 'semantic';
  before: ReviewDocument;
  after: ReviewDocument;
  feature: FeatureDiff | null;
}>;

export function diffDocuments(before: ReviewDocument, after: ReviewDocument): DocumentDiff {
  const allScenarios = matchScenarios(before, after).map(compareScenario);
  const scenarios = allScenarios.filter(change => belongsTo(change, context => context.rule === null));
  const ruleMatches = pairUnique(rulesOf(before), rulesOf(after), value => value.name);
  const rulePairs: Pair<Rule>[] = [
    ...ruleMatches.matched,
    ...ruleMatches.deleted.map(value => ({ kind: 'deleted' as const, before: value })),
    ...ruleMatches.added.map(value => ({ kind: 'added' as const, after: value })),
  ];
  const rules = rulePairs.flatMap((pair): RuleDiff[] => {
    const previous = pair.kind === 'added' ? null : pair.before;
    const current = pair.kind === 'deleted' ? null : pair.after;
    const scenarios = allScenarios.filter(change => belongsTo(change, context => context.rule !== null && (context.rule === previous || context.rule === current)));
    const comparison = compareParent(previous, current, scenarios.some(change => change.kind !== 'unchanged'));
    return comparison ? [{ ...comparison, scenarios }] : [];
  });
  const comparison = compareParent(before.feature, after.feature, [...scenarios, ...rules].some(change => change.kind !== 'unchanged'));
  const feature = comparison ? { ...comparison, scenarios, rules } : null;
  const kind = feature && feature.kind !== 'unchanged' ? 'semantic' : before.source !== after.source ? 'textual' : 'unchanged';
  return { kind, before, after, feature };
}

function rulesOf(document: ReviewDocument): readonly Rule[] {
  return document.feature?.children.filter((child): child is Rule => child.kind === 'rule') ?? [];
}

function belongsTo(change: ScenarioDiff, predicate: (context: ScenarioContext) => boolean): boolean {
  return ('before' in change && predicate(change.before)) || ('after' in change && predicate(change.after));
}

function compareParent<T extends Metadata & { readonly background: Background | null }>(
  before: T | null,
  after: T | null,
  descendantsChanged: boolean,
): (Compared<T> & Readonly<{ fields: readonly ParentField[] }>) | null {
  if (!before) return after ? { kind: 'added', after, fields: [] } : null;
  if (!after) return { kind: 'deleted', before, fields: [] };
  const previous = { ...metadataValue(before), background: backgroundValue(before.background) };
  const current = { ...metadataValue(after), background: backgroundValue(after.background) };
  const keys = ['name', 'description', 'tags', 'background'] as const;
  const fields = changedKeys(previous, current, keys);
  return { kind: fields.length || descendantsChanged ? 'modified' : 'unchanged', before, after, fields };
}

function compareScenario(pair: Pair<ScenarioContext>): ScenarioDiff {
  if (pair.kind === 'added') return { ...pair, fields: [], affectedBy: [], steps: diffSteps([], pair.after.scenario.steps) };
  if (pair.kind === 'deleted') return { ...pair, fields: [], affectedBy: [], steps: diffSteps(pair.before.scenario.steps, []) };
  const previous = scenarioValue(pair.before.scenario);
  const current = scenarioValue(pair.after.scenario);
  const keys = ['name', 'description', 'tags', 'keyword', 'steps', 'examples'] as const;
  const fields = changedKeys(previous, current, keys);
  const impacts = ['feature', 'rule', 'featureBackground', 'ruleBackground'] as const;
  const affectedBy = changedKeys(contextValue(pair.before), contextValue(pair.after), impacts);
  return {
    kind: fields.length ? 'modified' : affectedBy.length ? 'affected' : 'unchanged',
    before: pair.before,
    after: pair.after,
    fields,
    affectedBy,
    steps: diffSteps(pair.before.scenario.steps, pair.after.scenario.steps),
  };
}

function contextValue(context: ScenarioContext) {
  return {
    feature: metadataValue(context.feature),
    rule: context.rule ? metadataValue(context.rule) : null,
    featureBackground: backgroundValue(context.featureBackground),
    ruleBackground: backgroundValue(context.ruleBackground),
  };
}

function changedKeys<T, K extends keyof T>(before: T, after: T, keys: readonly K[]): K[] {
  return keys.filter(key => JSON.stringify(before[key]) !== JSON.stringify(after[key]));
}
