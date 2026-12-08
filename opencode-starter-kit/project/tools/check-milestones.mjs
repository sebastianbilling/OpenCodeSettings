#!/usr/bin/env node
// Offline split validation. Run from the installed frontend repository root.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parsePlan } from './check-plan.mjs';

const plansDir = path.join('.opencode', 'plans');
const architecture = path.join('docs', 'architecture');
const decisions = path.join('docs', 'decisions');
const always = ['AGENTS.md', ...['ESSENTIALS.md', 'GLOSSARY.md', 'INDEX.md'].map(name => path.join(architecture, name))];
const ID = String.raw`(\d+(?:\.\d+)*[a-z]?)`;
const estimate = text => Math.ceil(text.length / 3.5);
const read = file => fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
const usage = 'node tools/check-milestones.mjs <plan-name or .opencode/plans/name.md> [--profile file | --legacy]';

// Preserve line breaks while excluding examples from headings, coverage and file references.
function visible(text) {
  let open;
  return text.replace(/<!--[\s\S]*?-->/g, s => s.replace(/[^\n]/g, ''))
    .split('\n').map(line => {
      const marker = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
      if (open) {
        if (marker && marker[1][0] === open[0] && marker[1].length >= open.length && !marker[2].trim()) open = null;
        return '';
      }
      if (marker) { open = marker[1]; return ''; }
      return line;
    }).join('\n');
}

function getArgs(args) {
  let plan, profile, legacy = false;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--profile' && !profile && args[i + 1] && !args[i + 1].startsWith('-')) profile = args[++i];
    else if (arg === '--legacy' && !legacy) legacy = true;
    else if (!arg.startsWith('-') && !plan) plan = arg.replace(/\\/g, '/');
    else throw new Error(usage);
  }
  if (!plan || (profile && legacy)) throw new Error(usage);
  const name = plan.replace(/^\.\//, '').replace(/^\.opencode\/plans\//, '').replace(/\.md$/i, '');
  if (!name || name.startsWith('.') || name.includes('/')) throw new Error(usage);
  return { name, profile, legacy };
}

// Find the step labels in the original plan, in order. Understands:
//   headings     "### Step 4: ...", "### Steg 3.1", "### Plan step 2"
//   bold lines   "**Step 4:** ...", "**Steg 4.**"
//   numbered     "### 4. Title" or "4. Title" under a "Steps"/"Steg" heading or line
function planSteps(text) {
  const named = [];
  const numberedHeadings = [];
  const numbered = [];
  let stepsLevel = 0; // level of the "Steps" heading we are under, 0 = not in it
  let stepsLine = false; // under a "Steps:" line that is not a heading
  for (const line of text.split("\n")) {
    const h = line.match(/^(#{1,6})\s+(.*?)\s*#*\s*$/);
    if (h) {
      const level = h[1].length;
      const title = h[2].replace(/[*_`]/g, "").trim();
      const n = title.match(new RegExp(String.raw`^(?:plan\s*)?(?:step|steg)\s+${ID}(?![\w.]*\d)`, "i"));
      if (n) named.push(n[1].toLowerCase());
      if (stepsLevel && level > stepsLevel) {
        const m = title.match(new RegExp(String.raw`^${ID}[.):]?\s`, "i"));
        if (m && !n) numberedHeadings.push(m[1].toLowerCase());
        continue;
      }
      stepsLevel = /^(?:\d+[.)]\s*)?(steps|steg)\b/i.test(title) ? level : 0;
      stepsLine = false;
      continue;
    }
    const bold = line.match(new RegExp(String.raw`^\s*\*\*\s*(?:plan\s*)?(?:step|steg)\s+${ID}\b`, "i"));
    if (bold) {
      named.push(bold[1].toLowerCase());
      continue;
    }
    if (/^\s*(\*\*)?(steps|steg)(\*\*)?\s*:?\s*(\*\*)?\s*:?\s*$/i.test(line)) {
      stepsLine = true;
      continue;
    }
    if (stepsLevel || stepsLine) {
      const m = line.match(new RegExp(String.raw`^(?:\*\*)?${ID}[.)]\s`, "i"));
      if (m) numbered.push(m[1].toLowerCase());
    }
  }
  if (named.length) {
    // Sub-step headings ("#### 3.1 ...") under a named step count too.
    const subs = numberedHeadings.filter((id) => ancestors(id).some((a) => named.includes(a)));
    return { ids: [...named, ...subs], how: "step headings" };
  }
  if (numberedHeadings.length) return { ids: numberedHeadings, how: "numbered headings under Steps" };
  if (numbered.length) return { ids: numbered, how: "numbered list under Steps" };
  return null;
}

// "3.1" -> ["3"], "3.1.2" -> ["3", "3.1"], "3a" -> ["3"]
function ancestors(id) {
  const out = [];
  const letter = id.match(/^(.*\d)[a-z]$/);
  if (letter) out.push(letter[1]);
  const base = letter ? letter[1] : id;
  const parts = base.split(".");
  for (let i = parts.length - 1; i > 0; i--) out.push(parts.slice(0, i).join("."));
  return out;
}

function loadProfile(explicitPath) {
  const file = explicitPath || path.join('workflow-eval', 'context-profile.json');
  if (!explicitPath && !fs.existsSync(file)) return null;
  const p = JSON.parse(read(file));
  const positive = n => Number.isSafeInteger(n) && n > 0;
  if (!p || p.schemaVersion !== 1 || p.status !== 'measured' || p.metric !== 'observed-input-tokens' ||
      !['model', 'environment', 'workflowRevision'].every(k => typeof p[k] === 'string' && p[k].trim()) ||
      !positive(p.maxReliableInputTokens)) throw new Error(`Invalid measured context profile: ${file}`);
  if ('milestoneReadingMetric' in p || 'maxReliableMilestoneReadingTokens' in p) {
    if (p.milestoneReadingMetric !== 'starter-kit-reading-v1' || !positive(p.maxReliableMilestoneReadingTokens)) {
      throw new Error(`Invalid milestone reading calibration in ${file}`);
    }
  }
  return p;
}

// Use explicit repo paths when available. Bare basenames must be unambiguous.
function catalog() {
  const known = [];
  function scan(dir) {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) scan(file);
      if (entry.isFile() && entry.name.toLowerCase().endsWith('.md')) known.push(file);
    }
  }
  scan(architecture);
  scan(decisions);
  return known;
}

function fileMentions(value) {
  const refs = [];
  // Backticked citations can contain spaces. Strip the display text of links.
  value = value.replace(/\[[^\]]*\]\(<?([^)>]+\.md)(?:#[^)>]*)?>?\)/gi,
    (_, ref) => { refs.push(ref); return ' '; });
  value = value.replace(/`([^`]*?\.md)(?:#[^`]*)?`/gi, (_, ref) => { refs.push(ref); return ' '; });
  for (const m of value.matchAll(/(?:^|[\s(:,;|*])((?:[\w./\\-]|[^\x00-\x7F])+\.md)\b/gi)) refs.push(m[1]);
  return refs;
}

function findReading(ref, known) {
  const normalized = ref.replace(/\\/g, '/').replace(/^\.\//, '');
  const matches = known.filter(file => {
    const portable = file.split(path.sep).join('/');
    return normalized.includes('/') ? portable === normalized : path.posix.basename(portable) === normalized;
  });
  return matches.length === 1 ? matches[0] : null;
}

const modernHeading = /^### Plan step ([1-9]\d*(?:\.[1-9]\d*)*[a-z]?)(?: \(part ([1-9]\d*) of ([1-9]\d*)\))?: (\S.*)$/;
const oldHeading = new RegExp(String.raw`^#{2,5}\s*\**\s*(?:plan\s*step|plansteg)\s+${ID}(?![\w.]*\d)([^\n]*)$`, 'i');

function modernSteps(file, text, planned, errors) {
  let section, step;
  const steps = [], readings = [];
  let readingList = false;
  for (const line of visible(text).split('\n')) {
    const heading = /^#{1,2}\s+(.+?)\s*$/.exec(line);
    if (heading) { section = heading[1]; step = null; continue; }
    if (section === 'Before you start') {
      const list = /^\s*[-*]\s*(?:Architecture chapters|Decisions?) to read:\s*(.*?)\s*$/i.exec(line);
      if (list) {
        if (/architecture chapters/i.test(line)) readingList = true;
        if (!/^(?:none|nothing)(?:\.|$)/i.test(list[1]) && !fileMentions(list[1]).length) {
          errors.push(`${file}: list exact Markdown files or None on the reading line.`);
        }
        readings.push(...fileMentions(list[1]));
      }
    }
    if (section === 'Architecture rules') readings.push(...fileMentions(line));
    const headingMatch = modernHeading.exec(line);
    if (headingMatch && section === 'Steps') {
      const [, id, part, of, title] = headingMatch;
      step = { file, id, part: Number(part || 0), of: Number(of || 0), title, fields: {} };
      steps.push(step);
      continue;
    }
    if (section === 'Steps' && line.trim()) {
      const field = /^(Architecture|Files|Acceptance|Verify|Part scope):\s*(\S.*)$/.exec(line);
      if (!step || !field) {
        errors.push(`${file}: unexpected step content: ${line.slice(0, 80)}`);
        continue;
      }
      const key = field[1].toLowerCase();
      if (Object.hasOwn(step.fields, key)) errors.push(`${file}: step ${step.id} repeats ${field[1]}.`);
      step.fields[key] = field[2].trim();
      if (key === 'architecture') readings.push(...fileMentions(step.fields[key]));
    } else if (headingMatch) {
      errors.push(`${file}: put step ${headingMatch[1]} under ## Steps.`);
    }
  }
  if (!readingList) errors.push(`${file}: missing "Architecture chapters to read" in "Before you start".`);
  for (const item of steps) {
    const original = planned.get(item.id);
    if (!original) continue;
    if (original.title !== item.title) errors.push(`${file}: step ${item.id} title differs from the plan.`);
    for (const k of ['architecture', 'files', 'acceptance', 'verify']) {
      if (item.fields[k] !== original[k]) errors.push(`${file}: step ${item.id} must copy ${k} from the plan verbatim.`);
    }
    if (item.part && (!item.fields['part scope'] || /^(?:none|todo|tbd)\b/i.test(item.fields['part scope']))) {
      errors.push(`${file}: step ${item.id} requires a separate Part scope for each split part.`);
    }
    if (!item.part && item.fields['part scope']) errors.push(`${file}: unexpected Part scope on unsplit step ${item.id}.`);
  }
  return { steps, refs: readings };
}

function legacySteps(file, text, errors) {
  const steps = [];
  for (const line of visible(text).split('\n')) {
    const m = oldHeading.exec(line);
    if (!m) continue;
    const part = /\(\s*(?:part|del)\s+(\d+)\s+(?:of|av)\s+(\d+)\s*\)/i.exec(m[2]);
    if (/\(\s*(part|del)\b/i.test(m[2]) && !part) errors.push(`${file}: malformed part marker on step ${m[1]}.`);
    if (part && (!Number(part[1]) || !Number(part[2]))) errors.push(`${file}: part numbers start at 1.`);
    steps.push({ id: m[1].toLowerCase(), file, part: Number(part?.[1] || 0), of: Number(part?.[2] || 0) });
  }
  return { steps, refs: [] };
}

// /milestone opens exactly the filename on the M<n> line. Coverage in an
// unlisted file is unreachable from the build command.
function checkOverview(text, files, errors) {
  let active = false, sections = 0;
  const listed = [];
  for (const line of visible(text).split('\n')) {
    const heading = /^#{1,2}\s+(.+?)\s*$/.exec(line);
    if (heading) {
      active = heading[1] === 'Order and status';
      if (active) sections++;
      continue;
    }
    if (!active || !line.trim()) continue;
    const row = /^\s*[-*]\s+\[[ xX]\]\s+M([1-9]\d*)\s+`?(\d{2}-[a-z0-9-]+\.md)`?\s*:(?:\s|$)/.exec(line);
    if (!row) {
      errors.push(`00-overview.md: malformed Order and status row: ${line.trim()}`);
      continue;
    }
    const [, number, name] = row;
    listed.push(name);
    if (Number(number) !== listed.length || Number(name.slice(0, 2)) !== Number(number)) {
      errors.push(`00-overview.md: expected entry M${listed.length} in filename order; found M${number} ${name}.`);
    }
  }
  if (sections !== 1) errors.push('00-overview.md needs exactly one Order and status section.');
  for (const file of files) {
    const count = listed.filter(name => name === file).length;
    if (count !== 1) errors.push(`00-overview.md lists ${file} ${count} times (expected exactly once).`);
  }
  for (const name of new Set(listed)) {
    if (!files.includes(name)) errors.push(`00-overview.md names missing milestone file ${name}.`);
  }
}

function coverage(planned, occurrences, legacy, errors) {
  const ids = new Set(planned);
  if (ids.size !== planned.length) errors.push('The plan reuses a step ID. Give each step a unique ID.');
  const found = new Map();
  for (const item of occurrences) {
    if (!found.has(item.id)) found.set(item.id, []);
    found.get(item.id).push(item);
  }
  for (const [id, list] of found) {
    if (!ids.has(id) && !(legacy && planned.some(p => ancestors(p).includes(id)))) {
      errors.push(`Milestones name extra step ${id}.`);
    }
    if (list.length === 1 && !list[0].part) continue;
    const of = list[0].of;
    // Sorted milestone filenames supply the execution order. Different parts
    // belong to different milestones, with the first part executed first.
    if (of < 2 || list.length !== of || new Set(list.map(s => s.file)).size !== of ||
        !list.every((s, index) => s.of === of && s.part === index + 1)) {
      errors.push(`Plan step ${id} is duplicated or has an incomplete, mixed or out-of-order part set.`);
    }
  }
  function covered(id) {
    if (found.has(id)) return true;
    if (!legacy) return false;
    if (ancestors(id).some(p => found.has(p))) return true;
    const children = planned.filter(p => ancestors(p)[0] === id);
    return children.length > 0 && children.every(covered);
  }
  for (const id of ids) if (!covered(id)) errors.push(`Plan step ${id} is missing from the milestones.`);
}

export function checkMilestones(args) {
  const { name, profile: profileFile, legacy } = getArgs(args);
  const plan = read(path.join(plansDir, name + '.md'));
  const errors = [], report = [];
  let steps;
  if (legacy) {
    if (/^Size:\s*(small|medium|large)\s*$/im.test(visible(plan))) throw new Error('--legacy is for already-split, unclassified plans only.');
    const old = planSteps(visible(plan));
    if (!old) throw new Error('Cannot identify the original legacy steps. Verify and number them before checking coverage.');
    steps = old.ids.map(id => ({ id }));
  } else {
    const parsed = parsePlan(plan, { ready: true, size: 'large' });
    if (parsed.errors.length) return { report, errors: parsed.errors };
    steps = parsed.steps;
  }
  const byId = new Map(steps.map(step => [step.id, step]));
  const dir = path.join(plansDir, name);
  const overview = read(path.join(dir, '00-overview.md'));
  const files = fs.readdirSync(dir).filter(f => /^\d{2}-.+\.md$/i.test(f) && f !== '00-overview.md').sort();
  if (!files.length) errors.push('No numbered milestone files found.');
  if (!legacy) checkOverview(overview, files, errors);
  const occurrences = [];
  let shared = estimate(overview), sharedComplete = true;
  const known = legacy ? [] : catalog();
  const profile = legacy ? null : loadProfile(profileFile);
  const ceiling = profile?.maxReliableMilestoneReadingTokens;
  if (!legacy) {
    for (const file of always) {
      if (!fs.existsSync(file)) {
        errors.push(`Missing always-loaded file: ${file}`);
        sharedComplete = false;
      } else shared += estimate(read(file));
    }
    if (profile) report.push(`Measured profile: ${profile.model} / ${profile.environment} / ${profile.workflowRevision}. Observed input ceiling: ${profile.maxReliableInputTokens} tokens.`);
    report.push(ceiling
      ? `Measured ceiling for starter-kit-reading-v1: ${ceiling}. Check that this profile matches the deployment.`
      : 'No measured static reading ceiling. Full session fit is unverified. Record the reading estimates in the evaluation runs.');
  }
  for (const file of files) {
    const text = read(path.join(dir, file));
    const parsed = legacy ? legacySteps(file, text, errors) : modernSteps(file, text, byId, errors);
    occurrences.push(...parsed.steps);
    if (!parsed.steps.length) errors.push(`${file}: no milestone step headings found.`);
    if (legacy) continue;
    if (parsed.steps.length > 5) report.push(`Warning: ${file} has ${parsed.steps.length} steps. Consider a smaller milestone.`);
    let complete = sharedComplete;
    const sources = new Set();
    for (const ref of new Set(parsed.refs)) {
      const source = findReading(ref, known);
      if (!source) {
        errors.push(`${file}: missing or ambiguous architecture/decision file ${ref}.`);
        complete = false;
      } else if (!always.includes(source)) sources.add(source);
    }
    const chapters = [...sources].filter(source => source.startsWith(architecture + path.sep)).length;
    if (chapters > 3) report.push(`Warning: ${file} requires ${chapters} architecture chapters. Consider a smaller reading set.`);
    if (!complete) {
      report.push(`${file}: reading estimate incomplete (missing inputs).`);
      continue;
    }
    const total = shared + estimate(text) + [...sources].reduce((sum, source) => sum + estimate(read(source)), 0);
    report.push(`${file}: starter-kit-reading-v1 = ${total} (${sources.size} additional chapter/decision files).`);
    if (ceiling && total > ceiling) errors.push(`${file}: reading estimate ${total} exceeds measured ceiling ${ceiling}.`);
  }
  coverage(steps.map(s => s.id), occurrences, legacy, errors);
  if (!errors.length) report.push(`OK: ${files.length} milestone(s), ${steps.length} plan step(s) covered${legacy ? ' (legacy coverage only)' : ''}.`);
  return { errors, report };
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  if (process.argv.length === 3 && process.argv[2] === '--help') console.log(usage);
  else {
    try {
      const { errors, report } = checkMilestones(process.argv.slice(2));
      for (const message of report) console.log(message);
      for (const message of errors) console.error('PROBLEM: ' + message);
      if (errors.length) process.exitCode = 1;
    } catch (error) {
      console.error(error.message);
      process.exitCode = 1;
    }
  }
}
