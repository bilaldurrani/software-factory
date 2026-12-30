# Why it works this way

Most rules here exist because something went wrong first.

## Trust

| The trap | The rule |
|---|---|
| A builder's own tests are green, and the feature is still wrong | Whoever wrote it never gives the last word on it |
| A rewritten test suite looks complete and has quietly lost real guards | A test counts when it has been seen to fail. Plant faults and count what is caught |
| A check prints "SKIPPED" and ends as a success | Read the words, not the exit code (`mustPrint`) |
| Someone loosens a check and proves it with their own examples | The checker makes a list of cases before reading the builder's |
| A risky change is described as small | The level comes from the list of files, read from the base commit. A branch cannot change the list it is judged by |

## Speed

| The trap | The rule |
|---|---|
| Agents write for minutes and wait on tests for an hour | Builders test only what they touch. The whole suite runs once per batch |
| The gate stops at its first fault, so ten faults take ten runs | Every check runs to the end and lists all faults together |
| A long gate falls on something tiny, like a lint count | Cheap checks run early: before the hand-back and at every merge |
| Many builds at once take each other's memory | One queue for heavy work across the whole machine |
| A rule written too broadly makes an agent take the slow way in silence | Say what is allowed too. Every hand-back ends with "What slowed me down" |

## Slop

Code that works and nobody would have written: a second helper beside the first, an option without a user, a comment that repeats the line below it.

| The trap | The rule |
|---|---|
| Every agent writes its own helper, because it did not look | Search first. The checker asks which existing helper this could have used |
| "To be safe": layers, options and guards for things that never happen | Nothing for later. The checker names every line the task did not need |
| A failed read is caught and shown as an empty list | An error is handled or passed on. "Could not load" is not "nothing there" |
| The new one is built, and the old one stays | What is replaced is deleted in the same change |
| Rules are written down and slowly forgotten | A tool counts what it can. Today's count is the limit, and it only goes down |

## Merging

```mermaid
flowchart LR
  A[Change A<br/>passes alone] --> M{Together}
  B[Change B<br/>passes alone] --> M
  C[Change C<br/>passes alone] --> M
  M -->|A changed what B's test expects| X[Red]
  M -->|tested as one| G[BATCH GOOD]
```

| The trap | The rule |
|---|---|
| Five changes each pass alone and fail together | Merge in batches and test the merged result |
| Unchecked code is merged, or code that changed after its check | The checker records its result with the commit it saw. The merge script reads it and refuses the rest |
| A package comes back again and again | Two rounds at most, then a better brief, a smaller package or another builder |
| All tests pass, and two screens tell different stories | Use the product as each kind of user before the gate |

## Memory

| The trap | The rule |
|---|---|
| A long chat is summarised, and forgets what it was told | Files are the record. A fresh orchestrator after each wave |
| A usage limit stops an agent with nothing saved | Small commits, and a hand-back file that exists from the first minutes |
| Two orchestrators both think they may merge | One `Lead:` line, read before every merge |
| A new lead starts on a wrong idea of the state | It reads back what it understood, and proves itself on one small package |

## The person

| The trap | The rule |
|---|---|
| Finished work waits for a yes at every step | One go covers the named work. What can lose data or money is still asked every time |
| A large thing is built before anyone knows whether the idea works | An answer set and a pass mark first, then a plan |
| The spec suits whoever wrote it, and the others object once it is built | Personas argue first, each alone. A judge weighs the reasons, the owner decides |
| One agent asked to "think of all users" finds a friendly middle | One agent for each persona, and a judge that keeps the disagreement visible |
| Every agent sees more to fix than its task | Out of scope is written down, not built. A plain fault is the one exception |

## Next in the plan, not tested yet

**Several orchestrators side by side,** each on its own area of the product.

```mermaid
flowchart LR
  M[Main lead<br/>plan, merges, release] --> A[Lead: area 1] --> RA[Area branch]
  M --> B[Lead: area 2] --> RB[Area branch]
  RA --> J([Main lead merges,<br/>one at a time])
  RB --> J
```

We start with one lead, because with one machine and one merge line finished work only queues. The next step is to try different areas in parallel. When it should help, and what we expect to be hard: [Every flow](FLOWS.md#next-several-leads-side-by-side).

## Left out on purpose

- **A tool that hands out tickets to agents.** Handing out work is rarely the slow part. Checking is.
- **A third round, a retry, a raised limit.** Each one hides the real cause.
