import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, onTestFinished, test } from 'vitest';
import { ReviewBrowser } from '../src/application/browser.ts';
import { ReviewSession } from '../src/application/session.ts';
import { Workspace } from '../src/infrastructure/files/workspace.ts';

test('[R-VIEW-04] 保存で詳細が短くなってもPageUpが表示中のページから戻る', async () => {
  const root = await mkdtemp(join(tmpdir(), 'gherpeek-browser-'));
  onTestFinished(() => rm(root, { recursive: true, force: true }));
  const source = (length: number) => ['Feature: Example', ...Array.from({ length }, (_, index) => `  line ${index + 1}`)].join('\n');
  await writeFile(join(root, 'example.feature'), source(59));
  const session = await ReviewSession.open(await Workspace.open(root, []), { label: 'empty', sources: new Map() });
  const browser = new ReviewBrowser(session);
  onTestFinished(async () => { browser.close(); await session.close(); });
  browser.toggleDiff();
  for (let page = 0; page < 5; page += 1) browser.scroll(1, 10, 60);
  await writeFile(join(root, 'example.feature'), source(25));
  await session.reload();
  const content = browser.getSnapshot().items[0]?.current ?? [];
  browser.scroll(-1, 10, content.length);
  const page = content.slice(browser.getSnapshot().offset, browser.getSnapshot().offset + 10);
  expect(page[0]).toBe('  line 6');
});
