---
name: factory-walk
description: 'Use the local app the way each kind of user does and write down what is broken or untrue. First a script measures every screen, then tester agents judge what a script cannot. Use for a UX walk, "check the flows make sense", or before a release that changed screens.'
---

# Walk the product

Tests say the code does what it says. A walk says whether two screens tell the same story. Before a release that changed screens, walk first and run the gate after, so repairs are in the gate.

## 1. Measure with a script, not with an agent
Open every screen in scope as every role, at phone and desktop width, with a browser tool such as Playwright. Per screen: a screenshot, sideways scroll, console and network errors, "undefined", "null" or "NaN" on the page, buttons too small to tap. Compare with the last run and look at what is new. Each flag is a finding; no agent is needed to find it or to check it again.

## 2. Send testers for the rest
One role or hand-over per tester, on the `walker` model, **one at a time** against a local server on throwaway data. Brief:

> You are <role>. You came to <goal>. Use the app at <address>, signed in as <account>. Change no code. After each step write `as described`, `differs` (exactly how) or `not reached` (why). A step you cannot reach in a few minutes is not reached.
> A fault is **broken** (cannot be done, or an error shows) or **wrong picture** (two screens or roles disagree, a number does not add up, a sentence is untrue). Give the role, width, exact words, screenshot, and whether it is new in this branch or older. Everything else is a note.
> Save after every finding. First line of the report: `broken N, wrong picture N`.

Give them the roles from `FACTORY.md`, and what is already known so they do not report it again. Follow one real case through **all** roles: most faults sit at the hand-over from one to the next.

## 3. Fix and stop
- Fix what is broken or untrue. Older faults: you decide which ride along; the rest become tickets.
- A rule shown on two screens is decided by one function.
- Walk only the repaired steps again. **Two rounds at most;** what is left is a decision, not a third round.

Walk the live version on ordinary days as well. Otherwise every release finds last month's faults on the last evening.
