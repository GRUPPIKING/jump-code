---
name: write-tests
description: "Add useful tests to existing code. Use when the user wants tests, or after a bug fix or new feature."
---

# Write tests

1. Use the test setup the project already has. Do not add a new framework.
2. Test behavior from the outside, not internal details.
3. Cover the normal case, the empty case, the limits and one case that must fail.
4. Give each test a name that says what is expected.
5. Break the code on purpose once to see that the test fails, then restore it.
6. Run the whole suite at the end and report the result honestly.
