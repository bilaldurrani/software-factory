# Every flow, station by station

Start here: what do you have?

```mermaid
flowchart TD
  Q{What do you have?}
  Q -->|No spec at all| DF[Define<br/>/factory-define] --> PL
  Q -->|An idea nobody has proven| SP[Spike<br/>/factory-plan]
  Q -->|A feature with a known shape| PL[Plan<br/>/factory-plan]
  Q -->|A bug report| BW[Bug watch<br/>/factory-bug-watch]
  Q -->|Screens that changed| WK[Walk<br/>/factory-walk]
  Q -->|A branch to merge| BC[Branch check<br/>/factory-branch-check]
  Q -->|Doubts about the whole codebase| FR[Full review<br/>/factory-full-review]
  Q -->|A good idea, not now| PK[Park it<br/>/factory-park]
  SP -->|it works| PL
  PL --> N{How many tasks can<br/>be built apart?}
  N -->|one or two, or each needs the last| NT[One chat<br/>/factory-next-task]
  N -->|up to about 20| F1[The factory<br/>/factory]
  N -->|more| F2[The factory, with a<br/>fresh lead after each wave]
```

## No spec to first version

```mermaid
flowchart LR
  T[Learn<br/>the trade] --> C[Clickable<br/>concept] --> P[Personas<br/>and a judge] --> R[Real<br/>people] --> D[Domain model,<br/>awkward cases] --> S[Stages<br/>and screens] --> X[Cut] --> G([Plan])
```

Every round can send you back. The story, with an example: [Nobody gave us a spec](NO-SPEC.md).

## Idea to plan

```mermaid
flowchart LR
  I[Idea] --> K{Do we know<br/>it works?}
  K -->|no| A[Known answers<br/>and a pass mark] --> S[One script] --> R{Score}
  R -->|hit| P[Checklist]
  R -->|missed| A2[Next approach,<br/>or stop] --> S
  K -->|yes| P
  P --> O{Open question the<br/>users would disagree on?}
  O -->|yes| J[Personas, then a judge,<br/>then the owner] --> T
  O -->|no| T[Each task: result, proof,<br/>files, level] --> G([Ask for a go])
```

### Open spec questions: personas and a judge

Agents play the people a feature affects. Nobody sees the others' answers. A judge weighs the reasons and the owner decides.

```mermaid
flowchart LR
  B[Brief<br/>the open questions,<br/>no favourite] --> P1[Who pays]
  B --> P2[Who uses it<br/>every day]
  B --> P3[Who cleans up<br/>when it fails]
  P1 --> J[Judge<br/>weighs reasons,<br/>counts no votes]
  P2 --> J
  P3 --> J
  J -->|recommends| O{Owner}
  O -->|decides| D[Decisions file] --> C([Checklist])
  O -->|not sure| R[Ask a real user,<br/>or a spike]
```

The personas are invented: they find what the plan forgot, they do not prove what people want. [How to run it](../copy-into-your-repo/.claude/skills/factory-define/personas.md).

## Plan to production: the factory

```mermaid
flowchart TD
  G([Go]) --> SP[Split into packages<br/>and set the level]
  SP --> B[Build<br/>own worktree, failing test first]
  B --> C{Check<br/>by another agent}
  C -->|fault, round 1| B
  C -->|still wrong after round 2| X[New brief, smaller package<br/>or another builder] --> B
  C -->|holds| M[Merge the batch<br/>and run every check]
  M -->|BATCH GOOD| W[Walk the screens]
  M -->|red| FX[Fix all faults together] --> M
  W --> T{Gate}
  T -->|red| FX
  T -->|GATE GREEN| R[Release] --> L[Write down what went wrong]
  L -->|happened twice| AC[It becomes<br/>an automatic check]
```

### Who does what, in time

```mermaid
sequenceDiagram
  actor O as Owner
  participant L as Lead
  participant B as Builder
  participant C as Checker
  O->>L: go
  L->>B: brief: task, files, level
  B->>B: failing test, change, cheap checks
  B-->>L: hand-back
  L->>L: work out the level again from the real diff
  L->>C: brief, without the lead's own opinion
  C->>C: take the fix out, plant faults, try to break it
  C->>C: record the result, tied to the commit it saw
  C-->>L: report
  L->>L: merge what has a good result, run every check, gate
  L-->>O: what a person now sees
```

### How the level is decided

```mermaid
flowchart LR
  D[Files in the diff] --> H{Any on the<br/>high list?}
  H -->|yes| HI[High<br/>full check and planted faults]
  H -->|no| L{All on the low list,<br/>or new tests?}
  L -->|yes| LO[Low<br/>one in five gets the full check]
  L -->|no| ME[Medium<br/>full check]
```

A changed test, the gate's own tools and the files agents obey are never low.

## A long run: hand over

One lead at a time. A fresh one takes over after each wave, because a long chat forgets.

```mermaid
sequenceDiagram
  participant A as Lead 1
  participant N as Resume file
  participant B as Lead 2
  A->>N: write the state, read from git
  A->>A: a stranger reads the note and answers five questions
  A->>B: start, in its own worktree
  B->>N: read, and compare with git
  B-->>A: read-back: state, next steps, limits, questions
  A-->>B: corrections
  A->>B: the lead changes: both files name Lead 2
  B->>B: one trial package through every station
  alt trial works
    A->>A: stop
  else trial fails
    B-->>A: Lead 1 takes the lead back
  end
```

## Next: several leads side by side

> [!WARNING]
> **Not tested yet.** This is the next step in the plan: different areas of a product built in parallel, each with its own orchestrator.

One main lead keeps the plan and is the only one that merges to the shared branch and releases. Each area lead has its own builders, checkers and branch.

```mermaid
flowchart TD
  O([Owner]) -->|go| M[Main lead<br/>plan, merges, gate, release]
  M -->|brief| A1[Lead: area 1]
  M -->|brief| A2[Lead: area 2]
  M -->|brief| A3[Lead: area 3]
  A1 --> W1[Builders and checkers] --> R1[Area branch 1]
  A2 --> W2[Builders and checkers] --> R2[Area branch 2]
  A3 --> W3[Builders and checkers] --> R3[Area branch 3]
  R1 --> Q[Merged one at a time<br/>by the main lead]
  R2 --> Q
  R3 --> Q
  Q --> T([Gate]) --> L([Release])
```

**It should help when all four hold:**
1. more than about two waves of work are left;
2. at least two areas share no files, tables or migrations;
3. finished work is not already waiting for checks or merges;
4. the usage allowance covers another lead and its builders.

**What we expect to be hard:** heavy checks from every area meet in one queue on one machine, and area branches drift apart. So the areas merge often, shared parts belong to the main lead, and separate machines will probably help more than more leads.

## A bug

```mermaid
flowchart LR
  R[Report] --> T[Triage] --> K[Ticket] --> S{Small, obvious, and<br/>from someone trusted?}
  S -->|yes| F[Branch, failing test,<br/>fix, preview] --> C{Reporter says<br/>it works?}
  C -->|yes| M([Merge])
  C -->|no| F
  S -->|no| P[A person decides]
```

## Screens

```mermaid
flowchart LR
  A[A script measures<br/>every screen] --> B[Testers use it<br/>as each role] --> C[Fix what is broken<br/>or untrue] --> D[Walk only the<br/>repaired steps]
  D -->|two rounds at most| E([Done])
```
