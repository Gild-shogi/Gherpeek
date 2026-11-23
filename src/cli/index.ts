import { createElement } from 'react';
import { render } from 'ink';
import { ReviewBrowser } from '../application/browser.ts';
import { ReviewSession } from '../application/session.ts';
import { ReviewStore } from '../infrastructure/storage/review-store.ts';
import { loadBaseline } from '../infrastructure/git/baseline.ts';
import { Workspace } from '../infrastructure/files/workspace.ts';
import { App } from '../tui/app.tsx';
import { visibleText } from '../tui/text.ts';
import { parseOptions } from './options.ts';

async function main(): Promise<void> {
  const options = parseOptions(process.argv.slice(2));
  if (options.kind !== 'tui') {
    console.log(options.text);
    return;
  }
  const workspace = await Workspace.open(options.directory, options.excluded).catch(error => {
    throw new Error(`監視ディレクトリ ${options.directory} を開けません。存在するディレクトリを指定してください。${error instanceof Error ? error.message : String(error)}`);
  });
  if (!process.stdin.isTTY || !process.stdout.isTTY) throw new Error('対話端末が必要です。パイプを使わず gherpeek tui ./features を実行してください。');
  const baseline = await loadBaseline(workspace.root, options.base, workspace.excluded);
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

main().catch(error => {
  console.error(visibleText(`gherpeek: ${error instanceof Error ? error.message : String(error)}\n利用例: gherpeek tui ./features\nヘルプ: gherpeek tui --help`));
  process.exitCode = 1;
});
