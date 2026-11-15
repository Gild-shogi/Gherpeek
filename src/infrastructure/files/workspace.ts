import { constants } from 'node:fs';
import { lstat, open, readdir, realpath } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { watch } from 'chokidar';
import { excludedPath } from './scope.ts';

export class Workspace {
  readonly root: string;
  readonly excluded: readonly string[];

  private constructor(root: string, excluded: readonly string[]) {
    this.root = root;
    this.excluded = excluded;
  }

  static async open(directory: string, excluded: readonly string[]): Promise<Workspace> {
    const root = await realpath(resolve(directory));
    if (!(await lstat(root)).isDirectory()) throw new Error('監視対象にはディレクトリを指定してください。');
    const names = excluded.map(value => relative(root, resolve(root, value)).split(sep).join('/'));
    if (names.some(name => name === '..' || name.startsWith('../') || isAbsolute(name))) throw new Error('--exclude は監視対象内のディレクトリを指定してください。');
    return new Workspace(root, names);
  }

  async scan(): Promise<readonly string[]> {
    const paths: string[] = [];
    const visit = async (directory: string) => {
      for (const entry of await readdir(join(this.root, directory), { withFileTypes: true })) {
        const path = directory ? `${directory}/${entry.name}` : entry.name;
        if (excludedPath(path, this.excluded) || entry.isSymbolicLink()) continue;
        if (entry.isDirectory()) await visit(path);
        else if (entry.isFile() && path.endsWith('.feature')) paths.push(path);
      }
    };
    await visit('');
    return paths.sort();
  }

  async read(path: string): Promise<string> {
    const absolute = resolve(this.root, path);
    const name = relative(this.root, absolute).split(sep).join('/');
    const boundary = () => new Error(`${path}: 監視の境界外またはシンボリックリンクです。`);
    if (isAbsolute(path) || name === '..' || name.startsWith('../') || !name.endsWith('.feature') || excludedPath(name, this.excluded)) throw boundary();
    let current = this.root;
    for (const part of name.split('/')) {
      current = join(current, part);
      if ((await lstat(current)).isSymbolicLink()) throw boundary();
    }
    if (await realpath(absolute) !== absolute) throw boundary();
    const before = await lstat(absolute);
    if (!before.isFile()) throw boundary();
    const file = await open(absolute, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      const opened = await file.stat();
      const after = await lstat(absolute);
      if (!opened.isFile() || before.dev !== opened.dev || before.ino !== opened.ino || after.dev !== opened.dev || after.ino !== opened.ino || await realpath(absolute) !== absolute) throw boundary();
      return await file.readFile('utf8');
    } finally {
      await file.close();
    }
  }

  watch(onChange: (path: string) => void, onError: (error: Error) => void) {
    const watcher = watch(this.root, {
      followSymlinks: false,
      ignoreInitial: false,
      atomic: true,
      ignored: (path, stats) => {
        const name = relative(this.root, path).split(sep).join('/');
        return excludedPath(name, this.excluded) || (stats?.isFile() === true && !name.endsWith('.feature'));
      },
    });
    const ready = new Promise<void>((resolve, reject) => {
      watcher.once('ready', resolve);
      watcher.once('error', reject);
    });
    watcher.on('all', (event, path) => {
      if (event !== 'add' && event !== 'change' && event !== 'unlink') return;
      const name = relative(this.root, path).split(sep).join('/');
      if (name.endsWith('.feature') && !excludedPath(name, this.excluded)) onChange(name);
    });
    watcher.on('error', error => onError(error instanceof Error ? error : new Error(String(error))));
    return { ready, close: () => watcher.close() };
  }
}
