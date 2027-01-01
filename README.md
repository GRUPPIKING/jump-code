<div align="center">

<img src="src/ui/icon.png" width="112" alt="Jump Code icon: a Minecraft face with a crown">

# Jump Code

**All your AI coding accounts in one Windows app.**<br>
When one account runs out, the next one takes over and keeps working.

[![Release](https://img.shields.io/github/v/release/GRUPPIKING/jump-code?color=e6c700)](https://github.com/GRUPPIKING/jump-code/releases/latest)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)
![Windows 10 and 11](https://img.shields.io/badge/Windows-10%20%7C%2011-0078d4)

### [Download for Windows](https://github.com/GRUPPIKING/jump-code/releases/latest)

</div>

![Jump Code after an account switch](docs/switch.png)

Claude Code, Codex (ChatGPT), Gemini CLI and OpenCode share a single chat. Every step is written down while they work, so the next AI starts exactly where the last one stopped.

| Effort sliders that burn | Seasons that change with the date |
| :---: | :---: |
| ![The effort sliders of Claude and ChatGPT](docs/effort.gif) | ![Snow, an Easter bunny, a pool and pumpkins on the composer](docs/seasons.gif) |

## What it does

- **Several accounts per provider.** Two Claude accounts, one ChatGPT, one Gemini, or any other mix. Each account has its own profile folder.
- **Automatic switching.** When a limit is reached in the middle of a task, the next account in your order continues. When every account is empty, the session waits for the reset and then goes on by itself.
- **Duo mode.** Several AIs share one task: one plans, one builds, one checks, and what the check finds gets repaired (at most twice). You choose account, model and effort for every step.
- **Battle.** Two AIs get the same task, each in its own copy of the folder. Compare the results and pick the winner, only its changes reach your files.
- **Night shift.** Write a list of tasks in the evening. They are worked through one by one, accounts switch when one is empty, and in the morning there is a report.
- **Rewind.** Put your files back to how they were before a message. What you changed yourself stays, and it can be undone. Needs Git on the PC.
- **Send now.** Write while the AI works. Your message waits in line, or the AI pauses and reads it at once (Ctrl+Enter).
- **Jump Wrapped.** Your year with the AIs as a picture to share, without account names or chats.
- **A protocol for the next AI.** Every request, every step and the exact point where work stopped is written down as it happens and handed over. No model is needed for that, so it also works when the old account is already empty.
- **On your phone.** Read along, answer questions and start new tasks from Android while the AIs work on your PC. The phone talks straight to your PC, encrypted and without a server in between. More [below](#jump-code-on-your-phone).
- **All limits in one place**, with confetti when one resets: small for the 5-hour limit, huge for the weekly one.
- **Tokens per day, month and all time**, for all accounts together or each one alone.
- **Your old chats come along.** Chats from Claude Code, the Claude app and Codex appear in the sidebar by themselves. Continue any of them with any AI; the originals stay unchanged.
- **A skill library.** Every skill of every plugin works with every AI. Type `/` to pick one, or write your own. Ten starter skills are included.
- **The interface takes on the color of the AI** you are talking to.
- **Seasons.** Snow piles up on the composer until the bot shovels it away. There are fireworks at New Year, a rabbit that hides eggs at Easter and a pool in summer.
- **Plugins.** On first start Jump Code finds the plugins and skills of Claude Code, the Claude app and Codex on your PC and copies them into one library. You can install more from the official catalog, from GitHub or from a folder.
- **PC control.** Every AI can see the screen and use mouse, keyboard and programs. The permission mode decides whether it asks first. `Ctrl+Alt+Esc` stops everything.
- Permission prompts, plan mode, diffs, file browser, terminal, web preview, Git worktrees, projects, scheduled tasks, search, voice typing, dark and light theme. In English, German, Spanish, French, Italian, Polish, Portuguese and Turkish.

<img src="docs/battle.png" width="520" alt="A battle: Claude and ChatGPT side by side with the same task">

![Usage limits of several accounts](docs/limits.png)

![Tokens per day](docs/tokens.png)

## Install

1. Download `Jump-Code-Setup-x.y.z.exe` from the [latest release](https://github.com/GRUPPIKING/jump-code/releases/latest) and run it.
2. The installer is not signed, so Windows SmartScreen shows a warning the first time. Click **More info**, then **Run anyway**. Every installer is built by [GitHub Actions](https://github.com/GRUPPIKING/jump-code/actions) from the code you see here, and its checksum is in `SHA256SUMS.txt`.
3. Open **Settings → Accounts** and connect your accounts. Jump Code opens the sign-in page of the provider.

You need Windows 10 or 11. [Node.js](https://nodejs.org) is only needed when Jump Code has to install a missing program (Gemini CLI, for example), and [Git](https://git-scm.com) for diffs, worktrees and plugins from GitHub.

## Jump Code on your phone

![Jump Code Mobile: a chat, the choice of the AI and the usage limits](docs/phone.png)

1. In Jump Code on your PC, open **Settings → Phone** and turn the connection on. If Windows asks about the firewall, allow private networks.
2. Open Jump Code Mobile and scan the code on your PC.

Phone and PC have to be in the same network, and the PC has to be on. On the road it works through a VPN such as [Tailscale](https://tailscale.com). The app has no push notifications yet, because they would need a server.

The Android app is on its way to Google Play. Until then you can build it yourself, see below. It also has a demo that works without a PC. What happens with your data is in [PRIVACY.md](PRIVACY.md).

## Build it yourself

```
npm install
npm start        # run from source
npm test         # unit tests, use no quota
npm run dist     # installer in dist/
```

The Android app is in `mobile/`. It uses the same interface as the desktop app inside [Capacitor](https://capacitorjs.com). You need JDK 21 and the Android SDK (platform 37), and the steps above have to be done first.

```
cd mobile
npm install
npm run android  # app/build/outputs/apk/debug/app-debug.apk
```

## How it works

Jump Code does not talk to any AI service itself, with one exception listed below. It starts the official, unmodified programs of the providers and speaks their documented interfaces:

| Provider | Program | Interface |
| --- | --- | --- |
| Claude | Claude Code | `stream-json` |
| ChatGPT | Codex | `codex app-server` |
| Gemini | Gemini CLI | Agent Client Protocol |
| OpenCode | OpenCode | Agent Client Protocol |
| Anything else | your own command | Agent Client Protocol |

Signing in always happens in the provider's own flow. Jump Code never reads or stores passwords or sign-in tokens. API keys you type in (Gemini, OpenCode) are encrypted with your Windows account. API keys from your Windows environment are hidden from the programs, so a subscription account never runs on a paid key by accident.

The exception: for OpenCode Go, limits are read from its official usage endpoint. Gemini does not report what is left, so Jump Code counts requests and marks the number as approximate.

Everything is stored in `%USERPROFILE%\.jumpcode`. There is no telemetry.

| Path | Content |
| --- | --- |
| `src/main/engine.js` | sessions, turns, switching, waiting, scheduled tasks |
| `src/main/duo.js` | duo mode: who comes next and what each AI is told |
| `src/main/battle.js`, `night.js`, `wrapped.js` | battles, the night shift and the numbers for the picture of your year |
| `src/main/rewind.js` | snapshots of the project folder in a hidden Git store, used by rewind and battles |
| `src/main/limits.js` | normalizes limits, detects resets, picks the next account |
| `src/main/handoff.js` | the protocol and the handover text |
| `src/main/providers/` | one adapter per interface |
| `src/main/plugins.js`, `skills.js` | plugin import, catalog, skill library |
| `src/main/history.js`, `tokens.js` | chats and token counts from other apps, read only |
| `src/main/phone.js` | the encrypted connection for phones |
| `src/pc/` | the MCP server for PC control |
| `src/ui/` | interface (Preact and htm, no bundler) |
| `mobile/` | the Android app: start page, connection, demo, Android project |
| `src/skills/` | the starter skills |
| `src/locales/` | translations, English is the source language |

## Contributing

Bugs, ideas and pull requests are welcome. [CONTRIBUTING.md](CONTRIBUTING.md) explains how to start, and [SECURITY.md](SECURITY.md) how to report a security problem.

## Please note

- Read the terms of your providers before you use several accounts with automatic switching. What they allow is between you and them, and it can change.
- An AI with the mode "Full access" can do anything you can do on your PC. Use it only in folders you trust.
- Jump Code is an independent project. It is not made, endorsed or supported by Anthropic, OpenAI, Google, OpenCode, Mojang or Microsoft. Their names are used only to say which program is being started. The colored badges are our own drawings, not their logos.

## License

[MIT](LICENSE). The app bundles [Preact](https://preactjs.com), [htm](https://github.com/developit/htm), [marked](https://marked.js.org), [DOMPurify](https://github.com/cure53/DOMPurify), [highlight.js](https://highlightjs.org), [xterm.js](https://xtermjs.org), [node-pty](https://github.com/microsoft/node-pty), [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator), [Lucide](https://lucide.dev) icons and the Source Serif 4 font (SIL Open Font License), each under its own license. The license texts are part of the app (`src/ui/vendor/licenses.txt`). The Android app also bundles [Capacitor](https://capacitorjs.com) and [jsQR](https://github.com/cozmo/jsQR).
