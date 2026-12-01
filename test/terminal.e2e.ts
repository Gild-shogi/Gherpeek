import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, onTestFinished, test } from 'vitest';

const hasTmux = (() => { try { execFileSync('tmux', ['-V']); return true; } catch { return false; } })();

// Why not skip in CI: ランナーからtmuxが消えたときにR-OPEN-01を未検証のまま通さない。
test.skipIf(!hasTmux && !process.env.CI)('[R-OPEN-01] tmuxのペインでopenを実行すると横に新しいペインでTUIを開きフォーカスを残す', async () => {
  const root = await mkdtemp(join(tmpdir(), 'gherpeek-open e2e-'));
  const socket = `gherpeek-e2e-${process.pid}`;
  const tmux = (...args: string[]) => execFileSync('tmux', ['-L', socket, '-f', '/dev/null', ...args], { encoding: 'utf8' });
  onTestFinished(async () => {
    try { tmux('kill-server'); } catch { /* 既に終了している */ }
    await rm(root, { recursive: true, force: true });
  });
  await writeFile(join(root, 'expense.feature'), 'Feature: 経費申請\n  Scenario: 高額申請\n    Given ログイン済み\n');
  const origin = tmux('new-session', '-d', '-P', '-F', '#{pane_id}', '-x', '160', '-y', '40', '-c', root, 'sh').trim();
  const quote = (value: string) => `'${value.replaceAll("'", "'\\''")}'`;
  tmux('send-keys', '-t', origin, `${quote(process.execPath)} ${quote(fileURLToPath(new URL('../bin/gherpeek.ts', import.meta.url)))} open . > open.log 2>&1`, 'Enter');
  const panes = () => tmux('list-panes', '-F', '#{pane_id} #{pane_active}').trim().split('\n');
  await expect.poll(panes, { timeout: 8000 }).toHaveLength(2).catch(async (error: Error) => {
    throw new Error(`${error.message}\nopen.log: ${await readFile(join(root, 'open.log'), 'utf8').catch(() => '(なし)')}`);
  });
  expect(panes()).toContain(`${origin} 1`);
  const created = panes().map(line => line.split(' ')[0]).find(id => id !== origin) ?? '';
  await expect.poll(() => tmux('capture-pane', '-p', '-t', created), { timeout: 8000 }).toContain('高額申請');
  expect(tmux('display-message', '-p', '-t', created, '#{pane_left}')).not.toBe('0\n');
}, 30000);
