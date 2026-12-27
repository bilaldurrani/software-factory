Lead: <chat name> (session <id>) since <YYYY-MM-DD HH:MM>

# Resume note: run <run>, wave <n>

Took over from: <absolute path of the run folder before this one, or "nobody">.
Written <YYYY-MM-DD HH:MM, from `date`>, from scratch. Last line of `LOG.md` at that time: <copy it>.
Older than the end of `LOG.md`? Then do not use it. Where it disagrees with git, git is right.
Model: <checked at HH:MM>. Permission mode: <mode>. The owner is <here | away since ...>.

To take over: no other lead may be running, then put your name on the first line (`handover.md` says how two leads change). Questions for the owner: `<absolute path of DECISIONS.md>`.

## The go
> <the owner's own words, with date and time>

- Covers: <work, by package or plan>
- Production steps it names: <migrations by file, or "none">
- Spending in the plan: <figure, or "none">
- Does not cover: <...>

## Live now
Production: <commit>. Integration branch: <branch> at <commit>, last BATCH GOOD at <commit>, last GATE GREEN at <commit>.

## Branches
| Branch | Worktree | Commit | Level | State | Owed |
|---|---|---|---|---|---|
| <branch> | <path> | <commit> | <low, medium, high> | <built, checked, merged, sent back> | <check, fix> |

May be merged now: <list>. Must not be touched: <branches and worktrees, and whose they are>.

## Order of work
1. <next action, and the brief or hand-back it starts from>

Next low package number: <N>. Shared numbers given out and not merged yet: <list>.

## Waiting for the owner
| Row in `DECISIONS.md` | Question | Recommendation | What waits for it |
|---|---|---|---|

Decided while away, not yet told: <rows, or "none">.

## Traps met
- <what goes wrong, and what to do instead>

## Known to me, in no other file
- <mark each "from memory" or "not checked">
