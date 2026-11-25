import { createSnapshot, isIdentifiableScenario, migrateReviewRecords, snapshotKey, type ReviewRecord, type ScenarioReview } from '../core/snapshot.ts';
import type { ParseResult } from '../core/model.ts';
import type { Baseline } from '../infrastructure/git/baseline.ts';
import { excludedPath } from '../infrastructure/files/scope.ts';
import { Workspace } from '../infrastructure/files/workspace.ts';
import { parseGherkin } from '../infrastructure/gherkin/parse.ts';
import { updateReview, withReviews, type FileReview, type FileUpdate } from './review.ts';

export type SessionSnapshot = Readonly<{ files: readonly FileReview[]; errors: readonly string[] }>;

export type ReviewPersistence = Readonly<{
  load: () => Promise<Readonly<{ records: readonly ReviewRecord[]; warning: string | null; legacyIdentity?: true }>>;
  save: (records: readonly ReviewRecord[]) => Promise<void>;
}>;

export class ReviewSession {
  private readonly store: ReviewPersistence | undefined;
  private records: readonly ReviewRecord[] = [];
  private saving: Promise<void> = Promise.resolve();
  readonly baseline: Baseline;
  readonly workspace: Workspace;
  private readonly bases = new Map<string, ParseResult>();
  private readonly files = new Map<string, FileReview>();
  private readonly pending = new Set<string>();
  private readonly inFlight = new Set<Promise<unknown>>();
  private readonly versions = new Map<string, number>();
  private readonly listeners = new Set<() => void>();
  private readonly errors = new Map<'watch' | 'reload' | 'store', string>();
  private readonly watcher: ReturnType<Workspace['watch']>;
  private phase: 'loading' | 'watching' | 'closed' = 'loading';
  private timer: ReturnType<typeof setTimeout> | undefined;
  private snapshot: SessionSnapshot = { files: [], errors: [] };

  private constructor(workspace: Workspace, baseline: Baseline, store?: ReviewPersistence) {
    this.store = store;
    this.workspace = workspace;
    this.baseline = baseline;
    for (const [path, source] of baseline.sources) this.bases.set(path, parseGherkin(path, source));
    this.watcher = workspace.watch(path => this.queue(path), error => this.report(error));
  }

  static async open(workspace: Workspace, baseline: Baseline, store?: ReviewPersistence): Promise<ReviewSession> {
    const session = new ReviewSession(workspace, baseline, store);
    try {
      if (store) {
        try {
          const loaded = await store.load();
          const migrated = loaded.legacyIdentity ? migrateReviewRecords(loaded.records, [...session.bases.values()].flatMap(result => result.ok ? [result.document] : [])) : { records: loaded.records, warning: null };
          session.records = migrated.records;
          const warning = [loaded.warning, migrated.warning].filter(Boolean).join('\n');
          if (warning) session.errors.set('store', warning);
        } catch (error) { session.errors.set('store', `レビュー状態の読み込みに失敗しました: ${String(error)}`); }
      }
      await session.watcher.ready;
      session.phase = 'watching';
      await session.reload();
      return session;
    } catch (error) {
      await session.close();
      throw error;
    }
  }

  getSnapshot = (): SessionSnapshot => this.snapshot;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  async reload(): Promise<void> {
    if (this.phase === 'closed') return;
    try {
      const paths = new Set([...this.bases.keys(), ...this.files.keys(), ...this.records.map(record => record.snapshot.filePath), ...await this.workspace.scan()]);
      this.errors.delete('reload');
      for (const path of paths) this.queue(path);
      do {
        clearTimeout(this.timer);
        await this.flush();
        await Promise.all(this.inFlight);
      } while (this.pending.size || this.inFlight.size);
    } catch (error) {
      this.report(error, 'reload');
    }
  }

  async close(): Promise<void> {
    if (this.phase === 'closed') return;
    this.phase = 'closed';
    clearTimeout(this.timer);
    this.pending.clear();
    this.listeners.clear();
    await this.watcher.close();
    await this.saving;
  }

  async markReviewed(path: string, target: ScenarioReview): Promise<string | null> {
    const file = this.snapshot.files.find(file => file.path === path);
    if (!file || file.state !== 'ready') return 'STALE / INVALID のファイルはレビュー確定できません。';
    if (!file.scenarios.includes(target)) return '対象が更新されました。選択し直してください。';
    const context = 'after' in target.diff ? target.diff.after : target.diff.before;
    const candidates = file.scenarios.flatMap(review => (review.diff.kind === 'deleted') === (target.diff.kind === 'deleted')
      ? ['after' in review.diff ? review.diff.after : review.diff.before] : []);
    if (!isIdentifiableScenario(context, candidates)) return 'Scenarioを一意に識別できないためレビュー確定できません。';
    const original = [...file.diff.feature?.scenarios ?? [], ...file.diff.feature?.rules.flatMap(rule => rule.scenarios) ?? []].find(change =>
      'after' in target.diff ? 'after' in change && change.after.scenario === target.diff.after.scenario
        : 'before' in change && change.before.scenario === target.diff.before.scenario);
    const baselineKey = target.record?.baselineKey ?? (original && 'before' in original ? snapshotKey(original.before) : undefined);
    const record: ReviewRecord = { ...(baselineKey ? { baselineKey } : {}), kind: target.diff.kind === 'deleted' ? 'deleted' : 'present', snapshot: createSnapshot(context) };
    this.records = [...this.records.filter(value => value !== target.record), record];
    this.publish();
    await this.persist();
    return null;
  }

  async unmarkReviewed(path: string, target: ScenarioReview): Promise<string | null> {
    const file = this.snapshot.files.find(file => file.path === path);
    if (!file || file.state === 'invalid' || !file.scenarios.includes(target)) return '対象が更新されました。選択し直してください。';
    if (target.record === null) return 'レビュー済みではありません。';
    this.records = this.records.filter(record => record !== target.record);
    if (!this.bases.has(path) && file.state === 'ready' && file.presence === 'deleted' && !this.records.some(record => record.snapshot.filePath === path)) this.files.delete(path);
    this.publish();
    await this.persist();
    return null;
  }

  private persist(): Promise<void> {
    const records = this.records;
    this.saving = this.saving.then(async () => {
      if (!this.store) return;
      try {
        await this.store.save(records);
        this.errors.delete('store');
      } catch (error) { this.errors.set('store', `レビュー状態の保存に失敗しました: ${error instanceof Error ? error.message : String(error)}`); }
      if (this.phase !== 'closed') this.publish();
    });
    return this.saving;
  }

  private queue(path: string): void {
    if (this.phase === 'closed' || excludedPath(path, this.workspace.excluded)) return;
    this.versions.set(path, (this.versions.get(path) ?? 0) + 1);
    this.pending.add(path);
    if (this.phase === 'loading') return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => { void this.flush().catch(error => this.report(error)); }, 80);
  }

  private async flush(): Promise<void> {
    const requests = [...this.pending].map(path => ({ path, version: this.versions.get(path) }));
    this.pending.clear();
    const batch = Promise.all(requests.map(async ({ path, version }) => {
      let update: FileUpdate;
      try {
        const source = await this.workspace.read(path);
        update = { kind: 'parsed', source, result: parseGherkin(path, source) };
      } catch (error) {
        update = error instanceof Error && 'code' in error && (error.code === 'ENOENT' || error.code === 'ENOTDIR')
          ? { kind: 'deleted' }
          : { kind: 'failed', message: error instanceof Error ? error.message : String(error) };
      }
      if (this.phase === 'closed' || this.versions.get(path) !== version) return;
      if (update.kind === 'deleted' && !this.bases.has(path) && !this.records.some(record => record.snapshot.filePath === path)) this.files.delete(path);
      else this.files.set(path, updateReview(path, this.bases.get(path) ?? null, this.files.get(path), update));
    }));
    this.inFlight.add(batch);
    try { await batch; } finally { this.inFlight.delete(batch); }
    if (this.phase !== 'closed') this.publish();
  }

  private report(error: unknown, source: 'watch' | 'reload' = 'watch'): void {
    if (this.phase === 'closed') return;
    const message = error instanceof Error ? error.message : String(error);
    this.errors.set(source, message);
    this.publish();
  }

  private publish(): void {
    this.snapshot = { files: [...this.files.values()].map(file => withReviews(file, this.records)).sort((a, b) => a.path.localeCompare(b.path, 'en')), errors: [...this.errors.values()] };
    for (const listener of this.listeners) listener();
  }
}
