import type { ParseResult } from '../core/model.ts';
import type { Baseline } from '../infrastructure/git/baseline.ts';
import { Workspace } from '../infrastructure/files/workspace.ts';
import { parseGherkin } from '../infrastructure/gherkin/parse.ts';
import { updateReview, type FileReview, type FileUpdate } from './review.ts';

export type SessionSnapshot = Readonly<{ files: readonly FileReview[]; errors: readonly string[] }>;

export class ReviewSession {
  readonly baseline: Baseline;
  readonly workspace: Workspace;
  private readonly bases = new Map<string, ParseResult>();
  private readonly files = new Map<string, FileReview>();
  private readonly pending = new Set<string>();
  private readonly versions = new Map<string, number>();
  private readonly listeners = new Set<() => void>();
  private readonly errors = new Map<'watch' | 'reload', string>();
  private readonly watcher: ReturnType<Workspace['watch']>;
  private phase: 'loading' | 'watching' | 'closed' = 'loading';
  private timer: ReturnType<typeof setTimeout> | undefined;
  private snapshot: SessionSnapshot = { files: [], errors: [] };

  private constructor(workspace: Workspace, baseline: Baseline) {
    this.workspace = workspace;
    this.baseline = baseline;
    for (const [path, source] of baseline.sources) this.bases.set(path, parseGherkin(path, source));
    this.watcher = workspace.watch(path => this.queue(path), error => this.report(error));
  }

  static async open(workspace: Workspace, baseline: Baseline): Promise<ReviewSession> {
    const session = new ReviewSession(workspace, baseline);
    try {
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
      const paths = new Set([...this.bases.keys(), ...this.files.keys(), ...await this.workspace.scan()]);
      this.errors.delete('reload');
      for (const path of paths) this.queue(path);
      clearTimeout(this.timer);
      await this.flush();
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
  }

  private queue(path: string): void {
    if (this.phase === 'closed') return;
    this.versions.set(path, (this.versions.get(path) ?? 0) + 1);
    this.pending.add(path);
    if (this.phase === 'loading') return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => { void this.flush().catch(error => this.report(error)); }, 80);
  }

  private async flush(): Promise<void> {
    const requests = [...this.pending].map(path => ({ path, version: this.versions.get(path) }));
    this.pending.clear();
    await Promise.all(requests.map(async ({ path, version }) => {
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
      if (update.kind === 'deleted' && !this.bases.has(path)) this.files.delete(path);
      else this.files.set(path, updateReview(path, this.bases.get(path) ?? null, this.files.get(path), update));
    }));
    if (this.phase !== 'closed') this.publish();
  }

  private report(error: unknown, source: 'watch' | 'reload' = 'watch'): void {
    if (this.phase === 'closed') return;
    const message = error instanceof Error ? error.message : String(error);
    this.errors.set(source, message);
    this.publish();
  }

  private publish(): void {
    this.snapshot = { files: [...this.files.values()].sort((a, b) => a.path.localeCompare(b.path, 'en')), errors: [...this.errors.values()] };
    for (const listener of this.listeners) listener();
  }
}
