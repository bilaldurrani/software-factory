---
name: factory-full-review
description: 'Review the whole codebase: many cheaper reviewers read one slice each, a stronger agent tries to disprove every serious finding, one writes the report. Use only when the user asks for a full or whole-codebase review. It starts many agents, so it states the number and rough cost and waits for a yes.'
disable-model-invocation: true
---

# Full review

1. **Pin the code.** A worktree at a fixed commit, so the code does not move under the reviewers.
2. **Prove that everything is covered.** Divide the tracked files into slices of at most about 15,000 lines, plus a few reviewers that look across all slices (security, data, tests, errors, performance, unused code). List every file with its slice. A file without one: stop and fix the split.
3. **Write one context page:** what the product is, what is decided, what is known. Without it, half the findings are things you chose on purpose.
4. **Say the number of agents and the rough cost. Wait for a yes.**
5. **Review.** One builder-model agent per slice, read-only: no builds, no database, no fixes. Each finding: file and line, what goes wrong for whom, how sure, how bad (P0 to P3).
6. **Disprove.** One checker-model agent takes the P0 and P1 findings and tries to show that each is wrong. Only what survives is in the report.
7. **Report:** ten things to do first, then the rest by area, what was not covered, and what changed since the last review.
8. Check two of the serious findings yourself. Ask which ones become tickets; file none without that answer. Remove the worktree.
