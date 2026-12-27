<div align="center">

# 🏭 Software Factory

**Many AI agents build. One leads. Another one checks. You say go, and are asked again only for what is risky.**

A kit for [Claude Code](https://code.claude.com/docs): eleven skills, three rule files, four small scripts, two files with your project's facts.<br>
Any language. No dependencies beyond git and Node 20.

[The route](#the-route) · [Quick start](#quick-start) · [The skills](#the-skills) · [Who does what](#who-does-what) · [No spec?](docs/NO-SPEC.md) · [Why it works](docs/WHY.md) · [All flows](docs/FLOWS.md)

</div>

---

## The route

Every piece of work takes the same line. Its **risk** decides how hard it is checked, and the risk comes from the files it touched, not from anyone's opinion.

```mermaid
flowchart LR
  S([Suggest]) --> G([Go]) --> P([Split])
  P -->|high risk| B1[Build] --> C1[Check with<br/>planted faults]
  P -->|medium| B2[Build] --> C2[Full check]
  P -->|low| B3[Build] --> C3[Check one<br/>in five]
  C1 --> M([Merge batch])
  C2 --> M
  C3 --> M
  M --> W([Walk]) --> T([Gate]) --> R([Release]) --> L([Learn])
  classDef high fill:#e6261f,stroke:#e6261f,color:#fff
  classDef mid fill:#0a5cff,stroke:#0a5cff,color:#fff
  classDef low fill:#ffb400,stroke:#ffb400,color:#111
  class B1,C1 high
  class B2,C2 mid
  class B3,C3 low
```

| Station | What happens | It leaves when |
|---|---|---|
| **Suggest** | The lead reads the project and proposes how to run the work | You said go |
| **Split** | Packages that do not share files, each with a risk level | Every package has a builder |
| **Build** | Each builder in its own worktree, a failing test first | Its own tests and the cheap checks pass |
| **Check** | A *different* agent tries to break it | No behaviour fault is left, in two rounds at most |
| **Merge** | A script merges the batch and runs every check on the result | `BATCH GOOD` |
| **Walk** | Tester agents use the product as each kind of user | Nothing is broken, nothing is untrue |
| **Gate** | Every check, once, on the commit that ships | `GATE GREEN` |
| **Release** | Your release steps, in order | The live version answers |
| **Learn** | Mistakes are written down | A repeated one became a check |

**Words used here.** *Package:* one task for one builder. *Wave:* the packages one lead runs before a fresh one takes over. *Hand-back:* the builder's report. *Planted fault:* a bug put in on purpose, which a test has to catch. *Gate:* the last full check. *Slot:* a place in the queue for heavy work. *Lead* and *orchestrator* are the same.

## Quick start

```bash
git clone https://github.com/bilaldurrani/software-factory
cp -Rn software-factory/copy-into-your-repo/. your-project/
```

On Windows run this in Git Bash. PowerShell's own `cp` puts the folder in the wrong place.

It adds `FACTORY.md`, `factory.config.json`, `tools/factory/`, and skills and rules under `.claude/`. `-n` leaves a file alone when your project already has one with that name; compare those by hand.

Then, in Claude Code, inside your project:

| | Type | What you get |
|---|---|---|
| 1 | `/factory setup` | It reads your repository, fills in the two project files and asks only what it cannot find out |
| 2 | `/factory` | It looks at your open work, suggests how to run it and asks **"Go?"** It starts nothing by itself |
| 3 | `go` | Make the first run small: three packages, one of them high risk |

## No spec? Find it in rounds

Nobody gave us one either. So we worked it out: learn the trade, click through a concept, let personas and a judge argue, ask real people, run awkward cases through the model, then cut a first version. [The whole story, with an example](docs/NO-SPEC.md).

One of those rounds, for any question the users would disagree on:

```mermaid
flowchart LR
  Q[Open question] --> A[Who pays]
  Q --> B[Who uses it<br/>every day]
  Q --> C[Who cleans up<br/>when it fails]
  A --> J[Judge<br/>recommends]
  B --> J
  C --> J
  J --> O([You decide]) --> P[The plan]
```

Each persona answers alone, and the judge weighs reasons instead of counting votes. It finds what the plan forgot. It does not replace asking a real user. [How to run it](copy-into-your-repo/.claude/skills/factory-define/personas.md).

## The skills

| Skill | Use it for |
|---|---|
| 🏭 [`/factory`](copy-into-your-repo/.claude/skills/factory/SKILL.md) | Many tasks that can be built apart. Also hands a long run to a fresh lead |
| 🗺️ [`/factory-define`](copy-into-your-repo/.claude/skills/factory-define/SKILL.md) | No spec yet: find the flow, the words, the model and the first version |
| 🧭 [`/factory-plan`](copy-into-your-repo/.claude/skills/factory-plan/SKILL.md) | From an idea to a checklist agents can build, or to a spike when nobody knows if it works. |
| 🔨 [`/factory-next-task`](copy-into-your-repo/.claude/skills/factory-next-task/SKILL.md) | One or two tasks, in one chat |
| 🧪 [`/factory-tests`](copy-into-your-repo/.claude/skills/factory-tests/SKILL.md) | Tests that fail when the feature breaks |
| ✅ [`/factory-branch-check`](copy-into-your-repo/.claude/skills/factory-branch-check/SKILL.md) | "Is this branch ready?" |
| 🚶 [`/factory-walk`](copy-into-your-repo/.claude/skills/factory-walk/SKILL.md) | Use the product as each kind of user |
| 🔍 [`/factory-full-review`](copy-into-your-repo/.claude/skills/factory-full-review/SKILL.md) | The whole codebase: many readers, one agent that tries to disprove them |
| 🐛 [`/factory-bug-watch`](copy-into-your-repo/.claude/skills/factory-bug-watch/SKILL.md) | From a bug report to a confirmed fix |
| 📌 [`/factory-park`](copy-into-your-repo/.claude/skills/factory-park/SKILL.md) | "Good idea, not now", with a date to look again |
| 🌙 [`/factory-light-load`](copy-into-your-repo/.claude/skills/factory-light-load/SKILL.md) | Go easy on the computer while you need it |

## Less slop

Three short rule files load by themselves: code and words in every Claude Code session of your project, screens when Claude works with a screen file.

| Rules | In one line |
|---|---|
| [Code](copy-into-your-repo/.claude/rules/factory-code.md) | Look for what exists, write the smallest change, nothing for later, delete what you replace |
| [Words](copy-into-your-repo/.claude/rules/factory-words.md) | Plain, once, no advertising, no claim without a source |
| [Screens](copy-into-your-repo/.claude/rules/factory-screens.md) | Your own components, every state, phone first, no decoration that says nothing |

Rules alone are advice, so two things hold them: the checker reads every diff for lines the task did not need, and setup proposes checks that count what a tool can see. Your own rules win where they differ.

## Who does what

| Role | Does | Never | Model to start with |
|---|---|---|---|
| **You** | Say go, make the product choices | | |
| **Lead** | Splits, briefs, merges, releases, keeps the diary | Leaves its own work unchecked | Opus |
| **Builder** | One package with its tests | Merges, pushes, touches the gate | Sonnet, Opus for high risk |
| **Checker** | Takes the fix out, plants faults, tries to break it | Checks its own work | Opus |
| **Tester** | Uses the screens | Judges code | Sonnet |

## Long runs

A long chat forgets. So after each wave a fresh lead takes over, and has to prove itself first.

```mermaid
flowchart LR
  A[Lead 1<br/>finishes a wave] --> B[Writes a note<br/>a stranger can follow]
  B --> C[Lead 2 starts<br/>and reads back]
  C --> D[One line changes:<br/>who may merge]
  D --> E{Trial package}
  E -->|works| F[Lead 2 goes on]
  E -->|fails| A
```

## Next: several leads in parallel

> [!WARNING]
> Not tested yet. This is what comes next in the plan: different areas of a product at the same time, each with its own orchestrator.

```mermaid
flowchart LR
  M[Main lead<br/>plan, merges, release] --> A[Lead: area 1] --> RA[Area branch]
  M --> B[Lead: area 2] --> RB[Area branch]
  RA --> J([Main lead merges,<br/>one at a time])
  RB --> J
```

One main lead keeps the plan, every merge and the release. Today the kit runs one lead at a time. [When it should help, and what we expect to be hard](docs/FLOWS.md#next-several-leads-side-by-side).

## The scripts

| Script | What it does |
|---|---|
| [`level.mjs`](copy-into-your-repo/tools/factory/level.mjs) | Works out low, medium or high from the changed files. Reads its lists from the base commit, so a branch cannot lower its own level |
| [`batch.mjs`](copy-into-your-repo/tools/factory/batch.mjs) | Merges a batch and stops at a conflict. Then runs every check to the end and lists all faults at once. Never pushes |
| [`slot.mjs`](copy-into-your-repo/tools/factory/slot.mjs) | One queue for heavy work across every agent on the machine that shares its temp folder |
| [`config.mjs`](copy-into-your-repo/tools/factory/config.mjs) | Reads `factory.config.json` |

```bash
node --test tools/factory/selftest.mjs    # try them on a throwaway repository
```

## Not all of it at once

If you take only three things:

1. **A second agent checks, with planted faults instead of opinions.** [`checker-brief.md`](copy-into-your-repo/.claude/skills/factory/checker-brief.md)
2. **Every check runs to the end, on the merged result.** `batch.mjs`
3. **The files decide how hard the check is.** `level.mjs`

> [!NOTE]
> The method comes from daily work on a real product. This generic version of it is new: its scripts are tested, and the skills in this wording have not yet run a whole project. The limits (20 packages a wave, one in five, three heavy jobs at a time) are starting points. It starts careful: a push of your main branch is asked every time until you change that in `FACTORY.md`.
