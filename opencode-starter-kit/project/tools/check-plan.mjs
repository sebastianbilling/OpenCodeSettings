// Offline structural validation. Reading the referenced architecture and running the
// recorded repo commands are separate responsibilities of the planner and builder.
import { readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

// Initial planning budgets. Revisit these values using the offline evaluation results.
export const PLAN_LIMITS = {
  medium: { steps: 7, words: 700 },
  large: { steps: 30, words: 3000 },
};

const fields = ['architecture', 'files', 'acceptance', 'verify'];
const sections = ['Goal', 'Architecture', 'Decisions', 'Steps', 'Open questions', 'Out of scope'];
const stepHeading = /^### ([1-9]\d*(?:\.[1-9]\d*)*[a-z]?)\.?\s+(.+)$/;
const hasPlaceholder = /\b(?:TBD|TODO|FIXME)\b|<(?:path|command|test-command|file|chapter|reason|placeholder)(?:[- ][^>]+)?>|\{\{.+?\}\}|^\.{3}$/i;

function architectureFiles(value) {
  return [...value.matchAll(/`([^`]+)`/g)]
    .map(([, citation]) => citation.split('#')[0])
    .filter(file => /^docs\/(?:architecture|decisions)\/(?:[^/]+\/)*[^/]+\.md$/i.test(file)
      && !file.split('/').some(part => part === '.' || part === '..' || /[\\:]/.test(part)));
}

function hasArchitectureSource(value) {
  return /^not covered\s*(?:[—–:-])\s*\S.+/i.test(value) || architectureFiles(value).length > 0;
}

function checkStep(step, errors) {
  for (const key of fields) {
    const value = step[key];
    if (!value || hasPlaceholder.test(value)) {
      errors.push(`Step ${step.id}: provide a concrete ${key} value.`);
    }
  }
  if (step.architecture && !hasArchitectureSource(step.architecture)) {
    errors.push(`Step ${step.id}: cite a backticked Markdown path under docs/architecture/ or docs/decisions/, or write "not covered — reason".`);
  }
  if (step.verify && !/^`[^`\s](?:[^`]*[^`\s])?`$/.test(step.verify)) {
    errors.push(`Step ${step.id}: Verify must contain one exact repo command enclosed in backticks.`);
  }
}

function readSteps(lines, errors) {
  const steps = [];
  const ids = new Set();
  let current;
  for (const line of lines) {
    if (!line.trim()) {
      if (current) current.lines.push(line);
      continue;
    }
    const heading = stepHeading.exec(line);
    if (heading) {
      const [, id, title] = heading;
      if (ids.has(id)) errors.push(`Duplicate step ID ${id}.`);
      ids.add(id);
      current = { id, title: title.trim(), lines: [line] };
      steps.push(current);
      continue;
    }
    if (!current) {
      errors.push('Start each implementation step with a numbered heading such as "### 1. Short title".');
      continue;
    }
    current.lines.push(line);
    const field = /^(Architecture|Files|Acceptance|Verify):[ \t]*(.*)$/.exec(line);
    if (!field) {
      errors.push(`Step ${current.id}: unexpected line "${line.slice(0, 70)}". Use one labeled field per line. Put open questions under their own heading.`);
      continue;
    }
    const key = field[1].toLowerCase();
    if (Object.hasOwn(current, key)) errors.push(`Step ${current.id}: duplicate ${key} field.`);
    current[key] = field[2].trim();
  }
  if (!steps.length) errors.push('A saved plan needs at least one numbered implementation step.');
  for (const step of steps) {
    step.raw = step.lines.join('\n').trimEnd();
    delete step.lines;
    checkStep(step, errors);
  }
  return steps;
}

function readQuestions(lines, errors) {
  const entries = lines.map(line => line.trim()).filter(Boolean);
  if (entries.length === 1 && /^None\.?$/i.test(entries[0])) return [];
  if (!entries.length || entries.some(line => !/^-\s+\S/.test(line))) {
    errors.push('Under "## Open questions", write "None" alone or one "- question" per line.');
  }
  return entries.filter(line => /^-\s+\S/.test(line)).map(line => line.slice(1).trim());
}

export function parsePlan(source, { ready = false, size: requiredSize } = {}) {
  const errors = [];
  const grouped = new Map([['', []]]);
  let section = '';
  for (const line of source.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n')) {
    if (/^ {0,3}(?:`{3,}|~{3,})/.test(line)) {
      errors.push('Use plain Markdown for plan sections and inline backticks for verification commands.');
    }
    const heading = /^## (.+?)\s*$/.exec(line);
    if (heading) {
      section = heading[1];
      if (!sections.includes(section)) errors.push(`Unexpected plan section: ${section}.`);
      if (grouped.has(section)) errors.push(`Duplicate plan section: ${section}.`);
      else grouped.set(section, []);
    } else {
      grouped.get(section).push(line);
      if (section !== 'Steps' && /^###\s/.test(line)) {
        errors.push('Numbered step headings belong under "## Steps".');
      }
    }
  }

  const sizeLines = grouped.get('').filter(line => /^Size:/i.test(line));
  const size = sizeLines[0]?.slice(5).trim().toLowerCase();
  if (sizeLines.length !== 1) errors.push('Use exactly one "Size: medium" or "Size: large" line before the sections.');
  if (size === 'small') errors.push('Use DIRECT IMPLEMENTATION for a small change. It does not need a saved plan.');
  else if (!Object.hasOwn(PLAN_LIMITS, size)) errors.push('Saved plan size must be medium or large.');
  if (requiredSize && size !== requiredSize) errors.push(`This action requires a ${requiredSize} plan, received ${size ?? 'no size'}.`);

  for (const name of ['Steps', 'Open questions']) {
    if (!grouped.has(name)) errors.push(`Missing section "## ${name}".`);
  }
  const steps = readSteps(grouped.get('Steps') ?? [], errors);
  const questions = readQuestions(grouped.get('Open questions') ?? [], errors);
  if (ready && questions.length) errors.push(`Resolve ${questions.length} open question(s) before implementation or splitting.`);

  const wordCount = (source.match(/\S+/g) ?? []).length;
  const limit = Object.hasOwn(PLAN_LIMITS, size) ? PLAN_LIMITS[size] : undefined;
  if (limit && steps.length > limit.steps) errors.push(`${size} plan has ${steps.length} steps. Limit: ${limit.steps}.`);
  if (limit && wordCount > limit.words) errors.push(`${size} plan has ${wordCount} words. Limit: ${limit.words}.`);
  return { size, wordCount, steps, questions, errors };
}

const usage = 'Usage: node tools/check-plan.mjs <plan.md> [--ready] [--size medium|large] [--check-sources]';

function main(args) {
  if (args.length === 1 && args[0] === '--help') {
    console.log(usage);
    return 0;
  }
  let file;
  let ready = false;
  let checkSources = false;
  let size;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--ready' && !ready) ready = true;
    else if (arg === '--check-sources' && !checkSources) checkSources = true;
    else if (arg === '--size' && size === undefined && Object.hasOwn(PLAN_LIMITS, args[i + 1])) size = args[++i];
    else if (!arg.startsWith('-') && !file) file = arg;
    else throw new Error(usage);
  }
  if (!file) throw new Error(usage);
  const plan = parsePlan(readFileSync(file, 'utf8'), { ready, size });
  if (checkSources) {
    for (const step of plan.steps) {
      for (const source of architectureFiles(step.architecture ?? '')) {
        if (!statSync(source, { throwIfNoEntry: false })?.isFile()) {
          plan.errors.push(`Step ${step.id}: missing cited architecture file ${source}. Run the checker from the application root.`);
        }
      }
    }
  }
  if (plan.errors.length) {
    for (const message of plan.errors) console.error(message);
    return 1;
  }
  console.log(`OK: ${plan.size} plan, ${plan.steps.length} step(s), ${plan.wordCount} words, ${plan.questions.length} open question(s).`);
  return 0;
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 2;
  }
}
