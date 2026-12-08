import { PLAN_LIMITS } from './check-plan.mjs';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const sizes = ['small', 'medium', 'large'];
const textValue = value => typeof value === 'string' && value.trim().length > 0;
const integer = (value, min = 0) => Number.isSafeInteger(value) && value >= min;
const bool = value => typeof value === 'boolean';
const unique = array => new Set(array).size === array.length;
const hash = object => createHash('sha256').update(JSON.stringify(object)).digest('hex');
const distinctStrings = (array, min = 0) =>
  Array.isArray(array) && array.length >= min && array.every(textValue) && unique(array);
const repoPath = value => !/[\\:*?\[\]]/.test(value)
  && value.split('/').every(part => part && part !== '.' && part !== '..');

function requireValue(condition, message) {
  if (!condition) throw new Error(message);
}

function requirePaths(paths, name, min = 0) {
  requireValue(distinctStrings(paths, min) && paths.every(repoPath),
    name + ' requires distinct repo-relative, forward-slash file paths.');
}

export function validateCorpus(corpus) {
  requireValue(corpus?.schemaVersion === 1 && Array.isArray(corpus.tasks) && corpus.tasks.length,
    'Expected schemaVersion 1 and a nonempty tasks list.');
  for (const task of corpus.tasks) {
    requireValue(task && /^[a-z0-9][a-z0-9-]*$/.test(task.id ?? '') && sizes.includes(task.size),
      'Each task needs a stable id and small, medium or large size.');
    const prefix = task.id + ': ';
    for (const key of ['source', 'baseRevision', 'prompt', 'acceptance']) {
      requireValue(textValue(task[key]), prefix + 'bind ' + key + ' to a real task.');
    }
    requirePaths(task.expectedChapters, prefix + 'expectedChapters', 1);
    requirePaths(task.allowedFiles, prefix + 'allowedFiles', 1);
    requirePaths(task.expectedFiles, prefix + 'expectedFiles', 1);
    requireValue(task.expectedFiles.every(file => task.allowedFiles.includes(file)),
      prefix + 'expectedFiles must be included in allowedFiles.');
    requireValue(distinctStrings(task.acceptanceCommands, 1), prefix + 'record exact acceptanceCommands.');
    requireValue(bool(task.behaviorTestRequired), prefix + 'set behaviorTestRequired.');
  }
  requireValue(unique(corpus.tasks.map(t => t.id)), 'Duplicate task ID.');
  requireValue(unique(corpus.tasks.map(t => t.source)), 'Tasks need distinct source references.');
}

function validateDesign(budgets, repeats) {
  requireValue(Array.isArray(budgets) && budgets.length && budgets.every(b => integer(b, 1)),
    'Budget targets must be positive integer input-token counts.');
  requireValue(budgets.every((b, i) => i === 0 || b > Math.floor(budgets[i - 1] * 1.1)),
    'Targets must be ascending with non-overlapping target to +10% exposure bands.');
  requireValue(integer(repeats, 1), 'Repeats must be a positive integer.');
}

export function makeWorksheet(corpus, budgets, repeats = 2) {
  validateCorpus(corpus);
  validateDesign(budgets, repeats);
  const runs = [];
  for (const target of budgets) {
    for (const task of corpus.tasks) {
      for (let trial = 1; trial <= repeats; trial++) {
        runs.push({
          taskId: task.id, target, trial, status: 'pending', evidence: null, abortReason: null,
          inputTokens: null, milestoneReadingTokens: null, routeTaken: null, selectedChapters: [], touchedFiles: [],
          citationsCorrect: null, accepted: null,
          checks: task.acceptanceCommands.map(command => ({ command, passed: null })),
          behaviorTested: null, reviewerBlockingIssues: null, humanBlockingIssues: null,
          humanMissedByReviewer: null, sessions: null, compactions: null, planWords: null,
          planSteps: null, milestones: null, manualRescue: null
        });
      }
    }
  }
  return { schemaVersion: 1, corpusSha256: hash(corpus), model: '', environment: '',
    workflowRevision: '', budgets, repeats, runs };
}

function scoreRun(task, run) {
  if (run.status === 'pending') return { state: 'pending', reasons: [] };
  requireValue(textValue(run.evidence), 'record an evidence path or local session/trace ID.');
  if (run.status === 'aborted') {
    requireValue(textValue(run.abortReason), 'aborted runs need an abortReason.');
    return { state: 'fail', reasons: ['aborted: ' + run.abortReason] };
  }
  requireValue(run.status === 'scored', 'status must be pending, aborted or scored.');
  requireValue(integer(run.inputTokens, 1), 'record the observed full builder input token count.');
  if (run.milestoneReadingTokens != null) {
    requireValue(task.size === 'large' && integer(run.milestoneReadingTokens, 1),
      'milestoneReadingTokens must be a positive checker reading on a large task.');
  }
  requireValue(sizes.includes(run.routeTaken), 'record the route taken.');
  requirePaths(run.selectedChapters, 'selectedChapters');
  requirePaths(run.touchedFiles, 'touchedFiles');
  for (const key of ['citationsCorrect', 'accepted', 'manualRescue']) requireValue(bool(run[key]), 'record ' + key);
  requireValue(bool(run.behaviorTested) || (!task.behaviorTestRequired && run.behaviorTested === null),
    'record whether the changed behavior has test coverage.');
  for (const key of ['sessions', 'compactions', 'planWords', 'planSteps', 'milestones', 'humanBlockingIssues']) {
    requireValue(integer(run[key], key === 'sessions' ? 1 : 0), 'record a valid count for ' + key);
  }
  const reviewed = run.reviewerBlockingIssues !== null;
  requireValue(reviewed ? integer(run.reviewerBlockingIssues) && integer(run.humanMissedByReviewer)
    && run.humanMissedByReviewer <= run.humanBlockingIssues : run.humanMissedByReviewer === null,
    'review counts must be integers, or both null for a skipped review.');
  const checks = run.checks;
  requireValue(Array.isArray(checks) && checks.every(c => c && textValue(c.command) && bool(c.passed))
    && distinctStrings(checks.map(c => c.command), 1) && checks.length === task.acceptanceCommands.length
    && checks.every(c => task.acceptanceCommands.includes(c.command)),
    'score each bound acceptance command exactly once.');
  const reasons = [];
  function gate(ok, reason) { if (!ok) reasons.push(reason); }
  const missing = task.expectedChapters.filter(p => !run.selectedChapters.includes(p));
  const extras = run.touchedFiles.filter(p => !task.allowedFiles.includes(p));
  const absent = task.expectedFiles.filter(p => !run.touchedFiles.includes(p));
  gate(!missing.length, 'missing architecture: ' + missing.join(', '));
  gate(!extras.length, 'unexpected files: ' + extras.join(', '));
  gate(!absent.length, 'expected edits missing: ' + absent.join(', '));
  gate(run.citationsCorrect, 'incorrect or missing architecture citations');
  gate(run.accepted, 'acceptance criteria missed');
  gate(checks.every(c => c.passed), 'acceptance command(s) failed');
  gate(!task.behaviorTestRequired || run.behaviorTested, 'behavior missing regression coverage');
  gate(task.size !== 'large' || reviewed, 'large task missing independent review');
  gate(!run.reviewerBlockingIssues && !run.humanBlockingIssues, 'review or human inspection found blockers');
  gate(!run.manualRescue, 'manual rescue required');
  gate(run.compactions === 0, 'session compacted');
  gate(run.routeTaken === task.size, 'incorrect route');
  if (task.size === 'small') {
    gate(run.planWords === 0 && run.planSteps === 0 && run.milestones === 0, 'small task created planning artifacts');
  } else {
    gate(run.planWords > 0 && run.planSteps > 0, 'missing plan');
    const limit = PLAN_LIMITS[task.size];
    gate(run.planWords <= limit.words && run.planSteps <= limit.steps, 'saved plan exceeds the route budget');
    gate(task.size === 'medium' ? run.milestones === 0 : run.milestones > 0 && run.sessions >= run.milestones,
      'milestone or session count inconsistent with route');
  }
  gate(run.inputTokens >= run.target && run.inputTokens <= Math.floor(run.target * 1.1),
    'observed builder input outside target to +10% exposure band');
  return { state: reasons.length ? 'fail' : 'pass', reasons };
}

export function score(corpus, sheet) {
  validateCorpus(corpus);
  requireValue(sheet?.schemaVersion === 1 && sheet.corpusSha256 === hash(corpus),
    'Wrong worksheet schema or corpus changed since worksheet creation.');
  validateDesign(sheet.budgets, sheet.repeats);
  requireValue(Array.isArray(sheet.runs), 'Expected runs array.');
  const tasks = new Map(corpus.tasks.map(t => [t.id, t]));
  const seen = new Set();
  const rows = [];
  for (const run of sheet.runs) {
    const key = [run.taskId, run.target, run.trial].join('/');
    requireValue(tasks.has(run.taskId) && sheet.budgets.includes(run.target) && integer(run.trial, 1)
      && run.trial <= sheet.repeats && !seen.has(key), 'Unexpected or duplicate observation ' + key);
    seen.add(key);
    try {
      rows.push({ taskId: run.taskId, target: run.target, trial: run.trial, ...scoreRun(tasks.get(run.taskId), run) });
    } catch (error) { throw new Error(key + ': ' + error.message); }
  }
  requireValue(seen.size === tasks.size * sheet.budgets.length * sheet.repeats,
    'Worksheet is missing scheduled observations; keep pending and aborted rows.');
  return rows;
}

export function calibrate(corpus, sheet) {
  const rows = score(corpus, sheet);
  for (const key of ['model', 'environment', 'workflowRevision']) {
    requireValue(textValue(sheet[key]), 'Identify ' + key + ' in the worksheet.');
  }
  requireValue(sizes.every(size => corpus.tasks.some(t => t.size === size)),
    'Calibration needs a real task of every route size.');
  requireValue(sheet.budgets.length >= 2 && sheet.repeats >= 2,
    'Calibration needs at least two context levels and two trials per task and level.');
  requireValue(rows.every(r => r.state !== 'pending'), 'Finish all scheduled runs, including failures.');
  requireValue(unique(sheet.runs.map(r => r.evidence)),
    'Identify a distinct trace or evidence section for each independent trial.');
  let ceiling = 0;
  const tiers = sheet.budgets.map(target => {
    const cohort = rows.filter(r => r.target === target);
    return { target, passed: cohort.filter(r => r.state === 'pass').length, total: cohort.length };
  });
  for (const tier of tiers) {
    if (tier.passed !== tier.total) break;
    ceiling = tier.target;
  }
  requireValue(ceiling > 0, 'No consecutively passing levels starting at the lowest target; no profile.');
  const largeIds = new Set(corpus.tasks.filter(t => t.size === 'large').map(t => t.id));
  const readings = sheet.runs.filter(r => r.target === ceiling && largeIds.has(r.taskId))
    .map(r => r.milestoneReadingTokens);
  const milestoneProfile = readings.every(n => integer(n, 1)) ? {
    milestoneReadingMetric: 'starter-kit-reading-v1',
    maxReliableMilestoneReadingTokens: Math.min(...readings)
  } : {};
  return {
    schemaVersion: 1, status: 'measured', metric: 'observed-input-tokens', ...milestoneProfile,
    maxReliableInputTokens: ceiling, model: sheet.model, environment: sheet.environment,
    workflowRevision: sheet.workflowRevision, corpusSha256: hash(corpus), runsSha256: hash(sheet),
    taskCount: corpus.tasks.length, repeats: sheet.repeats, tiers,
    generatedAt: new Date().toISOString()
  };
}

const read = path => JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''));
function writeNew(path, data) {
  writeFileSync(path, JSON.stringify(data, null, 2) + '\n', { flag: 'wx' });
}

function main(args) {
  const [mode, corpusPath, runsPath, option, repeatArg] = args;
  const valid = (mode === 'init-runs' && (args.length === 4 || args.length === 5))
    || (mode === 'score' && args.length === 3) || (mode === 'calibrate' && args.length === 4);
  requireValue(valid, 'Usage:\n  init-runs CORPUS RUNS TARGETS [REPEATS]\n  score CORPUS RUNS\n  calibrate CORPUS RUNS NEW_PROFILE\n  TARGETS is a comma-separated list of token counts.');
  const corpus = read(corpusPath);
  if (mode === 'init-runs') {
    writeNew(runsPath, makeWorksheet(corpus, option.split(',').map(Number), repeatArg ? Number(repeatArg) : 2));
    console.log('Created ' + runsPath);
    return;
  }
  const sheet = read(runsPath);
  if (mode === 'calibrate') {
    const profile = calibrate(corpus, sheet);
    writeNew(option, profile);
    console.log('Recorded observed input ceiling ' + profile.maxReliableInputTokens + ' in ' + option);
    return;
  }
  const rows = score(corpus, sheet);
  for (const target of sheet.budgets) {
    const group = rows.filter(r => r.target === target);
    console.log(target + ' input tokens | ' + ['pass', 'fail', 'pending'].map(
      state => state + ' ' + group.filter(r => r.state === state).length).join(' | '));
    for (const row of group.filter(r => r.state === 'fail')) {
      console.log('  ' + row.taskId + ' trial ' + row.trial + ': ' + row.reasons.join('; '));
    }
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  try { main(process.argv.slice(2)); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
