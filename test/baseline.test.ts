import { execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, writeFile, rm, symlink, cp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { loadBaseline } from '../src/infrastructure/git/baseline.ts';

test('[R-BASE-01] HEADと明示した基準を起動時のコミットに固定する', async () => {
  const temporary = await mkdtemp(join(tmpdir(), 'gherpeek-git-'));
  const root = join(temporary, 'repository with trailing space ');
  await mkdir(root);
  const git = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
  try {
    git('init', '-q');
    git('config', 'user.name', 'Test');
    git('config', 'user.email', 'test@example.invalid');
    const directory = 'features with space\\literal';
    await mkdir(join(root, directory));
    const original = 'Feature: Expense\n  Scenario: Submit\n    Then branch manager approves\n';
    await writeFile(join(root, directory, 'expense.feature'), original);
    git('add', `${directory}/expense.feature`);
    git('commit', '-qm', 'test baseline');
    const oid = git('rev-parse', 'HEAD');
    const baseline = await loadBaseline(join(root, directory), null);
    await writeFile(join(root, directory, 'expense.feature'), original.replace('branch manager', 'director'));
    git('commit', '-qam', 'test next');
    expect(baseline.label).toBe(oid);
    expect(baseline.sources.get('expense.feature')).toBe(original);
    expect((await loadBaseline(join(root, directory), 'HEAD~1')).sources.get('expense.feature')).toBe(original);
    await expect(loadBaseline(root, 'missing')).rejects.toThrow(/missing/);
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
});

test('[R-BASE-01] 不足したGitオブジェクトを外部から自動取得しない', async () => {
  const root = await mkdtemp(join(tmpdir(), 'gherpeek-partial-'));
  const git = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
  try {
    git('init', '-q');
    git('config', 'user.name', 'Test');
    git('config', 'user.email', 'test@example.invalid');
    await writeFile(join(root, 'expense.feature'), 'Feature: Expense\n');
    git('add', '.'); git('commit', '-qm', 'test missing blob');
    const blob = git('rev-parse', 'HEAD:expense.feature');
    await cp(join(root, '.git'), join(root, 'remote.git'), { recursive: true });
    git('config', 'remote.origin.url', `file://${join(root, 'remote.git')}`);
    git('config', 'remote.origin.promisor', 'true');
    expect((await loadBaseline(root, null)).sources.get('expense.feature')).toBe('Feature: Expense\n');
    await rm(join(root, '.git/objects', blob.slice(0, 2), blob.slice(2)));
    await expect(loadBaseline(root, null)).rejects.toThrow();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('[R-BASE-01] 非Gitと初回コミット前は空の基準にし明示baseは拒否する', async () => {
  const root = await mkdtemp(join(tmpdir(), 'gherpeek-empty-'));
  try {
    expect((await loadBaseline(root, null)).label).toBe('empty');
    await expect(loadBaseline(root, 'HEAD')).rejects.toThrow(/HEAD/);
    execFileSync('git', ['init', '-q'], { cwd: root });
    expect((await loadBaseline(root, null)).sources.size).toBe(0);
    await expect(loadBaseline(root, 'HEAD')).rejects.toThrow(/HEAD/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('[R-BASE-01] Gitの基準にも監視ディレクトリの境界と除外を適用する', async () => {
  const root = await mkdtemp(join(tmpdir(), 'gherpeek-scope-'));
  const git = (...args: string[]) => execFileSync('git', args, { cwd: root });
  try {
    git('init', '-q');
    git('config', 'user.name', 'Test');
    git('config', 'user.email', 'test@example.invalid');
    await mkdir(join(root, 'features/vendor'), { recursive: true });
    await writeFile(join(root, 'features/keep.feature'), 'Feature: Keep\n');
    await writeFile(join(root, 'features/vendor/skip.feature'), 'Feature: Skip\n');
    await writeFile(join(root, 'outside.feature'), 'Feature: Outside\n');
    await symlink('../outside.feature', join(root, 'features/link.feature'));
    git('add', '.');
    git('commit', '-qm', 'test scope');
    const baseline = await loadBaseline(join(root, 'features'), null, ['vendor']);
    expect([...baseline.sources.keys()]).toEqual(['keep.feature']);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
