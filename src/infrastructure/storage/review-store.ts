import { createHash, randomUUID } from 'node:crypto';
import { mkdir, realpath, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import type { ReviewRecord } from '../../core/snapshot.ts';
import { reviewLocation } from '../git/baseline.ts';

export type ReviewLoad = Readonly<{ records: readonly ReviewRecord[]; warning: string | null; legacyIdentity?: true }>;
class InvalidReviewState extends Error {}

type StoredBucket = Readonly<{ identityVersion: 1 | 2; records: readonly ReviewRecord[] }>;
type StoredState = { schemaVersion: 2; buckets: Record<string, StoredBucket> };

export class ReviewStore {
  readonly path: string;
  readonly scope: string;
  private writes: Promise<void> = Promise.resolve();
  private expected = 'null';

  private constructor(path: string, scope: string) {
    this.path = path;
    this.scope = scope;
  }

  static async open(workspaceRoot: string, baselineLabel: string, stateHome = process.env.XDG_STATE_HOME || join(homedir(), '.local/state')): Promise<ReviewStore> {
    workspaceRoot = await realpath(workspaceRoot);
    const location = await reviewLocation(workspaceRoot);
    const path = location?.path ?? join(stateHome, 'gherpeek', `${createHash('sha256').update(workspaceRoot).digest('hex')}.json`);
    return new ReviewStore(path, JSON.stringify([workspaceRoot, baselineLabel, location?.branch ?? null]));
  }

  async load(): Promise<ReviewLoad> {
    await this.writes;
    try {
      const state = await this.read();
      const bucket = state.buckets[this.scope];
      this.expected = fingerprint(bucket);
      return { records: bucket?.records ?? [], warning: null, ...(bucket?.identityVersion === 1 ? { legacyIdentity: true } : {}) };
    } catch (error) {
      if (error instanceof SyntaxError || error instanceof InvalidReviewState) this.expected = 'null';
      return { records: [], warning: `レビュー状態の読み込みに失敗しました: ${message(error)}` };
    }
  }

  save(records: readonly ReviewRecord[]): Promise<void> {
    const next = this.writes.then(async () => {
      await mkdir(dirname(this.path), { recursive: true });
      const lock = `${this.path}.lock`;
      try { await writeFile(lock, '', { mode: 0o600, flag: 'wx' }); }
      catch (error) {
        if (error instanceof Error && 'code' in error && error.code === 'EEXIST') {
          throw new Error(`レビュー状態は別のプロセスが保存中です。終了後も続く場合は、全TUIを終了して ${lock} を削除してください。`, { cause: error });
        }
        throw error;
      }
      try {
        let state: StoredState;
        try { state = await this.read(); } catch (error) {
          if (!(error instanceof SyntaxError || error instanceof InvalidReviewState)) throw error;
          state = { schemaVersion: 2, buckets: {} };
        }
        if (fingerprint(state.buckets[this.scope]) !== this.expected) {
          throw new Error('別のTUIでレビュー状態が更新されました。再起動して最新の状態を読み込んでから再度確認してください。');
        }
        const bucket: StoredBucket = { identityVersion: 2, records };
        state.buckets[this.scope] = bucket;
        const temporary = `${this.path}.${randomUUID()}.tmp`;
        try {
          await writeFile(temporary, JSON.stringify(state), { encoding: 'utf8', mode: 0o600, flag: 'wx' });
          await rename(temporary, this.path);
          this.expected = fingerprint(bucket);
        } finally {
          await unlink(temporary).catch(error => { if (!missing(error)) throw error; });
        }
      } finally {
        await unlink(lock);
      }
    });
    this.writes = next.catch(() => {});
    return next;
  }

  private async read(): Promise<StoredState> {
    let source: string;
    try { source = await readFile(this.path, 'utf8'); }
    catch (error) { if (missing(error)) return { schemaVersion: 2, buckets: {} }; throw error; }
    const value: unknown = JSON.parse(source);
    if (object(value) && value.schemaVersion === 1 && object(value.buckets) && Object.values(value.buckets).every(records => array(records, validRecord))) {
      return { schemaVersion: 2, buckets: Object.fromEntries(Object.entries(value.buckets).map(([scope, records]) => [scope, { identityVersion: 1, records: records as ReviewRecord[] }])) };
    }
    if (!object(value) || value.schemaVersion !== 2 || !object(value.buckets) || !Object.values(value.buckets).every(bucket => object(bucket) && (bucket.identityVersion === 1 || bucket.identityVersion === 2) && array(bucket.records, validRecord))) {
      throw new InvalidReviewState('未対応のschemaVersionまたは不正な保存構造です。');
    }
    return value as StoredState;
  }
}

function fingerprint(bucket: StoredBucket | undefined): string { return JSON.stringify(bucket ?? null); }
function message(error: unknown): string { return error instanceof Error ? error.message : String(error); }
function missing(error: unknown): boolean { return error instanceof Error && 'code' in error && error.code === 'ENOENT'; }
function object(value: unknown): value is Record<string, unknown> { return typeof value === 'object' && value !== null && !Array.isArray(value); }
function array(value: unknown, valid: (value: unknown) => boolean): boolean { return Array.isArray(value) && value.every(valid); }
function strings(value: unknown): boolean { return array(value, item => typeof item === 'string'); }
function metadata(value: unknown): boolean { return object(value) && typeof value.name === 'string' && typeof value.description === 'string' && strings(value.tags); }
function steps(value: unknown): boolean {
  return array(value, step => object(step) && typeof step.keyword === 'string' && ['context', 'action', 'outcome', 'conjunction', 'unknown'].includes(String(step.type)) && typeof step.text === 'string' && array(step.arguments, arg => object(arg) && (
    arg.kind === 'table' ? array(arg.rows, strings) : arg.kind === 'docString' && typeof arg.content === 'string' && (arg.mediaType === null || typeof arg.mediaType === 'string')
  )));
}
function background(value: unknown): boolean { return value === null || object(value) && typeof value.name === 'string' && typeof value.description === 'string' && steps(value.steps); }
function scenario(value: unknown): boolean {
  return object(value) && metadata(value) && value.kind === 'scenario' && typeof value.keyword === 'string' && steps(value.steps) && array(value.examples, item => object(item) && metadata(item) && (item.header === null || strings(item.header)) && array(item.rows, strings));
}
function rule(value: unknown): boolean { return object(value) && metadata(value) && value.kind === 'rule' && background(value.background) && array(value.scenarios, scenario); }
function validRecord(value: unknown): boolean {
  if (!object(value) || (value.baselineKey !== undefined && typeof value.baselineKey !== 'string') || (value.kind !== 'present' && value.kind !== 'deleted') || !object(value.snapshot)) return false;
  const context = value.snapshot;
  return typeof context.filePath === 'string' && object(context.feature) && metadata(context.feature) && background(context.feature.background)
    && array(context.feature.children, child => scenario(child) || rule(child)) && (context.rule === null || rule(context.rule))
    && background(context.featureBackground) && background(context.ruleBackground) && scenario(context.scenario);
}
