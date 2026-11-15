export { parseGherkin } from './infrastructure/gherkin/parse.ts';
export { diffDocuments } from './core/diff.ts';
export { matchScenarios } from './core/identity.ts';
export { diffSteps } from './core/steps.ts';
export type * from './core/model.ts';
export type { DocumentDiff, FeatureDiff, RuleDiff, ScenarioDiff, ScenarioField, ParentField, Impact } from './core/diff.ts';
export type { Pair, ScenarioContext } from './core/identity.ts';
export type { StepChange } from './core/steps.ts';
