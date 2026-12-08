OpenCode frontend starter kit
============================

This kit configures the architecture-driven Electron workflow. The app, its
architecture chapters, and internal model credentials belong in the team's
frontend checkout. Use Node, Git and the existing PowerShell environment.
The workflow tools use Node built-ins and need no npm install.

Updating an existing frontend checkout
-------------------------------------

1. Work on a branch of the application repo. Compare this kit's project/
   directory with the repo root. Copy the new tools, their tests, workflow-eval/
   and docs/frontend-workflow/. Merge changed .opencode/ agents and commands
   and the frontend changes to AGENTS.md into your existing copies. Retain your
   team's model IDs, tested commands, private architecture and existing plans.
   The large-task extension is now included in the frontend project/ tree.
   Check: review git status --short and the diff in the application repo.

2. In AGENTS.md, fill the exact Electron version from the installed package or
   lockfile. Map the renderer, IPC, preload, main-process smoke and persistence
   checks to commands that work in this checkout. If there is a coverage gap,
   identify the specific missing check. For a cross-process feature, exercise
   both ends and smoke-test the whole interaction.
   Check: run the relevant commands yourself in PowerShell.

3. From the application Git root run:
       node --test tools/check-plan.test.mjs tools/check-architecture.test.mjs tools/check-milestones.test.mjs tools/evaluate-workflow.test.mjs
       node tools/check-plan.mjs docs/frontend-workflow/example-plan.md --ready --size medium
       node tools/check-architecture.mjs
   The example is a fictional plan for checking format. The architecture check
   requires the app's actual populated index and chapters. If timestamps differ
   after a checkout, inspect the map, essentials and decisions and repeat 5–10
   real lookup prompts. After that review you can record a content baseline:
       node tools/check-architecture.mjs --record-hashes
   Commit docs/architecture/architecture-hashes.json. Subsequent checks use
   hashes and work across Windows line-ending and checkout timestamp changes.
   Check: the test command passes and the checker identifies your actual chapters.

4. Restart OpenCode in the app Git root. Confirm the CLI with opencode --version.
   The team's reported CLI is 2.2.6. Desktop 1.18.19 is a separate engine.
   The kit retains the agent and command frontmatter shared with the older kit.
   Verify the actual installation on every client the team uses:
   - /plan-feature on a text correction returns DIRECT IMPLEMENTATION and creates
     no file. Try three real local tasks in fresh Build sessions.
   - On a medium task, the planner saves one validated file. /split-plan rejects
     it before creating a folder. Build runs the checks recorded in each step.
   - With a staged change, an unstaged change and an untracked test in a trial
     checkout, compare /arch-review's files with git status --short --untracked-files=all.
     Check that the reviewer runs on MiniMax and cannot edit a file, and that
     the planner can save plans and cannot edit application source.
   - For a large task, /split-plan checks the route and open questions, then the
     split. /milestone starts with the overview and builds one milestone per
     fresh session. Only completed and verified work gets ticked.
   Check: each result agrees with Git, the agent's role and the planned route.

Daily use
---------

Small    Fresh Build session -> architecture chapter -> local change -> tests.
Medium   /plan-feature <request> -> resolve questions -> /implement <name> [step]
         -> /arch-review -> manual checks where relevant -> commit.
Large    /plan-feature <request> -> resolve questions -> /split-plan <name> ->
         /milestone <name> <number> per fresh session -> checks and /arch-review.
         Commit each working milestone according to team practice.

Plans live at .opencode/plans/<name>.md. Example validator calls:
    node tools/check-plan.mjs .opencode/plans/<name>.md
    node tools/check-plan.mjs .opencode/plans/<name>.md --ready --size large --check-sources
    node tools/check-milestones.mjs <name>
Replace <name> before running these commands. If you have previous free-form
plans, preserve decisions and step IDs when the planner moves them to the new
format. Use the documented --legacy coverage mode for a split already in
progress. Keep the existing overview, completion ticks and handoff notes.

Measuring model context
-----------------------

Start with one recent frontend fix and the pilot instructions in
project/workflow-eval/README.md (workflow-eval/README.md after copying).
The 12-case catalog is a template: bind it to real tasks and check the
proposed model/backend on the internal server. Use score for a quick trial
and calibrate for a repeatable operating limit. The measured profile belongs
to a specific model, deployment and workflow revision. Remove an obsolete
profile from the active path when any of those change.

The milestone checker counts static reading separately from full server-reported
input tokens. It checks coverage even with no measurements. When a matching
profile at workflow-eval/context-profile.json also contains a calibrated static
reading ceiling, it checks that ceiling for every milestone. A coverage pass on
its own certifies no context budget. The provider context limit in the personal
config describes server capacity and serves a different purpose.

Installing for the first time
-----------------------------

Follow the original implementation guide for the machine's offline setup.
personal-config/opencode.jsonc is a template for:
    C:\Users\<you>\.config\opencode\opencode.jsonc
Set <LLM_URL>, <GLM_ID> and <MINIMAX_ID> to the local server values. Follow
the team's existing handling of LLM_API_KEY. Keep personal config out of Git.
Copy the contents of project/ (including the .opencode/ directory) to the app
root. Merge gitignore-lines.txt into the app's .gitignore. Put the original
converted document in docs/architecture-source/. Run the existing conversion
and chapter splitting tools from the guide. The splitter creates INDEX.md.
Fill in the Read when descriptions, ESSENTIALS.md, GLOSSARY.md, AGENTS.md and
any docs/decisions entries before the checks above.

The application repository determines which imports and package boundaries can
be checked mechanically. When a concrete rule is agreed, record the allowed
and forbidden paths, add a focused fixture for each, and put its command in
AGENTS.md. Use the actual app paths when defining that import map.

Verification of the kit
-----------------------

The Node regression suite uses disposable fixtures. The CLI 2.2.6 binary and
the headless 1.18.19 engine were exercised on Linux with scripted local model
responses. Tests covered command dispatch, argument expansion, architecture
loading, model selection and project-root review. The 2.2.6 planner accepted
a plan edit and refused an application-source edit. The 1.18.19 reviewer
reported the same staged, unstaged and untracked changes as Git with the
engine started outside the repository. Check the Windows Desktop UI, the
internal models' behavior and the real app checks on the team's machines.
