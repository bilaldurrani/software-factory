---
name: factory-plan
description: 'Turn an idea, bug or gap into a plan that agents can build: first decide what kind of work it is (spike, feature, fix, clean-up), then write a checklist with a way to prove each task. Use for "plan this", a roadmap, or "what should we do next". Plans only; it builds nothing.'
---

# Plan

A plan that lives only in chat does not exist: the agent that builds it cannot find it. Write it to a file. The paths below are the defaults; `FACTORY.md`, "Where things live", decides.

## 1. What kind of work is it?
| The question | Kind | What you write |
|---|---|---|
| "What should it even be?" | **Define** | Nothing here: `factory-define` first |
| "Does this work at all?" | **Spike** | An answer set and a pass mark. No plan yet |
| "Build this known flow" | **Feature** | A checklist in `docs/plans/<name>/CHECKLIST.md` |
| "This is wrong" | **Fix** | A ticket: cause, fix, how we know it is fixed |
| "This will hurt later" | **Later** | One line in the kept-for-later list (`factory-park`) |

Unsure between spike and feature: ask the owner. Before proposing the next plan, read the kept-for-later list.

## 2. A spike comes first when nobody knows the answer
1. Agree on an **answer set** (real inputs with known right answers) and **one pass mark** (for example "8 of 10 right, none badly wrong") before any code.
2. One script that runs an approach and prints the score, the cost and the typical miss. No screens, no migrations, no tickets.
3. Each try adds one row to `RESULTS.md`: date, approach, score, cost, one finding.
4. Stop after a day, or as soon as the mark is hit. Only the approach that hit it gets a plan, and the script stays as its test.

## 3. A checklist agents can build
```markdown
# <Plan>            Done: 0 of <n>
Goal: <what a person can do afterwards>
Not in this plan: <...>

- [ ] **Task 1.1:** <one result, in plain words>
  - Done when: <the test or the thing you can see>
  - Touches: <files or area>   Level: <low, medium, high>
  - Rule: <the one function that decides it>, read by: <every place that shows it>
  - Needs first: <task, or "nothing">
```
- **One decider per rule.** A business rule (a price, a date limit, who may see something) is answered by one function; every screen, export and message calls it. A task that changes a rule names the function and all its readers. Cannot name them: find them first.
- **Expand, then contract.** Add the new column or field, move the code, remove the old thing one release later. Production never runs code and data that do not fit.
- **Tasks that share no files can be built side by side.** Say which.
- **Choices nobody made** go to the owner now, each with your recommendation, not to the builder later. When the people affected would want different things, let personas argue it out first: [`personas.md`](../factory-define/personas.md).

## 4. Before you ask for a go
Check the plan against how the product works today and name any contradiction. List what the go must cover: production steps, migrations, spending, high-risk changes. Set the pointer in `docs/plans/CURRENT.md`. **After the owner's yes, commit the plan and bring it to `baseBranch`:** builders start from there and cannot see a plan that is only on your disk. Then offer: one chat (`factory-next-task`) or the factory (`/factory suggest`).

A choice by the owner is written in `docs/DECISIONS.md`: date, what, who, why, what else was possible. Never invent a reason; write "not recorded".
