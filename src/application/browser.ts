import { filterItems, needsReview, retainSelection, reviewItems, type ReviewFilter, type ReviewItem } from './presentation.ts';
import { ReviewSession } from './session.ts';

export type BrowserSnapshot = Readonly<{
  items: readonly ReviewItem[];
  selected: string | null;
  pane: 'list' | 'detail' | 'help';
  mode: 'diff' | 'current';
  offset: number;
  filter: ReviewFilter;
  unreviewedCount: number;
  notice: string | null;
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
    this.snapshot = { items, selected: items[0]?.id ?? null, pane: 'list', mode: 'diff', offset: 0, filter: 'all', unreviewedCount: items.filter(needsReview).length, notice: null, errors: session.getSnapshot().errors };
    this.unsubscribe = session.subscribe(() => {
      const update = session.getSnapshot();
      const allItems = reviewItems(update.files);
      const items = filterItems(allItems, this.snapshot.filter);
      this.publish({ ...this.snapshot, items, selected: retainSelection(this.snapshot.items, items, this.snapshot.selected), errors: update.errors, unreviewedCount: allItems.filter(needsReview).length });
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
    this.publish({ ...this.snapshot, selected: target?.id ?? null, offset: 0, notice: null });
  }

  show(pane: BrowserSnapshot['pane']): void {
    this.publish({ ...this.snapshot, pane, offset: 0, notice: null });
  }

  toggleDiff(): void {
    this.publish({ ...this.snapshot, mode: this.snapshot.mode === 'diff' ? 'current' : 'diff', offset: 0, notice: null });
  }

  toggleFilter(): void {
    const filter = this.snapshot.filter === 'all' ? 'unreviewed' : 'all';
    const items = filterItems(reviewItems(this.session.getSnapshot().files), filter);
    this.publish({ ...this.snapshot, filter, items, selected: retainSelection(this.snapshot.items, items, this.snapshot.selected), offset: 0, notice: null });
  }

  async markReviewed(): Promise<void> { await this.reviewAction('markReviewed'); }

  async unmarkReviewed(): Promise<void> { await this.reviewAction('unmarkReviewed'); }

  private async reviewAction(action: 'markReviewed' | 'unmarkReviewed'): Promise<void> {
    const item = this.snapshot.items.find(item => item.id === this.snapshot.selected);
    const notice = item?.review ? await this.session[action](item.file.path, item.review)
      : item?.file.state === 'invalid' ? 'INVALID のファイルはレビュー操作できません。' : 'Scenarioを選択してください。';
    this.publish({ ...this.snapshot, notice, offset: 0 });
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
