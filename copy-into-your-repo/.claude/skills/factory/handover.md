# `handover`: pass the run to a fresh orchestrator

A long chat forgets. Its context is cut and summarised, and only what is in a file survives. So a fresh orchestrator takes over after each wave.

Needs Claude Code's background chats (`claude --bg`) and messages between chats, so a recent version. Without them, open a new chat yourself and paste the message of step 3.

## When
Whichever comes first: the wave is done, about `limits.packagesPerWave` packages are merged, or your context was cut for the third time.
- **Only at a safe point:** every package merged or sent back, no builder, checker or gate running. They report to the chat that started them, so the new one would never hear from them.
- **Only for work the go covers.** Nothing covered is left: end the run instead.

## The steps
**1. Old: write `RESUME.md` from scratch** with `resume-template.md`, every commit read from git. Mark what you did not check "not checked".

**2. Old: cold-read test.** A fresh agent gets only the path of `RESUME.md` and answers: What is next? What may I merge? What must I not touch? What waits for the owner? What did they approve? Each wrong or missing answer is a gap in the file. Fill it.

**3. Old: start the new one.**
```bash
claude --bg --name <run>-w<n> --model <lead model> --permission-mode <same as yours, never wider> "Use the skill factory, file handover.md: you are the new orchestrator. First call EnterWorktree with the name <run>-w<n> and make your run folder there. Then read <absolute path of RESUME.md>. Merge nothing, start no builder, push nothing and open no pull request unless FACTORY.md and the go allow it. Wait for my first message, then reply with your read-back."
```
- A background chat cannot write in the main checkout, so it keeps its own worktree and run folder, and reads yours by absolute path.
- Do not switch that protection off, and do not give it wider permissions than you have.
- `claude agents --json` shows it runs; `claude logs <id>` shows it is not waiting on a question. Then send it the first message by name.
- `claude rm <id>` deletes a chat's worktree, run folder included, and old worktrees can be swept away without a question. Git does not see the run folder, so it does not protect it: copy the folder first.

**4. New: check, then read back.** Compare the file with git. Reply once with: your run folder, your session id, every commit you found, your next three actions, what you may not do, and all your questions in one list.

**5. Old: correct and answer.** Repeat once if needed.

**6. The lead changes.** Old: your line becomes `Lead: handed to <name> (session <id>) since <time>, run folder <path>`. From now on you only answer. New: confirm it names you, then write `Lead: <you>` in your own file. You lead only while **both** lines name you. The integration branch and its worktree are yours from now on; make new package worktrees from that branch.

**7. New: trial.** One small package through everything: brief, build, hand-back, check, merge to the integration branch. Until that worked, nothing goes to production.

**8. Old: stop.** The new one tells the owner its name and how to open it (`claude attach <id>`).

## Take it back
Before step 8 only: the new one does not start, stands still on a question, sends no read-back in about 15 minutes, reads back wrong twice, or fails the trial.
1. `claude stop <id>`, and confirm that it is gone. Not gone: do not take the lead; say so.
2. Put your name back on your own `Lead:` line. That alone ends the other's lead.
3. Look in git for anything half done.
4. Tell the owner and work on.

A usage limit stops both chats and is not a failure: look again after it resets. The old one is gone after step 6: the new one works on from the files.

## Questions to the old one
It is a help, not the record: its own memory was cut too.
- New: one batch of questions, not one at a time. Each makes the old chat read its whole context again.
- Old: label every answer: **"in `<file or commit>`"**, **"from memory, check it"** or **"I do not know"**. Never guess.
- New: write each useful answer into your own `RESUME.md`.

**When it does not know:** the files and git history; then a check that settles it (run the test, compare the branches); then, if it is about what the owner wants, a row in `DECISIONS.md`; otherwise the choice that is easy to undo, written down as an assumption. **Nothing that cannot be undone rests on an unknown.**

## Several orchestrators side by side: next, not tested yet
Do not start this without the owner's yes to trying it. It saves time, not memory, and on one machine with one merge line finished work only waits. Suggest it when all four hold: more than about two waves are left; two areas share no files or tables; finished work is not already queueing for checks; the usage allowance covers another lead and its builders. Then one main orchestrator keeps the plan, all merges, the gate and the release; the others each own an area and hand over a branch.
