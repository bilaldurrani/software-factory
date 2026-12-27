# FACTORY.md: the facts of this project

`/factory setup` fills this in with you. The skills read it; they hold no project facts themselves. Machine-readable facts (commands, path lists, models) are in `factory.config.json`.

A line still between `<` and `>` is not answered yet. An agent that needs it asks; it does not guess.

## The owner
The person who gives the go and makes the product choices: <role>. How to reach them when something is needed: <push notification, chat, ...>.

## The go
- Nothing starts (no agent, no batch) before the owner says go. A request for a plan is not a go.
- A go covers the work it names, all the way to: <a finished branch | production>.
- A push of a feature branch: <no question | ask>. A push of the main branch: <ask every time>.

## Asked every time, whatever the go says
- a change to production data or production settings
- a migration the go did not name
- anything that could lose: <real accounts, customer files, ...>
- spending above the figure in the plan (cloud, AI calls, paid services)
- a different AI model inside the product
- a force push, a history rewrite, deleting a remote branch
- <yours>

## Release, step by step
1. <gate green on the release commit>
2. <preview or staging build green>
3. <migrations: dry run, compare with the list in the go, apply, dry run again>
4. <push or deploy>
5. <how to see that the new version is live, and where errors show>

If the live site breaks after a release: <revert commit through the gate | roll back on the host>.

## Data and secrets
- Never open, print or copy: <.env files>. Running a project script that loads them itself is allowed.
- Test database: <how a throwaway one is made>. Never point a test at: <...>.

## How a new worktree is made ready
A fresh worktree holds only what is in git: no installed packages, no env files. Run in it, before anything else:
1. <npm ci | pip install -r requirements.txt | ...>
2. <how it gets its test settings, without copying production secrets>

## Where things live
The skills write to these places. Change a path here and they follow it.

| What | Where |
|---|---|
| Rules every agent follows | `CLAUDE.md` or `AGENTS.md` |
| How the code is laid out | <docs/architecture.md> |
| Which plan is active | `docs/plans/CURRENT.md` |
| Plans | `docs/plans/<name>/CHECKLIST.md` |
| Tickets | `docs/tickets/todo/`, then `docs/tickets/done/` |
| Kept for later | `docs/LATER.md` |
| Decisions | `docs/DECISIONS.md` |
| Finding the spec | `docs/define/<name>/` |
| Personas | `docs/PERSONAS.md` |

## Roles a tester plays
| Role | How to sign in locally | What they come to do |
|---|---|---|
| <customer> | <...> | <...> |

## Traps
- <what goes wrong here, and what to do instead>
