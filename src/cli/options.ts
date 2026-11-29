import { parseArgs } from 'node:util';
import metadata from '../../package.json' with { type: 'json' };
import type { TerminalChoice } from '../infrastructure/terminal/split.ts';

type Watch = Readonly<{ directory: string; base: string | null; excluded: readonly string[] }>;
export type Options =
  | Readonly<{ kind: 'help' | 'version'; text: string }>
  | (Watch & Readonly<{ kind: 'tui' }>)
  | (Watch & Readonly<{ kind: 'open'; terminal: TerminalChoice }>);

export function parseOptions(args: readonly string[]): Options {
  const { values, positionals } = parseArgs({
    args: [...args], allowPositionals: true,
    options: { help: { type: 'boolean' }, version: { type: 'boolean' }, base: { type: 'string' }, exclude: { type: 'string', multiple: true }, terminal: { type: 'string' } },
  });
  if (values.help || args.length === 0) return { kind: 'help', text: help };
  if (values.version) return { kind: 'version', text: metadata.version };
  const kind = positionals[0];
  if (kind !== 'tui' && kind !== 'open') throw new Error(`未知のコマンド ${kind ?? ''}。利用例: gherpeek open ./features`);
  if (positionals.length > 2) throw new Error(`監視ディレクトリは1つ指定してください。利用例: gherpeek ${kind} ./features`);
  if (values.base !== undefined && !values.base.trim()) throw new Error('--base に存在するリビジョンを指定してください。利用例: --base HEAD');
  const watch = { directory: positionals[1] ?? '.', base: values.base ?? null, excluded: values.exclude ?? [] };
  if (kind === 'tui') {
    if (values.terminal !== undefined) throw new Error('--terminal は open でだけ指定できます。利用例: gherpeek open --terminal tmux');
    return { kind, ...watch };
  }
  const terminal = values.terminal ?? 'auto';
  if (terminal !== 'auto' && terminal !== 'tmux' && terminal !== 'orca') throw new Error(`--terminal には auto・tmux・orca のいずれかを指定してください（${terminal}）。`);
  return { kind, terminal, ...watch };
}
const help = `Usage:
  gherpeek open [path] [options]  隣のペイン（tmux・Orca）にレビューTUIを開く
  gherpeek tui [path] [options]   現在のターミナルでレビューTUIを開く

Options:
  --base <revision>     比較するGitリビジョン（既定: 起動時のHEAD）
  --exclude <dir>       除外するディレクトリ（複数指定可）
  --terminal <name>     open の分割先: auto・tmux・orca（既定: auto）
  --help               ヘルプを表示
  --version            バージョンを表示

Examples:
  gherpeek open ./features
  gherpeek open ./features --terminal orca
  gherpeek tui ./features --base HEAD~1
  gherpeek tui . --exclude vendor --exclude generated

open の自動検出は tmux、Orca の順です。分割できなければ現在のターミナルで起動します。
tui は対話端末が必要です。仕様ファイルは読み取り専用で監視します。`;
