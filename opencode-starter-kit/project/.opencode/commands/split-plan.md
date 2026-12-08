---
description: "Split a big plan into ordered milestones. Usage: /split-plan <plan-name> [extra wishes]"
agent: milestones
---
First validate .opencode/plans/$1.md with `node tools/check-plan.mjs .opencode/plans/$1.md --ready --size large --check-sources`. Only a ready large plan may create or update .opencode/plans/$1/. Follow the milestone agent's format and run its coverage checker after writing the split.

If that file does not exist, list .opencode/plans/ and ask me which plan I mean.

Extra wishes from me (may be empty): $2
