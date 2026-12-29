---
name: code-review
description: "Review code or a diff for real problems. Use when the user asks for a review, feedback on code, or before merging."
---

# Code review

Look for these, in this order:

1. Wrong results: edge cases, empty input, wrong order, race conditions.
2. Security: unchecked input, secrets in code, paths and commands built from user input.
3. Data loss: overwriting, deleting, missing error handling.
4. Things that will confuse the next reader.

For each finding give the file and line, what goes wrong with a concrete example, and the fix. Sort by severity. Leave out matters of taste. If the code is fine, say so in one sentence.
