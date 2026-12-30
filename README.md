<div align="center">

# 🏭 Software Factory

**Many AI agents build. One leads. Another one checks. You say go, and are asked again only for what is risky.**

This is how a large, real product is built every day. The kit is the same method, made generic.

A tool-agnostic core (`tools/factory/`) that works with any coding agent (Claude Code, Cursor, Codex, Antigravity), plus a turnkey Claude Code adapter (`.claude/` skills, rules and agent types).<br>
Any language. No dependencies beyond git and Node 20. MIT licensed.

[The route](#the-route) · [Quick start](#quick-start) · [The skills](#the-skills) · [The scripts](#the-scripts) · [Real run receipts](docs/EXAMPLE-RUN.md) · [No spec?](docs/NO-SPEC.md) · [Why it works](docs/WHY.md) · [All flows](docs/FLOWS.md)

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
| **Merge** | A script merges the batch, but only when every package in it has a good check (low risk needs none), and runs every check on the result | `BATCH GOOD` |
| **Walk** | Tester agents use the product as each kind of user | Nothing is broken, nothing is untrue |
| **Gate** | Every check, once, on the commit that ships | `GATE GREEN` |
| **Release** | Your release steps, in order | The live version answers |
| **Learn** | Mistakes are written down | A repeated one became a check |

**Words used here.** *Package:* one task for one builder. *Wave:* the packages one lead runs before a fresh one takes over. *Hand-back:* the builder's report. *Planted fault:* a bug put in on purpose, which a test has to catch. *Gate:* the last full check. *Slot:* a place in the queue for heavy work. *Lead* and *orchestrator* are the same.

## Quick start

Works identically on Windows PowerShell, macOS, and Linux:

```bash
git clone https://github.com/bilaldurrani/software-factory
node software-factory/install.mjs your-project --preset typescript-node
```

Available presets: `typescript-node`, `python`, `go`, `java-gradle` (stored in `presets/`). Omit `--preset` to copy the default `factory.config.json`.

The installer copies `FACTORY.md`, `factory.config.json`, `tools/factory/`, and `.claude/` (skills, rules and two agent types). It never touches your `.claude/settings.json`. On a first install it never overwrites existing files.

To pull later kit updates without touching your project's `FACTORY.md` or `factory.config.json`:

```bash
node software-factory/install.mjs your-project --upgrade
```

Then, in Claude Code, inside your project:

| | Type | What you get |
|---|---|---|
| 1 | `/factory setup` | It reads your repository, fills in the two project files and asks only what it cannot find out |
| 2 | `/factory` | It looks at your open work, suggests how to run it and asks **"Go?"** It starts nothing by itself |
| 3 | `go` | Make the first run small: three packages, one of them high risk |

Using Cursor, Codex, Antigravity, or another coding agent? The core scripts in `tools/factory/` (`level.mjs`, `batch.mjs`, `slot.mjs`, `state.mjs`, `wt.mjs`, `config.mjs`) are plain Node 20 CLIs with no Claude Code dependency.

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

Start with the four core skills. Reach for the other seven when the situation calls for them.

### Core (4)

| Skill | Use it for |
|---|---|
| 🏭 [`/factory`](copy-into-your-repo/.claude/skills/factory/SKILL.md) | Many tasks that can be built apart. Also hands a long run to a fresh lead |
| 🧭 [`/factory-plan`](copy-into-your-repo/.claude/skills/factory-plan/SKILL.md) | From an idea to a checklist agents can build, or to a spike when nobody knows if it works |
| ✅ [`/factory-branch-check`](copy-into-your-repo/.claude/skills/factory-branch-check/SKILL.md) | "Is this branch ready?" |
| 🚶 [`/factory-walk`](copy-into-your-repo/.claude/skills/factory-walk/SKILL.md) | Use the product as each kind of user |

### Optional (7)

| Skill | Use it for |
|---|---|
| 🗺️ [`/factory-define`](copy-into-your-repo/.claude/skills/factory-define/SKILL.md) | No spec yet: find the flow, the words, the model and the first version |
| 🔨 [`/factory-next-task`](copy-into-your-repo/.claude/skills/factory-next-task/SKILL.md) | One or two tasks, in one chat |
| 🧪 [`/factory-tests`](copy-into-your-repo/.claude/skills/factory-tests/SKILL.md) | Tests that fail when the feature breaks |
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

A long chat forgets. So after each wave `state.mjs snapshot` writes `RESUME.md` from `state.json` and git, and a fresh lead takes over and proves itself on one small package first.

```mermaid
flowchart LR
  A[Lead 1<br/>finishes a wave] --> B[state.mjs snapshot<br/>writes RESUME.md]
  B --> C[Lead 2 starts<br/>and checks git]
  C --> D[Lead lock changes<br/>in state.mjs]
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

Other planned additions (not built yet):

- **Risk-tagged pull requests:** a GitHub Action that runs `level.mjs` against `main`'s config and labels each PR (`risk:low`, `risk:medium`, `risk:high`) with a short check summary, so low-risk PRs can auto-merge while high-risk ones wait for a human owner.
- **Decision marshaling:** when a builder or lead hits an open business or design question, it parks only that package, batches crisp options to the right person, writes the answer back into the spec and a test, and resumes without guessing.

## The scripts

| Script | What it does |
|---|---|
| [`level.mjs`](copy-into-your-repo/tools/factory/level.mjs) | Works out low, medium or high from the changed files (`high`, `highTests`, `low`, `neverLow`, `newTests`). Reads its lists from the base commit, so a branch cannot lower its own level |
| [`batch.mjs`](copy-into-your-repo/tools/factory/batch.mjs) | Merges a batch, only packages whose check is good and still up to date, and stops at a conflict. Runs every check to the end with timeouts, dependencies (`requires`), parallel non-heavy steps, and tamper detection on `factory.config.json`. Never pushes |
| [`slot.mjs`](copy-into-your-repo/tools/factory/slot.mjs) | One queue for heavy work across every agent on the machine that shares its temp folder |
| [`guard.mjs`](copy-into-your-repo/tools/factory/guard.mjs) | **Experimental, off by default.** A Claude Code hook that stops an agent before a forbidden action. [How to try it](#the-guard-experimental) |
| [`state.mjs`](copy-into-your-repo/tools/factory/state.mjs) | Tracks structured run state (`state.json`, `events.jsonl`), records each checker's result with the commit it saw, and generates deterministic `RESUME.md` handover snapshots from state and git |
| [`wt.mjs`](copy-into-your-repo/tools/factory/wt.mjs) | Creates `--no-track` package worktrees, lists clean/dirty status, and safely removes only clean, merged worktrees and branches |
| [`config.mjs`](copy-into-your-repo/tools/factory/config.mjs) | Reads `factory.config.json` from a commit or working folder |

```bash
node --test install.test.mjs
node --test copy-into-your-repo/tools/factory/selftest.mjs copy-into-your-repo/tools/factory/batch.test.mjs copy-into-your-repo/tools/factory/level-slot.test.mjs copy-into-your-repo/tools/factory/guard.test.mjs copy-into-your-repo/tools/factory/state.test.mjs copy-into-your-repo/tools/factory/check-results.test.mjs copy-into-your-repo/tools/factory/wt.test.mjs copy-into-your-repo/tools/factory/integration.test.mjs
```

## The guard (experimental)

`guard.mjs` stops an agent before it does what its brief forbids. It is **off** until you switch it on.

| Who | Held back from |
|---|---|
| Builder | Writing outside a package's worktree, pushing, `git stash`, `git reset --hard`, merging, changing the kit or its rules, opening hidden tests |
| Checker | The same, except that it may open hidden tests, change the kit and `reset` |
| A second lead | Merging a batch and pushing the main branch while the first one leads |
| Everyone | Opening a secret file |

What to know before you switch it on:

- **Every agent that a chat starts counts as a builder,** unless its type has the word "checker". The kit has both types: [`factory-builder`](copy-into-your-repo/.claude/agents/factory-builder.md) and [`factory-checker`](copy-into-your-repo/.claude/agents/factory-checker.md).
- **One builder can still write in another builder's worktree.** The guard sees that a file is in a package's worktree, not whose it is.
- **It is a safety net, not a lock.** It judges the file tools fully and shell commands only by their plain form, so a determined command gets past it.

To try it, copy the `hooks` part of [`guard-settings.example.json`](copy-into-your-repo/tools/factory/guard-settings.example.json) into your project's `.claude/settings.json`. To switch it off, take it out again.

## Real run receipts

We used this kit to build its own v2 upgrade: 4 parallel packages in isolated worktrees, 15/15 planted faults caught, 3 real bugs caught by independent checkers before merge even though every builder's own test suite was green, and 71/71 tests green after a zero-conflict merge. [Read the Wave 1 receipts](docs/EXAMPLE-RUN.md).

The skills then took a small trial project from `/factory setup` to its release: six tasks, five packages, ten agents, about 11 minutes after the go. It passed all 39 acceptance checks, which the agents never saw. [What it showed, and what we changed](docs/EXAMPLE-RUN.md#a-whole-small-project-from-setup-to-release).

## Not all of it at once

If you take only three things:

1. **A second agent checks, with planted faults instead of opinions.** [`checker-brief.md`](copy-into-your-repo/.claude/skills/factory/checker-brief.md)
2. **Every check runs to the end, on the merged result.** `batch.mjs`
3. **The files decide how hard the check is.** `level.mjs`

## License

[MIT](LICENSE) — Copyright (c) 2026 Bilal Durrani.

> [!NOTE]
> The large product it comes from runs its own version of these skills. This generic copy is newer: Wave 1 dogfooded the core scripts on this repo itself, and the skills have taken one small trial project from end to end. The limits (20 packages a wave, one in five, three heavy jobs at a time) are starting points, and a push of your main branch is asked every time until you change that in `FACTORY.md`.
