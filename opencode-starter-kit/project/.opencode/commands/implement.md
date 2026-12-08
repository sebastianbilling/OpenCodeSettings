---
description: "Build a small task or implement a medium plan. Usage: /implement <task> or <plan-name> [step]"
agent: build
---
Request: $ARGUMENTS

Accept a saved plan name and an optional numeric step. When given a small task description instead, follow the Small route in AGENTS.md directly. If a request refers to a missing plan or step, report it before editing. If discovery shows a larger scope, return the route and the reason before changing code.

For a saved medium plan, run `node tools/check-plan.mjs .opencode/plans/<name>.md --ready --size medium --check-sources`. Read the requested step, or work through the plan in order if no step was specified. If the plan is large, direct the user to /split-plan. For a free-form plan created with the previous kit, ask the planner to preserve its decisions and step numbers while moving it to the new format.

Before editing, name the relevant architecture file and section (or the explicit gap), affected files, observable result and exact verified check. Respect decisions that supersede a chapter. Implement the selected scope, check each step, and apply the Electron verification matrix. Report changed files, checks actually run and their results, and anything left for the local smoke test. Switch sessions when the unit of work changes or the accumulated context gets in the way.
