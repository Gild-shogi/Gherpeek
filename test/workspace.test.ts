import { mkdtemp, mkdir, writeFile, symlink, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { expect, test } from 'vitest';
import { Workspace } from '../src/infrastructure/files/workspace.ts';

test('[R-WATCH-04] 初回走査と再読み込みで対象外へのリンクを読まない', async () => {
  const root = await mkdtemp(join(tmpdir(), 'gherpeek-workspace-'));
  try {
    await mkdir(join(root, 'features/nested'), { recursive: true });
    await mkdir(join(root, 'features/vendor'), { recursive: true });
    await writeFile(join(root, 'outside.feature'), 'Feature: Outside\n');
    await writeFile(join(root, 'features/nested/keep.feature'), 'Feature: Keep\n');
    await writeFile(join(root, 'features/vendor/skip.feature'), 'Feature: Skip\n');
    await symlink('../outside.feature', join(root, 'features/link.feature'));
    await symlink('..', join(root, 'features/external'));
    const workspace = await Workspace.open(join(root, 'features'), ['vendor']);
    expect(await workspace.scan()).toEqual(['nested/keep.feature']);
    expect(await workspace.read('nested/keep.feature')).toBe('Feature: Keep\n');
    await expect(workspace.read('link.feature')).rejects.toThrow(/境界/);
    await expect(workspace.read('external/outside.feature')).rejects.toThrow(/境界/);
    await expect(workspace.read('../outside.feature')).rejects.toThrow(/境界/);
    await rm(join(root, 'features/nested/keep.feature'));
    await symlink('../../outside.feature', join(root, 'features/nested/keep.feature'));
    await expect(workspace.read('nested/keep.feature')).rejects.toThrow(/境界/);
    expect(await (await Workspace.open(root, ['.'])).scan()).toEqual([]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
