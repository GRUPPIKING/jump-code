# Contributing

Thank you for helping!

## Report a bug or suggest something

Use the [issue templates](https://github.com/GRUPPIKING/jump-code/issues/new/choose). Remove email addresses, keys and private paths from screenshots and logs first.

## Change the code

1. Fork the repository and create a branch.
2. Run `npm install`, then `npm start`. You need Windows and Node.js 22 or newer.
3. Make your change. For new logic, add a test in `test/`.
4. Run `npm test`. The tests use a fake AI program and no quota.
5. Open a pull request that says what changes for the user.

To try things without touching your own data, set `JUMPCODE_HOME` to an empty folder before you start the app.

## Good to know

- Plain JavaScript, no bundler and no TypeScript. The interface uses Preact with `htm`.
- Texts are written in English inside `t('...')`. Add the German text to `src/locales/de.json`; a test checks that none is missing.
- A new language is one more file in `src/locales/`.
- A new AI program that speaks the Agent Client Protocol needs no code. Add it under **Settings → Accounts** as your own command.
- The programs of the providers are started unmodified, and signing in stays in their own flow. Pull requests that change this are not accepted.
- Do not add logos of other companies. The badges are our own drawings.
