import { matchScenarios, type ScenarioContext } from '../core/identity.ts';
import type { ScenarioDiff, ScenarioField } from '../core/diff.ts';
import type { Background, Metadata, Scenario, Step } from '../core/model.ts';
import type { FileReview } from './review.ts';

export type ReviewItem = Readonly<{
  id: string;
  kind: 'file' | 'feature' | 'rule' | 'scenario';
  name: string;
  depth: number;
  status: string;
  file: FileReview;
  context: ScenarioContext | null;
  current: readonly string[];
  changes: readonly string[];
}>;

export function reviewItems(files: readonly FileReview[]): readonly ReviewItem[] {
  const items: ReviewItem[] = [];
  const occurrences = new Map<string, number>();
  for (const file of files) {
    const add = (kind: ReviewItem['kind'], key: readonly unknown[], name: string, depth: number, status: string, current: readonly string[], changes: readonly string[], context: ScenarioContext | null = null) => {
      const base = JSON.stringify([file.path, ...key]);
      const count = occurrences.get(base) ?? 0;
      occurrences.set(base, count + 1);
      const errors = file.state === 'ready' ? [] : file.errors;
      const notice = file.state === 'stale' ? ['STALE: 最後の正常な内容です。現在のファイルにはエラーがあります。', ...errors, ''] : errors;
      items.push({ id: `${base}:${count}`, kind, name, depth, status: file.state === 'stale' ? `${status}/STALE` : status, file, context, current: [...notice, ...current], changes: [...notice, ...changes] });
    };
    if (file.state === 'invalid') {
      add('file', ['file'], file.path, 0, 'invalid', file.source?.split('\n') ?? [], ['解析できないため比較できません。', ...file.errors]);
      continue;
    }
    const diff = file.diff;
    add('file', ['file'], file.path, 0, diff.kind, file.document.source.split('\n'), compareLines(diff.before.source.split('\n'), diff.after.source.split('\n'), diff.kind === 'unchanged'));
    const feature = diff.feature;
    if (!feature) continue;
    const value = 'after' in feature ? feature.after : feature.before;
    add('feature', ['feature'], value.name, 1, feature.kind, metadataLines(value, value.background), compareLines('before' in feature ? metadataLines(feature.before, feature.before.background) : null, 'after' in feature ? metadataLines(feature.after, feature.after.background) : null, feature.fields.length === 0 && feature.kind === 'unchanged'));
    const scenarioItem = (change: ScenarioDiff, depth: number) => {
      const context = 'after' in change ? change.after : change.before;
      const identity = 'before' in change ? change.before : change.after;
      add('scenario', ['scenario', identity.feature.name, identity.rule?.name ?? null, identity.scenario.name], context.scenario.name, depth, change.kind,
        change.kind === 'deleted' ? ['現在の仕様には存在しません。', ...scenarioLines(context.scenario)] : contextLines(context), scenarioChanges(change), context);
    };
    for (const change of feature.scenarios) scenarioItem(change, 2);
    for (const rule of feature.rules) {
      const value = 'after' in rule ? rule.after : rule.before;
      const identity = 'before' in rule ? rule.before : rule.after;
      add('rule', ['rule', identity.name], value.name, 2, rule.kind, metadataLines(value, value.background), compareLines('before' in rule ? metadataLines(rule.before, rule.before.background) : null, 'after' in rule ? metadataLines(rule.after, rule.after.background) : null, rule.fields.length === 0 && rule.kind === 'unchanged'));
      for (const change of rule.scenarios) scenarioItem(change, 3);
    }
  }
  return items;
}

export function retainSelection(previous: readonly ReviewItem[], next: readonly ReviewItem[], selected: string | null): string | null {
  const index = previous.findIndex(item => item.id === selected);
  const old = previous[index];
  const currentFile = old ? next.find(item => item.file.path === old.file.path)?.file : undefined;
  if (old?.context && old.file.state !== 'invalid' && currentFile && currentFile.state !== 'invalid') {
    const pair = matchScenarios(old.file.document, currentFile.document).find(pair => pair.kind === 'matched' && pair.before.scenario === old.context?.scenario);
    if (pair?.kind === 'matched') {
      const target = next.find(item => item.file.path === old.file.path && item.context?.scenario === pair.after.scenario);
      if (target) return target.id;
    }
  }
  if (next.some(item => item.id === selected)) return selected;
  return next[Math.max(0, Math.min(index, next.length - 1))]?.id ?? null;
}

function metadataLines(value: Metadata, background: Background | null): string[] {
  return [value.name, ...value.description.split('\n').filter(Boolean), ...(value.tags.length ? [value.tags.join(' ')] : []), ...backgroundLines(background)];
}

function backgroundLines(value: Background | null): string[] {
  return value ? [`Background: ${value.name}`, ...value.description.split('\n').filter(Boolean), ...value.steps.flatMap(stepLines)] : [];
}

function stepLines(value: Step): string[] {
  return [`${value.keyword} ${value.text}`, ...value.arguments.flatMap(argument => argument.kind === 'table'
    ? argument.rows.map(row => `  | ${row.join(' | ')} |`)
    : [`  \"\"\"${argument.mediaType ?? ''}`, ...argument.content.split('\n').map(line => `  ${line}`), '  \"\"\"'])];
}

function examplesLines(value: Scenario): string[] {
  return value.examples.flatMap(example => [example.tags.join(' '), `Examples: ${example.name}`, example.description,
    ...(example.header ? [`| ${example.header.join(' | ')} |`] : []), ...example.rows.map(row => `| ${row.join(' | ')} |`)]).filter(Boolean);
}

function scenarioLines(value: Scenario): string[] {
  return [`${value.keyword}: ${value.name}`, value.tags.join(' '), value.description, ...value.steps.flatMap(stepLines), ...examplesLines(value)].filter(Boolean);
}

function contextLines(value: ScenarioContext): string[] {
  return [`Feature: ${value.feature.name}`, ...(value.rule ? [`Rule: ${value.rule.name}`] : []),
    ...backgroundLines(value.featureBackground), ...backgroundLines(value.ruleBackground), '', ...scenarioLines(value.scenario)];
}

function compareLines(before: readonly string[] | null, after: readonly string[] | null, unchanged: boolean): string[] {
  if (unchanged) return ['変更なし', ...(after ?? before ?? [])];
  return [...(before?.map(line => `- ${line}`) ?? []), ...(after?.map(line => `+ ${line}`) ?? [])];
}

function scenarioField(value: Scenario, field: Exclude<ScenarioField, 'steps'>): string[] {
  if (field === 'examples') return examplesLines(value);
  if (field === 'tags') return [value.tags.join(' ')];
  return value[field].split('\n');
}

function scenarioChanges(change: ScenarioDiff): string[] {
  if (change.kind === 'added') return scenarioLines(change.after.scenario).map(line => `+ ${line}`);
  if (change.kind === 'deleted') return scenarioLines(change.before.scenario).map(line => `- ${line}`);
  const lines: string[] = [];
  const fieldNames = { name: 'Scenario名', description: '説明', tags: 'タグ', keyword: 'Scenario種別', steps: 'Step', examples: 'Examples' };
  const impactNames = { feature: 'Featureの変更', rule: 'Ruleの変更', featureBackground: 'FeatureのBackground', ruleBackground: 'RuleのBackground' };
  for (const field of change.fields) {
    if (field !== 'steps') lines.push(`[${fieldNames[field]}]`, ...compareLines(scenarioField(change.before.scenario, field), scenarioField(change.after.scenario, field), false));
  }
  for (const impact of change.affectedBy) {
    lines.push(`影響: ${impactNames[impact]}`);
    if (impact === 'featureBackground' || impact === 'ruleBackground') {
      lines.push(...compareLines(backgroundLines(change.before[impact]), backgroundLines(change.after[impact]), false));
    } else {
      const previous = change.before[impact];
      const current = change.after[impact];
      lines.push(...compareLines(previous ? metadataLines(previous, null) : null, current ? metadataLines(current, null) : null, false));
    }
  }
  for (const step of change.steps) {
    const prefix = step.kind === 'added' ? '+ ' : step.kind === 'deleted' ? '- ' : '  ';
    const value = 'after' in step ? step.after : step.before;
    lines.push(...stepLines(value).map(line => `${prefix}${line}`));
  }
  return lines.length ? lines : ['変更なし'];
}
