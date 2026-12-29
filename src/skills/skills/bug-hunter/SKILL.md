---
name: bug-hunter
description: "Find the real cause of a bug and fix it once. Use for errors, crashes, failing tests or \"it does not work\"."
---

# Bug hunter

1. Reproduce the bug first. Write down the exact input, the expected result and the actual result.
2. Read the whole error message and the stack trace, starting with the first line that belongs to this project.
3. Narrow it down: which was the last point where the data was still right?
4. Form one guess, test it with the smallest possible experiment, and drop it if it is wrong.
5. Fix the cause, not the symptom. Search for the same mistake in other places.
6. Run the reproduction again and add a test that would have caught it.

Never say it is fixed without having seen it work.
