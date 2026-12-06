#!/usr/bin/env node
import { createElement } from 'react';
import { render } from 'ink';
import { ReviewBrowser } from '../application/browser.ts';
import { ReviewSession } from '../application/session.ts';
import { ReviewStore } from '../infrastructure/storage/review-store.ts';
import { loadBaseline } from '../infrastructure/git/baseline.ts';
import { Workspace } from '../infrastructure/files/workspace.ts';
import { planSplit, runSplit } from '../infrastructure/terminal/split.ts';
import { App } from '../tui/app.tsx';
import { visibleText } from '../tui/text.ts';
import { parseOptions, type Options } from './options.ts';

type Watch = Extract<Options, { kind: 'tui' | 'open' }>;

async function main(): Promise<void> {
  const options = parseOptions(process.argv.slice(2));
  if ('text' in options) {
    console.log(options.text);
    return;
  }
  const workspace = await openWorkspace(options);
  const baseline = await loadBaseline(workspace.root, options.base, workspace.excluded);
  if (options.kind === 'open' && await openPane(options, workspace.root)) return;
  if (!process.stdin.isTTY || !process.stdout.isTTY) throw new Error('対話端末が必要です。パイプを使わず gherpeek tui ./features を実行してください。');
  const store = await ReviewStore.open(workspace.root, baseline.label);
  const session = await ReviewSession.open(workspace, baseline, store);
  const browser = new ReviewBrowser(session);
  try {
    const app = render(createElement(App, { browser }), { alternateScreen: true, interactive: true, exitOnCtrlC: false });
    const stop = () => app.unmount();
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
    try {
      await app.waitUntilExit();
    } finally {
      process.off('SIGINT', stop);
      process.off('SIGTERM', stop);
      app.unmount();
    }
  } finally {
    browser.close();
    await session.close();
  }
}

function openWorkspace(options: Watch): Promise<Workspace> {
  return Workspace.open(options.directory, options.excluded).catch(error => {
    throw new Error(`監視ディレクトリ ${options.directory} を開けません。存在するディレクトリを指定してください。${error instanceof Error ? error.message : String(error)}`);
  });
}

async function openPane(options: Extract<Options, { kind: 'open' }>, root: string): Promise<boolean> {
  // Why not a fixed path: 開発時はtsx経由のbin/gherpeek.ts、配布時はdist/のJSで、起動方法が異なる。
  const command = [process.execPath, ...process.execArgv, process.argv[1] ?? '', 'tui', root,
    ...(options.base === null ? [] : ['--base', options.base]), ...options.excluded.flatMap(directory => ['--exclude', directory])];
  const plan = planSplit(options.terminal, process.env, command, process.cwd());
  let reason: string;
  if (plan.ok) {
    try {
      await runSplit(plan);
      console.log(`${plan.terminal} の新しいペインでレビューTUIを開きました。`);
      return true;
    } catch (error) {
      const detail = error instanceof Error && 'stderr' in error && typeof error.stderr === 'string' && error.stderr.trim() ? error.stderr.trim() : String(error);
      reason = `${plan.terminal}の分割に失敗しました。${detail}`;
    }
  } else reason = plan.reason;
  if (options.terminal !== 'auto') throw new Error(reason);
  console.error(visibleText(`gherpeek: ${reason}\n現在のターミナルでレビューTUIを起動します。`));
  return false;
}

main().catch(error => {
  console.error(visibleText(`gherpeek: ${error instanceof Error ? error.message : String(error)}\n利用例: gherpeek tui ./features\nヘルプ: gherpeek tui --help`));
  process.exitCode = 1;
});
