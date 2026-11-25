import { reviewScenarios, type ReviewRecord, type ScenarioReview } from '../core/snapshot.ts';
import { diffDocuments, type DocumentDiff } from '../core/diff.ts';
import type { ParseResult, ReviewDocument } from '../core/model.ts';

export type FileReview = Readonly<{ path: string }> & (
  | Readonly<{ state: 'ready'; presence: 'present' | 'deleted'; document: ReviewDocument; diff: DocumentDiff; scenarios: readonly ScenarioReview[] }>
  | Readonly<{ state: 'stale'; presence: 'present' | 'deleted'; document: ReviewDocument; diff: DocumentDiff; scenarios: readonly ScenarioReview[]; errors: readonly string[] }>
  | Readonly<{ state: 'invalid'; errors: readonly string[]; source: string | null }>
);

export type FileUpdate =
  | Readonly<{ kind: 'parsed'; result: ParseResult; source: string }>
  | Readonly<{ kind: 'deleted' }>
  | Readonly<{ kind: 'failed'; message: string }>;

export function updateReview(path: string, baseline: ParseResult | null, previous: FileReview | undefined, update: FileUpdate): FileReview {
  const format = (result: Extract<ParseResult, { ok: false }>) => result.errors.map(error => `${error.filePath}:${error.line}:${error.column} ${error.message}`);
  const source = update.kind === 'parsed' ? update.source : null;
  if (baseline && !baseline.ok) return { path, state: 'invalid', errors: format(baseline).map(error => `比較基準: ${error}`), source };
  const errors = update.kind === 'failed' ? [`${path}: ${update.message}`]
    : update.kind === 'parsed' && !update.result.ok ? format(update.result) : [];
  if (errors.length) {
    return previous && previous.state !== 'invalid'
      ? { ...previous, state: 'stale', errors }
      : { path, state: 'invalid', errors, source };
  }
  const empty: ReviewDocument = { filePath: path, source: '', feature: null };
  if (update.kind === 'parsed' && update.result.ok) {
    const document = update.result.document;
    const diff = diffDocuments(baseline?.document ?? empty, document);
    return { path, state: 'ready', presence: 'present', document, diff, scenarios: reviewScenarios(diff, []) };
  }
  const diff = diffDocuments(baseline?.document ?? empty, empty);
  return { path, state: 'ready', presence: 'deleted', document: empty, diff, scenarios: reviewScenarios(diff, []) };
}

export function withReviews(file: FileReview, records: readonly ReviewRecord[]): FileReview {
  return file.state === 'invalid' ? file : { ...file, scenarios: reviewScenarios(file.diff, records) };
}
