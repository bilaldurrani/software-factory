# Nobody gave us a spec

We did not get one either. No screens, no flow, no list of terms: only a trade that ran on calls, chat messages and spreadsheets. So the spec had to be found, in rounds. This is how the rounds went, retold with a made-up product.

The working instructions are in [`/factory-define`](../copy-into-your-repo/.claude/skills/factory-define/SKILL.md).

```mermaid
flowchart TD
  T[1 Learn the trade] --> C[2 Clickable concept]
  C --> P[3 Personas and a judge]
  P --> R[4 Real people]
  R -->|the picture was wrong| T
  R --> D[5 Domain model<br/>against made-up cases]
  D -->|it breaks| D
  D --> S[6 Stages and screens]
  S --> X[7 Cut the first version]
  X --> B([Plan and build])
  B --> F[First-time users try it]
  F -->|confused in many places| S
  classDef real fill:#e6261f,stroke:#e6261f,color:#fff
  class R,F real
```

Red is where the outside gets a say. Those two corrected us the most.

## The example

**A marketplace for building repairs.** A property manager reports a problem, several repair firms quote, a coordinator keeps it moving. Swap the nouns and it is catering, freight, staffing or purchasing: customers ask, suppliers quote, somebody in the middle holds it together.

## What each round is for

| Round | In the example | What it catches |
|---|---|---|
| **1. Learn the trade** | Read ten real jobs: the photo, the chat, the quote, the invoice. Draw who waits for whom | You design for how it should work, not for how it does |
| **2. Clickable concept** | "Lift stuck on floor 3", from the photo to the paid bill, on made-up data | Everyone nods at a document. People argue with a screen |
| **3. Personas** | The manager, the coordinator, the firm and the tenant each try to do their own job in it | Work that falls between two roles: nobody told the tenant |
| **4. Real people** | One call with a firm that runs 300 buildings | They want one window for all buildings, not a faster quote. A persona is dropped, another is added |
| **5. Domain model** | An awkward case: a leak across four flats, two trades, an insurer, and a second leak behind the first | "One request, one job" breaks. A request needs several jobs, and a job can cover several flats |
| **6. Stages and screens** | Report, inspect, quote, choose, repair, accept. Each has one main action and hands something on | A screen asks for something nobody has produced yet |
| **7. The cut** | One trade, one city. The insurer comes later | The first version tries to be the last one |

## The personas in the example

A persona is an agent that plays one kind of user.

| Persona | Comes to do | Would never accept |
|---|---|---|
| **Property manager** | Report once, choose a firm, show the owner why | Finding out from the tenant that nobody came |
| **Coordinator** | See what is stuck, across 40 jobs, on a phone | Typing a quote again that arrived as a PDF |
| **Repair firm, office** | Quote in five minutes, know if it was won | Losing a job without ever hearing why |
| **Repair firm, on site** | See the photo, the address and the access code | Coming twice because a part was not mentioned |
| **Tenant** | Know when somebody comes | Staying home for nothing |
| **Building owner** | Approve the dear ones, ignore the rest | A bill for something they never approved |

Ask them *"should the manager see every quote as it arrives, or all of them at the end?"* and they split. The manager wants them now. The firms fear that the first quote becomes the price to beat. The coordinator wants fewer phone calls. A judge weighs that, the owner decides, and the reason is written down.

```mermaid
sequenceDiagram
  participant B as Brief
  participant P as Personas, each alone
  participant J as Judge
  actor O as Owner
  B->>P: how it works today, and the open questions
  P-->>J: choice, reason, refusal, "I do not know"
  J->>J: check claims against the product
  J-->>O: recommendation, who loses, how sure
  O-->>B: decisions, and what is open for the next round
```

## The round we would not skip: awkward cases

One agent writes a case **without seeing the model**. Others take each event through it and mark it.

```mermaid
flowchart LR
  A[Author<br/>never saw the model] --> E[20 to 40 events]
  E --> W1[Coordinator] --> J[Judge]
  E --> W2[Customer] --> J
  E --> W3[Data modeller] --> J
  J -->|smallest change that helps| M[Model]
  M -->|count again| E
  M --> N[Second case,<br/>another shape]
```

In our first case about a third of the events broke a model we were happy with. One missing idea, found on paper, fixed all the breaks. The second case, of another shape, found new ones.

## What we got wrong

- **Our testers had read the brief.** They reported that everything worked. The owner opened it and found jargon, screens that all looked alike, and buttons that did not say who would be told. Now first-time users get no brief.
- **We believed the personas a little too much.** One real call retired one of them and changed the business picture under the rest.
- **We designed screens before the things on them had names.** Half of every discussion was about words. The glossary comes first now.
- **We wanted all of it in the first version.** The full vision stays written down. The cut is a separate decision, by one person.
