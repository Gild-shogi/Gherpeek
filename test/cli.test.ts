import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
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
