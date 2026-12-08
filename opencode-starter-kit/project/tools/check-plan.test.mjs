import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { parsePlan, PLAN_LIMITS } from './check-plan.mjs';

const step = [
  '### 1. Preserve the selected tab when the list refreshes',
  'Architecture: `docs/architecture/07-workspace.md#selection`',
  'Files: renderer tab list and its existing component test',
  'Acceptance: After one refresh the selected tab still has focus.',
  'Verify: `npm run test:tabs`',
].join('\n');
function plan(steps = [step], size = 'medium', questions = 'None') {
  return [`# Refresh keeps the selected tab\n\nSize: ${size}`, '## Steps', ...steps, '## Open questions', questions].join('\n\n');
}

test('reads a compact plan and exposes stable step IDs and verbatim step blocks', () => {
  const substep = step.replace('1.', '1.1').replace('Files:', '\nFiles:');
  const source = plan([step, substep]);
  const result = parsePlan('\uFEFF' + source.replaceAll('\n', '\r\n'), { ready: true, size: 'medium' });
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.steps.map(item => item.id), ['1', '1.1']);
  assert.equal(result.steps[1].raw, substep);
  assert.equal(result.steps[1].verify, '`npm run test:tabs`');
  assert.equal(result.wordCount, source.split(/\s+/).length);
});

test('the packaged example validates with the original optional plan sections', () => {
  const example = readFileSync(new URL('../docs/frontend-workflow/example-plan.md', import.meta.url), 'utf8');
  assert.deepEqual(parsePlan(example, { size: 'medium', ready: true }).errors, []);
});

test('drafts keep blockers separate from executable instructions', () => {
  const source = plan([step], 'large', '- Which tab takes focus after the last tab closes?');
  assert.deepEqual(parsePlan(source).errors, []);
  assert.match(parsePlan(source, { ready: true }).errors.join(' '), /Resolve 1 open question/);
  assert.match(parsePlan(source, { size: 'medium' }).errors.join(' '), /requires a medium plan/);
  assert.deepEqual(parsePlan(plan([step], 'large'), { size: 'large', ready: true }).errors, []);
});

test('explicit architecture gaps need a reason, and concrete HTML is allowed', () => {
  const gap = step.replace('`docs/architecture/07-workspace.md#selection`', 'not covered — index and current decisions have no keyboard policy')
    .replace('still has focus', 'still uses <button> and has focus');
  assert.deepEqual(parsePlan(plan([gap])).errors, []);
  assert.match(parsePlan(plan([gap.replace(/not covered — .+/, 'not covered')])).errors.join(' '), /cite a backticked/);
});

test('valid sources include decisions but reject absolute paths, traversal, and prose', () => {
  for (const citation of ['docs/decisions/004-focus.md', 'docs/architecture/nested/Fokus i flikar.md#byte']) {
    assert.deepEqual(parsePlan(plan([step.replace('docs/architecture/07-workspace.md#selection', citation)])).errors, []);
  }
  for (const bad of ['Docs about focus', '/docs/architecture/07.md', 'docs/architecture/../README.md', 'docs/architecture/C:\\temp.md']) {
    const source = plan([step.replace('docs/architecture/07-workspace.md#selection', bad)]);
    assert.match(parsePlan(source).errors.join(' '), /cite a backticked/);
  }
});

test('rejects absent/duplicate classification, duplicate step IDs, and small saved plans', () => {
  for (const [source, diagnostic] of [
    [plan().replace('Size: medium', ''), /exactly one/],
    [plan().replace('Size: medium', 'Size: medium\nSize: large'), /exactly one/],
    [plan([step, step]), /Duplicate step ID 1/],
    [plan([], 'medium'), /at least one/],
    [plan([step], 'small'), /DIRECT IMPLEMENTATION/],
    [plan().replace('## Open questions\n\nNone', ''), /Missing section/],
  ]) assert.match(parsePlan(source).errors.join(' '), diagnostic);
});

test('requires each field exactly once, including a concrete command and acceptance condition', () => {
  for (const field of ['Architecture', 'Files', 'Acceptance', 'Verify']) {
    const source = plan([step.replace(new RegExp(field + ':.+'), '')]);
    assert.match(parsePlan(source).errors.join(' '), new RegExp('concrete ' + field.toLowerCase()));
  }
  for (const [change, diagnostic] of [
    [step.replace('Files:', 'Files: renderer tabs\nFiles:'), /duplicate files/],
    [step.replace(/Acceptance:.+/, 'Acceptance: TBD'), /concrete acceptance/],
    [step.replace(/`npm run test:tabs`/, 'run tests'), /exact repo command/],
    [step + '\nOpen question: Ask someone about focus', /unexpected line/],
    [step.replace('### 1.', '### First'), /numbered heading/],
  ]) assert.match(parsePlan(plan([change])).errors.join(' '), diagnostic);
});

test('requires either None or a list in the question section', () => {
  for (const value of ['', 'None\n- Which view?', 'Which view?']) {
    assert.match(parsePlan(plan([step], 'medium', value)).errors.join(' '), /one "- question" per line/);
  }
});

test('enforces both budgets separately on the entire plan and allows more steps only on the large route', () => {
  for (const [size, limit] of Object.entries(PLAN_LIMITS)) {
    const steps = Array.from({ length: limit.steps }, (_, n) => step.replace('### 1.', `### ${n + 1}.`));
    assert.deepEqual(parsePlan(plan(steps, size)).errors, []);
    const excess = steps.concat(step.replace('### 1.', `### ${steps.length + 1}.`));
    assert.match(parsePlan(plan(excess, size)).errors.join(' '), /steps\. Limit/);
    const longGoal = plan([step], size).replace('## Steps', '## Goal\n' + 'goal '.repeat(limit.words) + '\n## Steps');
    assert.match(parsePlan(longGoal).errors.join(' '), /words\. Limit/);
  }
  const eightSteps = Array.from({ length: 8 }, (_, n) => step.replace('### 1.', `### ${n + 1}.`));
  assert.deepEqual(parsePlan(plan(eightSteps, 'large')).errors, []);
});

test('CLI accepts paths with spaces and returns a failing exit code for invalid plans, missing files and arguments', t => {
  const script = fileURLToPath(new URL('./check-plan.mjs', import.meta.url));
  const temp = mkdtempSync(join(tmpdir(), 'check-plan-'));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const file = join(temp, 'medium plan.md');
  writeFileSync(file, plan());
  const run = (...args) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });
  assert.equal(run(file, '--ready', '--size', 'medium').status, 0);
  assert.equal(run(file, '--size', 'large').status, 1);
  assert.equal(run(join(temp, 'missing.md')).status, 2);
  assert.equal(run(file, '--size').status, 2);
  assert.equal(run(file, '--unexpected').status, 2);
  writeFileSync(file, plan().replace('## Steps', '### Steps'));
  assert.equal(run(file).status, 1);
});

test('production check resolves cited chapter paths from the app root, including secondary citations', t => {
  const root = mkdtempSync(join(tmpdir(), 'plan-sources-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const chapterDirectory = join(root, 'docs', 'architecture');
  mkdirSync(chapterDirectory, { recursive: true });
  writeFileSync(join(chapterDirectory, '07-workspace.md'), '# Workspace');
  const file = join(root, 'plan.md');
  const script = fileURLToPath(new URL('./check-plan.mjs', import.meta.url));
  const check = () => spawnSync(process.execPath, [script, file, '--ready', '--check-sources'], { cwd: root, encoding: 'utf8' });
  writeFileSync(file, plan());
  assert.equal(check().status, 0);
  writeFileSync(file, plan([step.replace('#selection`', '#selection` and `docs/decisions/9999-missing.md`')]));
  const failed = check();
  assert.equal(failed.status, 1);
  assert.match(failed.stderr, /missing cited architecture file docs\/decisions\/9999-missing.md/);
});

test('a fenced example cannot supply a real plan structure', () => {
  const source = plan().replace('## Steps', '~~~md\n## Steps') + '\n## Out of scope\n~~~';
  assert.match(parsePlan(source).errors.join(' '), /plain Markdown/);
});
