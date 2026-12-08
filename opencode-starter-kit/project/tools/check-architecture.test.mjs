import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { checkArchitecture } from './check-architecture.mjs';

function repo(t, index = [
  '# Architecture index',
  '## `01-renderer.md`',
  '| Chapter | Read when |',
  '| --- | --- |',
  '| [IPC](docs/architecture/02-ipc.md#contracts) | Editing IPC |',
  '| 02-01-windows.md | Editing window lifecycle |',
  '## Decisions',
  '### Accepted',
  '- [Bridge](../decisions/0001-bridge.md)',
  '## Archive',
  '~~~md',
  '[example](bad-link.md)',
  '~~~',
  '<!-- example-only.md -->'
].join('\n')) {
  const root = mkdtempSync(path.join(tmpdir(), 'frontend-architecture-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const arch = path.join(root, 'docs', 'architecture');
  const decisions = path.resolve(arch, '..', 'decisions');
  mkdirSync(decisions, { recursive: true });
  mkdirSync(arch);
  const files = ['01-renderer.md', '02-ipc.md', '02-01-windows.md', 'GLOSSARY.md', 'ESSENTIALS.md', 'INDEX.md'];
  for (const name of files) {
    const file = path.join(arch, name);
    writeFileSync(file, name === 'INDEX.md' ? index : '# Architecture\n');
    utimesSync(file, 100, 100);
  }
  writeFileSync(path.join(decisions, '0001-bridge.md'), '# Decision\n');
  writeFileSync(path.join(decisions, '0000-template.md'), '# Template\n');
  return { root, arch, decisions, check: (...argv) => checkArchitecture(argv, root), file: name => path.join(arch, name) };
}

test('documented layout supports numeric nested chapter names, table paths, headings and explicit decisions', t => {
  const fixture = repo(t);
  const result = fixture.check();
  assert.deepEqual(result.errors, []);
  assert.match(result.summary, /3 chapters, 1 decision;/);
});

test('diagnostics cover missing, duplicate and dangling chapter references', t => {
  const fixture = repo(t, '## `01-renderer.md`\n| 01-renderer.md |\n[bad](missing.md)\n');
  const result = fixture.check();
  assert.ok(result.errors.some(error => error.includes('01-renderer.md appears 2 times')));
  assert.ok(result.errors.some(error => error.includes('02-ipc.md appears 0 times')));
  assert.ok(result.errors.some(error => error.includes('INDEX.md:3 refers to a missing Markdown file: missing.md')));
  assert.ok(result.errors.some(error => error.includes('0001-bridge.md is missing from the Decisions section')));
});

test('decisions listed only below a subsequent heading of equal level do not count', t => {
  const fixture = repo(t, '01-renderer.md\n02-ipc.md\n02-01-windows.md\n## Decisions\n## Chapters\n0001-bridge.md');
  assert.equal(fixture.check().errors.length, 1);
  assert.match(fixture.check().errors[0], /missing from the Decisions section/);
});

test('references outside code, with Windows paths, and with Markdown reference definitions work', t => {
  const fixture = repo(t, '[First][first]\n[first]: 01-renderer.md#test\n## 02-ipc.md\n' +
    '| `docs\\architecture\\02-01-windows.md` |\n## Decisions\n0001-bridge.md\n');
  assert.deepEqual(fixture.check().errors, []);
});

test('timestamp fallback flags only older navigation files', t => {
  const fixture = repo(t);
  utimesSync(fixture.file('02-ipc.md'), 200, 200);
  utimesSync(fixture.file('INDEX.md'), 300, 300);
  const result = fixture.check();
  assert.ok(result.errors.some(error => error === '02-ipc.md is newer than ESSENTIALS.md'));
  assert.ok(!result.errors.some(error => error.includes('newer than INDEX.md')));
});

test('hashes survive checkout timestamp changes and CRLF, and detect edits with old mtimes', t => {
  const fixture = repo(t);
  const target = fixture.file('01-renderer.md');
  assert.deepEqual(fixture.check('--record-hashes').errors, []);
  writeFileSync(target, readFileSync(target, 'utf8').replaceAll('\n', '\r\n'));
  utimesSync(target, 500, 500);
  assert.deepEqual(fixture.check('--verify-hashes').errors, []);
  writeFileSync(target, 'Real change\n');
  utimesSync(target, 10, 10);
  assert.ok(fixture.check().errors.includes('Reviewed content differs: 01-renderer.md'));
});

test('optional converted source and decision content are covered by the hash record', t => {
  const fixture = repo(t);
  const source = fixture.file('../converted.md');
  writeFileSync(source, '# Original text\n');
  assert.deepEqual(fixture.check('--record-hashes', '--source', '../converted.md').errors, []);
  writeFileSync(source, '# Edited source\n');
  writeFileSync(path.join(fixture.decisions, '0001-bridge.md'), 'Revised decision\n');
  const result = fixture.check('--verify-hashes');
  assert.ok(result.errors.includes('Reviewed content differs: ../converted.md'));
  assert.ok(result.errors.includes('Reviewed content differs: ../decisions/0001-bridge.md'));
});

test('invalid structure cannot overwrite a reviewed hash record', t => {
  const fixture = repo(t);
  fixture.check('--record-hashes');
  const before = readFileSync(fixture.file('architecture-hashes.json'), 'utf8');
  writeFileSync(fixture.file('INDEX.md'), 'bad.md\n');
  assert.ok(fixture.check('--record-hashes').errors.length);
  assert.equal(readFileSync(fixture.file('architecture-hashes.json'), 'utf8'), before);
});

test('custom chapter folders accept nested paths, percent-encoded names and Markdown link titles', t => {
  const fixture = repo(t, '[Protocol](<chapters detail/deep/IPC Protocol.md> "protocol")\n' +
    '[Window](chapters%20detail/windows.md)\n## Decisions\n[Bridge](../decisions/0001-bridge.md)');
  mkdirSync(fixture.file('chapters detail/deep'), { recursive: true });
  for (const name of ['chapters detail/deep/IPC Protocol.md', 'chapters detail/windows.md']) {
    writeFileSync(fixture.file(name), '# Text\n');
    utimesSync(fixture.file(name), 50, 50);
  }
  assert.deepEqual(fixture.check('docs/architecture', '--chapters', 'chapters detail', '--decisions', '../decisions').errors, []);
});

test('missing verified manifest, invalid options and missing explicit decisions directory are reported', t => {
  const fixture = repo(t);
  assert.throws(() => fixture.check('--verify-hashes'), /No reviewed hash record/);
  assert.throws(() => fixture.check('--decisions', '../oops'), /Missing decision directory/);
  assert.throws(() => fixture.check('--record-hashes', '--verify-hashes'), /single hash mode/);
  assert.throws(() => fixture.check('--source'), /Expected a path/);
});

test('the existing splitter generates a valid index for front matter and subdivided chapters', t => {
  const root = mkdtempSync(path.join(tmpdir(), 'frontend-split-index-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const arch = path.join(root, 'docs', 'architecture');
  mkdirSync(arch, { recursive: true });
  const source = path.join(root, 'source.md');
  writeFileSync(source, [
    '# Example frontend', 'Introductory notes.', '## IPC', 'Overview of the IPC routes.',
    '### Fönster', 'A window requests status.', '### Bridge', 'The bridge exposes status.',
    '## Renderer', 'View logic.'
  ].join('\n'));
  const splitter = fileURLToPath(new URL('./split-architecture.mjs', import.meta.url));
  const split = spawnSync(process.execPath, [splitter, source, '--level', '2', '--max-words', '8'],
    { cwd: root, encoding: 'utf8' });
  assert.equal(split.status, 0, split.stderr);
  const index = path.join(arch, 'INDEX.md');
  const text = readFileSync(index, 'utf8');
  for (const name of ['00-front-matter.md', '01-00-ipc.md', '01-01-fonster.md', '01-02-bridge.md', '02-renderer.md']) {
    assert.ok(text.includes('### ' + name));
  }
  writeFileSync(path.join(arch, 'ESSENTIALS.md'), '# Essentials\n');
  const result = checkArchitecture([], root);
  assert.deepEqual(result.errors, []);
  assert.match(result.summary, /5 chapters/);
});

test('an unindexed chapter added manually without a number is still detected', t => {
  const fixture = repo(t);
  writeFileSync(fixture.file('navigation.md'), '# Navigation');
  assert.ok(fixture.check().errors.includes('navigation.md appears 0 times in INDEX.md (expected exactly once)'));
});
