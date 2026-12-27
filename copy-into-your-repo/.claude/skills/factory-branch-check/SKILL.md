---
name: factory-branch-check
description: 'Is this branch ready to merge? Run the project checks, then read the diff against four short lists (data, tests, safety, housekeeping). Use for "review the branch", "is this ready", or before a merge outside a factory run. It checks the rules; for a bug hunt use a code review.'
---

# Branch check

1. **Machines first.** `node tools/factory/level.mjs <base> HEAD`, then every `batch` check, all to the end: `node tools/factory/batch.mjs check .`
2. **Then read** `git diff $(git merge-base HEAD <base>)` against four lists:

**Data:** each schema change is a new migration with its way back; safe on rows that exist; nothing dropped that running code still reads; a change of state that involves money runs in one transaction.
**Tests:** new behaviour has a test that goes red without it; no assertion weakened, no limit raised.
**Safety:** access is decided on the server; no secret in code, logs or tests; no internal error text to a user; no personal names.
**Housekeeping:** nothing committed that should not be (scratch files, env files, build output); what was replaced is deleted; every ticked task has its code in the diff.

3. **Report:**
```
Branch check: <branch>, level <level>
Data: PASS | WARN | BLOCK  <finding, file:line>
Tests: ...   Safety: ...   Housekeeping: ...
Overall: READY | FIX FIRST
To do, most important first: ...
```
A high-risk branch is not ready on this alone: it also needs `.claude/skills/factory/checker-brief.md`, by an agent that did not write it.
