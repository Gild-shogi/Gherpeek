import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { promisify } from 'node:util';

export type TerminalChoice = 'auto' | 'tmux' | 'orca';
export type SplitPlan =
  | Readonly<{ ok: true; terminal: 'tmux' | 'orca'; file: string; args: readonly string[] }>
  | Readonly<{ ok: false; reason: string }>;

type Environment = Readonly<Record<string, string | undefined>>;

export function planSplit(choice: TerminalChoice, env: Environment, command: readonly string[], cwd: string): SplitPlan {
  const tmux = env.TMUX ? tmuxPlan(env.TMUX_PANE, command, cwd) : { ok: false as const, reason: 'tmux内で実行する必要があります。tmuxのペインから gherpeek open を実行してください。' };
  if (choice === 'tmux' || (choice === 'auto' && env.TMUX)) return tmux;
  const orca = orcaPlan(env, command);
  if (choice === 'orca' || env.ORCA_TERMINAL_HANDLE) return orca;
  return { ok: false, reason: 'tmuxとOrcaのどちらのターミナルも検出できませんでした。' };
}

export async function runSplit(plan: Extract<SplitPlan, { ok: true }>): Promise<void> {
  await promisify(execFile)(plan.file, [...plan.args], { encoding: 'utf8', timeout: 30_000 });
}

function tmuxPlan(pane: string | undefined, command: readonly string[], cwd: string): SplitPlan {
  if (!pane || !/^%\d+$/u.test(pane)) return { ok: false, reason: `tmuxのペインIDを特定できません（TMUX_PANE=${pane ?? '未設定'}）。` };
  return { ok: true, terminal: 'tmux', file: 'tmux', args: ['split-window', '-h', '-d', '-t', pane, '-c', cwd, '--', ...command] };
}

function orcaPlan(env: Environment, command: readonly string[]): SplitPlan {
  const handle = env.ORCA_TERMINAL_HANDLE;
  if (!handle) return { ok: false, reason: 'Orcaのターミナル内で実行する必要があります（ORCA_TERMINAL_HANDLEが未設定です）。' };
  if (!/^term_[A-Za-z0-9-]+$/u.test(handle)) return { ok: false, reason: `Orcaのターミナルハンドルの形式が不正です（${handle}）。` };
  const name = env.ORCA_CLI_COMMAND && /^[\w.-]+$/u.test(env.ORCA_CLI_COMMAND) ? env.ORCA_CLI_COMMAND : 'orca';
  // Why not PATH: OrcaのWSL環境ではCLIがPATHに無く、ORCA_WSL_CLI_DIRにだけ置かれる。
  const file = env.ORCA_WSL_CLI_DIR ? join(env.ORCA_WSL_CLI_DIR, name) : name;
  return { ok: true, terminal: 'orca', file, args: ['terminal', 'split', '--terminal', handle, '--direction', 'horizontal', '--command', `exec ${command.map(quote).join(' ')}`, '--json'] };
}

function quote(argument: string): string {
  return `'${argument.replaceAll("'", "'\\''")}'`;
}
