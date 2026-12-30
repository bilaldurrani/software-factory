# Hand-back format

One file per agent, at the path in the brief. Start it within 15 minutes, update it after each commit, so anyone can carry on when you are stopped.

1. **State and next step:** one paragraph, always current.
2. **Branch, base, last commit.**
3. **Built:** what a person can now do or no longer sees, the proven cause, what failed first, files.
4. **Checks passed:** each command with the line that shows its result, word for word. Planted faults, if any: one line each, caught or not caught. The checker builds on this list, so leave nothing out, least of all a fault no test caught.
5. **Written, not run:** every check you could not run, and its exact command.
6. **For the orchestrator to judge:** choices, with your recommendation.
7. **Defects seen outside the task.**
8. **How the checker can break this:** the three most likely faults.
9. **What slowed me down:** obstacle, minutes, what would remove it. Or "nothing".
