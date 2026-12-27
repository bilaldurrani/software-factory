---
name: factory-next-task
description: 'Build the next open task of the active plan in one chat: find it, read its spec, write a failing test, build, check, tick it and commit. Use for "continue the plan", "build the next task", or one or two small tasks that do not need the factory.'
---

# Next task

For work where each step needs the last one. Many tasks that can be built apart: `/factory suggest`.

1. **Find it.** `docs/plans/CURRENT.md` (or the place `FACTORY.md` names) points to the checklist. Take the first `[ ]` task whose "Needs first" is done. No checklist: say so and stop, it needs `factory-plan`.
2. **Read** the task's spec and the code it touches before writing. The spec and the checklist disagree, or the task is unclear: ask. Do not plan around it.
3. **Build only this task,** on a branch of its own: `git switch --no-track -c <task> <baseBranch>`. Never on a protected one. A failing test first (`factory-tests`). Use what exists; delete what you replace.
4. **Check.** While building, only the tests that cover the change. Once before the commit: the whole suite and the `package` checks in `factory.config.json`.
5. **Tick and commit together:** `[ ]` to `[x]`, the counter at the top, and the code in one commit: `<type>(<area>): <what a person can now do> [Task 1.1]`.
6. **High risk?** `node tools/factory/level.mjs <base> HEAD`. High: a fresh agent checks it with `.claude/skills/factory/checker-brief.md` before it merges, also when there is no factory running.
7. **Merge** as "The go" in `FACTORY.md` allows: `node tools/factory/batch.mjs gate .` on the last commit, then a pull request, or "Release, step by step" in `FACTORY.md`, whose push step is `git push origin HEAD:<main branch>`. Not covered: leave the branch and say it is ready.

Progress is written in one place, the checklist's counter. When every task is ticked, say so and move the pointer.
