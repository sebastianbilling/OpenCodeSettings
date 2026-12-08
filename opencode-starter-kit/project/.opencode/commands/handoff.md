---
description: Write a status note so a fresh session can continue the work
agent: build
---
Use this at a unit-of-work boundary, or when older conversation context interferes with the next change. If the plan or overview already suffices, point to the exact next step there.

Otherwise write .opencode/handoff.md (replace it if it exists) so a fresh session can continue. Include:

- Task and goal, with the plan and milestone if present.
- Finished work, commits and files changed.
- Uncommitted work, checks actually run and remaining failures.
- The next action, its architecture sources and acceptance check.
- Decisions and pitfalls the next session needs.

Use at most 300 words. Give the user the instruction to start a fresh session and read .opencode/handoff.md.
