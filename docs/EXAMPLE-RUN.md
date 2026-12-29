# Example run: Wave 1 of `v2-hardening`

This is a real run of the Software Factory building its own v2 upgrade on this repository. Every figure below comes from that run.

## The wave

Four packages ran in parallel in isolated git worktrees branched off `v2-hardening`. Each package had its own builder and an independent checker that never saw the builder's reasoning.

| Package | Scope | Risk | Rounds | Planted faults caught | Outcome |
|---|---|---|---|---|---|
| `p1-batch` | `batch.mjs` hardening | High | 2 | 3 / 3 | Merged |
| `p2-level-slot` | `level.mjs` + `slot.mjs` | High | 1 | 4 / 4 | Merged |
| `p3-guard` | `guard.mjs` + `.claude/settings.json` | High | 2 | 5 / 5 | Merged |
| `p4-state` | `state.mjs` | Medium | 2 | 3 / 3 | Merged |

**Totals:** 4 packages, 15/15 planted faults caught by unit tests, 3 real defects caught by the independent checkers before merge.

## Three real bugs caught before merge

Every builder handed back a branch where its own test suite was 100% green. The independent checkers tried to break each branch and found three real bugs that the builders' tests missed:

1. **`p1-batch` (HIGH) — config tamper check ran before the merge:**
   `batch.mjs merge` checked `factory.config.json` on `HEAD` *before* merging the incoming branch. An incoming branch (`evil-pkg`) could delete `baseBranch` and weaken `checks`, get committed, and bypass the tamper guard from then on.
   **Fix:** Round 2 (`d73e956`) checked the merged result against the base config and added 2 regression tests.

2. **`p3-guard` (HIGH) — holdout guard checked only `worktreeRoot`:**
   Guard 4 computed holdout paths relative to `worktreeRoot` alone. A builder working in `.claude/worktrees/pkg-1` could `Read` holdout tests through the main checkout path (`mainRepoRoot`), and `guard.mjs` returned `{ allow: true }`.
   **Fix:** Round 2 (`d7a4bfb`) checked paths against both `worktreeRoot` and `mainRepoRoot`, with regression tests.

3. **`p4-state` (BUG) — crash on a 0-commit repository:**
   `state.mjs snapshot --repo` crashed in `inspectGit` when pointed at a repository with an unborn `HEAD` (0 commits).
   **Fix:** Round 2 (`bc61d0e`) handled unborn `HEAD` cleanly and added a regression test.

**What this run missed:** later reviews ran the guard together with the other scripts, the way a real run does, and found that it locked out the real lead and could stop builders after a handover. Each package had been tested alone. So the guard now ships switched off, and the checker's brief asks for one test through both packages when they depend on each other.

## Merged gate result

- **Merges:** 4 / 4 branches merged onto `v2-hardening` with zero conflicts.
- **Full test suite on the merged commit:** **71 / 71 tests passed (0 failed)** in **17.7s** (27 original selftests + 44 new tests).
