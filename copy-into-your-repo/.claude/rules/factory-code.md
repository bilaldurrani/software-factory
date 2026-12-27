# Code: write it once, keep it small, leave nothing behind

The project's own rules win where they differ from these.

## Before you write
1. **Look for what exists.** Search for a helper, component, type or rule before you add one. Found one that nearly fits: extend it or use it, do not write a second.
2. **Read the neighbours.** Follow the pattern, names and folder of the code around it, not the pattern you like.
3. **Look up what you call.** Check a library's function in the installed version or its docs. Never from memory when unsure. A new dependency needs the owner's yes.

## While you write
4. **The smallest change that does the job.** No renames, reformatting or clean-up on the side: it hides the real change.
5. **Nothing for later.** No option, layer, wrapper, flag or setting that has no user today. One caller needs no abstraction.
6. **One decider per business rule.** A price, a date limit, who may see something: one function answers it, everything else calls it.
7. **Real types.** No `any` or its like in your language. Truly unknown: say so in the type, and check it.
8. **Errors are handled or passed on.** No empty catch. No made-up default that hides a failure: "could not load" is not "nothing there". Check input where it enters, and do not guard against what cannot happen.
9. **Nothing pretends.** No stub, sample data, fake success or "in a real app this would..." in code that ships. Not finished: say it in the report.
10. **Comments say why,** in one or two lines. Not what the code does, not what changed. No commented-out code.
11. **No silenced check** (`ignore`, `disable`, `skip`) without the reason on the same line.
12. **Names say what it is.** Not `data2`, `newHandler`, `helperUtils`, `enhanced...`, `...V2`.
13. **Small files.** Keep a new file under about 600 lines, split by responsibility. An older one that is longer: do not split it on the side.

## Safety
14. Access is decided on the server. Queries take parameters, never glued text. No secret and no personal data in code, logs, tests or error messages.

## Before you say it is done
15. **Delete what you replaced,** in the same change: the old code, its exports, its tests, its texts.
16. **Read your own diff as a stranger.** Take out every line the task did not need.
17. **Say what is true.** "Tests pass" only when you ran them and saw it. Name what you did not run or finish.
