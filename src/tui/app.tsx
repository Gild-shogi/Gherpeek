import { useSyncExternalStore } from 'react';
import { Box, Text, useApp, useInput, useWindowSize } from 'ink';
import wrapAnsi from 'wrap-ansi';
import type { ReviewBrowser } from '../application/browser.ts';
import { visibleText } from './text.ts';

const marks: Readonly<Record<string, string>> = {
  added: '+', deleted: '-', modified: '~', affected: '!', unchanged: '·', semantic: '~', textual: '=', invalid: 'ERROR',
};

const help = [
  'gherpeek — キーボード操作', '',
  'j / k  または ↑ / ↓ : 一覧を移動',
  'Enter : 詳細を開く', 'Esc : 一覧へ戻る',
  'd : DIFF / CURRENT を切り替える', 'PageUp / PageDown : 詳細をスクロール',
  'r : 作業ファイルを再読み込み', '? : ヘルプを開閉', 'q / Ctrl+C : 終了', '',
  '+ ADDED / ~ MODIFIED / - DELETED', '! AFFECTED / = TEXTUAL / · UNCHANGED',
  'STALE : 最後の正常な内容。現在のファイルはエラー。', '',
  '比較基準は起動時のコミットに固定されます。',
  'レビュー済み管理・保存はPhase 3で追加します。',
];

function oneLine(value: string): string {
  return visibleText(value).replaceAll('\n', '\\n');
}

function wrapped(lines: readonly string[], width: number): string[] {
  return lines.flatMap(line => wrapAnsi(visibleText(line), Math.max(1, width), { hard: true, trim: false, wordWrap: false }).split('\n'));
}

export function App({ browser }: { browser: ReviewBrowser }) {
  const state = useSyncExternalStore(browser.subscribe, browser.getSnapshot);
  const { columns, rows } = useWindowSize();
  const { exit } = useApp();
  const width = Math.max(1, columns);
  const height = Math.max(1, rows);
  const wide = width >= 80;
  const narrow = width < 50;
  const bodyHeight = Math.max(1, height - 5);
  const listWidth = wide ? Math.floor(width * 0.4) : width;
  const detailWidth = wide ? width - listWidth : width;
  const listHeight = !wide && !narrow ? Math.max(2, Math.floor(bodyHeight / 3)) : bodyHeight;
  const detailHeight = !wide && !narrow ? Math.max(1, bodyHeight - listHeight) : bodyHeight;
  const selectedIndex = Math.max(0, state.items.findIndex(item => item.id === state.selected));
  const selected = state.items[selectedIndex];
  const content = state.pane === 'help' ? wrapped([...help, '', `対象: ${browser.session.workspace.root}`, `基準: ${browser.session.baseline.label}`, ...state.errors], width - 2)
    : wrapped(selected ? state.mode === 'diff' ? selected.changes : selected.current : ['featureファイルがありません。保存すると自動で表示します。'], detailWidth - 2);
  const pageSize = Math.max(1, (state.pane === 'help' ? bodyHeight : detailHeight) - 1);
  const offset = Math.min(state.offset, Math.max(0, content.length - pageSize));
  const listSize = Math.max(1, listHeight - 1);
  const listStart = Math.max(0, Math.min(selectedIndex - Math.floor(listSize / 2), state.items.length - listSize));

  useInput((input, key) => {
    if (input === 'q' || (key.ctrl && input === 'c')) { exit(); return; }
    if (input === '?') { browser.show(state.pane === 'help' ? 'list' : 'help'); return; }
    if (key.escape) { browser.show('list'); return; }
    if (key.pageDown) { browser.scroll(1, pageSize, content.length); return; }
    if (key.pageUp) { browser.scroll(-1, pageSize, content.length); return; }
    if (state.pane === 'help') return;
    if (input === 'j' || key.downArrow) browser.move(1);
    else if (input === 'k' || key.upArrow) browser.move(-1);
    else if (key.return) browser.show('detail');
    else if (input === 'd') browser.toggleDiff();
    else if (input === 'r') void browser.session.reload();
  });

  const list = <Box width={listWidth} height={listHeight} flexDirection="column" paddingX={1} overflow="hidden">
    <Text bold color="cyan" wrap="truncate-end">SPECIFICATIONS</Text>
    {state.items.slice(listStart, listStart + listSize).map(item => <Text key={item.id} inverse={item.id === state.selected} wrap="truncate-end">
      {`${item.id === state.selected ? '>' : ' '} ${item.file.state === 'stale' ? 'STALE ' : ''}${marks[item.status] ?? '?'}${'  '.repeat(item.depth)} ${oneLine(item.name)}`}
    </Text>)}
    {!state.items.length && <Text dimColor>featureファイルなし</Text>}
  </Box>;

  const detail = <Box width={state.pane === 'help' ? width : detailWidth} height={state.pane === 'help' ? bodyHeight : detailHeight} flexDirection="column" paddingX={1} overflow="hidden">
    <Text bold color="cyan" wrap="truncate-end">{state.pane === 'help' ? 'HELP' : `${state.mode.toUpperCase()} ${selected?.status ?? ''}${selected?.file.state === 'stale' ? '/STALE' : ''}`} {offset + 1}-{Math.min(offset + pageSize, content.length)}/{content.length}</Text>
    {content.slice(offset, offset + pageSize).map((line, index) => <Text key={`${offset + index}`} wrap="truncate-end" color={line.startsWith('+ ') ? 'green' : line.startsWith('- ') ? 'red' : line.startsWith('STALE') ? 'yellow' : 'white'}>{line || ' '}</Text>)}
  </Box>;

  return <Box width={width} height={height} flexDirection="column" overflow="hidden">
    <Box height={1} flexShrink={0}><Text bold color={state.errors.length ? 'yellow' : 'cyan'} wrap="truncate-end">gherpeek · {state.errors.length ? 'ERROR' : 'WATCHING'} · {state.items.filter(item => item.kind === 'scenario' && item.status !== 'unchanged').length} changed</Text></Box>
    <Box height={1} flexShrink={0}><Text dimColor wrap="truncate-end">base: {browser.session.baseline.label.slice(0, 12)} · {oneLine(browser.session.workspace.root)}</Text></Box>
    <Box height={1} flexShrink={0}><Text color={state.errors.length ? 'red' : 'white'} wrap="truncate-end">{oneLine(state.errors.at(-1) ?? selected?.file.path ?? 'Waiting for .feature files')}</Text></Box>
    <Box height={bodyHeight} flexShrink={0} flexDirection={wide ? 'row' : 'column'} overflow="hidden">
      {state.pane === 'help' ? detail : narrow ? state.pane === 'detail' ? detail : list : <>{list}{detail}</>}
    </Box>
    <Box height={1} flexShrink={0}><Text dimColor wrap="truncate-end">j/k Move  Enter Open  ? Help  q Quit</Text></Box>
    <Box height={1} flexShrink={0}><Text dimColor wrap="truncate-end">Esc Back  d View  r Reload  PgUp/Dn</Text></Box>
  </Box>;
}
