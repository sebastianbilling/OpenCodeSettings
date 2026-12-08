import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { calibrate, makeWorksheet, score, validateCorpus } from './evaluate-workflow.mjs';

const corpus = { schemaVersion: 1, tasks: ['small', 'medium', 'large'].map((size, index) => ({
  id: size, source: 'case-' + index, baseRevision: 'fixture-rev', size, prompt: 'Fixture task',
  acceptance: 'Fixture observed', expectedChapters: ['docs/architecture/01-fixture.md'],
  expectedFiles: ['component.ts'], allowedFiles: ['component.ts', 'component.test.ts'],
  acceptanceCommands: ['node --test component.test.ts'], behaviorTestRequired: true
})) };

function completeSheet() {
  const sheet = makeWorksheet(corpus, [5000, 10000]);
  Object.assign(sheet, { model: 'fixture-model', environment: 'fixture-server', workflowRevision: 'fixture-kit' });
  for (const r of sheet.runs) {
    const task = corpus.tasks.find(t => t.id === r.taskId);
    Object.assign(r, { status: 'scored', evidence: [r.taskId, r.target, r.trial].join('/'),
      inputTokens: r.target + 100, routeTaken: task.size, selectedChapters: task.expectedChapters,
      touchedFiles: task.expectedFiles, citationsCorrect: true, accepted: true, behaviorTested: true,
      reviewerBlockingIssues: task.size === 'large' ? 0 : null,
      humanMissedByReviewer: task.size === 'large' ? 0 : null,
      humanBlockingIssues: 0, sessions: task.size === 'large' ? 2 : 1, compactions: 0,
      planWords: task.size === 'small' ? 0 : 180, planSteps: task.size === 'small' ? 0 : 3,
      milestones: task.size === 'large' ? 2 : 0, manualRescue: false
    });
    r.checks[0].passed = true;
  }
  return sheet;
}

test('the shipped catalog has 12 unbound cases and all three routes', () => {
  const template = JSON.parse(readFileSync(new URL('../workflow-eval/tasks.template.json', import.meta.url)));
  assert.equal(template.tasks.length, 12);
  assert.equal(new Set(template.tasks.map(t => t.size)).size, 3);
  assert.throws(() => validateCorpus(template), /bind source/);
});

test('pilot can use a single task, target and repeat without earning a profile', () => {
  const pilot = { ...corpus, tasks: [corpus.tasks[0]] };
  const sheet = makeWorksheet(pilot, [2500], 1);
  assert.equal(score(pilot, sheet)[0].state, 'pending');
  assert.throws(() => calibrate(pilot, sheet));
});

test('missing task bindings, placeholders for allowed paths and overlapping bands rejected', () => {
  const modified = structuredClone(corpus);
  modified.tasks[0].allowedFiles = ['src/**'];
  assert.throws(() => validateCorpus(modified), /repo-relative/);
  assert.throws(() => makeWorksheet(corpus, [1000, 1050]), /overlapping/);
});

test('fully covered independent trials issue a profile only at a tested level', () => {
  const sheet = completeSheet();
  const profile = calibrate(corpus, sheet);
  assert.equal(profile.metric, 'observed-input-tokens');
  assert.equal(profile.status, 'measured');
  assert.equal(profile.maxReliableInputTokens, 10000);
  assert.equal(profile.model, sheet.model);
  assert.match(profile.runsSha256, /^[a-f0-9]{64}$/);
});

test('low actual exposure in the higher tier cannot certify that tier', () => {
  const sheet = completeSheet();
  sheet.runs.at(-1).inputTokens = 100;
  assert.equal(calibrate(corpus, sheet).maxReliableInputTokens, 5000);
});

test('a higher passing level cannot bypass failure at a lower level', () => {
  const sheet = completeSheet();
  sheet.runs[0].compactions = 1;
  assert.throws(() => calibrate(corpus, sheet), /No consecutively passing levels/);
});

test('aborted run counts as a failure and is never omitted', () => {
  const sheet = completeSheet();
  Object.assign(sheet.runs.at(-1), { status: 'aborted', abortReason: 'Local runtime terminated.' });
  assert.equal(calibrate(corpus, sheet).maxReliableInputTokens, 5000);
  sheet.runs.pop();
  assert.throws(() => score(corpus, sheet), /missing scheduled/);
});

test('repeated trial, repeated evidence and modified corpus invalidate comparison', () => {
  const sheet = completeSheet();
  sheet.runs[1] = sheet.runs[0];
  assert.throws(() => score(corpus, sheet), /duplicate/);
  const other = completeSheet();
  other.runs[1].evidence = other.runs[0].evidence;
  assert.throws(() => calibrate(corpus, other), /distinct trace/);
  const changed = structuredClone(corpus);
  changed.tasks[0].prompt = 'A different task';
  assert.throws(() => score(changed, other), /corpus changed/);
});

test('reports retrieval, scope, test, review, routing and planning failures', () => {
  const sheet = completeSheet();
  const r = sheet.runs[0];
  Object.assign(r, { selectedChapters: [], touchedFiles: ['unexpected/path'], accepted: false,
    behaviorTested: false, planWords: 200, humanBlockingIssues: 1, reviewerBlockingIssues: 0,
    humanMissedByReviewer: 1, routeTaken: 'large', citationsCorrect: false, manualRescue: true });
  r.checks[0].passed = false;
  const reasons = score(corpus, sheet)[0].reasons.join('\n');
  for (const fragment of ['architecture', 'unexpected files', 'expected edits missing', 'citations',
    'acceptance', 'coverage', 'blockers', 'rescue', 'incorrect route', 'planning artifacts']) {
    assert.ok(reasons.includes(fragment), fragment);
  }
});

test('missing assessment and unmatched acceptance command are actionable errors', () => {
  const sheet = completeSheet();
  sheet.runs[0].humanBlockingIssues = null;
  assert.throws(() => score(corpus, sheet), /humanBlockingIssues/);
  sheet.runs[0].humanBlockingIssues = 0;
  sheet.runs[0].checks[0].command = 'a different command';
  assert.throws(() => score(corpus, sheet), /each bound acceptance command/);
});

test('deleting a failed row or leaving a pending row cannot certify a profile', () => {
  const sheet = completeSheet();
  sheet.runs[0].status = 'pending';
  assert.throws(() => calibrate(corpus, sheet), /Finish all scheduled/);
});

test('static estimate uses the smallest large trial maximum in the accepted tier only', () => {
  const sheet = completeSheet();
  for (const run of sheet.runs.filter(r => r.taskId === 'large')) {
    run.milestoneReadingTokens = run.target === 5000 ? 2500 + run.trial : 4200 + run.trial;
  }
  assert.equal(calibrate(corpus, sheet).maxReliableMilestoneReadingTokens, 4201);
  assert.equal(calibrate(corpus, sheet).milestoneReadingMetric, 'starter-kit-reading-v1');
  sheet.runs.at(-1).accepted = false;
  assert.equal(calibrate(corpus, sheet).maxReliableMilestoneReadingTokens, 2501);
});

test('partial, absent or invalid static evidence cannot issue a milestone ceiling', () => {
  const sheet = completeSheet();
  assert.equal(calibrate(corpus, sheet).maxReliableMilestoneReadingTokens, undefined);
  sheet.runs.at(-1).milestoneReadingTokens = 3000;
  assert.equal(calibrate(corpus, sheet).milestoneReadingMetric, undefined);
  sheet.runs.at(-1).milestoneReadingTokens = -12;
  assert.throws(() => calibrate(corpus, sheet), /positive checker/);
});

test('a large run with skipped independent review cannot pass calibration', () => {
  const sheet = completeSheet();
  Object.assign(sheet.runs.at(-1), { reviewerBlockingIssues: null, humanMissedByReviewer: null });
  assert.equal(calibrate(corpus, sheet).maxReliableInputTokens, 5000);
  assert.ok(score(corpus, sheet).at(-1).reasons.includes('large task missing independent review'));
});

test('an oversized medium plan cannot pass the workflow evaluation', () => {
  const sheet = completeSheet();
  const row = sheet.runs.find(r => r.taskId === 'medium');
  row.planSteps = 8;
  assert.ok(score(corpus, sheet).find(r => r.taskId === 'medium').reasons.includes('saved plan exceeds the route budget'));
});
