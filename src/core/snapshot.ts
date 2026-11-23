import { diffDocuments, type DocumentDiff, type ScenarioDiff } from './diff.ts';
import { matchScenarios, pairUnique, type ScenarioContext } from './identity.ts';
import type { ReviewDocument } from './model.ts';
import { stepValue } from './semantic.ts';

export type ScenarioSnapshot = ScenarioContext;
export type ReviewRecord = Readonly<{ kind: 'present' | 'deleted'; snapshot: ScenarioSnapshot; baselineKey?: string }>;
export type ReviewState = 'unreviewed' | 'reviewed' | 'changed-again' | 'deleted' | 'invalid' | 'unchanged';
export type ScenarioReview = Readonly<{ diff: ScenarioDiff; state: ReviewState; record: ReviewRecord | null }>;

export function createSnapshot(context: ScenarioContext): ScenarioSnapshot {
  return structuredClone({
    ...context,
    feature: { ...context.feature, children: context.feature.children.filter(child => child.kind === 'rule').map(rule => ({ ...rule, scenarios: [] })) },
    rule: context.rule ? { ...context.rule, scenarios: [] } : null,
  });
}

export function snapshotKey(context: ScenarioContext): string {
  return JSON.stringify([context.filePath, context.feature.name, context.rule?.name ?? null, context.scenario.name, context.scenario.steps.map(stepValue)]);
}

export function migrateReviewRecords(records: readonly ReviewRecord[], baselines: readonly ReviewDocument[]) {
  const contexts = baselines.flatMap(document => matchScenarios({ filePath: document.filePath, source: '', feature: null }, document)
    .flatMap(pair => pair.kind === 'added' ? [pair.after] : []));
  let unresolved = 0;
  const migrated = records.map((record): ReviewRecord => {
    if (!record.baselineKey) return record;
    const named = contexts.filter(context => JSON.stringify([context.filePath, context.feature.name, context.rule?.name ?? null, context.scenario.name]) === record.baselineKey);
    const candidates = named.length === 1 ? named : named.filter(context => JSON.stringify(context.scenario.steps.map(stepValue)) === JSON.stringify(record.snapshot.scenario.steps.map(stepValue)));
    const previous = candidates.length === 1 ? candidates[0] : undefined;
    if (previous && isIdentifiableScenario(previous, contexts)) return { ...record, baselineKey: snapshotKey(previous) };
    unresolved += 1;
    return { kind: record.kind, snapshot: record.snapshot };
  });
  return { records: migrated, warning: unresolved ? `旧レビュー状態の改名元を一意に特定できないため、${unresolved}件の対応を解除しました。削除項目を再確認してください。` : null };
}

function scopedKey(context: ScenarioContext, content: unknown): string | null {
  if (context.rule && context.feature.children.filter(child => child.kind === 'rule' && child.name === context.rule?.name).length !== 1) return null;
  return JSON.stringify([context.filePath, context.feature.name, context.rule?.name ?? null, content]);
}

export function isIdentifiableScenario(context: ScenarioContext, contexts: readonly ScenarioContext[]): boolean {
  const name = scopedKey(context, context.scenario.name);
  if (name === null) return false;
  if (contexts.filter(candidate => scopedKey(candidate, candidate.scenario.name) === name).length === 1) return true;
  if (!context.scenario.steps.length) return false;
  const steps = scopedKey(context, context.scenario.steps.map(stepValue));
  return contexts.filter(candidate => scopedKey(candidate, candidate.scenario.steps.map(stepValue)) === steps).length === 1;
}

function asDocument(context: ScenarioContext): ReviewDocument {
  return { filePath: context.filePath, source: '', feature: {
    ...context.feature, background: context.featureBackground,
    children: [context.rule ? { ...context.rule, background: context.ruleBackground, scenarios: [context.scenario] } : context.scenario],
  } };
}

function compare(before: ScenarioContext | null, after: ScenarioContext | null): ScenarioDiff {
  const path = before?.filePath ?? after?.filePath ?? '';
  const empty: ReviewDocument = { filePath: path, source: '', feature: null };
  const diff = diffDocuments(before ? asDocument(before) : empty, after ? asDocument(after) : empty);
  const result = [...diff.feature?.scenarios ?? [], ...diff.feature?.rules.flatMap(rule => rule.scenarios) ?? []][0];
  if (!result) throw new Error('Scenario comparison requires a context');
  return result;
}

export function reviewScenarios(diff: DocumentDiff, records: readonly ReviewRecord[]): readonly ScenarioReview[] {
  const original = [...diff.feature?.scenarios ?? [], ...diff.feature?.rules.flatMap(rule => rule.scenarios) ?? []];
  const current = matchScenarios({ filePath: diff.after.filePath, source: '', feature: null }, diff.after)
    .flatMap(pair => pair.kind === 'added' ? [pair.after] : []);
  const old = records.filter(record => record.snapshot.filePath === diff.after.filePath);
  const baseline = original.flatMap(change => 'before' in change ? [change.before] : []);
  const assigned = new Map(original.flatMap(change => 'before' in change && 'after' in change ? [[change.after.scenario, snapshotKey(change.before)] as const] : []));
  const canMatch = (field: 'name' | 'steps') => (before: { context: ScenarioContext; record: ReviewRecord | null }, after: { context: ScenarioContext }) => {
    if (!before.record) return false;
    const origin = before.record.baselineKey ?? null;
    const currentOrigin = assigned.get(after.context.scenario);
    if (currentOrigin !== undefined) return currentOrigin === origin;
    if (before.record.kind === 'present' && field === 'name') return true;
    const key = (context: ScenarioContext) => scopedKey(context, field === 'name' ? context.scenario.name : context.scenario.steps.map(stepValue));
    return !baseline.some(context => snapshotKey(context) !== origin && key(context) === key(after.context));
  };
  const previous = old.map(record => ({ context: record.snapshot, record }));
  const candidates = current.map(context => ({ context, record: null as ReviewRecord | null }));
  const exact = pairUnique(previous.filter(value => value.record.kind === 'present'), candidates,
    value => scopedKey(value.context, [value.context.scenario.name, value.context.scenario.steps.map(stepValue)]));
  const named = pairUnique(exact.deleted, exact.added, value => scopedKey(value.context, value.context.scenario.name), canMatch('name'));
  const renamed = pairUnique(named.deleted, named.added, value => value.record?.kind === 'deleted' || !value.context.scenario.steps.length
    ? null : scopedKey(value.context, value.context.scenario.steps.map(stepValue)), canMatch('steps'));
  const restored = pairUnique(previous.filter(value => value.record.kind === 'deleted'), renamed.added,
    value => scopedKey(value.context, value.context.scenario.name), canMatch('name'));
  const matches = [...exact.matched, ...named.matched, ...renamed.matched, ...restored.matched];
  const deleted = original.filter(change => change.kind === 'deleted').map(change => ({ context: change.before, record: null as ReviewRecord | null }));
  const sameOrigin = (before: { record: ReviewRecord | null }, after: { context: ScenarioContext }) => before.record?.baselineKey === snapshotKey(after.context);
  const deletedNamed = pairUnique(old.filter(record => !matches.some(pair => pair.before.record === record)).map(record => ({ context: record.snapshot, record })), deleted, value => scopedKey(value.context, value.context.scenario.name), sameOrigin);
  const deletedSteps = pairUnique(deletedNamed.deleted, deletedNamed.added, value => value.context.scenario.steps.length
    ? scopedKey(value.context, [value.context.scenario.name, value.context.scenario.steps.map(stepValue)]) : null, sameOrigin);
  const deletedMatches = [...deletedNamed.matched, ...deletedSteps.matched];
  const used = new Set<ReviewRecord>();
  const result = original.flatMap((change): ScenarioReview[] => {
    const context = 'after' in change ? change.after : change.before;
    const match = matches.find(pair => change.kind !== 'deleted' && pair.after.context.scenario === change.after.scenario);
    const record = match?.before.record ?? null;
    if (record) {
      used.add(record);
      const effective = compare(record.kind === 'present' ? record.snapshot : null, context);
      return [{ diff: effective, state: effective.kind === 'unchanged' ? 'reviewed' : 'changed-again', record }];
    }
    if (change.kind === 'deleted') {
      const uniqueBaseline = original.filter(candidate => 'before' in candidate && snapshotKey(candidate.before) === snapshotKey(context)).length === 1;
      if (uniqueBaseline && old.some(record => record.baselineKey === snapshotKey(context) && snapshotKey(record.snapshot) !== snapshotKey(context))) return [];
      if (uniqueBaseline && matches.some(pair => snapshotKey(pair.before.context) === snapshotKey(context))) return [];
      const previous = deletedMatches.find(pair => pair.after.context === context)?.before.record;
      if (previous) {
        used.add(previous);
        return [{ diff: compare(previous.snapshot, null), state: previous.kind === 'deleted' ? 'reviewed' : 'deleted', record: previous }];
      }
    }
    return [{ diff: change, state: change.kind === 'unchanged' ? 'unchanged' : change.kind === 'deleted' ? 'deleted' : 'unreviewed', record: null }];
  });
  for (const record of old) {
    if (used.has(record) || matches.some(pair => pair.before.record === record)) continue;
    result.push({ diff: compare(record.snapshot, null), state: record.kind === 'deleted' ? 'reviewed' : 'deleted', record });
  }
  return result;
}
