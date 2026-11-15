import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseGherkin } from '../src/infrastructure/gherkin/parse.ts';

async function files(directory: string, pattern: RegExp): Promise<string[]> {
  const entries = await readdir(directory, { recursive: true, withFileTypes: true });
  return entries.filter(entry => entry.isFile() && pattern.test(entry.name)).map(entry => join(entry.parentPath, entry.name)).sort();
}

const featureFiles = await files('features', /\.feature$/);
const testFiles = await files('test', /\.(test|spec|e2e)\.ts$/);
const rules = new Map<string, string>();
const references = new Set<string>();
let invalid = false;

function fail(message: string): void {
  console.error(message);
  invalid = true;
}

if (!featureFiles.length) fail('features/ に .feature ファイルがありません。');
for (const path of featureFiles) {
  const parsed = parseGherkin(path, await readFile(path, 'utf8'));
  if (!parsed.ok) {
    for (const error of parsed.errors) fail(`${path}:${error.line}:${error.column} ${error.message}`);
    continue;
  }
  for (const child of parsed.document.feature?.children ?? []) {
    if (child.kind !== 'rule') continue;
    const id = child.name.match(/^(R-[A-Z]+-\d+)\s/)?.[1];
    if (!id) {
      fail(`${path}: Rule に R-<領域>-<連番> 形式のIDがありません: ${child.name}`);
      continue;
    }
    const previous = rules.get(id);
    if (previous) fail(`${path}: Rule ID ${id} が ${previous} と重複しています。`);
    rules.set(id, path);
  }
}
for (const path of testFiles) {
  const source = await readFile(path, 'utf8');
  for (const match of source.matchAll(/\[(R-[A-Z]+-\d+)\]/g)) {
    const id = match[1];
    if (id) references.add(id);
  }
}
for (const id of references) {
  if (!rules.has(id)) fail(`テストが存在しない Rule ID ${id} を参照しています。`);
}
const unreferenced = [...rules.keys()].filter(id => !references.has(id));
console.log(`Gherkin: ${featureFiles.length} files, ${rules.size} Rules, ${rules.size - unreferenced.length} referenced, ${unreferenced.length} unreferenced`);
for (const id of unreferenced) console.log(`未参照: ${id} (${rules.get(id)})`);
process.exitCode = invalid ? 1 : 0;
