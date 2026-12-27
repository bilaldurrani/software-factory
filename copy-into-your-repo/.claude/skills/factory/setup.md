# `setup`: fit the kit to this project

Once per project. You fill in `FACTORY.md` and `factory.config.json`, and add three lines to `.gitignore`. No agent, and no commit before the owner's yes.

## 1. Read before asking
Find out what the repository already says: `CLAUDE.md` or `AGENTS.md`, the readme, the package file and its scripts, the CI workflows, the folder tree, the migrations folder, the last 50 commits, how it is deployed.

## 2. Fill in what you can prove
- **checks:** use the project's own commands. `package`: fast ones a builder runs alone (types, lint of what changed). `batch`: everything that can break when branches meet (types, lint, whole test suite). `gate`: batch, plus build, database tests, and whatever CI runs. Give a check `mustPrint` when its tool can exit 0 without having run, for example `"mustPrint": "[1-9]\\d* passed"`.
- **Run each command once** on the current main branch, through the slot script. One that is already red goes to the owner now: a gate that starts red teaches everyone to ignore it.
- **levels:** each one is a list, also with one entry: `["db/migrations"]`.
- **levels.high:** the paths for money, access and sign-in, permissions, migrations, deleting data, anything that sends to real people, prompts of AI features, deployment. Show the owner the list.
- **levels.low:** start with documents only. Add a path when a few weeks show it is safe.
- **levels.neverLow:** the package file, test settings, lint settings, CI.
- **protectedBranches, baseBranch:** from git.

Test the lists on real history: run `node tools/factory/level.mjs <commit>~1 <commit>` on up to ten recent changes (not the very first commit: it has nothing before it). The warning that an old commit holds no config is expected here. A payment change that comes out medium means a path is missing.

## 3. The coding rules
`factory-code.md` and `factory-words.md` in `.claude/rules/` load in every session of this project, also outside the factory. `factory-screens.md` loads when Claude works with a screen file. Compare them with `CLAUDE.md`, `AGENTS.md` and the code. Two rules that contradict: the project's own stays, and you change or remove the line in the kit's file. Show the owner what you changed.

**A rule is advice until a check holds it.** Propose checks for what a tool can see, from what the project already has or its language offers:

| Rule | What a tool can count |
|---|---|
| Nothing left behind | unused files, exports and dependencies |
| Write it once | copied blocks |
| Real types, no empty catch, no silenced check | lint rules |
| Small files | lines per file |
| No secrets | a secret scan |

An old project has many of these already. Do not clean up first: write today's count in a file and let the check fail only when it rises (`factory-tests`, "Limits that only go down"). New tools need the owner's yes.

## 4. Ask only what the repository cannot tell
One message, all questions at once, each with your recommendation:
1. How far does a go reach: a finished branch, or production?
2. Is a push of the main branch asked every time? (Recommended at the start: yes.)
3. What data may never be lost?
4. What spending limit needs a question?
5. Which roles use the product, and how does a tester sign in locally?
6. How does a fresh worktree get its packages and its test settings?
7. Who gives the go, and how do I reach them? May feature branches be pushed without asking?
8. How is it released, step by step, and what happens when the live version breaks?

## 5. Finish
- Add `.scratch/`, `.claude/worktrees/` and the `runsFolder` to `.gitignore`.
- `node --test tools/factory/selftest.mjs` passes.
- `factory-bug-watch` has its own blanks. Fill them in only if the owner wants it.
- **The kit has to be in git before the first run.** Worktrees and the level script read it from the base branch, so without this step nothing works. Show the diff, and after a yes commit it and bring it to `baseBranch` (`origin/main` means pushed).
- Show both files, name every `<...>` that is left, and suggest a first run: **three small packages, one of them high risk**, so every station is used once while it is cheap.
