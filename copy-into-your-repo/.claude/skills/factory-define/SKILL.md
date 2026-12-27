---
name: factory-define
description: 'Work out what to build when nobody hands you a spec: learn the trade, show a clickable concept, let personas and a judge argue about it, run messy made-up cases through the model, cut a first version. Use for "we have no spec", "define the product", "what should the flow be", a domain model or redesign nobody has settled, or one open spec question the users would disagree on. It writes decisions and a cut, and builds no product code.'
---

# Define the product when there is no spec

No spec means that nobody knows yet, not that somebody forgot to send it. So find it in rounds. Each round puts something in front of a critic, and the critic's answer changes the next round.

Everything goes in `docs/define/<name>/`, numbered in reading order, with a `README.md` that says which file overrides which. The rounds that use agents need the owner's go, like any other batch.

## The rounds
| # | Round | What you make | Who attacks it | Go on when |
|---|---|---|---|---|
| 1 | **Learn the trade** | One page: who does what, in which order, on which papers, in the trade's own words. Every line marked *seen*, *told* or *guess* | The owner, and anyone who does the job | The owner says "yes, that is how it goes" |
| 2 | **Clickable concept** | The main journeys, end to end, on made-up data. No database, no logins | A walker for each journey, then a judge | A stranger can follow it without help |
| 3 | **Personas** | What each role can do, can do in part, or cannot do; and where work falls between two roles | Four to eight personas, one judge ([`personas.md`](personas.md)) | Every gap is taken, refused or parked by the owner |
| 4 | **Real people** | A call or a demo with the ones who will pay for it or use it | They do | What they said is written down and the first page is corrected |
| 5 | **Domain model** | The things, their names, which belongs to which, and their states | Made-up cases, run through it on paper (below) | A new case breaks nothing that is in the first version |
| 6 | **Stages and screens** | For each stage: purpose, what comes in, the one main action, what goes out, who is told | Personas, a design reviewer, a build check against the code | No stage needs something no earlier stage produced |
| 7 | **The cut** | First version, later, never | The owner | It is written in `docs/DECISIONS.md`. Then `factory-plan` |

Small question: only the round that answers it. Whole product: all seven. Round 4 comes as early as you can get it, and again after it: one hour with a real person can overturn a week of simulated ones.

## Rules that keep the rounds honest
- **Marked as simulated.** Every paper by a persona or a made-up case says so in its first line. It is a guess to test, not proof.
- **Judge what exists.** Before a design round, one agent writes down what the product does today, with file names. Otherwise the critics review a memory.
- **The author does not judge.** Whoever wrote the case, the paper or the design does not weigh it.
- **Bring in a stranger.** Once near the end, give only the design to a model from another family, or a person who was never in it. Check each point before you take it: a stranger cannot see the code.
- **No magic in the concept.** Every change on the screen has a visible cause: a message came in, a person pressed something. An estimate is labelled as one.
- **Later overrides earlier, in writing.** A new answer names the old one it replaces.
- **Stop when a round stops changing decisions.** Two rounds with only wording left: cut and build.

## Round 5: run a case through the model
1. An agent that **has not read your model** writes a case: a realistic, awkward customer with 20 to 40 events over months (a change after the order, half a delivery, somebody leaves, two people answer differently). An author who knows the model bends the case to fit it.
2. Two or three agents, each from another role, take every event through the model on paper: **fits**, **strains** (possible, with a workaround), **breaks**, or **left out on purpose**.
3. A judge compares them, checks each claim against the code, and changes the model as little as possible.
4. Count again with the changed model. Then a second case of a **different shape**, because the first one is now what the model was made for.
5. The names go into one glossary. One word for one thing, on screens and in code.

## After the first build
The owner tries it, then testers who have **not read the plan** (`factory-walk`, first-time user). People who read the brief find the jargon normal. What they stumble over goes back into round 6, not into a list of small fixes, when the same confusion shows up in several places.

## Hand over to building
Ready for `factory-plan` when you have: the one page about the trade, the glossary, the stages, the cut, the decisions with their reasons, and a list of guesses still open, each with the cheapest way to find out.
