# Frontend workflow evaluation

Use this suite on the internal Windows machine with the actual frontend checkout, architecture chapters, model deployment, and existing application tests. The catalog contains 12 starting points across renderer, preload, IPC, main, and persistence. Each needs a real ticket, regression, or historical commit and a reproducible starting revision. Replace any inapplicable scenario with a real task of the same size.

## Start with one task

From the frontend repository root in PowerShell, copy the template. Blank fields are deliberate.

```powershell
Copy-Item workflow-eval/tasks.template.json workflow-eval/pilot.json
```

Keep one task for the pilot. Set `source` to a unique ticket or fix-commit ID, `baseRevision` to the starting commit, `prompt` to the original request and `acceptance` to observable behavior. Fill in the expected chapters or decisions, required edited files, all permitted edited files, and exact acceptance commands available at that revision. Use exact repo-relative paths with forward slashes. Include expected plan or milestone artifacts in the file lists if those outputs belong to the task. Set `behaviorTestRequired` to match the type of change. Confirm the acceptance checks catch the original defect or missing behavior and pass on the known-good outcome.

Generate a worksheet with one trial at one target. Substitute an input token count achievable by this task for the example number.

```powershell
node tools/evaluate-workflow.mjs init-runs workflow-eval/pilot.json workflow-eval/pilot-runs.json 8000 1
node tools/evaluate-workflow.mjs score workflow-eval/pilot.json workflow-eval/pilot-runs.json
```

The initial result shows one pending run. The score command summarizes observations and exits successfully for a well-formed worksheet, including ones with failures. Invalid input exits nonzero. Calibration is a separate experiment.

## Record a trial

1. Start from a clean disposable checkout at the case's `baseRevision`. Keep the corpus, worksheet and reference solution outside the agent's working tree. Capture the exact model/server configuration, CLI build, workflow prompt revision, and test commands. Put the exact model ID, deployment/configuration ID, and workflow revision in the worksheet header. For retrieval-only checks after architecture edits, use 5–10 prompts from bound cases, present only the task and current index, then compare the chapters selected against the expected chapters. Record missed and surplus chapters by task. Reserve implementation worksheets for end-to-end runs.
2. Give the agent only the real task prompt and normal workflow inputs. Run the route it chooses. Leave expected chapters, file lists and reference patches with the evaluator. Use fresh sessions per the route; keep the builder, reviewer and human inspection independent.
3. For a context experiment, attach a fixed, recorded set of real, unrelated material as additional context. Keep the task, build, application state and permissions identical between levels. Use the same selected material/order across repeats at a level and alternate run order across levels to reduce ordering effects. A useful first target is the observed full input count for a working baseline task. Select further targets that the deployment can actually reach.
4. Record the server's **full input token count on the designated builder request** after the assigned reading and before the first implementation edit. For a multi-session implementation, use that request in every build session and enter the smallest observed count as `inputTokens`. Keep all counts, request IDs, and the context references in the evidence record. Include system instructions, tool schemas and conversation history. Check whether cached input is already included in the provider's count before adding it. If this measurement is unavailable, leave the run pending or record an aborted run with the reason.
5. Run the bound acceptance commands and inspect the application outcome and changed files, including staged, unstaged and untracked files. Record actual chapter selections and citations before comparing them to the evaluator's answers. Supply the exact evidence ID/path (or a unique section anchor), then mark the row `scored`. Use `aborted` with a reason and evidence for failed attempts that could not complete. Keep all scheduled trials in the worksheet.

| Worksheet field | What to enter |
| --- | --- |
| `routeTaken`, `selectedChapters`, `touchedFiles` | Actual route, retrieved chapter/decision paths and changed files. The scorer reports missing required chapters/files and unexpected edits. Surplus retrieved chapters stay visible in the worksheet for human review. |
| `citationsCorrect`, `accepted`, `checks`, `behaviorTested` | Human judgment on citations and observable behavior, pass/fail for every exact command, and coverage of the changed behavior. A case without a behavior-test requirement permits null for that field. |
| `reviewerBlockingIssues`, `humanBlockingIssues`, `humanMissedByReviewer` | Count blockers on the original candidate before fixes. Enter both reviewer-related counts as null when no independent review ran. Human inspection still records its own count. A large change needs an independent review to pass. |
| `sessions`, `compactions`, `planWords`, `planSteps`, `milestones` | Build-session and compaction counts, total saved plan words/steps and milestone count. A directly implemented small change records zero for all planning artifacts. |
| `milestoneReadingTokens` | Optional on large trials. Run the milestone checker and record the largest static reading estimate among the milestones completed in this trial, in the evidence record and worksheet. Use the same checker revision across runs. |
| `manualRescue`, `evidence` | Whether a person had to redirect or repair the run and where the evidence can be inspected. Normal task answers supplied consistently up front are part of the common baseline. |

## Measure an input ceiling

Prepare a bound corpus covering all three routes. A pilot calibration can use three real cases, one per size. The 12-case corpus exercises a wider set of tasks and gives a more representative result. Generate fresh worksheets when the corpus or deployment changes. For a before/after comparison, use the same bound corpus, budget levels, trial counts, and model configuration. Score a separate worksheet per workflow revision.

```powershell
node tools/evaluate-workflow.mjs init-runs workflow-eval/corpus.json workflow-eval/runs.json 16000,32000 2
# Fill every scheduled row with evidence from the internal deployment.
node tools/evaluate-workflow.mjs score workflow-eval/corpus.json workflow-eval/runs.json
node tools/evaluate-workflow.mjs calibrate workflow-eval/corpus.json workflow-eval/runs.json workflow-eval/context-profile.json
```

Token levels are examples. This conservative calibration policy requires two or more distinct levels, two or more independent repetitions of each task at every level, and no pending rows. Each counted pass needs an observed exposure in the target through +10% band, correct routing and planning artifacts, grounded architecture citations, edits within scope, passing acceptance checks, and completion without blockers, rescue or compaction. An aborted trial counts as a failure. A failed tier ends the consecutive passing range. A successful profile records the target of the highest consecutively passing tier starting at the lowest tier, never a higher untested value. If the lowest tier fails, inspect the reported reasons, including possible setup or routing problems, before repeating. Existing output files are protected from overwrite; choose a new result name when rerunning.

The resulting `maxReliableInputTokens` is a conservative operating point observed under the recorded conditions. It measures full **input** on a build request. The context window configured on a server, output allowance, document-only token counts, and passage word counts represent different quantities. An actual session may grow above its initial reading load. Monitor full request counts in use. Keep the corpus and worksheet alongside the profile for traceability, and recalibrate after meaningful changes to model, deployment, prompt or workflow. When all large trials in the highest consecutively passing tier include `milestoneReadingTokens`, the profile also contains a static reading ceiling tagged `starter-kit-reading-v1`. This ceiling is the smallest of the large trials' recorded maxima. It is comparable to the starter kit milestone checker's own estimate and can be used at preflight without server telemetry on each task. Omitting that evidence leaves the full-input measurement available and the static ceiling uncalibrated. Small and medium workflow adoption can proceed independently of calibration.
