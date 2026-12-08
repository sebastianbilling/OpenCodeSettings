import { createHash, randomUUID } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const manifestName = 'architecture-hashes.json';
const navigation = new Set(['index.md', 'essentials.md', 'glossary.md', 'readme.md', 'agents.md']);
const portable = file => file.split(path.sep).join('/');
const relative = (base, file) => portable(path.relative(base, file));
const fileExists = file => statSync(file, { throwIfNoEntry: false })?.isFile();
const dirExists = file => statSync(file, { throwIfNoEntry: false })?.isDirectory();

const usage = `node tools/check-architecture.mjs [directory] [--chapters path] [--decisions path]
       [--record-hashes [--source path] | --verify-hashes]
Defaults to docs/architecture and its sibling docs/decisions. Paths supplied
with options are relative to the architecture directory. Run from the repo root.
Without a hash record, freshness uses modification times. After reviewing the
index and essentials and rerunning retrieval probes, --record-hashes records
their reviewed content. Commit the resulting architecture-hashes.json.
Subsequent checks automatically verify that record, including on fresh clones.`;

function argumentsFor(argv) {
  const options = {};
  const values = new Map([['--chapters', 'chapters'], ['--decisions', 'decisions'], ['--source', 'source']]);
  for (let i = 0; i < argv.length; i++) {
    const item = argv[i];
    if (values.has(item)) {
      const value = argv[++i];
      if (!value || value.startsWith('--')) throw new Error(`Expected a path after ${item}`);
      options[values.get(item)] = value;
    } else if (item === '--record-hashes' || item === '--verify-hashes') {
      if (options.mode) throw new Error('Choose a single hash mode');
      options.mode = item;
    } else if (!item.startsWith('-') && !options.directory) {
      options.directory = item;
    } else {
      throw new Error(`Unexpected argument: ${item}`);
    }
  }
  if (options.source && options.mode !== '--record-hashes') throw new Error('--source requires --record-hashes');
  return options;
}

function architectureDirectory(cwd, supplied) {
  if (supplied) return path.resolve(cwd, supplied);
  const locations = ['docs/architecture', 'architecture', '.opencode/architecture', '.']
    .map(name => path.resolve(cwd, name)).filter(dir => fileExists(path.join(dir, 'INDEX.md')));
  if (locations.length === 1) return locations[0];
  throw new Error(locations.length ? 'Multiple architecture directories found. Supply the directory to check.' :
    'Could not find an architecture INDEX.md. Supply the architecture directory or run from the repo root.');
}

function markdownFiles(dir, recursive) {
  const files = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name);
    if (entry.isFile() && /\.md$/i.test(entry.name)) files.push(file);
    if (entry.isDirectory() && recursive) files.push(...markdownFiles(file, true));
  }
  return files.sort();
}

// Chapter files are the master copy after splitting. Include hand-added chapters too.
function layout(dir, options) {
  const nested = path.join(dir, 'chapters');
  const chapterDir = options.chapters ? path.resolve(dir, options.chapters) : dirExists(nested) ? nested : dir;
  const flat = path.relative(chapterDir, dir) === '';
  const chapters = markdownFiles(chapterDir, !flat).filter(file => !navigation.has(path.basename(file).toLowerCase()));
  const siblings = path.resolve(dir, '..', 'decisions');
  const decisionDir = options.decisions ? path.resolve(dir, options.decisions) :
    dirExists(siblings) ? siblings : path.join(dir, 'decisions');
  if (options.decisions && !dirExists(decisionDir)) throw new Error(`Missing decision directory: ${decisionDir}`);
  const decisions = dirExists(decisionDir) ? markdownFiles(decisionDir, true).filter(file =>
    !/^(?:0000-template|readme|agents)\.md$/i.test(path.basename(file))) : [];
  return { chapters, decisions };
}

// Read common index forms such as Markdown links, table cells, code paths,
// bare filenames, and reference links. Ignore fenced samples and link labels.
function indexReferences(markdown) {
  const lines = markdown.replace(/<!--[\s\S]*?-->/g, comment => comment.replace(/[^\n]/g, '')).split(/\r?\n/);
  let fence;
  const content = lines.map(line => {
    const marker = /^\s{0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (fence) {
      if (marker && marker[1][0] === fence[0] && marker[1].length >= fence.length && !marker[2].trim()) fence = null;
      return '';
    }
    if (marker) { fence = marker[1]; return ''; }
    return line;
  });
  const definitions = new Map();
  const definition = /^\s*\[([^\]]+)\]:\s*(?:<([^>]+)>|(\S+))/;
  for (const line of content) {
    const match = definition.exec(line);
    if (match) definitions.set(match[1].trim().toLowerCase(), match[2] ?? match[3]);
  }
  let decisionLevel = 0;
  const refs = [];
  for (let i = 0; i < content.length; i++) {
    let line = content[i];
    if (definition.test(line)) continue;
    const heading = /^\s{0,3}(#{1,6})\s+(.+)$/.exec(line);
    if (heading) {
      const level = heading[1].length;
      if (level <= decisionLevel) decisionLevel = 0;
      if (!decisionLevel && /^(?:(?:architecture|architectural)\s+)?decisions?\b/i.test(heading[2].trim())) decisionLevel = level;
    }
    function add(target) {
      target = target.replace(/\\/g, '/');
      if (/^(?:[a-z][a-z\d+.-]*:|\/\/|#)/i.test(target)) return;
      const withoutFragment = target.split(/[?#]/)[0];
      if (/\.md$/i.test(withoutFragment)) refs.push({
        target: decodeURIComponent(withoutFragment), line: i + 1, decision: Boolean(decisionLevel)
      });
    }
    line = line.replace(/!?\[[^\]]*\]\(\s*(?:<([^>]+)>|([^\s)]+))(?:\s+(?:"[^"]*"|'[^']*'))?\s*\)/g,
      (_, angle, plain) => { add(angle ?? plain); return ' '; });
    line = line.replace(/\[([^\]]+)\](?:\[([^\]]*)\])?/g, (whole, label, key) => {
      const target = definitions.get((key || label).trim().toLowerCase());
      if (!target) return whole;
      add(target);
      return ' ';
    });
    line = line.replace(/`([^`]+)`/g, (_, code) => { add(code.trim()); return ' '; });
    for (const match of line.matchAll(/(?:^|[\s|:(*])((?:[\w.%@/\\-]|[^\x00-\x7F])+\.md)(?:#[^\s|]*)?(?=$|[\s|,;:.!*)])/gi)) add(match[1]);
  }
  return refs;
}

function lookup(ref, dir, cwd, tracked) {
  const target = ref.replace(/^\//, '');
  const candidates = [path.resolve(dir, target), path.resolve(cwd, target)];
  if (target === path.posix.basename(target)) {
    const named = tracked.filter(file => path.basename(file) === target);
    if (named.length === 1) candidates.push(named[0]);
  }
  return [...new Set(candidates)].find(fileExists);
}

function compareStructure(dir, cwd, indexText, chapters, decisions) {
  const errors = [];
  if (!chapters.length) errors.push('No chapter files found. Supply --chapters for a different layout.');
  const chapterCounts = new Map(chapters.map(file => [file, 0]));
  const missingDecisions = new Set(decisions);
  const tracked = [...chapters, ...decisions];
  for (const ref of indexReferences(indexText)) {
    const file = lookup(ref.target, dir, cwd, tracked);
    if (!file) errors.push(`INDEX.md:${ref.line} refers to a missing Markdown file: ${ref.target}`);
    if (chapterCounts.has(file)) chapterCounts.set(file, chapterCounts.get(file) + 1);
    if (ref.decision) missingDecisions.delete(file);
  }
  for (const [chapter, count] of chapterCounts) {
    if (count !== 1) errors.push(`${relative(dir, chapter)} appears ${count} times in INDEX.md (expected exactly once)`);
  }
  for (const file of missingDecisions) errors.push(`${relative(dir, file)} is missing from the Decisions section of INDEX.md`);
  return errors;
}

function digest(file) {
  // The same text on Windows and Unix has the same content hash.
  const text = readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function readManifest(file) {
  const saved = JSON.parse(readFileSync(file, 'utf8'));
  if (!saved || saved.version !== 1 || typeof saved.files !== 'object' || !saved.files ||
      Array.isArray(saved.files) || (saved.source !== null && typeof saved.source !== 'string')) {
    throw new Error(`Unrecognized architecture hash record: ${file}`);
  }
  return saved;
}

function saveManifest(file, record) {
  const tmp = file + '.' + randomUUID() + '.tmp';
  try {
    writeFileSync(tmp, JSON.stringify(record, null, 2) + '\n', { flag: 'wx' });
    renameSync(tmp, file);
  } finally {
    rmSync(tmp, { force: true });
  }
}

export function checkArchitecture(argv, cwd = process.cwd()) {
  const options = argumentsFor(argv);
  const dir = architectureDirectory(cwd, options.directory);
  const index = path.join(dir, 'INDEX.md');
  const essentials = path.join(dir, 'ESSENTIALS.md');
  if (!fileExists(index) || !fileExists(essentials)) throw new Error(`Expected INDEX.md and ESSENTIALS.md in ${dir}`);
  const { chapters, decisions } = layout(dir, options);
  const errors = compareStructure(dir, cwd, readFileSync(index, 'utf8'), chapters, decisions);
  if (errors.length) return { errors };
  const manifestPath = path.join(dir, manifestName);
  const hasRecord = existsSync(manifestPath);
  if (options.mode === '--verify-hashes' && !hasRecord) throw new Error(`No reviewed hash record at ${manifestPath}`);
  let freshness;
  if (hasRecord || options.mode === '--record-hashes') {
    const saved = hasRecord ? readManifest(manifestPath) : undefined;
    const source = options.source ? relative(dir, path.resolve(dir, options.source)) : saved?.source ?? null;
    const glossary = path.join(dir, 'GLOSSARY.md');
    const files = [...chapters, ...decisions, index, essentials];
    if (fileExists(glossary)) files.push(glossary);
    if (source) files.push(path.resolve(dir, source));
    const digests = Object.fromEntries([...new Set(files)].sort().map(file => [relative(dir, file), digest(file)]));
    if (options.mode === '--record-hashes') {
      saveManifest(manifestPath, { version: 1, source, files: digests });
      freshness = 'recorded reviewed content hashes';
    } else {
      const names = new Set([...Object.keys(saved.files), ...Object.keys(digests)]);
      for (const name of names) {
        if (saved.files[name] !== digests[name]) errors.push(`Reviewed content differs: ${name}`);
      }
      if (errors.length) errors.push('Review navigation text and rerun retrieval probes before --record-hashes.');
      freshness = 'verified reviewed content hashes';
    }
  } else {
    for (const navigationFile of [index, essentials]) {
      const navigationTime = statSync(navigationFile).mtimeMs;
      for (const chapter of chapters) {
        if (statSync(chapter).mtimeMs > navigationTime) {
          errors.push(`${relative(dir, chapter)} is newer than ${path.basename(navigationFile)}`);
        }
      }
    }
    if (errors.length) errors.push('Timestamps can change on checkout. Review navigation and retrieval probes, then record hashes.');
    freshness = 'checked file modification times';
  }
  return { errors, summary: `${chapters.length} chapters, ${decisions.length} decision${decisions.length === 1 ? '' : 's'}; ${freshness}.` };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  if (process.argv.slice(2).includes('--help')) {
    console.log(usage);
  } else {
    try {
      const result = checkArchitecture(process.argv.slice(2));
      if (result.errors.length) throw new Error(result.errors.join('\n'));
      console.log(`Architecture OK: ${result.summary}`);
    } catch (error) {
      console.error(error.message);
      process.exitCode = 1;
    }
  }
}
