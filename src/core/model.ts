export type Step = Readonly<{
  keyword: string;
  type: 'context' | 'action' | 'outcome' | 'conjunction' | 'unknown';
  text: string;
  arguments: readonly StepArgument[];
}>;

export type StepArgument =
  | Readonly<{ kind: 'table'; rows: readonly (readonly string[])[] }>
  | Readonly<{ kind: 'docString'; content: string; mediaType: string | null }>;

export type Metadata = Readonly<{
  name: string;
  description: string;
  tags: readonly string[];
}>;

export type Background = Readonly<{
  name: string;
  description: string;
  steps: readonly Step[];
}>;

export type Examples = Metadata & Readonly<{
  header: readonly string[] | null;
  rows: readonly (readonly string[])[];
}>;

export type Scenario = Metadata & Readonly<{
  kind: 'scenario';
  keyword: string;
  steps: readonly Step[];
  examples: readonly Examples[];
}>;

export type Rule = Metadata & Readonly<{
  kind: 'rule';
  background: Background | null;
  scenarios: readonly Scenario[];
}>;

export type Feature = Metadata & Readonly<{
  background: Background | null;
  children: readonly (Rule | Scenario)[];
}>;

export type ReviewDocument = Readonly<{
  filePath: string;
  source: string;
  feature: Feature | null;
}>;

export type ParseError = Readonly<{
  filePath: string;
  line: number;
  column: number;
  message: string;
}>;

export type ParseResult =
  | Readonly<{ ok: true; document: ReviewDocument }>
  | Readonly<{ ok: false; errors: readonly [ParseError, ...ParseError[]] }>;
