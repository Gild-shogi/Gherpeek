import type { ScenarioReview, ReviewState } from '../core/snapshot.ts';
import { matchScenarios, type ScenarioContext } from '../core/identity.ts';
import type { ScenarioDiff, ScenarioField } from '../core/diff.ts';
import type { Background, Metadata, Rule, Scenario, Step } from '../core/model.ts';
import type { FileReview } from './review.ts';

export type ReviewItem = Readonly<{
  id: string;
  kind: 'file' | 'feature' | 'rule' | 'scenario';
  name: string;
  depth: number;
  status: string;
  reviewState: ReviewState | null;
  review: ScenarioReview | null;
  file: FileReview;
  context: ScenarioContext | null;
  current: readonly string[];
  changes: readonly string[];
}>;

export function reviewItems(files: readonly FileReview[]): readonly ReviewItem[] {
  const items: ReviewItem[] = [];
  const occurrences = new Map<string, number>();
  for (const file of files) {
    const add = (kind: ReviewItem['kind'], key: readonly unknown[], name: string, depth: number, status: string, current: readonly string[], changes: readonly string[], context: ScenarioContext | null = null, review: ScenarioReview | null = null) => {
      const base = JSON.stringify([file.path, ...key]);
      const count = occurrences.get(base) ?? 0;
      occurrences.set(base, count + 1);
      const errors = file.state === 'ready' ? [] : file.errors;
      const notice = file.state === 'stale' ? ['STALE: 最後の正常な内容です。現在のファイルにはエラーがあります。', ...errors, ''] : errors;
      items.push({ id: `${base}:${count}`, kind, name, depth, status, reviewState: file.state === 'invalid' ? 'invalid' : review?.state ?? null, review, file, context, current: [...notice, ...current], changes: [...notice, ...changes] });
    };
    if (file.state === 'invalid') {
      add('file', ['file'], file.path, 0, 'invalid', file.source?.split('\n') ?? [], ['解析できないため比較できません。']);
      continue;
    }
    const diff = file.diff;
    add('file', ['file'], file.path, 0, diff.kind, file.document.source.split('\n'), compareLines(diff.before.source.split('\n'), diff.after.source.split('\n'), diff.kind === 'unchanged'));
    const savedContext = file.scenarios[0]?.diff;
    const saved = savedContext ? 'after' in savedContext ? savedContext.after : savedContext.before : null;
    const feature = diff.feature ?? (saved ? { kind: 'deleted' as const, before: saved.feature, fields: [], scenarios: [], rules: [] } : null);
    if (!feature) continue;
    const value = 'after' in feature ? feature.after : feature.before;
    add('feature', ['feature'], value.name, 1, feature.kind, metadataLines(value, value.background), compareLines('before' in feature ? metadataLines(feature.before, feature.before.background) : null, 'after' in feature ? metadataLines(feature.after, feature.after.background) : null, feature.fields.length === 0 && feature.kind === 'unchanged'));
    const scenarioItem = (review: ScenarioReview, depth: number) => {
      const change = review.diff;
      const context = 'after' in change ? change.after : change.before;
      const identity = 'before' in change ? change.before : change.after;
      add('scenario', ['scenario', identity.feature.name, identity.rule?.name ?? null, identity.scenario.name], context.scenario.name, depth, review.state === 'reviewed' || review.state === 'changed-again' ? review.state : change.kind,
        change.kind === 'deleted' ? [review.state === 'reviewed' ? '削除確認済み。現在の仕様には存在しません。' : '現在の仕様には存在しません。', ...scenarioLines(context.scenario)] : contextLines(context), scenarioChanges(change), context, review);
    };
    for (const review of file.scenarios) {
      const context = 'after' in review.diff ? review.diff.after : review.diff.before;
      if (!context.rule) scenarioItem(review, 2);
    }
    const parentRule = (review: ScenarioReview): Rule | null => {
      const context = 'after' in review.diff ? review.diff.after : review.diff.before;
      return 'after' in review.diff
        ? file.document.feature?.children.find((child): child is Rule => child.kind === 'rule' && child.scenarios.includes(context.scenario)) ?? context.rule
        : context.rule;
    };
    const rules = [...feature.rules];
    for (const review of file.scenarios) {
      const parent = parentRule(review);
      if (parent && !rules.some(rule => {
        const value = 'after' in rule ? rule.after : rule.before;
        return value === parent || value.name === parent.name && rules.filter(candidate => ('after' in candidate ? candidate.after : candidate.before).name === value.name).length === 1;
      })) {
        rules.push({ kind: 'deleted', before: parent, fields: [], scenarios: [] });
      }
    }
    for (const rule of rules) {
      const value = 'after' in rule ? rule.after : rule.before;
      const identity = 'before' in rule ? rule.before : rule.after;
      add('rule', ['rule', identity.name], value.name, 2, rule.kind, metadataLines(value, value.background), compareLines('before' in rule ? metadataLines(rule.before, rule.before.background) : null, 'after' in rule ? metadataLines(rule.after, rule.after.background) : null, rule.fields.length === 0 && rule.kind === 'unchanged'));
      for (const review of file.scenarios) {
        const parent = parentRule(review);
        if (parent && (parent === value || parent.name === value.name && rules.filter(candidate => ('after' in candidate ? candidate.after : candidate.before).name === value.name).length === 1)) scenarioItem(review, 3);
      }
    }
  }
  return items;
}

export type ReviewFilter = 'all' | 'unreviewed';

export function needsReview(item: ReviewItem): boolean {
  return item.reviewState === 'unreviewed' || item.reviewState === 'changed-again' || item.reviewState === 'deleted';
}

export function filterItems(items: readonly ReviewItem[], filter: ReviewFilter): readonly ReviewItem[] {
  if (filter === 'all') return items;
  const keep = new Set<ReviewItem>();
  const parents: ReviewItem[] = [];
  for (const item of items) {
    while (parents.length && parents.at(-1)!.depth >= item.depth) parents.pop();
    if (needsReview(item) || item.file.state !== 'ready') {
      keep.add(item);
      for (const parent of parents) keep.add(parent);
    }
    parents.push(item);
  }
  return items.filter(item => keep.has(item));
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
