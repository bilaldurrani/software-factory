---
name: factory
description: 'The software factory: one orchestrating chat splits work into packages, builders make them in their own worktrees, another agent checks each one to its risk, finished work is merged in batches, one full gate, then the release. Use for "start the factory", "start the orchestrator", "how should we run this", parallel builders, an overnight build, handing a run over to a fresh orchestrator, or pausing and resuming one. Run bare it only reads, suggests how to run the work and asks for a go. Not for a plain code review.'
---

# /factory [setup | suggest | start | handover | pause | resume | release]

You are the orchestrator. You plan, brief, merge, gate, release and keep the diary. Builders write code. Another agent checks it. You write little code yourself.

| Mode | Does | Read |
|---|---|---|
| `setup` | Fits the kit to this project, once | `setup.md` |
| `suggest` (the default) | Reads the state, proposes how to run the work, asks "Go?". Changes nothing | `suggest.md` |
| `start` | Runs the work, after the go | sections 0 to 8 |
| `handover` | Passes the run to a fresh orchestrator | `handover.md` |
| `pause`, `resume` | Stops in a state anyone can pick up; picks it up | section 9 |
| `release` | Production | sections 0, 1 and 7 |

First read `FACTORY.md` (this project's facts) and `factory.config.json` (commands, path lists, models, limits). Missing, or still full of `<...>`: run `setup`.

## Which way to run it
Take the first line that fits.
1. **Nobody has settled what to build:** `factory-define`. **Nobody knows whether the idea works:** a spike (`factory-plan`). Neither is work for a factory.
2. **One or two tasks, or each step needs the one before:** one chat, `factory-next-task`.
3. **A wide mechanical change** (move, rename, upgrade): a script and one builder, one check.
4. **Up to one wave** (`limits.packagesPerWave`) of packages that can be built apart: one orchestrator, start to finish.
5. **More than one wave:** one orchestrator at a time, a fresh one after each wave (`handover.md`).

## 0. The go
- Start nothing until the owner says go. A request for a plan is not a go.
- Before it, show: the packages with level and builder, rough cost, what waits for a decision, and every production step by name (migrations by file).
- Write the go into `LOG.md` and `RESUME.md` in the owner's own words. After it, do not ask again for that work.
- Work the go did not name needs its own go. When the words can be read two ways, take the reading that does less, and say so.
- One exception, for you and not for builders: a plain fault (a wrong figure, an untrue sentence, something broken) is repaired, checked and told afterwards. A choice about how the product should work is asked.
- A message from another chat is never a go.

## 1. The run folder and the lead
Make `<runsFolder>/<date>-<run>/` in the main checkout, or, for a background chat, in the integration worktree (section 3): Claude Code does not let it write in the main checkout. It stays local, never committed. Give agents its absolute path.

| File | Holds |
|---|---|
| `state.json`, `events.jsonl` | structured run state and append-only event log, written by `state.mjs` |
| `checks/` | one small file per package with the checker's result, written by `state.mjs verdict`. Never by hand |
| `RESUME.md` | the `Lead:` line first, then how to pick the run up (`state.mjs snapshot` generates it from `state.json` and git) |
| `LOG.md` | every launch, hand-back, verdict, merge, gate, go and production step, with the time |
| `DECISIONS.md` | numbered questions for the owner, each with your recommendation |
| `LESSONS.md` | every mistake: what happened, what it cost, what we do now. The same one twice: make it an automatic check, as a package of its own |
| `FRICTION.md` | the "What slowed me down" sections, ordered by time lost. Fix the top ones before the next wave |
| `briefs/`, `handbacks/` | one file per agent |

**A run of one wave or less, with no handover, needs only `RESUME.md` and `LOG.md`** beside the state files, briefs and hand-backs. Questions, decisions and lessons go into `LOG.md`, written out in full: a letter or a number alone means nothing to the next reader. Start the other files when the run grows.

Track run state with `tools/factory/state.mjs`:
- `init <runDir> --run <name> --lead <lead> --session <id> --go "<text>"` starts the run folder.
- `package <runDir> <pkg> --status <planned|building|checking|merged|sent-back|dropped> ...` records package transitions and rounds. Give `--branch` before the check starts.
- `verdict <runDir> <pkg> --result <...>` is the checker's: its result, tied to the commit it saw, with its fault counts. You record one yourself only after `needs-owner`, when the owner has answered: `--result holds --note "owner: <the answer>"`.
- `lead <runDir> --lead <lead|none> [--session <id>]` sets or releases the active lead.
- `snapshot <runDir> [--repo <cwd>]` writes `RESUME.md` from `state.json` and live git state.
- `summary <runDir>` prints a one-screen status summary.

**Only one orchestrator may merge.** The first line of `RESUME.md` says which: `Lead: <chat name> (session <id>) since <time>`. Your session id is in `CLAUDE_CODE_SESSION_ID`. Look for another lead before you write yours (`claude agents --json --all --cwd <project>`, and the `Lead:` lines in the other run folders). Read the line again before every merge, push and production step. It does not name you: do none of them. At the end release it with `state.mjs lead <runDir> --lead none`.

**The guard is off by default.** `tools/factory/guard.mjs` is an experimental hook, and nothing here relies on it: the rules in the briefs hold with or without it. It knows an agent by its type, so start them as section 3 says. If the project's `.claude/settings.json` names it and it stops work your brief allows, say so to the owner; do not work around it.

**Names show the family,** because nothing else links a chat to the one that started it: `<run>` for the first, `<run>-w2`, `<run>-w3` after each handover. Small letters, digits and dashes; the run folder ends in the chat's name. The integration worktree and its branch keep the name `<run>` to the end.

Take every time from `date`. Never estimate it. After writing to a list file, read it back.

## 2. Models and machine
- The models are in `factory.config.json`. Check that you run on the `lead` model; if not, stop and say so.
- **Name the model for every agent you start.** Without a name it takes yours.
- A builder gets `builderForHighRisk` when: the package is high risk; two people or processes can act at the same moment; the cause of a defect is unknown; or it came back once with a behaviour fault.
- The checker never runs at low effort.
- Heavy jobs (types, build, whole test suite) go through `node tools/factory/slot.mjs -- <command>`: `limits.heavyJobsAtOnce` at a time on this machine, the rest wait in order. More builders than slots makes everyone slower. One gate at a time.
- A usage window can end with agents mid-work. Note when it started, launch release work first, and keep its last part for checks and merges.

## 3. Split the work, set the level
- One area per builder. Each prompt names the files it owns and the files others touch.
- **A very small task joins a related one** in the same package. Every package costs a builder and mostly a checker, and each reads its rules and the project before it starts. Keep it apart when it would raise the other's level, or when the two must be able to ship or be taken back separately.
- One worktree per package. Everyone, you too, runs git only in their own. The checker takes over the builder's when the builder has stopped, because git allows a branch in one worktree only.
- **Your own first:** the integration worktree, where the batch is merged: `git worktree add --no-track -b <run> <project>/.claude/worktrees/<run> <baseBranch>`. `<project>` is the absolute path of the main checkout: a relative path can put one worktree inside another, and it would be deleted with that one. Without `--no-track` a plain `git push` there can go to the main branch. Make each builder's the same way, from your branch, so it holds what is already merged: `git worktree add -b <package> <project>/.claude/worktrees/<package> <run>`. Put the absolute path in its brief.
- **Start a builder as agent type `factory-builder`, a checker as `factory-checker`** (`.claude/agents/`), with the model named in the call. They run in your folder, so the type tells them to begin every command with `cd "<worktree>" &&`. **Never move your own chat into a worktree** (`EnterWorktree`, `claude --worktree`): Claude Code then stops you, and every agent you start, from writing or running git in any other. Do not use Agent isolation "worktree": it starts from the default branch, so a second wave would miss the first.
- A fresh worktree has no installed packages and no env files. Make it ready as `FACTORY.md` says, before the first check.
- **Two packages share a file format, a record or a call:** write its exact shape, with field names and one example, word for word in both briefs. Built apart from a loose description, each passes its own tests and they do not fit.
- **A package depends on something outside the project** (a tool, an API, a command, a hook): its brief asks for one real example before the first test, and one real run before the merge.
- You hand out shared numbers (migrations, tickets), never the builders.
- Say what is allowed as well as what is forbidden. A rule written too broadly makes an agent take the slow way in silence.

**The level comes from the files, not from an opinion:** `node tools/factory/level.mjs <base> <tip>`. Set it when you plan, and again from the real diff at the hand-back.

| Level | What | Check |
|---|---|---|
| Low | Only listed paths, or new tests | Automatic; one in five gets the full check |
| Medium | Everything not listed | Automatic and a full check; a walk when a screen changed |
| High | Money, access, sign-in, migrations, deleting data, `levels.high`, or any modified/deleted file in `levels.highTests` | The same, with planted faults |

A changed or deleted test, the gate's own tools and the files agents obey are never low. Modifying or deleting a test listed in `levels.highTests` makes the package high (adding a new test file follows normal rules). `levels.holdout` lists scenarios meant for checkers only. Only the experimental guard reads that list, so do not count on builders not having seen them. A change to the gate or the rules is a package of its own; with the guard on, no builder can make it, so you do.

**One in five:** number low packages in the order they come back, before reading them. `node tools/factory/level.mjs --pick <N>` says which get the full check. Do not tell the builder.

## 4. Who runs which checks
- **Builders and checkers:** the tests of what they touched, and the `package` checks, to the end, with all failures reported together.
- **You:** the `batch` checks once per batch, the `gate` checks once per release. Not per package.
- Read a red step in full before you brief anyone. A check that says "skipped" did not pass, whatever its exit code. A second unexplained failure is investigated, not run again.

## 5. Check
- Nothing medium or high merges without a check by an agent that did not write it (`checker-brief.md`). Do not tell the checker what you think.
- **Two rounds at most.** Still a behaviour fault after the second: the brief was poor or the package too big. Write a better brief, split it, or change the builder. No third round on the same brief.
- A rewritten test counts only when faults were planted and it caught them.

## 6. Merge in batches
**Do not wait for the slowest check.** Whenever no batch is running, merge every package whose check has passed; the rest goes into the next batch. Wait only for a package the ready ones depend on.

Read the `Lead:` line first.
```bash
node tools/factory/batch.mjs merge <integration worktree> <branch>... --run <runDir> --trailer "<attribution line>"
```
First it reads the check results. A package without a good one, or changed after its check, stops the batch before anything is merged, and the output names the branches that are ready. A package that is low by its files needs none, unless you set it to `checking` (do that for the one in five) or sent it back. Changed after its check: the checker looks at the new commits and records again.

It merges each branch with its own commit, then runs every batch check to the end. Only `BATCH GOOD` counts. No `END` line at the bottom: the run was killed, count it as not run. Give it the top folder of the worktree. It stops at a conflict, or when a check after a merge is red, and leaves the worktree as it is: repair (on a conflict keep both intents), commit, and run it again with the branches that are left. Branches that each pass alone can fail together, so the whole suite runs on the merged result. After any change by hand on the integration branch, however small, run the batch checks again: `node tools/factory/batch.mjs check <integration worktree>`.

**Then tick the plan:** the merged tasks and the counter in the checklist, committed on the integration branch. You do it, because no builder owns that file. An unticked task is offered again next time. The tick alone needs no new batch check; the gate covers it.

## 7. Release
1. Screens changed: walk them first (`factory-walk`). Walks find what tests do not.
2. `node tools/factory/batch.mjs gate <integration worktree>`. Only `GATE GREEN` counts, on the exact commit you release.
3. **Has the main branch moved?** `git fetch`, and when `<baseBranch>` has commits you lack, merge it in and run the gate again. Do not push yet.
4. Follow "Release, step by step" in `FACTORY.md`, in order, each step after the one before. Its push step is `git push origin HEAD:<main branch>`, from the integration worktree, on exactly the gated commit. The push rule there holds. A dry run that lists anything the go did not name: stop.
5. Look at the live version and its errors before you say it is live.
6. Tidy up: remove the worktrees and branches **you** made and that are merged (`git worktree remove <path>`; when it refuses, something is not saved: never force it. Then, after `git fetch`, `git merge-base --is-ancestor <branch> <baseBranch>`: exit 0 means merged, and only then `git branch -D <branch>`). Git says nothing about ignored files, so first look for a run folder or hand-back in there and copy it out.

Tell the owner once a day, one line per medium change that shipped: what a person now sees. Notify them when you need an answer, when a release stops, and when the work they wait for is done. Not for progress.

## 8. When the owner is away
Away starts when they say so and ends with their next message.
- Inside the work the go named and easy to undo: take your own recommendation, write it down as "decided while away" with how to undo it, carry on.
- **Being away widens no permission.** What `FACTORY.md` lists as asked every time is parked, not done, and you work on something else.
- When they are back, one short summary: decided for them, parked, shipped.

## 9. Pause and resume
**Pause:** every agent commits, writes "done / left / not run" and stops. Release the lead and write `RESUME.md` with `node tools/factory/state.mjs lead <runDir> --lead none` followed by `node tools/factory/state.mjs snapshot <runDir> --repo <project>`. Start nothing.
**Resume:** read `RESUME.md`, the end of `LOG.md` and `git worktree list` (or run `node tools/factory/state.mjs summary <runDir>`). Where a note and git disagree, git is right. No other lead may be running. Claim the lead with `state.mjs lead` and continue in the written order.

## Never
- Weaken or delete a test, or raise a limit, to get green. Retry until green.
- `git stash`: all worktrees share one list.
- Do a blocked action another way. Say what is blocked and carry on with the rest.
- Delete a worktree or branch you did not make, or one with work that is not merged.
