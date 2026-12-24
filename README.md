<h1 align="center"><img src="docs/assets/icon.png" width="76" alt=""><br>Hermes Assistant</h1>

<p align="center">
  <b>An AI assistant that runs on your Mac, model included.</b><br>
  It searches, edits files and runs commands.<br>
  It shows you each step, and asks before commands it classes as risky.
</p>

<p align="center">For Apple silicon with 16 GB of memory or more. Free and open source.</p>

<p align="center">
  <a href="#install">Install</a> ·
  <a href="#when-it-asks-and-when-it-does-not">When&nbsp;it&nbsp;asks</a> ·
  <a href="#limits">Limits</a> ·
  <a href="#what-leaves-your-mac">What&nbsp;leaves&nbsp;your&nbsp;Mac</a> ·
  <a href="docs/guide/README.md">Guide</a>
</p>

<p align="center"><picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/demo-dark.webp">
  <img src="docs/assets/demo-light.webp" width="1200" alt="A request in Hermes Assistant. It has searched the web and edited a file, and now shows the exact command to delete a folder and waits for Approve or Deny. Then it answers and lists what it did, with an Undo beside the file edit.">
</picture><br>
<sub>The real app with invented data. The pace is scripted, not a speed test.</sub></p>

## A day with it

<p align="center">
  <picture><source media="(prefers-color-scheme: dark)" srcset="docs/assets/day-1-dark.webp"><img src="docs/assets/day-1-light.webp" width="406" alt="8:00 AM, What is today like? The Briefing lists four events and three news headlines, each with its outlet and which way that outlet leans."></picture>
  &nbsp;
  <picture><source media="(prefers-color-scheme: dark)" srcset="docs/assets/day-2-dark.webp"><img src="docs/assets/day-2-light.webp" width="406" alt="10:30 AM, What does Mara need for Friday? The Quick Ask panel answers: the number of guests, by noon. It names the file it read and offers to write a reply."></picture>
</p>

- **A brief before you ask.** Your calendar and the news at 8, a midday pulse and an evening wrap.
- **An answer from any app.** Press <kbd>⌃</kbd> <kbd>⌥</kbd> <kbd>Space</kbd> and ask. Away from the Mac, write to it through your own Telegram bot.
- **What needs you, and why.** Messages, events and approvals that cannot wait, at most five at a time.
- **One story, three tellings.** *Every Lens* puts the left, the center and the right side by side.
- **A memory you can read.** See what it knows about you, correct it, or archive it.

<p align="center"><picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/hub-dark.webp">
  <img src="docs/assets/hub-light.webp" width="1200" alt="The Hub. Needs you: a message that wants an answer by noon and a meeting in 56 minutes, each with the reason it is there. Below it, today's calendar and two news stories as told by left, center and right outlets.">
</picture><br>
<sub>The Hub. There are more than 20 widgets to choose from.</sub></p>

There is more, all optional: [dictation](docs/guide/dictation.md) into any app, a [throwaway computer](docs/guide/sandbox-computer.md) with its own browser, [draft pull requests](docs/guide/github.md) you review first, and a way for [Claude Code](docs/guide/mcp.md) to search your notes and calendar. [Everything it does](docs/guide/features.md)

## When it asks, and when it does not

If it asked about everything, you would stop reading. This is where the line is.

| It stops and asks, or refuses | It goes ahead |
|---|---|
| Deleting a folder and everything in it | Reading files, searching, opening web pages |
| Changing credential files, or system files in `/etc` | Writing, overwriting or deleting single files in most places |
| Clicking and typing on your screen | Clicking, typing and sending forms in its own browser |
| Writing to protected places, such as `~/.ssh` | `git push`, `curl` and other ordinary commands |

<p align="center">
  <picture><source media="(prefers-color-scheme: dark)" srcset="docs/assets/trust-dark.webp"><img src="docs/assets/trust-light.webp" width="406" alt="In Settings, What may it do alone? Credential and SSH writes, disk and block devices, and privilege escalation are each set to Never. Auto is locked for all three."></picture>
  &nbsp;
  <picture><source media="(prefers-color-scheme: dark)" srcset="docs/assets/record-dark.webp"><img src="docs/assets/record-light.webp" width="406" alt="5:40 PM, What did it change? The Flight Recorder lists two file edits marked reversible, each with an Undo button, and a folder deletion marked irreversible."></picture>
</p>

- **You can move the line.** There are 20 action classes, each set to *Auto*, *Ask* or *Never*. The riskiest can never be *Auto*.
- **You can take edits back.** Every action is on record, and file edits marked *reversible* have an Undo. What a command deletes has no Undo, and a single file goes without asking.
- **Undo has limits.** It covers files it writes or edits in a project folder, from the app. It does not cover terminal commands, or anything you ask through Telegram.

## Install

You need macOS 14 or newer, Apple's command line tools (`xcode-select --install`) and Python 3.12 or newer (`brew install python@3.12`, with [Homebrew](https://brew.sh)). If you already use Hermes Agent, read [Installing, in full](docs/guide/install.md) first.

Open Terminal and paste these one after the other.

**1. Get the code.**

```bash
git clone https://github.com/Emran05/hermes-assistant-local.git ~/HermesAssistant
cd ~/HermesAssistant
```

**2. Install [Hermes Agent](https://github.com/NousResearch/hermes-agent) 0.18,** the agent underneath. The first line points it at the model on your Mac, so keep the order. The last one checks the installer:

```bash
mkdir -p ~/.hermes && cp -n config.yaml ~/.hermes/config.yaml
curl -fsSL -o hermes-0.18-install.sh \
  https://raw.githubusercontent.com/NousResearch/hermes-agent/v2026.7.1/scripts/install.sh
echo "a93c65b01ea392e179cf872e182bd01a2b65c0c15f17833e9f9569033ef10e07  hermes-0.18-install.sh" \
  | shasum -a 256 -c
```

It must say `OK`. If it does not, stop there. Then:

```bash
bash hermes-0.18-install.sh --branch v2026.7.1 \
  --commit 19d4174454624a1ca91bc47b8f2a7ae8c3b4b5d3 --skip-setup
~/.local/bin/hermes --version
```

The version it prints must be `0.18.0`.

**3. Build the app** and start its background services.

```bash
./install.sh --app --mlx-venv
```

On a new Mac it ends by telling you to pick a model. If it says *not finished*, it names what is missing.

Then open **Hermes Assistant** from Applications. Setup looks at your Mac, suggests a model and downloads it. That is the long part: 17 GB takes about 25 minutes at 100 Mbit/s.

| Your Mac | It suggests | Download |
|---|---|---|
| Plain M1 with 16 GB | Qwen3.5-2B, mostly for chat | 2 GB |
| Plain M2 or M3 with 16 to 24 GB | Qwen3.5-4B | 3 GB |
| Most others | Qwen3.5-9B | 6 GB |
| 48 GB or more with an M5 Pro, M4 Max, M5 Max or Ultra | Qwen3.8-27B | 17 GB |

Plug a MacBook in first: on battery, setup suggests a smaller model. Hermes Agent, its browser and the model software come on top, so allow a few more GB.

- To see what step 3 would do and change nothing: `./install.sh --app --mlx-venv --dry-run`
- To stop and remove the services: `./install-services.sh --uninstall`

[Installing, in full](docs/guide/install.md) explains each step, has the exact model table, and says what to do if you have another version of Hermes Agent.

## Limits

- **Do not run `hermes update` for now.** This app works with Hermes Agent 0.18. On 1.x, new chats in it fail.
- **Approvals cover a list, not everything.** What is not on the list runs without asking. [SECURITY.md](SECURITY.md) says what the guards do not stop.
- **The dashboard has no login.** Anything that runs on this Mac can reach it, containers included. Turn off the Guest account, and do not run containers you do not trust beside it.
- **Small models make more mistakes.** The pictures here show the 27B. A 4B or 9B handles everyday questions and simple tasks, not everything the 27B can.
- **The first answer after a break is slow.** The model leaves memory after ten idle minutes. Loading the 27B again takes 30 to 50 seconds on an M5 Max with 64 GB, and can take longer on others.
- **Apple has not signed the app.** The one you build here opens normally. The zip on the Releases page is only the window, needs this install too, and is blocked by macOS until you allow it.
- **Two things need an extra step.** Messages need Full Disk Access, and calendar events need `brew install ical-buddy`.
- **One person makes this.** It works on the Mac it was made on. If yours finds something new, [please say so](https://github.com/Emran05/hermes-assistant-local/issues). Pull requests are welcome too.

## What leaves your Mac

The model runs on your Mac, and your conversations, memory and notes are files on its disk. There is no account to make and no price per message. It is not an offline app, though:

| What goes out | When |
|---|---|
| News feeds, weather, markets, update checks | On their own, while the services run |
| Web searches, any address its commands or browser open, and a look-up of known threats | When a task uses them |
| Model downloads from Hugging Face | When you pick a model |
| Telegram, Google (read-only), GitHub | Only if you connect them |
| Questions to Claude, with their context | Only if you switch it on |

Settings › Connections lists these paths, with a switch where there is one. [Every path, in words](docs/guide/privacy.md)

## Guide

- **Set up:** [install, in full](docs/guide/install.md) · [updating](docs/guide/updating.md) · [Telegram, Google, Discord](RUNBOOK.md) · [GitHub](docs/guide/github.md)
- **Use:** [everything it does](docs/guide/features.md) · [memory](docs/guide/memory.md) · [dictation](docs/guide/dictation.md) · [branching](docs/guide/branching.md) · [web pages](docs/guide/web-pages.md) · [sandbox computer](docs/guide/sandbox-computer.md) · [Claude Code](docs/guide/mcp.md)
- **Tune:** [tools and prompt size](docs/guide/prompt-budget.md) · [long conversations](docs/guide/context.md) · [long tool results](docs/guide/tool-output.md) · [testing the model](docs/guide/evals.md) · [traces](docs/guide/traces.md)
- **Fix:** [doctor](docs/guide/doctor.md) · [troubleshooting](docs/guide/troubleshooting.md)
- **Look inside:** [how it is built](docs/guide/architecture.md) · [security](SECURITY.md) · [contributing and tests](docs/guide/contributing.md) · [changelog](CHANGELOG.md)

## Thanks and license

Built on [Hermes Agent](https://github.com/NousResearch/hermes-agent) by Nous Research, [MLX](https://github.com/ml-explore/mlx) by Apple and the [Qwen](https://huggingface.co/Qwen) models, and not affiliated with any of them. [All credits](docs/guide/credits.md)

[MIT](LICENSE), © 2026 Emran Nasseri, except the GSAP files in `dashboard/vendor/gsap/`, which have [their own license](docs/guide/credits.md#third-party-code).
