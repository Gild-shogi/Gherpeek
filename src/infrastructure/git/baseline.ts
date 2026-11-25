import { realpath } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { relative, resolve, sep } from 'node:path';
import { promisify } from 'node:util';
import { excludedPath } from '../files/scope.ts';

const execute = promisify(execFile);

export type Baseline = Readonly<{
  label: string;
  sources: ReadonlyMap<string, string>;
}>;

export async function loadBaseline(root: string, reference: string | null, excluded: readonly string[] = []): Promise<Baseline> {
  root = await realpath(root);
  const git = gitAt(root);
  let repository: string;
  try {
    repository = (await git(['rev-parse', '--show-toplevel'])).stdout.replace(/\n$/u, '');
  } catch (error) {
    if (error instanceof Error && 'stderr' in error && typeof error.stderr === 'string' && error.stderr.includes('not a git repository')) {
      if (reference) throw new Error(`比較リビジョン ${reference} を解決できません。Git管理のディレクトリを指定してください。`);
      return { label: 'empty', sources: new Map() };
    }
    throw error;
  }
  let oid: string;
  try {
    oid = (await git(['rev-parse', '--verify', '--quiet', '--end-of-options', `${reference ?? 'HEAD'}^{commit}`])).stdout.trim();
  } catch (error) {
    if (reference === null && error instanceof Error && 'code' in error && error.code === 1) return { label: 'empty', sources: new Map() };
    throw new Error(`比較リビジョン ${reference ?? 'HEAD'} を解決できません。存在するコミットを --base で指定してください。`, { cause: error });
  }
  const prefix = relative(repository, root).split(sep).join('/');
  const tree = (await git(['ls-tree', '-rz', '--full-tree', oid, '--', prefix || '.'])).stdout;
  const sources = new Map<string, string>();
  await Promise.all(tree.split('\0').filter(Boolean).map(async entry => {
    const match = entry.match(/^100(?:644|755) blob ([a-f0-9]+)\t([\s\S]+)$/);
    const blob = match?.[1];
    const path = match?.[2];
    if (!blob || !path || !path.endsWith('.feature')) return;
    const name = prefix ? path.slice(prefix.length + 1) : path;
    if (excludedPath(name, excluded)) return;
    sources.set(name, (await git(['cat-file', 'blob', blob])).stdout);
  }));
  return { label: oid, sources };
}

function gitAt(root: string) {
  return (args: readonly string[]) => execute('git', ['--no-pager', '--literal-pathspecs', ...args], {
    cwd: root, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024,
    env: { ...process.env, LC_ALL: 'C', GIT_OPTIONAL_LOCKS: '0', GIT_NO_LAZY_FETCH: '1', GIT_ALLOW_PROTOCOL: '', GIT_TERMINAL_PROMPT: '0' },
  });
}

export async function reviewLocation(root: string): Promise<Readonly<{ path: string; branch: string }> | null> {
  root = await realpath(root);
  const git = gitAt(root);
  try {
    await git(['rev-parse', '--show-toplevel']);
  } catch (error) {
    if (error instanceof Error && 'stderr' in error && typeof error.stderr === 'string' && error.stderr.includes('not a git repository')) return null;
    throw error;
  }
  let symbolic: string | null = null;
  try { symbolic = (await git(['symbolic-ref', '--quiet', 'HEAD'])).stdout.trim(); }
  catch (error) { if (!(error instanceof Error && 'code' in error && error.code === 1)) throw error; }
  let oid: string | null = null;
  try { oid = (await git(['rev-parse', '--verify', '--quiet', 'HEAD'])).stdout.trim(); }
  catch (error) { if (!(error instanceof Error && 'code' in error && error.code === 1)) throw error; }
  const branch = symbolic ? oid ? symbolic : `unborn:${symbolic}` : `detached:${oid}`;
  return { path: resolve(root, (await git(['rev-parse', '--git-path', 'gherpeek/review-state.json'])).stdout.replace(/\r?\n$/u, '')), branch };
}
