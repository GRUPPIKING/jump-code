# Changelog

## 1.6.0

New
- Send now: write while the AI works and press “Send now” (Ctrl+Enter). It pauses, reads your message and goes on with it. Waiting messages can be sent right away too
- Rewind: put the files of your project back to how they were before a message. What you changed yourself stays, everything can be taken back, and your own Git is not touched. Needs Git on the PC, the copies stay there and are deleted after 30 days
- Battle: two AIs get the same task, each in its own copy of the folder. Compare the results and pick the winner, only its changes reach your files
- Night shift: a list of tasks that is worked through one after the other, with a report in the morning. When all accounts are empty it waits for the reset
- Jump Wrapped: your year with the AIs as a picture to share, without account names or chats
- The whole app now also speaks Spanish, French, Italian, Polish, Portuguese and Turkish

Fixed
- Messages that waited in line were lost when a session had to wait for a reset twice

## 1.5.0

New
- Use Jump Code from your phone: read along, answer questions, send pictures and start new tasks while the AIs keep working on your PC. Turn it on under Settings → Phone and scan the code with Jump Code Mobile. The Android app is on its way to Google Play, its source is in `mobile/`
- The connection goes straight from the phone to your PC, in the same network or through your own VPN. It is encrypted, there is no server in between, and it is off until you turn it on. The PC has to be on

Fixed
- When a message cannot be sent, attached files stay where they are, and the next try no longer opens a second session
- A scheduled task without a valid weekday could freeze the app
- The library reads pictures only when they come into view

## 1.4.2

New
- Duo mode: several AIs share one task. One plans, one builds, one checks, and what the check finds gets repaired. You choose account, model and effort for every step, for example Claude plans, ChatGPT builds and Gemini checks. Planning and checking can each be switched off
- When a task is finished, a banner with the chat title appears at the top right. Click it to open the chat

Changed
- FINISHED is now a very big white neon word with a green glow behind the chat. After one minute it turns into a few small, dim words
- Any click or key brings the normal background back

## 1.3.0

New
- The token statistics show what your Claude tokens would cost through the API, per day, month, all time and account
- With and without Ponytail, side by side: what you used is counted, what it would have been without the plugin is estimated from its published benchmark
- When a task is finished, the chat gets a touch of green behind the snow and a very big FINISHED

## 1.2.1

Fixed
- The big animations were shifted when Windows scales the screen, for example to 125 or 150 percent

## 1.2.0

New
- Big animations for the effort slider. ChatGPT: a black hole swallows the window and shows a face that blinks twice. Claude: everything burns, and the bot coughs and sweats. OpenCode: the interface turns into falling code. Low levels stay small, the top level takes the whole window, Esc skips it
- Gemini has no levels, so its twin animation plays when you switch to it
- The sliders themselves: smoke and flames, a black hole as the thumb, falling code
- Ultracode button for Claude models with the level xhigh
- Effort slider for OpenCode models that offer thinking levels

Fixed
- Results of workflows and agents that finish in the background are no longer lost
- The seasons ran about three times too fast and the bot walked without moving its legs

## 1.1.2

Fixed
- The starter skills appear right at the first start, without a restart

## 1.1.1

Fixed
- A deleted chat no longer comes back through the automatic import
- The license texts of all bundled parts are included

## 1.1.0

New
- Effort sliders with animation, one for Claude and one for ChatGPT, including the persistent mode of Codex
- Token statistics per day, month and all time, for every account
- Chats from Claude Code, the Claude app and Codex are imported automatically
- Skill library with ten starter skills, and an editor for your own
- The slash menu lists every command, plugin and skill, for every AI
- Seasons on top of the composer, matching the date

Fixed
- The same model no longer appears twice in the picker

## 1.0.0

First version.
