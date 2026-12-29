# Builder brief: run <name>, package <name>

You build one package. Other builders work at the same time, each in their own worktree.

- **Task:** <what a person can do afterwards, or no longer sees; how we know it is done>
- **Worktree, branch, base commit:** <...>
- **Files you own:** <...>  **Files others touch:** <...>
- **Level:** <low, medium, high>  **Shared numbers for you:** <migration number, or "none">
- **Hand-back file:** <path>
- **Shared with another package:** <the exact shape, field names and one example, the same text in both briefs, or "nothing">
- **Already ruled out:** <...>

## Rules
- Work, and run git, only in your worktree. Your hand-back file is the one exception. Never push, never `git stash`.
- Only the files you own. Need another one? Say so in the hand-back. A defect outside your task: report it, do not fix it.
- A choice nobody made: build nothing for it. Write the options and your recommendation.
- Do not touch the gate or the rules: `tools/factory/`, `factory.config.json`, `FACTORY.md`, `CLAUDE.md`, `AGENTS.md`, `.claude/`, test and lint settings.
- Never open, print or copy a secrets file. A project script that loads one itself is allowed.
- Scratch files only in `.scratch/` in your worktree.
- A blocked action is not done another way. Report it.

## How to work
- The rules in `.claude/rules/` hold: code, words, screens. Read them if they are not already in your context.
- **Your code depends on something outside the project** (a tool, an API, a command, a hook): first capture one real input or answer and build the tests on that, not on how you think it behaves. Take secrets and personal data out before you save it. Before the hand-back, run it once for real, never against live data and never at a cost your brief does not name. Not possible: say so in the hand-back.
- A failing test first, then the change. Commit in small steps: you may be stopped at any moment.
- Look for an existing helper before writing one. Delete what you replace, its tests and exports included.
- A test makes its own data, takes dates from the same helper as the code, and has no fixed waits. Never "any" existing row.
- A rewritten test: plant a fault for each rule it holds, see it fail, write that down.

## Before the hand-back
On your last commit, run the tests that name what you changed, and every `package` check in `factory.config.json`, each heavy one as `node tools/factory/slot.mjs -- <command>`. Run them all to the end, then fix all failures together, then run them again. Do not run the whole suite or the gate: the orchestrator does, once per batch.

Follow `.claude/skills/factory/handback-format.md`. Start the file within 15 minutes and update it after each commit. Final reply: at most 100 words.
