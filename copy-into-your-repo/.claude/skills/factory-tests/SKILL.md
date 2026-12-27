---
name: factory-tests
description: 'How to write a test that fails when the feature breaks, how to read a failing one without weakening it, and how to prove that a test holds something. Use when a test fails, when writing or changing tests, or before changing code that tests guard.'
---

# Tests

Agents are good at making tests pass. So the tests, not the agents' reports, decide what is true, and they need protecting.

## A test fails
Read it and decide what it guards.
- **Behaviour** (money, access, data, state): fix the code. Never the assertion.
- **A planned change** made it stale (new wording, a removed feature): update or delete it, and say so in the commit. Behaviour may go only when another test holds it.
- **Fails only on a busy machine:** it measures the machine. Fix it the same hour, or everyone will learn to ignore red.
- Never: comment it out, strip its assertions, raise a limit, or run it again until it is green.

## Writing one
In this order of preference:
1. Call the code with values and look at the answer.
2. Call the service with a fake database or provider.
3. Run it on a real throwaway database, for queries, locks and transactions. Fakes cannot find a wrong column name.
4. Read source text only for structure that cannot run (for example "no key is read in browser code").

A good test:
- makes the data it checks. Never "the first row", never a row some other test left;
- takes "today" from the same helper as the code;
- waits for something to happen, not for a number of milliseconds;
- has a name that says what a person would notice if it broke;
- lives in a file named after the feature, not after a sprint, a fix or a date.

## Proving it holds something
Take the fix out: the test must go red. Put it back in the same command, so a stop leaves nothing broken.

When tests are rewritten or made faster, plant a fault for every rule they should hold and count what is caught. A rewrite can lose real guards while the number of tests goes up.

## Limits that only go down
For lint warnings, untyped code, duplicates, file sizes: write today's count in a file, fail when it rises, lower it when it falls. No big clean-up is needed, and no agent can add to the pile.
