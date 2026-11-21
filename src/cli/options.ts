import { parseArgs } from 'node:util';
import metadata from '../../package.json' with { type: 'json' };

export type Options =
  | Readonly<{ kind: 'help' | 'version'; text: string }>
  | Readonly<{ kind: 'tui'; directory: string; base: string | null; excluded: readonly string[] }>;

export function parseOptions(args: readonly string[]): Options {
  const { values, positionals } = parseArgs({
    args: [...args], allowPositionals: true,
    options: { help: { type: 'boolean' }, version: { type: 'boolean' }, base: { type: 'string' }, exclude: { type: 'string', multiple: true } },
  });
  if (values.help || args.length === 0) return { kind: 'help', text: help };
  if (values.version) return { kind: 'version', text: metadata.version };
  if (positionals[0] !== 'tui') throw new Error(`未知のコマンド ${positionals[0] ?? ''}。利用例: gherpeek tui ./features`);
  if (positionals.length > 2) throw new Error('監視ディレクトリは1つ指定してください。利用例: gherpeek tui ./features');
  if (values.base !== undefined && !values.base.trim()) throw new Error('--base に存在するリビジョンを指定してください。利用例: --base HEAD');
  return { kind: 'tui', directory: positionals[1] ?? '.', base: values.base ?? null, excluded: values.exclude ?? [] };
}
const help = `Usage: gherpeek tui [path] [options]

Options:
  --base <revision>  比較するGitリビジョン（既定: 起動時のHEAD）
  --exclude <dir>    除外するディレクトリ（複数指定可）
  --help            ヘルプを表示
  --version         バージョンを表示

Examples:
  gherpeek tui
  gherpeek tui ./features --base HEAD~1
  gherpeek tui . --exclude vendor --exclude generated

対話端末が必要です。仕様ファイルは読み取り専用で監視します。`;
