# OpenCodeSettings

The frontend starter kit configures OpenCode for an Electron application whose architecture is maintained in Markdown. Use a fresh Build session for local fixes, a compact plan for changes within one subsystem, and milestones for work that crosses boundaries.

[Install or update the frontend kit](opencode-starter-kit/README.txt) · [Project workflow and Electron checks](opencode-starter-kit/project/AGENTS.md) · [Run a local workflow evaluation](opencode-starter-kit/project/workflow-eval/README.md)

To test the kit from this checkout in PowerShell:

```powershell
Set-Location .\opencode-starter-kit\project
node --test tools/check-plan.test.mjs tools/check-architecture.test.mjs tools/check-milestones.test.mjs tools/evaluate-workflow.test.mjs
```

To use it on a feature, apply the kit to the frontend application checkout and fill in the project's architecture, model IDs and verified test commands. The installation guide includes checks for CLI 2.2.6 and the Desktop 1.18.19 engine.
