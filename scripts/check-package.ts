import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import metadata from '../package.json' with { type: 'json' };

// 配布物をインストールし、node_modules配下（型除去不可）から起動できることを確かめる。
const directory = await mkdtemp(join(tmpdir(), 'gherpeek-package-'));
try {
  const run = (file: string, args: string[], cwd = directory) => execFileSync(file, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
  const tarball = run('pnpm', ['pack', '--pack-destination', directory, '--json'], process.cwd());
  const { filename, files } = JSON.parse(tarball) as { filename: string; files: { path: string }[] };
  const unexpected = files.map(file => file.path).filter(path => !/^(dist\/|README|LICENSE|package\.json$)/u.test(path));
  if (unexpected.length) throw new Error(`配布物に不要なファイルがあります: ${unexpected.join(', ')}`);
  await writeFile(join(directory, 'package.json'), '{"name":"gherpeek-package-check","private":true}');
  run('npm', ['install', '--no-audit', '--no-fund', '--ignore-scripts', filename]);
  const bin = join(directory, 'node_modules', '.bin', 'gherpeek');
  const version = run(bin, ['--version']).trim();
  if (version !== metadata.version) throw new Error(`--version が ${version} です（期待: ${metadata.version}）`);
  if (!run(bin, ['--help']).includes('gherpeek open')) throw new Error('--help に open の使い方がありません');
  console.log(`package: ${filename.split('/').at(-1)} ${files.length} files, gherpeek ${version} を起動できました`);
} finally {
  await rm(directory, { recursive: true, force: true });
}
