import { execFileSync } from 'node:child_process';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { expect, onTestFinished, test } from 'vitest';
import { Pty } from './pty.ts';

test.each([40, 60, 100])('[R-CLI-03][R-VIEW-04] %i列の実PTYで差分・復旧・スクロール・終了を操作する', async columns => {
  const root = await mkdtemp(join(tmpdir(), 'gherpeek-tui-'));
  let terminal: Pty | undefined;
  const cleanup = async () => {
    try { await terminal?.close(); } finally { await rm(root, { recursive: true, force: true }); }
  };
  onTestFinished(cleanup);
  const git = (...args: string[]) => execFileSync('git', args, { cwd: root });
  try {
    const source = 'Feature: 経費申請\n  Scenario: 高額申請\n    Given ログイン済み\n    When 申請する\n    Then 支店長が承認する\n';
    const path = join(root, 'expense.feature');
    await writeFile(path, source);
    git('init', '-q'); git('config', 'user.name', 'Test'); git('config', 'user.email', 'test@example.invalid');
    git('add', '.'); git('commit', '-qm', 'test baseline');
    const active = new Pty(columns, root);
    terminal = active;
    const waitText = (text: string) => expect.poll(() => active.text(), { timeout: 8000 }).toContain(text);
    await waitText('WATCHING');
    active.send('f');
    await waitText('[UNREVIEWED]');
    active.send('f');
    await waitText('[ALL]');
    active.send('j');
    await expect.poll(() => active.selected()).toContain('経費申請');
    active.send('j');
    await expect.poll(() => active.selected()).toContain('高額申請');
    active.send('\r');
    await waitText('支店長が承認する');
    await writeFile(path, source.replace('支店長', '取締役'));
    await waitText('取締役が承認する');
    await active.save(`tui-${columns}`);
    await writeFile(path, 'Feature: Expense\n  Scenario: Submit\n    Given a table\n      | amount |\n      | 1 | 2 |\n');
    await waitText('STALE');
    await active.save(`stale-${columns}`);
    const details = `${source.replace('支店長', '部長')}      """\n${Array.from({ length: 40 }, (_, index) => `      補足 ${index + 1}`).join('\n')}\n      DETAIL-END\n      """\n`;
    await writeFile(path, details);
    await waitText('部長が承認する');
    await expect.poll(() => active.text()).not.toContain('STALE');
    active.send('d');
    await waitText('CURRENT');
    for (let page = 0; page < 10 && !active.text().includes('DETAIL-END'); page++) {
      const previous = active.text();
      active.send('\x1b[6~');
      await expect.poll(() => active.text()).not.toBe(previous);
    }
    await waitText('DETAIL-END');
    active.send('\x1b[5~');
    await expect.poll(() => active.text()).not.toContain('DETAIL-END');
    active.send('?');
    await waitText('HELP');
    active.send('\x1b');
    await waitText('SPECIFICATIONS');
    active.send(columns === 60 ? '\x03' : 'q');
    await expect(active.waitForExit()).resolves.toBe(0);
  } catch (error) {
    await terminal?.save(`failure-${columns}`);
    throw error;
  } finally {
    await cleanup();
  }
}, 30000);

test('実PTYでa/u/fと再起動復元・再変更・削除確認を操作する', async () => {
  const root = await mkdtemp(join(tmpdir(), 'gherpeek-tui-review-'));
  let terminal: Pty | undefined;
  onTestFinished(async () => { await terminal?.close(); await rm(root, { recursive: true, force: true }); });
  const git = (...args: string[]) => execFileSync('git', args, { cwd: root });
  const source = 'Feature: Review\n  Scenario: Submit\n    Then manager approves\n';
  const path = join(root, 'review.feature');
  await writeFile(path, source);
  git('init', '-q');
  git('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'add', '.');
  git('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'fixture');
  await writeFile(path, source.replace('manager', 'director'));
  terminal = new Pty(100, root);
  const waitText = (text: string) => expect.poll(() => terminal?.text(), { timeout: 8000 }).toContain(text);
  try {
    await waitText('1 unreviewed');
    terminal.send('f');
    await waitText('[UNREVIEWED]');
    terminal.send('j');
    await expect.poll(() => terminal?.selected()).toMatch(/^\s*> [^ ]+ +Review(?:\s|$)/);
    terminal.send('j');
    await expect.poll(() => terminal?.selected()).toMatch(/^\s*> [^ ]+ +Submit(?:\s|$)/);
    terminal.send('a');
    await waitText('0 unreviewed');
    await terminal.save('phase3-reviewed-filter');
    terminal.send('q');
    expect(await terminal.waitForExit()).toBe(0);
    await terminal.close();
    terminal = new Pty(100, root);
    await waitText('0 unreviewed');
    terminal.send('j');
    await expect.poll(() => terminal?.selected()).toMatch(/^\s*> [^ ]+ +Review(?:\s|$)/);
    terminal.send('j');
    await expect.poll(() => terminal?.selected()).toMatch(/^\s*> [^ ]+ +Submit(?:\s|$)/);
    await waitText('✓');
    terminal.send('u');
    await waitText('1 unreviewed');
    terminal.send('a');
    await waitText('0 unreviewed');
    await writeFile(path, source.replace('manager', 'president'));
    await waitText('changed-again');
    await waitText('- Then director approves');
    await terminal.save('phase3-changed-again');
    await writeFile(path, 'Feature: Review\n  Scenario: Submit\n    Given table\n      | a |\n      | a | b |\n');
    await waitText('STALE');
    terminal.send('a');
    await waitText('レビュー確定できません');
    await waitText('1 unreviewed');
    await rm(path);
    await waitText('DIFF deleted');
    terminal.send('a');
    await waitText('0 unreviewed');
    terminal.send('f');
    await waitText('[UNREVIEWED]');
    await expect.poll(() => terminal?.selected()).toBe('');
    await terminal.save('phase3-deletion-confirmed');
    terminal.send('q');
    expect(await terminal.waitForExit()).toBe(0);
  } catch (error) { await terminal?.save('phase3-failure'); throw error; }
}, 30000);
