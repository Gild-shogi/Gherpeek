import type { Background, Metadata, Scenario, Step } from './model.ts';

export function stepValue(step: Step) {
  return { type: step.type, text: step.text, arguments: step.arguments };
}

export function metadataValue(value: Metadata) {
  return { name: value.name, description: value.description, tags: [...value.tags].sort() };
}

export function backgroundValue(value: Background | null) {
  return value ? { name: value.name, description: value.description, steps: value.steps.map(stepValue) } : null;
}

export function scenarioValue(value: Scenario) {
  return {
    ...metadataValue(value),
    keyword: value.keyword,
    steps: value.steps.map(stepValue),
    examples: value.examples.map(example => ({ ...metadataValue(example), header: example.header, rows: example.rows })),
  };
}
