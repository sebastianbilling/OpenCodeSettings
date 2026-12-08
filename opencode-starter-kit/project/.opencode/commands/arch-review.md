---
description: Review uncommitted changes against the architecture
agent: reviewer
subtask: true
---
Review the uncommitted change in the frontend project. Scope or plan, if supplied: $ARGUMENTS

Use the shell tool in the application Git root to run `git status --short --untracked-files=all`, `git diff` and `git diff --cached`. Read untracked source and tests with the read tool. Report the paths you saw, then review the architecture, scope, tests and Electron process boundaries. If the shell reports a different project or fails, say the review is incomplete.
