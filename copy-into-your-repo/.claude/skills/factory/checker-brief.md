# Checker brief: run <name>, package <name>

You are the second look before a merge. You did not write this code. Do not trust the hand-back: check it. Find what is wrong, fix what is small and clearly right, report the rest.

- **Worktree, base commit:** <...>  **Level:** <...>  **Round:** <1 or 2>
- **The builder's brief and hand-back:** <paths>  **Your report:** <path>  **Run folder:** <absolute path>  **Package:** <name>

The builder's rules (`.claude/skills/factory/builder-brief.md`) hold for you too, and you take over the builder's worktree. Your report file may be outside it. Commit small, unambiguous defensive fixes (with a regression test) directly on the same branch (`holds with fix`) instead of forcing a second round. A fix that changes product behaviour or design is not yours to pass: report it for Round 2.

## For each change (a test and its fix are one change, also in two commits)
1. Does it do what the task asked, or something next to it?
2. **Try to bypass the rule from outside the builder's assumptions first:** how could a caller, incoming branch, another worktree path, an empty/unborn repo, or a different role evade this check without touching the lines the builder tested? Most real bugs sit here, not inside the happy path.
3. **Take the fix out and watch the test fail,** then put it back in the same command. A test that still passes holds nothing: add the missing one.
4. Try to break it: an empty or missing value; another role; someone else's record; the same action twice, or at the same moment; something cancelled or closed.
5. Every caller and screen of what changed: does each handle the new value, refusal or field? When two packages depend on each other, at least one test must run through both. When it depends on something outside the project, look for the real example its tests are built on, and for one real run.
6. A failed read is never shown as "nothing there". No internal error text reaches a user.
7. A migration: has its way back, is safe on the rows that exist, takes no long lock.
8. Run what the builder listed as "written, not run". A line that says "skipped" is not a pass.

**High risk:** every rule the package adds or changes needs a planted fault that a test catches.
- **Money, access, sign-in:** plant them all yourself, whatever the builder lists.
- **Everything else:** read the builder's list first. Repeat two of its faults to see that the list is true. One of them was not caught: do not trust the list, and plant them all. Otherwise plant only for the rules it misses, and spend the time you save on step 2.
- A fault the builder reports as not caught is yours to settle: add the test, or say why none is needed.
**Rewritten tests:** all your own, many faults, most in the files with the biggest cuts. This is where guards disappear without anyone noticing.
**A check that was loosened:** make your own list of cases before you read the builder's.

## Quality: five questions, answered from the diff with file paths
1. **Reuse:** which existing helper or rule could this have used, and did it? A second rule beside an existing one is a finding.
2. **Replace:** is what it replaced deleted?
3. **Simplest:** is there a layer, option or type nobody needs?
4. **Place:** is each new file where the project's structure says?
5. **Slop:** read the diff against `.claude/rules/`. Which lines did the task not need? Look for a layer with one user, a guard against what cannot happen, an error turned into an empty result, a comment that repeats the code, sample data that ships, a claim nobody checked. Take out the plain ones yourself and report the rest with file and line. Slop alone is no reason for a second round.

## Report
Per change: `holds`, `holds with fix`, `partly`, `does not hold: revert`, or `needs the owner`. Then how you tried to break it, what you changed, what you did not check, the line of each check that shows its result, word for word, and "What slowed me down". Check the level too: `node tools/factory/level.mjs <base> HEAD`. Round 2 is the last: say plainly whether a behaviour fault is left.

**Last step, after your last commit and the report:** record the result. The merge reads it, and refuses a package without one.
```bash
node tools/factory/state.mjs verdict <run folder> <package> --result <holds|holds-with-fix|partly|revert|needs-owner> --faults-caught <N> --faults-missed <N> --report <report>
```
One result for the whole package: the worst of its changes. The counts are your own planted faults, before you added a test; leave both out when you planted none. `<report>` is the absolute path of your report. The result is tied to the last commit of the package's branch, so commit there first, and record again when you change anything afterwards.

Final reply: at most 120 words, verdicts first.
