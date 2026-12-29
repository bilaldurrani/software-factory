# `handover`: pass the run to a fresh orchestrator

A long chat forgets. Its context is cut and summarised, and only what is in a file survives. So a fresh orchestrator takes over after each wave.

## When
Whichever comes first: the wave is done, about `limits.packagesPerWave` packages are merged, or your context was cut for the third time.
- **Only at a safe point:** every package merged or sent back, no builder, checker or gate running, and a clean git working tree. Subagents report to the chat that started them, so a new chat would never hear from them.
- **Only for work the go covers.** Nothing covered is left: end the run instead.

## Default handover (works with any agent)

The state script writes `RESUME.md` directly from `state.json`, `events.jsonl` and git, so nothing depends on memory.

**1. Old: finish clean.** Confirm every package is merged or sent back and `git status` is clean in the integration worktree.

**2. Old: release the lead and write the snapshot.**
```bash
node tools/factory/state.mjs lead <runDir> --lead none
node tools/factory/state.mjs snapshot <runDir> --repo <project>
```
`snapshot` writes `<runDir>/RESUME.md` with the current branch, HEAD commit, open worktrees, package table, and the owner's go. Check `RESUME.md` once and note any open questions in `DECISIONS.md`.

**3. New: start a fresh session.** Open a new chat and point it at `<runDir>/RESUME.md`.

**4. New: verify against git, claim the lead, run a trial.**
- Compare `RESUME.md` with `git status`, `git log -n 5`, and `git worktree list`. Where a note and git disagree, git is right.
- Claim the lead:
  ```bash
  node tools/factory/state.mjs lead <runDir> --lead <run>-w<n> --session <id>
  ```
- Run one small package through brief, build, hand-back, check, and merge to the integration branch before touching production.

## Optional: unattended handover with `claude --bg`

When you want the old Claude Code chat to spawn and verify the next one without you in the loop (needs a version of Claude Code with `claude --bg` and inter-chat messages):

**1. Old: snapshot and cold-read.** Run `node tools/factory/state.mjs snapshot <runDir> --repo <project>`. Optionally give a fresh agent only the path of `RESUME.md` and ask: What is next? What may I merge? What must I not touch? What waits for the owner? What did they approve? Fix any gap before spawning the new lead.

**2. Old: start the new chat.**
```bash
claude --bg --name <run>-w<n> --model <lead model> --permission-mode <same as yours, never wider> "Use the skill factory, file handover.md: you are the new orchestrator. Do not call EnterWorktree. Make your run folder in <absolute path of the integration worktree>/<runsFolder>/. Then read <absolute path of RESUME.md>. Merge nothing, start no builder, push nothing and open no pull request unless FACTORY.md and the go allow it. Wait for my first message, then reply with your read-back."
```
- Start it from the main checkout. Claude Code does not let a background chat write there, only in worktrees below it. So its run folder is in the integration worktree, and it reads yours by absolute path.
- It must not enter a worktree itself. Claude Code would then stop it, and every builder it starts, from writing in any other.
- Do not switch these protections off, and do not give it wider permissions than you have.
- `claude agents --json` shows it runs; `claude logs <id>` shows it is not waiting on a question. Then send it the first message by name.
- The run folder goes when the integration worktree is removed. Git does not see it, so copy it out first.

**3. New: check, then read back.** Compare `RESUME.md` with git. Reply once with: your run folder, your session id, every commit you found, your next three actions, what you may not do, and all your questions in one list.

**4. Old: correct and answer.** Repeat once if needed.

**5. The lead changes.** Old releases the lead (`node tools/factory/state.mjs lead <runDir> --lead none` and marks `Lead: handed to <name> (session <id>) since <time>`). New confirms it is named, claims the lead in `state.mjs`, and runs one small trial package before touching production.

**6. Take it back (before the trial passes).** If the new chat fails to start, stalls on a question, sends no read-back in about 15 minutes, reads back wrong twice, or fails the trial:
1. `claude stop <id>`, and confirm it is gone. Not gone: do not take the lead; say so.
2. Put your name back as lead in `state.mjs` and `RESUME.md`.
3. Look in git for anything half done, tell the owner, and work on.

## Questions to the old lead
It is a help, not the record: its own memory was cut too.
- New: one batch of questions, not one at a time. Each makes the old chat read its whole context again.
- Old: label every answer **"in `<file or commit>`"**, **"from memory, check it"** or **"I do not know"**. Never guess.
- New: write each useful answer into your own `RESUME.md`.

**When it does not know:** check the files and git history; then run a check that settles it; then, if it is about what the owner wants, add a row in `DECISIONS.md`; otherwise take the choice that is easy to undo and write it down as an assumption. **Nothing that cannot be undone rests on an unknown.**

## Several orchestrators side by side: next, not tested yet
Do not start this without the owner's yes to trying it. It saves time, not memory, and on one machine with one merge line finished work only waits. Suggest it when all four hold: more than about two waves are left; two areas share no files or tables; finished work is not already queueing for checks; the usage allowance covers another lead and its builders. Then one main orchestrator keeps the plan, all merges, the gate and the release; the others each own an area and hand over a branch.
