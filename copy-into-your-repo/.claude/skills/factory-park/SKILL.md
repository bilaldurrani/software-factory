---
name: factory-park
description: 'Write down an idea, risk, gap or piece of technical debt so it is not lost and does not interrupt the work. Use for "we should consider", "later", "park it", "not now", or when an agent finds a defect outside its task.'
---

# Park it

An idea raised in chat is gone tomorrow, and an idea built at once derails today. The paths below are the defaults; `FACTORY.md`, "Where things live", decides.

1. **Something is wrong or missing:** a ticket, `docs/tickets/todo/<TYPE>-<number>-<slug>.md`, with type (`BUG`, `GAP`, `CLEANUP`), date, what a person notices, the cause if proven, options with your recommendation. The next free number: look on all branches, parallel work takes numbers too.
2. **An idea, or a "not now":** one line in `docs/LATER.md`: number, date, who raised it, the idea, why not now, and **when to look again** (a date or an event). Without that last part a list is a graveyard.
3. **The owner decided something:** a line in `docs/DECISIONS.md` instead.
4. Say in one sentence where it went, and return to the work.

Read `LATER.md` before every new plan. For each open line: keep, plan or drop.
