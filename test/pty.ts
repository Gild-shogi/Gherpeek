import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Terminal } from '@xterm/headless';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

export class Pty {
  readonly terminal: Terminal;
  readonly child;
  readonly exited: Promise<number | null>;
  private readonly output: Buffer[] = [];
  private errors = '';
  private closing: Promise<void> | undefined;

  constructor(columns: number, directory: string) {
    this.terminal = new Terminal({ cols: columns, rows: 28, allowProposedApi: true });
    this.child = spawn('python3', [fileURLToPath(new URL('../scripts/pty-host.py', import.meta.url)), String(columns), '28', process.execPath, fileURLToPath(new URL('../bin/gherpeek.ts', import.meta.url)), 'tui', directory], { stdio: ['pipe', 'pipe', 'pipe'] });
    this.child.stdout.on('data', (data: Buffer) => { this.output.push(data); this.terminal.write(data); });
    this.child.stderr.on('data', (data: Buffer) => { this.errors += data.toString(); });
    this.child.stdin.on('error', error => { this.errors += error.message; });
    this.exited = new Promise((resolve, reject) => {
      this.child.once('error', reject);
      this.child.once('close', code => resolve(code));
    });
  }

  text(): string {
    return Array.from({ length: this.terminal.rows }, (_, row) => this.terminal.buffer.active.getLine(row)?.translateToString(true) ?? '').join('\n');
  }

  selected(): string {
    return this.text().split('\n').find(line => line.trimStart().startsWith('>')) ?? '';
  }

  send(keys: string): void {
    this.child.stdin.write(keys);
  }

  async waitForExit(timeout = 4000): Promise<number | null> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([this.exited, new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error(`PTY did not exit within ${timeout}ms\n${this.text()}\n${this.errors}`)), timeout);
      })]);
    } finally {
      clearTimeout(timer);
    }
  }

  async save(name: string): Promise<void> {
    const directory = resolve('.artifacts/phase2');
    await mkdir(directory, { recursive: true });
    await writeFile(`${directory}/${name}.txt`, this.text());
    await writeFile(`${directory}/${name}.ansi`, Buffer.concat(this.output));
    const escape = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
    const palette = ['#19212d', '#ef7885', '#7fd6a3', '#e7cb80', '#82aaff', '#c7a3ec', '#70d3df', '#dce5ee'];
    const color = (value: number, rgb: boolean) => rgb ? `#${value.toString(16).padStart(6, '0')}` : palette[value % 8] ?? '#dce5ee';
    const cells: string[] = [];
    for (let row = 0; row < this.terminal.rows; row++) {
      const line = this.terminal.buffer.active.getLine(row);
      for (let column = 0; column < this.terminal.cols; column++) {
        const cell = line?.getCell(column);
        if (!cell || cell.getWidth() === 0) continue;
        let fg = cell.isFgDefault() ? '#dce5ee' : color(cell.getFgColor(), !!cell.isFgRGB());
        let bg = cell.isBgDefault() ? '#101821' : color(cell.getBgColor(), !!cell.isBgRGB());
        if (cell.isInverse()) [fg, bg] = [bg, fg];
        const x = 16 + column * 10;
        const y = 16 + row * 22;
        cells.push(`<rect x="${x}" y="${y}" width="${cell.getWidth() * 10}" height="22" fill="${bg}"/><text x="${x}" y="${y + 17}" fill="${fg}" font-weight="${cell.isBold() ? 'bold' : 'normal'}">${escape(cell.getChars())}</text>`);
      }
    }
    await writeFile(`${directory}/${name}.svg`, `<svg xmlns="http://www.w3.org/2000/svg" width="${this.terminal.cols * 10 + 32}" height="${this.terminal.rows * 22 + 32}"><rect width="100%" height="100%" fill="#101821"/><g font-family="Noto Sans Mono CJK JP,monospace" font-size="16">${cells.join('')}</g></svg>`);
  }

  close(): Promise<void> {
    return this.closing ??= this.dispose();
  }

  private async dispose(): Promise<void> {
    try {
      if (this.child.exitCode === null && this.child.signalCode === null) {
        this.child.stdin.end();
        const timer = setTimeout(() => this.child.kill('SIGTERM'), 1500);
        try { await this.waitForExit(); } finally { clearTimeout(timer); }
      }
      if (this.errors) throw new Error(this.errors);
    } finally {
      this.terminal.dispose();
    }
  }
}
