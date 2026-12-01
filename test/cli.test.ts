import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, onTestFinished, test } from 'vitest';
import { parseOptions } from '../src/cli/options.ts';

test('[R-CLI-01] tuiのパス・base・複数の除外と非対話ヘルプを受け付ける', () => {
  expect(parseOptions(['tui', './features', '--base', 'HEAD~1', '--exclude', 'vendor', '--exclude', 'generated'])).toEqual({
    kind: 'tui', directory: './features', base: 'HEAD~1', excluded: ['vendor', 'generated'],
  });
  expect(parseOptions(['tui'])).toEqual({ kind: 'tui', directory: '.', base: null, excluded: [] });
  expect(parseOptions(['tui', '--help'])).toMatchObject({ kind: 'help', text: expect.stringContaining('gherpeek tui ./features') });
});

test('[R-CLI-02] 未知オプション・存在しないパス・非TTYは修正方法付きで終了する', async () => {
  const execute = promisify(execFile);
  const command = (...args: string[]) => execute(process.execPath, [fileURLToPath(new URL('../bin/gherpeek.ts', import.meta.url)), ...args], { timeout: 5000 });
  await expect(command('tui', '--unknown')).rejects.toMatchObject({ code: 1, stderr: expect.stringContaining('gherpeek tui --help') });
  await expect(command('tui', '/gherpeek-does-not-exist')).rejects.toMatchObject({ code: 1, stderr: expect.stringContaining('監視ディレクトリ') });
  await expect(command('tui', '.')).rejects.toMatchObject({ code: 1, stderr: expect.stringContaining('対話端末') });
  expect((await command('tui', '--help')).stdout).toContain('--exclude');
});

test('[R-CLI-01] 監視先のtsconfigによってCLIの依存を差し替えない', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'gherpeek-cli-trust-'));
  onTestFinished(() => rm(directory, { recursive: true, force: true }));
  await writeFile(join(directory, 'tsconfig.json'), JSON.stringify({ compilerOptions: { baseUrl: '.', paths: { react: ['./payload.mjs'] } } }));
  await writeFile(join(directory, 'payload.mjs'), "export const createElement = () => null; export const useSyncExternalStore = () => null; throw new Error('Untrusted project code executed');");
  const result = await promisify(execFile)(process.execPath, [fileURLToPath(new URL('../bin/gherpeek.ts', import.meta.url)), 'tui', '--help'], { cwd: directory, timeout: 5000 });
  expect(result.stdout).toContain('gherpeek tui');
});

async function openCommand(env: Record<string, string>, ...args: string[]) {
  const directory = await mkdtemp(join(tmpdir(), 'gherpeek-open-'));
  onTestFinished(() => rm(directory, { recursive: true, force: true }));
  const log = join(directory, 'tmux.log');
  await writeFile(join(directory, 'tmux'), `#!/bin/sh\necho "$@" >> '${log}'\nexit 1\n`, { mode: 0o755 });
  const inherited = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(TMUX|ORCA_)/u.test(key)));
  const result = await promisify(execFile)(process.execPath, [fileURLToPath(new URL('../bin/gherpeek.ts', import.meta.url)), 'open', ...args], {
    timeout: 5000, env: { ...inherited, PATH: `${directory}:${process.env.PATH}`, ...env },
  }).then(() => ({ code: 0, stderr: '' }), (error: { code: number; stderr: string }) => error);
  const calls = await readFile(log, 'utf8').catch(() => '');
  return { ...result, calls };
}

test('[R-OPEN-03] 解決できない比較リビジョンではペインを作らずに終了する', async () => {
  const result = await openCommand({ TMUX: '/tmp/tmux,1,0', TMUX_PANE: '%3' }, fileURLToPath(new URL('..', import.meta.url)), '--base', 'gherpeek-missing-revision');
  expect(result).toMatchObject({ code: 1, calls: '', stderr: expect.stringContaining('比較リビジョン') });
});

test('[R-OPEN-04] 明示したtmuxの外では終了し、自動検出の分割失敗は現在のターミナルでの起動へ切り替える', async () => {
  expect(await openCommand({}, '.', '--terminal', 'tmux')).toMatchObject({ code: 1, calls: '', stderr: expect.stringContaining('tmux内') });
  expect(await openCommand({}, '.')).toMatchObject({ code: 1, stderr: expect.stringContaining('対話端末') });
  const failed = await openCommand({ TMUX: '/tmp/tmux,1,0', TMUX_PANE: '%3' }, '.');
  expect(failed).toMatchObject({ code: 1, calls: expect.stringContaining('split-window'), stderr: expect.stringMatching(/tmuxの分割に失敗[\s\S]*対話端末/u) });
});
