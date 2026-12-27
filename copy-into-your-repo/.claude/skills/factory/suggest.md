# `suggest`: read the state, propose how to run the work

Read-only. Start no agent, change no file. It ends with one question: "Go?"

## Read, in this order
1. **Running chats:** `claude agents --json --all --cwd <project>`, and every `Lead:` line in the run folders (`runsFolder`, here and in each folder of `git worktree list`). A lead that is running: say who. The answer is then to work through that chat or hand over from it, never to start a second one.
2. **Git:** `git status --short`, `git worktree list`, `git branch --no-merged <baseBranch>`. Say so when the local copy is behind the remote.
3. **The last run:** the newest `RESUME.md` whole, and only the end of its `LOG.md`. A resume note older than the last log lines is out of date: say so and do not plan from it.
4. **The work:** the active plan's open tasks, open rows in `DECISIONS.md`, open tickets, and anything in the "kept for later" list that has come due. Nothing open: say so and ask what to build (`factory-plan`).
5. **The machine:** the newest gate result and the commit it ran on, free memory, how much of the usage window is left if you can tell.

Where a note and git disagree, git is right, and you report the note.

## Work out the play
1. The first line that fits under "Which way to run it" in `SKILL.md`.
2. Split the first wave into packages. Level from the paths it will touch, builder from section 2.
3. List what the go must name: production steps, migrations by file, spending with a figure, each high-risk change.

Rough cost: from your own past runs. None yet: say that you cannot estimate it, give the number of agents, and measure the first wave.

## The answer: one screen
```
Where things stand: <two or three lines: what is live, what is open, who leads>
The play: <define | spike | one chat | one orchestrator | hand over>, because <the line that decided it>

First wave
| Package | Area | Level | Builder | Check |

Cost and time: about <...> (estimate)
Needs a decision first: <or "nothing">
Production steps the go would cover: <or "none">
Out of date: <notes that disagree with git, or "nothing">

Go?
```
After the go: write it down word for word, then `start` or `handover`. The owner is away: the answer waits. Being away is not a go.
