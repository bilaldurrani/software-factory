---
name: factory-light-load
description: 'Go easy on this computer while its owner needs it, then carry on. Use for "I need my PC for a bit", "go easy", a call or presentation that starts, and again for "I am back", "full speed". Not about a slow product or a slow test.'
---

# Light load

```bash
node tools/factory/slot.mjs --light on      # off, status
```
While it is on, one heavy command runs at a time across every chat and worktree on this machine. Running ones are not stopped.

**On:** switch it on without asking. Start no new agent, build, gate or server. Let what runs finish. Tell your running agents. Answer in two lines: what still runs, and about how long.
**Meanwhile:** reading, planning and writing briefs go on. Queue the rest and write the queue down.
**Off:** only when the owner says they are back. Then start what was queued and say what moved.

It only holds back commands that go through the slot script, so it cannot see a build or test suite that was started directly. Treat such a one as the one job and start nothing beside it.
