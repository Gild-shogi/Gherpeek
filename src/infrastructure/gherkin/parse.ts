import { AstBuilder, Errors, GherkinClassicTokenMatcher, Parser } from '@cucumber/gherkin';
import { IdGenerator, StepKeywordType } from '@cucumber/messages';
import type * as Ast from '@cucumber/messages';
import type { Background, Feature, Metadata, ParseResult, Rule, Scenario, Step, StepArgument } from '../../core/model.ts';

export function parseGherkin(filePath: string, source: string): ParseResult {
  const parser = new Parser(new AstBuilder(IdGenerator.incrementing()), new GherkinClassicTokenMatcher());
  let ast: Ast.GherkinDocument;
  try {
    ast = parser.parse(source);
  } catch (error) {
    if (!(error instanceof Errors.GherkinException)) throw error;
    const causes = error instanceof Errors.CompositeParserException ? error.errors : [error];
    const errors = causes.map(cause => {
      if (!(cause instanceof Errors.GherkinException)) throw cause;
      return { filePath, line: cause.location?.line ?? 1, column: cause.location?.column ?? 1, message: cause.message };
    });
    const [first, ...rest] = errors;
    if (!first) throw error;
    return { ok: false, errors: [first, ...rest] };
  }
  return {
    ok: true,
    document: {
      filePath,
      source,
      feature: ast.feature ? feature(ast.feature) : null,
    },
  };
}

function metadata(value: { name: string; description: string; tags: readonly Ast.Tag[] }): Metadata {
  return { name: value.name, description: description(value.description), tags: value.tags.map(tag => tag.name) };
}

function description(value: string): string {
  const lines = value.split('\n');
  const indents = lines.filter(line => line.trim()).map(line => line.length - line.trimStart().length);
  const indent = Math.min(...indents);
  return lines.map(line => line.slice(indent).trimEnd()).join('\n').trim();
}

function feature(value: Ast.Feature): Feature {
  return {
    ...metadata(value),
    background: background(value.children.find(child => child.background)?.background),
    children: value.children.flatMap((child): (Rule | Scenario)[] => {
      if (child.rule) return [rule(child.rule)];
      return child.scenario ? [scenario(child.scenario)] : [];
    }),
  };
}

function rule(value: Ast.Rule): Rule {
  return {
    ...metadata(value),
    kind: 'rule',
    background: background(value.children.find(child => child.background)?.background),
    scenarios: value.children.flatMap(child => child.scenario ? [scenario(child.scenario)] : []),
  };
}

function background(value: Ast.Background | undefined): Background | null {
  return value ? { name: value.name, description: description(value.description), steps: value.steps.map(step) } : null;
}

function scenario(value: Ast.Scenario): Scenario {
  return {
    ...metadata(value),
    kind: 'scenario',
    keyword: value.keyword,
    steps: value.steps.map(step),
    examples: value.examples.map(example => ({
      ...metadata(example),
      header: example.tableHeader ? example.tableHeader.cells.map(cell => cell.value) : null,
      rows: example.tableBody.map(row => row.cells.map(cell => cell.value)),
    })),
  };
}

function step(value: Ast.Step): Step {
  const types: Record<StepKeywordType, Step['type']> = {
    [StepKeywordType.CONTEXT]: 'context',
    [StepKeywordType.ACTION]: 'action',
    [StepKeywordType.OUTCOME]: 'outcome',
    [StepKeywordType.CONJUNCTION]: 'conjunction',
    [StepKeywordType.UNKNOWN]: 'unknown',
  };
  const args: StepArgument[] = [];
  if (value.dataTable) args.push({ kind: 'table', rows: value.dataTable.rows.map(row => row.cells.map(cell => cell.value)) });
  if (value.docString) args.push({ kind: 'docString', content: value.docString.content, mediaType: value.docString.mediaType ?? null });
  return {
    keyword: value.keyword.trim(),
    type: types[value.keywordType ?? StepKeywordType.UNKNOWN],
    text: value.text,
    arguments: args,
  };
}
