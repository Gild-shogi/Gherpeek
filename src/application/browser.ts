import { retainSelection, reviewItems, type ReviewItem } from './presentation.ts';
import { ReviewSession } from './session.ts';

export type BrowserSnapshot = Readonly<{
  items: readonly ReviewItem[];
  selected: string | null;
  pane: 'list' | 'detail' | 'help';
  mode: 'diff' | 'current';
  offset: number;
  errors: readonly string[];
}>;

export class ReviewBrowser {
  private snapshot: BrowserSnapshot;
  private readonly listeners = new Set<() => void>();
  private readonly unsubscribe: () => void;
  readonly session: ReviewSession;

  constructor(session: ReviewSession) {
    this.session = session;
    const items = reviewItems(session.getSnapshot().files);
    this.snapshot = { items, selected: items[0]?.id ?? null, pane: 'list', mode: 'diff', offset: 0, errors: session.getSnapshot().errors };
    this.unsubscribe = session.subscribe(() => {
      const update = session.getSnapshot();
      const items = reviewItems(update.files);
      this.publish({ ...this.snapshot, items, selected: retainSelection(this.snapshot.items, items, this.snapshot.selected), errors: update.errors });
    });
  }

  getSnapshot = (): BrowserSnapshot => this.snapshot;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  move(direction: number): void {
    const index = this.snapshot.items.findIndex(item => item.id === this.snapshot.selected);
    const target = this.snapshot.items[Math.max(0, Math.min(index + direction, this.snapshot.items.length - 1))];
    this.publish({ ...this.snapshot, selected: target?.id ?? null, offset: 0 });
  }

  show(pane: BrowserSnapshot['pane']): void {
    this.publish({ ...this.snapshot, pane, offset: 0 });
  }

  toggleDiff(): void {
    this.publish({ ...this.snapshot, mode: this.snapshot.mode === 'diff' ? 'current' : 'diff', offset: 0 });
  }

  scroll(direction: number, pageSize: number, total: number): void {
    const offset = Math.min(this.snapshot.offset, Math.max(0, total - pageSize));
    this.publish({ ...this.snapshot, offset: Math.max(0, Math.min(offset + direction * pageSize, total - pageSize)) });
  }

  close(): void {
    this.unsubscribe();
    this.listeners.clear();
  }

  private publish(snapshot: BrowserSnapshot): void {
    this.snapshot = snapshot;
    for (const listener of this.listeners) listener();
  }
}
