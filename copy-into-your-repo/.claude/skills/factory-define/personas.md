# Decide an open spec question with personas

Agents play the people a feature affects and answer the same question, each on its own. A judge weighs their papers and recommends. The owner decides.

**Personas are invented.** Their papers are good at finding what the plan forgot and who would object. They are not proof that real people want something. When a real user can be asked, ask that person.

## When it is worth it
All three hold:
- the question changes what gets built, and is dear to change later;
- the people affected would want different things;
- reading the code, or one question to the owner, does not settle it.

Not for: how the code is built, wording, or a choice the owner already made. "Does this work at all?" is a spike, not a persona question.

## 1. Keep the personas in one file
`docs/PERSONAS.md`, used again for every question and corrected when something real is learnt. Four to eight people, each one a role and never a real name:

```markdown
## P1. <role>
- Who: <their work, how much of it, on which device>
- Comes to do: <the two or three things that matter to them>
- Fears: <what costs them time, money or face>
- Would never accept: <...>
- Does not care about: <...>
- Based on: <a call, a ticket, support mail, or "a guess">
```

Take in the one who pays, the one who does the work every day, and the one who has to clean up when it goes wrong. No file yet: draft it and show it to the owner before the first round.

## 2. Write the brief
One page, the same for everybody, in `docs/define/<name>/personas/BRIEF.md`:
- how the product works today;
- each open question with its options, "leave it as it is" included;
- what is already decided and not open.

Do not say which option you like.

## 3. One agent for each persona, side by side
Sonnet is enough. Each gets the brief, its own persona and the material (screens, documents, a running product), and does not see the other papers. It writes `P<n>.md`, one page at most:
1. for each question: my choice, and what happens in my working day because of it;
2. what I would refuse, and why;
3. what nobody asked and I need;
4. what I do not know. A persona may say "no opinion"; it does not make up numbers or facts.

In round 3 of `factory-define` there are no options to choose from yet. Point 1 is then: do your own job in the concept. What can you do, do in part, or not do at all, and where does the work pass to somebody else?

## 4. One judge
A stronger agent (Opus) that wrote none of the papers. It reads all of them and the product as it is, and writes `JUDGE.md`:

| Question | Who wants what | Recommended | Why | What it costs the others | How sure |
|---|---|---|---|---|---|

- It weighs reasons; it does not count votes. One persona with a real blocker beats four with a taste.
- It keeps a disagreement visible. It does not mix two options into one nobody asked for.
- It marks what rests on a guess, and names the cheapest way to find out: a question to a real user, or a spike.

## 5. The owner decides
Show the owner the table: questions the judge is sure of together, the others one at a time. Nothing is decided before the owner answers. Then:
- each answer goes to `docs/DECISIONS.md`, with "personas and judge, accepted by the owner" as the how;
- the checklist is written from the decisions, not from the papers;
- what was turned down but is worth keeping goes to the kept-for-later list.

A second round only when the answers changed the question. Its brief starts from the first `JUDGE.md`.
