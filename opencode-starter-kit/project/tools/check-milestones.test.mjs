import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('./check-milestones.mjs', import.meta.url));
const planPath = '.opencode/plans/ui.md';
const overview = '.opencode/plans/ui/00-overview.md';
const first = '.opencode/plans/ui/01-bridge.md';
const second = '.opencode/plans/ui/02-view.md';
const always = ['AGENTS.md', 'docs/architecture/INDEX.md', 'docs/architecture/ESSENTIALS.md', 'docs/architecture/GLOSSARY.md'];
const sources = ['docs/architecture/01-bridge.md', 'docs/decisions/0001-review.md'];
const data = [
  { id: '1', title: 'Expose status', arch: '`docs/architecture/01-bridge.md#status`', files: '`preload.ts`', done: 'Status resolves.', verify: '`npm run test:bridge`' },
  { id: '1.1', title: 'Render status', arch: '`docs/decisions/0001-review.md`', files: '`view.ts`', done: 'The label appears.', verify: '`npm run test:view`' }
];

function fields(s) {
  return [`Architecture: ${s.arch}`, `Files: ${s.files}`, `Acceptance: ${s.done}`, `Verify: ${s.verify}`].join('\n');
}
function plan(size = 'large', questions = 'None') {
  return ['# Status', 'Size: ' + size, '## Goal', 'Show status.', '## Architecture', 'Use the bridge.',
    '## Decisions', 'Use the accepted status decision.', '## Steps',
    ...data.map(s => `### ${s.id}. ${s.title}\n${fields(s)}`), '## Open questions', questions, '## Out of scope', 'No new IPC.'].join('\n');
}
function block(s, part) {
  return '### Plan step ' + s.id + (part ? ' (part ' + part + ')' : '') + ': ' + s.title + '\n' +
    fields(s) + (part ? '\nPart scope: Complete work for ' + part + '.' : '');
}
function milestone(...steps) {
  return ['# Milestone', '## Before you start', '- Architecture chapters to read: 01-bridge.md',
    '## Architecture rules', '- Follow the approved source.', '## Steps', ...steps, '## Done when', '- Tests pass'].join('\n');
}
function repo(t) {
  const dir = mkdtempSync(path.join(tmpdir(), 'frontend-milestones-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = name => path.join(dir, name);
  function write(name, text) {
    mkdirSync(path.dirname(file(name)), { recursive: true });
    writeFileSync(file(name), text);
  }
  function run(...args) {
    const result = spawnSync(process.execPath, [script, ...args], { cwd: dir, encoding: 'utf8' });
    assert.ifError(result.error);
    return { status: result.status, text: result.stdout + result.stderr };
  }
  for (const name of [...always, ...sources]) write(name, name + '\n');
  write(planPath, plan());
  write(overview, '## Order and status\n- [ ] M1 01-bridge.md: both steps\n');
  write(first, milestone(...data.map(s => block(s))));
  return { write, run, file, read: name => readFileSync(file(name), 'utf8') };
}
const commonProfile = {
  schemaVersion: 1, status: 'measured', metric: 'observed-input-tokens',
  maxReliableInputTokens: 2, model: 'GLM', environment: 'lab', workflowRevision: 'abc'
};

test('valid full path and Windows spelling report the precise uncalibrated proxy with decisions and deduplicated chapters', t => {
  const f = repo(t);
  const total = [...always, ...sources, overview, first].reduce((sum, name) => sum + Math.ceil(f.read(name).length / 3.5), 0);
  for (const arg of [planPath, '.\\.opencode\\plans\\ui.md', 'ui']) {
    const out = f.run(arg);
    assert.equal(out.status, 0, out.text);
    assert.ok(out.text.includes('starter-kit-reading-v1 = ' + total + ' (2 additional'));
    assert.match(out.text, /fit is unverified/);
  }
});
test('medium, small and unresolved plans cannot take the large route or bypass it with --legacy', t => {
  const f = repo(t);
  for (const mode of ['small', 'medium']) {
    f.write(planPath, plan(mode));
    assert.equal(f.run('ui').status, 1);
    assert.equal(f.run('ui', '--legacy').status, 1);
  }
  f.write(planPath, plan('large', '- Which contract?'));
  assert.match(f.run('ui').text, /Resolve 1 open question/);
});
test('duplicate, missing nested and extra IDs fail even when a parent step is present', t => {
  const f = repo(t);
  f.write(first, milestone(block(data[0]), block(data[0]), block({ ...data[0], id: '2' })));
  const out = f.run('ui');
  assert.equal(out.status, 1);
  for (const pattern of [/duplicated/, /1\.1 is missing/, /extra step 2/]) assert.match(out.text, pattern);
});
test('step fields and title must be copied from the plan without drift', t => {
  const f = repo(t);
  f.write(first, milestone(block({ ...data[0], title: 'New title', arch: 'not covered — replaced', files: 'x', done: 'other', verify: '`npm test`' }), block(data[1])));
  const out = f.run('ui');
  assert.equal(out.status, 1);
  for (const label of ['title differs', 'copy files', 'copy architecture', 'copy acceptance', 'copy verify']) assert.ok(out.text.includes(label));
});
test('complete ordered split parts in separate milestones require original checks and a part scope', t => {
  const f = repo(t);
  f.write(first, milestone(block(data[0], '1 of 2')));
  f.write(second, milestone(block(data[0], '2 of 2'), block(data[1])));
  f.write(overview, '## Order and status\n- [x] M1 01-bridge.md: bridge\n- [ ] M2 02-view.md: view');
  assert.equal(f.run('ui').status, 0);
  f.write(second, milestone(block(data[0], '2 of 2').replace(/\nPart scope:.+/, ''), block(data[1])));
  assert.match(f.run('ui').text, /requires a separate Part scope/);
  f.write(second, milestone(block(data[0], '2 of 3'), block(data[1])));
  assert.match(f.run('ui').text, /incomplete, mixed or out-of-order/);
});
test('fenced or commented headings cannot create coverage', t => {
  const f = repo(t);
  f.write(first, milestone(block(data[0]), '````md\n```example\n' + block(data[1]) + '\n````\n<!--\n' + block(data[1]) + '\n-->'));
  const out = f.run('ui');
  assert.equal(out.status, 1);
  assert.match(out.text, /1\.1 is missing/);
});
test('mixed known and missing citations, and missing always-loaded files, invalidate rather than undercount', t => {
  const f = repo(t);
  const amended = f.read(first).replace('chapters to read: 01-bridge.md', 'chapters to read: 01-bridge.md, 02-absent.md');
  f.write(first, amended);
  rmSync(f.file(always[2]));
  const result = f.run('ui');
  assert.equal(result.status, 1);
  assert.match(result.text, /missing or ambiguous.*02-absent\.md/);
  assert.match(result.text, /Missing always-loaded file.*ESSENTIALS/);
  assert.match(result.text, /estimate incomplete/);
  assert.doesNotMatch(result.text, /starter-kit-reading-v1 = \d+/);
});
test('measured observed input is descriptive and only an explicit measured proxy enforces the static cap', t => {
  const f = repo(t);
  const profile = 'workflow-eval/context-profile.json';
  f.write(profile, JSON.stringify(commonProfile));
  const observed = f.run('ui');
  assert.equal(observed.status, 0, observed.text);
  assert.match(observed.text, /Observed input ceiling: 2/);
  assert.match(observed.text, /No measured static reading ceiling/);
  f.write(profile, JSON.stringify({ ...commonProfile, milestoneReadingMetric: 'starter-kit-reading-v1', maxReliableMilestoneReadingTokens: 3 }));
  const tooLarge = f.run('ui');
  assert.equal(tooLarge.status, 1);
  assert.match(tooLarge.text, /exceeds measured ceiling 3/);
  f.write('custom.json', JSON.stringify({ ...commonProfile, milestoneReadingMetric: 'starter-kit-reading-v1', maxReliableMilestoneReadingTokens: 100000 }));
  assert.equal(f.run('--profile', 'custom.json', 'ui').status, 0);
});
test('missing explicit or malformed profiles and obsolete heuristic options fail', t => {
  const f = repo(t);
  assert.equal(f.run('ui', '--profile', 'missing.json').status, 1);
  assert.equal(f.run('ui', '--context', '262144').status, 1);
  for (const wrong of [{ ...commonProfile, metric: 'guess' }, { ...commonProfile, workflowRevision: '' },
    { ...commonProfile, maxReliableMilestoneReadingTokens: 100000 }, { ...commonProfile, milestoneReadingMetric: 'starter-kit-reading-v1' }]) {
    f.write('bad.json', JSON.stringify(wrong));
    assert.equal(f.run('ui', '--profile', 'bad.json').status, 1);
  }
});
test('legacy split accepts historical step syntax for coverage only; unreadable or fenced-only plans fail', t => {
  const f = repo(t);
  f.write(planPath, '## Steg\n### Steg 1: First\n#### 1.1 More\n### Steg 2: Second\n');
  f.write(first, '## Steps\n### Plan step 1: First\n### Plan step 2: Second\n');
  rmSync(f.file(always[0]));
  const out = f.run('ui', '--legacy');
  assert.equal(out.status, 0, out.text);
  assert.match(out.text, /legacy coverage only/);
  assert.doesNotMatch(out.text, /starter-kit-reading-v1/);
  assert.equal(f.run('ui').status, 1);
  f.write(planPath, '~~~\n### Step 1\n~~~');
  assert.equal(f.run('ui', '--legacy').status, 1);
});

test('the modern overview must route the builder to each real milestone exactly once, in order', t => {
  const f = repo(t);
  f.write(first, milestone(block(data[0])));
  f.write(second, milestone(block(data[1])));
  const rows = ['- [x] M1 01-bridge.md: ready', '- [ ] M2 02-view.md: display'];
  const writeRows = entries => f.write(overview, '## Order and status\n' + entries.join('\n') + '\n## Notes for later milestones\nFree text.');
  writeRows(rows);
  assert.equal(f.run('ui').status, 0);
  writeRows(rows.slice(0, 1));
  assert.match(f.run('ui').text, /lists 02-view.md 0 times/);
  writeRows([rows[0], '- [ ] M2 02-screen.md: display']);
  assert.match(f.run('ui').text, /names missing milestone file 02-screen.md/);
  writeRows([rows[0], rows[0], rows[1]]);
  assert.match(f.run('ui').text, /lists 01-bridge.md 2 times/);
  writeRows([...rows].reverse());
  assert.match(f.run('ui').text, /expected entry M1 in filename order/);
  writeRows([rows[0], '- [ ] M2 01-bridge.md: wrong file']);
  assert.match(f.run('ui').text, /expected entry M2 in filename order/);
});
test('more than three architecture chapters produces a warning, without counting decision notes', t => {
  const f = repo(t);
  for (const name of ['02-preload.md', '03-main.md', '04-render.md']) f.write('docs/architecture/' + name, 'Chapter');
  const initial = f.read(first);
  const entry = 'chapters to read: 01-bridge.md';
  f.write(first, initial.replace(entry, entry + ', 02-preload.md, 03-main.md'));
  assert.doesNotMatch(f.run('ui').text, /Warning: .*architecture chapters/);
  f.write(first, initial.replace(entry, entry + ', 02-preload.md, 03-main.md, 04-render.md'));
  const result = f.run('ui');
  assert.equal(result.status, 0, result.text);
  assert.match(result.text, /Warning: .*4 architecture chapters/);
});
