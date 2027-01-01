# Security

## Report a problem

Please do not describe a security problem in a public issue. Open an issue that only says you found one, without details, and you will get a private contact.

Only the [latest release](https://github.com/GRUPPIKING/jump-code/releases/latest) receives fixes.

## What Jump Code can access

- It starts the official programs of the AI providers on your PC. They can read and change files and run commands, limited by the permission mode you choose.
- Passwords and sign-in tokens stay with those programs. Jump Code does not read or store them.
- For Rewind, Jump Code keeps copies of changed project files in `%USERPROFILE%\.jumpcode\rewind`. They never leave the PC and are deleted after 30 days. Files that your `.gitignore` excludes are not copied. You can turn this off under Settings → General.
- API keys that you type in are encrypted with your Windows account.
- PC control can be turned off in the settings. `Ctrl+Alt+Esc` stops everything.
- There is no telemetry and no server of our own.

## The connection for phones

It is off by default. When you turn it on under **Settings → Phone**, Jump Code listens on port 47600 of your PC.

- A phone needs the code from your screen. It works once and for ten minutes, then the phone has its own key. You can remove a phone at any time.
- Every message is encrypted with AES-256-GCM and counts only once. Without a known key the only answer is 403.
- A phone cannot add accounts, sign in, install plugins, change settings, open a terminal or trust a new folder.
- It can do what your AIs may do, including the mode "Full access". Only connect your own phone, and remove it when you lose it.
- Do not open the port to the internet. Use a VPN such as Tailscale on the road.
