import { expect, test } from 'vitest';
import { planSplit } from '../src/infrastructure/terminal/split.ts';

const command = ['/opt/node', '/app/bin/gherpeek.ts', 'tui', "/work/my specs/it's", '--base', 'HEAD~1'];

test('[R-OPEN-02] tmuxへはシェルを通さず、Orcaへはクォートしたコマンドで同じ引数を渡す', () => {
  expect(planSplit('auto', { TMUX: '/tmp/tmux-1/default,1,0', TMUX_PANE: '%3', ORCA_TERMINAL_HANDLE: 'term_abc' }, command, '/work')).toEqual({
    ok: true, terminal: 'tmux', file: 'tmux', args: ['split-window', '-h', '-d', '-t', '%3', '-c', '/work', '--', ...command],
  });
  expect(planSplit('auto', { ORCA_TERMINAL_HANDLE: 'term_abc', ORCA_CLI_COMMAND: 'orca-ide', ORCA_WSL_CLI_DIR: '/mnt/c/orca cli' }, command, '/work')).toEqual({
    ok: true, terminal: 'orca', file: '/mnt/c/orca cli/orca-ide',
    args: ['terminal', 'split', '--terminal', 'term_abc', '--direction', 'horizontal', '--command', "exec '/opt/node' '/app/bin/gherpeek.ts' 'tui' '/work/my specs/it'\\''s' '--base' 'HEAD~1'", '--json'],
  });
  expect(planSplit('orca', { TMUX: 'x', TMUX_PANE: '%3', ORCA_TERMINAL_HANDLE: 'term_abc' }, command, '/work')).toMatchObject({ ok: true, terminal: 'orca', file: 'orca' });
});

test('[R-OPEN-05] 形式が不正なペインIDやハンドルがない場合は分割しない', () => {
  expect(planSplit('auto', { TMUX: 'x', TMUX_PANE: '%3; kill-server' }, command, '/work')).toMatchObject({ ok: false });
  expect(planSplit('orca', { ORCA_CLI_COMMAND: 'orca' }, command, '/work')).toMatchObject({ ok: false, reason: expect.stringContaining('Orcaのターミナル内') });
  expect(planSplit('orca', { ORCA_TERMINAL_HANDLE: 'term_a --command x' }, command, '/work')).toMatchObject({ ok: false });
  expect(planSplit('tmux', {}, command, '/work')).toMatchObject({ ok: false, reason: expect.stringContaining('tmux内') });
  expect(planSplit('auto', {}, command, '/work')).toMatchObject({ ok: false });
});
