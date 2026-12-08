# <Project name>

<One paragraph: what the system does, who uses it, and its current state (for example: "a monolith that will later be split into packages").>

## Architecture first

The architecture lives in `docs/architecture/`. Three of its files are already in your context:
`ESSENTIALS.md` (rules for every task), `GLOSSARY.md` (terms) and `INDEX.md` (map of the chapters).

Before you plan, design or change code:

1. Find the task in `INDEX.md` and read every chapter whose "Read when" matches. Read the chapter files themselves; the index is only a summary.
2. When you rely on the architecture, name the file, for example "per 03-01-autentisering.md".
3. If the request or the existing code conflicts with the architecture, stop and ask. Do not choose a side yourself.
4. If the architecture does not cover something, say so and propose an option. Never invent architecture.
5. Later decisions are in `docs/decisions/`. A decision overrides the chapter it names.

Use the read-only architect for a broad question, a conflict, or a rule you cannot interpret from the chapters and decisions. The builder and planner do their own lookup for routine work. After a change to a chapter or decision, update the map and essentials as needed, run `node tools/check-architecture.mjs`, and repeat 5–10 real retrieval probes. A passing script verifies links and freshness. A person judges whether the index points to the right chapter.

## Choose the route before editing

| Size | Example | Entry point and finish |
| --- | --- | --- |
| Small | Local renderer fix or isolated component behavior with a known check | Start a fresh Build session with the request. Cite the chapter, state the observable outcome and exact check, make the change and run the check. Save no plan. Use /arch-review for sensitive changes or the team's review gate. |
| Medium | Several files within one subsystem or an established contract | /plan-feature saves one plan. Resolve open questions. Use /implement <plan-name> [step] with its validated steps. Review the diff before commit. |
| Large | A new renderer/preload/main boundary, a package split, or independently deliverable features | /plan-feature saves a large plan. Resolve open questions, validate, then /split-plan <plan-name>. Run /milestone <plan-name> <number> in a fresh Build session per milestone, verify and review. |

If investigation changes the size, explain which new scope, dependency or boundary changed the route. Use /handoff when the work changes units or the session becomes difficult to follow. A saved plan or milestone overview is usually enough to resume.


## How to work

- Make small changes, one step at a time. Run the tests after each step.
- Change only files the task needs. Do not reformat code you are not changing.
- Do not add dependencies without asking. This machine has no internet, so packages cannot be downloaded.
- Use the terms from `GLOSSARY.md`, with their "Name in code".
- If the request is unclear, ask one specific question instead of guessing.
- Plans live in `.opencode/plans/`. When working from a plan, follow it; if it turns out to be wrong, stop and say so.

## Environment

- Windows. Shell commands run in PowerShell. Use PowerShell syntax: `;` between commands, `Get-ChildItem`, `Remove-Item`. Not bash.
- No internet access. Web fetch and web search are disabled.

## Commands

During setup, replace the examples below with commands you have run on this machine, including any required working directory. Record the resolved Electron version from the application's lockfile or installed package: **<exact Electron version>**. Verify renderer, preload and main-process checks against this version. During a task, use the populated commands. If a required check is missing, identify the gap and report what can actually be verified.

| Task | Command |
| --- | --- |
| Install dependencies | `<npm ci>` |
| Build | `<npm run build>` |
| Run all tests | `<npm test>` |
| Run one test file | `<npx vitest run path/to/file.test.ts>` |
| Type check | `<npx tsc --noEmit>` |
| Lint | `<npm run lint>` |
| Start locally | `<npm run dev>` |
| IPC caller and handler contract tests | <commands and working directories from this repo> |
| Preload API shape and failure cases | <command from this repo> |
| Electron integration or smoke launch | <command and expected window/interaction> |
| Persistence round trip or migration | <command from this repo> |

## Verification for Electron changes

Use the existing app test framework. Select all rows touched by the change. Record each command and its outcome. For a manual smoke check, record the launch command, action and observed result. Close any remaining verification gap before marking a step or milestone done.

| Change | Evidence needed |
| --- | --- |
| Renderer logic or component | Focused unit/component test and available typecheck/lint. |
| IPC contract | Exercise caller and handler, including invalid input or a failure response. |
| Preload | Check the exposed API and its error behavior. |
| Window or main-process lifecycle | Electron integration test or local smoke launch covering the changed lifecycle. |
| Persistence or configuration | Round-trip or migration check, including old data when affected. |
| Cross-process feature | Renderer check, IPC/preload check, and a smoke test of the complete interaction. |
| Architecture boundary | Cite the allowed dependency or bridge and run any existing boundary check. Record an unambiguous path/import rule with examples before adding a new checker. |

## Project structure

- `src/`: <what lives here>
- `tests/`: <what lives here>
- `docs/architecture/`: architecture chapters, INDEX, ESSENTIALS, GLOSSARY
- `docs/decisions/`: decisions made after the architecture document
- `tools/`: helper scripts

## Code conventions

- <Language and version, e.g. TypeScript 5, Node 22, strict mode>
- <Formatting and lint rules, e.g. Prettier defaults, no default exports>
- <Error handling and logging rules>
- <Tests: where they live, naming, what must be tested>

## Definition of done

- Tests pass, and new behaviour has tests.
- No rule in `ESSENTIALS.md` is broken.
- If you made a choice the architecture does not cover, list it at the end of your reply so a decision note can be written.
