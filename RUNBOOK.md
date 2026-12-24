# Personal Assistant Agent — Setup Runbook (M5 Mac, headless, always-on)

What this setup gives you:
- **Reach:** Telegram bot, locked to your user ID only.
- **Autonomy:** Hermes asks before commands it classes as risky (recursive delete,
  changing credential files or system files in `/etc`, and so on). A plain delete,
  overwrite, `git push` or web request is not on that list. Undo covers only the files the
  recorder marks reversible.
- **Phase 1 integrations:** Google Calendar and Gmail (read-only: Hermes writes reply text, you send it), Discord.
- **Phase 2 (harder, do after phase 1 works):** iMessage (Photon), Microsoft Teams, Slack, Notion.

The golden rule while you build: get the reliable core working end-to-end
*before* touching the shaky integrations. A working small assistant beats a
broken ambitious one.

---

## 0. Prerequisites
- Apple Silicon, macOS 14 (Sonoma) or newer.
- **Python 3.12+** (`./install.sh` checks it). Homebrew for the two packages
  below. Node.js only if you later add an `npx`-based MCP server.
- `brew install ical-buddy` if you want calendar events: the Today widget, the
  briefs, Needs-you and search read the macOS Calendar through it.
- `brew install ffmpeg` (needed if you later want voice memo transcription).

## 1. Install the local model server
Don't `pip install --upgrade mlx-lm` (or mlx-vlm) into the system Python: the
primary model runs from an isolated venv with pinned versions, and mlx-vlm
0.6.15–0.6.17 corrupt output when two requests overlap. On a new Mac no model can run
without that venv. `./install.sh` asks and builds it; on its own:
```bash
./install-mlx-vlm-venv.sh    # ~/.hermes/mlx-vlm-venv, mlx-vlm 0.6.14 + pins
```
The model server is **on demand**. `./mlx-server.sh` run by hand prints
"on-demand mode: no fresh start token — not loading the model" and exits; the
dashboard starts it (with a one-off start token) when a chat or Telegram turn
needs it, or when you press "Wake now" in the model menu. To keep it running
anyway, install the services with `HERMES_MODEL_ALWAYS_ON=1 ./install-services.sh`.
The first start downloads the model you picked (~17 GB for Qwen3.8-27B, less for the
smaller ones). While
it is awake:
```bash
curl http://127.0.0.1:8080/v1/models
```

## 2. Install Hermes
**Do not run `hermes update` for now.** This app works with Hermes Agent 0.18. On 1.x,
new chats in it fail.

The installer at the usual address gives the newest version, so take the one from the 0.18
release. **Do section 3 first**, so the config is in place: Hermes' installer keeps a
`config.yaml` that is already there, and otherwise writes one that names a hosted model.
```bash
curl -fsSL -o hermes-0.18-install.sh \
  https://raw.githubusercontent.com/NousResearch/hermes-agent/v2026.7.1/scripts/install.sh
echo "a93c65b01ea392e179cf872e182bd01a2b65c0c15f17833e9f9569033ef10e07  hermes-0.18-install.sh" \
  | shasum -a 256 -c
```
The last line must say `OK`. If it does not, stop there. Then:
```bash
bash hermes-0.18-install.sh --branch v2026.7.1 \
  --commit 19d4174454624a1ca91bc47b8f2a7ae8c3b4b5d3 --skip-setup
~/.local/bin/hermes --version
```
The version it prints must be `0.18.0`. If the installer asks about the gateway, answer n.
`python3 dashboard/hermes_version.py steps` prints these steps and whatever else your Mac needs.

Then run `./install.sh`. It sets up the rest and says at the end what is still missing. If you
chose another model than the 27B before, it also prints
`~/.local/bin/hermes config set model.default <id>`: run that too, because the model server
refuses a request for any other model.

If you have another version already, read
[Installing, in full](docs/guide/install.md#if-you-have-another-version-of-hermes-agent).

## 3. Drop in the config
`./install.sh` seeds both files when they are missing (it never overwrites
one). By hand, before section 2:
```bash
mkdir -p ~/.hermes
cp -n config.yaml ~/.hermes/config.yaml   # already points Hermes at 127.0.0.1:8080
cp -n env.example ~/.hermes/.env          # then fill in what you use; empty = off
chmod 600 ~/.hermes/.env
```
The seed pins `approvals.mode: manual` and a local TTS voice, and adds no MCP
servers. `python3 dashboard/doctor.py` checks the file for drift later.

## 4. Telegram bot (your only reach-in channel)
1. In Telegram, message **@BotFather** -> `/newbot` -> copy the token.
2. Message **@userinfobot** -> copy your **numeric** user ID.
3. Put both in `~/.hermes/.env` (`TELEGRAM_BOT_TOKEN`, `TELEGRAM_ALLOWED_USERS`).
4. `TELEGRAM_ALLOWED_USERS` must be **only your ID** — this is the lock that
   stops anyone who finds the bot from driving your agent.
```bash
hermes gateway setup      # pick Telegram, paste token + your id
```

## 5. Google Calendar + Gmail (read-only)
Connect Google from the dashboard, not through an MCP server: **Settings ›
Connections › Google** walks you through creating an OAuth **Desktop app**
client in Google Cloud Console and pasting it in. The dashboard builds the
consent request itself and asks for exactly `gmail.readonly`,
`calendar.readonly` and `contacts.readonly` (`GOOG_SCOPES` in
`dashboard/aux_google.py`). It refuses and revokes any grant that includes a
send-capable Gmail scope: Google has no draft-only scope, and `gmail.compose`
can send. The agent reads your calendar and mail and writes reply text; you
send it yourself.

## 6. Discord (phase 1)
1. https://discord.com/developers -> New Application -> Bot -> copy token.
2. Put token in `.env`; set `DISCORD_ALLOWED_CHANNELS` to your own channel ids.
3. `hermes gateway setup` -> add Discord.

## 7. Start it as an always-on service
```bash
hermes gateway install     # installs background service (survives reboot)
hermes gateway start
hermes gateway status
```
Text your bot "what's on my calendar today?" from Telegram to smoke-test.

## 8. The daily agenda nudge
The dashboard sends the morning brief, the midday pulse and the evening wrap to
Telegram — set the times and the master switches in **Settings › Proactive**.
(Hermes does not read a `cron:` block in config.yaml; its own scheduler keeps
jobs in `~/.hermes/cron/jobs.json` — see `hermes cron`.)

---

## What asks, and what does not
- Reading (events, email, Discord) just happens, and so does any command that is not
  on the list of risky ones: a plain delete, an overwrite, a `git push`, a web request.
- A command Hermes classes as risky, screen control, and a write to a protected folder
  **pause** and ask you: a card in the dashboard, or `/approve` and `/deny` in
  Telegram. Use `/verbose` to see what it runs.
- Undo covers only the files the recorder marks reversible, never a Telegram turn.
- Once you trust a class of action you can loosen it. Setting a
  class to Auto in the dashboard's Trust panel approves only a single, simple
  command of that class: a chained or very long command still asks.

## Phase 2 — the harder integrations (attempt AFTER phase 1 is solid)
- **iMessage:** `hermes photon setup` (Photon = BlueBubbles successor, no Mac
  relay). Better odds than the old bridge, still fiddly across macOS updates.
- **Microsoft Teams:** `hermes gateway setup` -> Teams. Needs Azure/Graph app
  registration and often **org-admin consent** you may not control. If your
  Teams is a school/work tenant, expect to hit a permissions wall.
- **Slack:** create a Slack app + bot token, add to gateway. Workspace-admin
  install may be required.
- **Notion:** add a `notion` entry under `mcp_servers:` in
  `~/.hermes/config.yaml` (see `hermes mcp`), set `NOTION_TOKEN`, and share the
  target pages/DB with the integration. An MCP server is a new process and a
  new network path; doctor's drift check lists it while it is enabled.
- **GitHub:** Settings › GitHub, in the dashboard. See
  [docs/guide/github.md](docs/guide/github.md).

## Security reminders (an always-on agent with your data is a real surface)
- Keep `TELEGRAM_ALLOWED_USERS` to only you.
- Keep Gmail at `gmail.readonly`. `compose`, `modify` and `send` can all send
  mail; the dashboard refuses and revokes a grant that includes any of them.
  Don't add an MCP server or skill that can send.
- `chmod 600 ~/.hermes/.env`; never commit it anywhere.
- The model runs on this Mac, so Hermes sends your calendar and mail content to no
  hosted model unless you switch on Claude escalation. What you ask over Telegram,
  and the answer, pass through Telegram. Settings › Connections › Data & Network
  lists everything that can go out.
- Watch Activity Monitor the first few days: if memory pressure goes yellow/red
  or swap kicks in, you're context/KV-bound — pick a smaller model in the model
  menu (`model.context_length` cannot go much lower: Hermes refuses less than
  64k). The dashboard also refuses new model work above its memory ceiling and
  restarts the server past a hard one.

## If something breaks
```bash
python3 dashboard/doctor.py   # START HERE — 24 read-only checks, one screen,
                              # exit 1 if anything FAILed. Never wakes the model.
python3 dashboard/hermes_version.py check   # is this a Hermes the app works with
hermes doctor          # diagnoses common issues
hermes gateway status  # is the service up?
hermes dump            # paste into a GitHub issue for support
```

### The sandbox computer (optional)
The card is on the Agent page, activity panel, Screen. Doctor's **Sandbox computer** line
covers everything that lasts; the card says the rest in one sentence. A start takes 2 to 6 seconds (measured on
an M5 Max), about 8 right after a build.
```bash
tools/sandbox.sh status                       # changes nothing
python3 dashboard/doctor.py                   # image, plugin, leftovers
python3 dashboard/sandbox_box.py containers   # its containers, if any are left
```
| It says | Do this |
|---|---|
| Not set up / It needs a rebuild | `tools/sandbox.sh setup` in Terminal. It asks before it downloads. |
| OrbStack is not running | `open -a OrbStack`. Hermes never starts it. |
| Docker did not answer in time | Restart OrbStack. |
| Another sandbox computer is running / leftover containers | `python3 dashboard/sandbox_box.py remove-containers`. They should also end by themselves within 22 minutes. |
| The computer is still there. Restart OrbStack | It did not end by itself and Docker could not remove it. Restarting OrbStack ends all your containers. |
| Your VPN has too many networks | More than 64 networks to close off. Turn the VPN off for the session. |
| The sandbox did not start as expected, so it was removed | The check after the start found a difference from what was asked for. Do not work around it: update OrbStack, run `setup` again, and report it if it stays. |
| The connection guard did not start. Try again. | Once more; then `setup` again. |
| The screen / message bus / window manager / way to the connection guard / browser / controls / sandbox did not start, twice | Hermes already tried again by itself; the first failure is in `~/.hermes/logs/dashboard.log` (`[sandbox] start`). Wait a minute and start it again, then restart OrbStack, then `setup` again. |
| It ran out of room | A heavy site. Ask for a simpler one. |
| It used too much data / contacted too many sites | A limit, on purpose. Name one site in the goal. |
| The model could not give a usable answer / It went in circles | A smaller goal, or the larger model. |
| Your Trust settings do not allow it | Settings › Permissions & Trust › Sandbox computer is on Never. |
| Ten sessions in one day is the limit | Wait. The count survives a restart. |
| Only the dashboard window can do this | The click did not come from the app's window. In Quick Ask, use the main window. |
| The agent says the sandbox computer is not set up, but it is | The plugin is loaded when Hermes starts: run the restart commands `setup` printed. They end a chat that is running. |

To switch it off: press Stop if one is running, then Settings › Permissions & Trust › Sandbox
computer › Never (that keeps new ones from starting; it does not end a running one). To remove it:
`tools/sandbox.sh remove`.
