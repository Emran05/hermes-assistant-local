# Installing, in full

## Requirements

- A Mac with **Apple Silicon** (M-series). There is no Intel path — MLX runs on
  the Apple GPU.
- **macOS 14** (Sonoma) or newer.
- **Xcode command line tools**: `xcode-select --install`.
- **Python 3.12+** on your PATH. The dashboard is stdlib-only, but it needs a
  modern one.
- **Memory and chip decide the model.** Setup reads both and suggests one:

  | Your Mac | Suggested assistant | Download |
  |---|---|---|
  | under 16 GB, or a plain M1 with 16 GB | Qwen3.5-2B: chat first, small context | ~2 GB |
  | 16 to 24 GB with a plain M2 or M3, or an M4 with 8 GPU cores | Qwen3.5-4B | ~3 GB |
  | 16 to 47 GB with any other chip | Qwen3.5-9B | ~6 GB |
  | 48 GB or more with an M5 Pro, a fast Max or an Ultra | Qwen3.8-27B | ~17 GB |
  | 48 GB or more with any other chip | Qwen3.5-9B | ~6 GB |

  "A fast Max" is an M4 Max or M5 Max, an M3 Max with 40 GPU cores or an M2 Max
  with 38. Plug a MacBook in before setup: on battery it suggests the 9B where the
  table says 27B. You can pick another model at any time.

  Keep 5 GB of disk free beside the download. The assistant's model sleeps after
  ten idle minutes and gives its memory back.
- **[Hermes Agent](https://github.com/NousResearch/hermes-agent) 0.18**, installed in
  the steps below. **Do not run `hermes update` for now.** This app works with Hermes
  Agent 0.18. On 1.x, new chats in it fail.
- The **model environment** (mlx-vlm), a few hundred MB to download and about 700 MB
  once installed. It is needed: on a new Mac no model can run without it.
  `./install.sh` asks before it installs it, `./install.sh --mlx-venv` does it without
  asking, and `./install-mlx-vlm-venv.sh` does it on its own.
- Optional: **icalBuddy** (`brew install ical-buddy`) for calendar events. The
  Today widget, the briefs, Needs-you, search and the MCP calendar tools read
  the macOS Calendar through it; without it they have no calendar.

## Install

**1. The source, and a configuration that uses the model on this Mac.**

```bash
git clone https://github.com/Emran05/hermes-assistant-local.git ~/HermesAssistant
cd ~/HermesAssistant
mkdir -p ~/.hermes
cp -n config.yaml ~/.hermes/config.yaml
cp -n env.example ~/.hermes/.env
chmod 600 ~/.hermes/.env
```

Do this before you install Hermes Agent. Its installer writes a `config.yaml` that
names a hosted model, but it keeps one that is already there. `cp -n` never replaces a
file either.

**2. Hermes Agent 0.18.** The installer at the usual address gives the newest version, so
take the one from the 0.18 release, and check it before you run it:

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

The version it prints must be `0.18.0`. (The tag says 2026.7.1, the version inside it is 0.18.0,
and the commit is the one this project is tested with.) Add `--skip-browser` to leave out
Chromium, and with it the agent's browser tools.

**3. Hermes Assistant.**

```bash
./install.sh --app --mlx-venv
```

That checks your Mac and the version of Hermes Agent, fills in `~/.hermes/.env` and
`~/.hermes/config.yaml` from the templates if they are missing (never overwriting existing
ones), builds the model environment and the app, and installs the launchd services. Run `./install.sh --app --mlx-venv --dry-run`
first if you want to see the plan without touching anything.

**If you already use Hermes Agent 0.18,** your own `config.yaml` stays as it is. If it does
not use the model on this Mac, the installer prints the lines or the command it needs. Copy
the `approvals` block from this repository's `config.yaml` as well.

The app zip on the Releases page is only the window. It does nothing without this
install, so run `install.sh` first.

### What it says at the end

| `./install.sh` ends with | What it means | Exit code |
|---|---|---|
| Done. | As far as the files on this Mac tell, a chat can work. | 0 |
| Installed. Before the first chat, pick a model (step 3). | Normal on a new Mac. The setup in the app does it. | 0 |
| Installed. The agent is paused: chat works again after Resume agent in the model menu. | You paused it. | 0 |
| Installed, but whether chat works could not be checked: see the end. | The last lines say what to look at. | 0 |
| Installed, but not finished: what is missing is at the end. | Chat needs something that is not there: Hermes Agent, the model environment, the background services, or a `config.yaml` that uses the model on this Mac. Each is named, with what to do. | 3 |

If you chose another model server on purpose, it says *not finished* every time; leave your
file as it is. Any other exit code means that it stopped on the way.

### If you have another version of Hermes Agent

`./install.sh` stops before it changes anything and prints the commands for your Mac.
`python3 dashboard/hermes_version.py steps --back` prints them again. Run them one after the
other, in this folder. They

1. stop the Telegram gateway and remove the background services,
2. move the old Hermes Agent to `~/.hermes/before-0.18`, because the 0.18 installer cannot
   put an older version over a newer one. The session file goes with it when a newer version
   may have written it, and `config.yaml` when it does not use the model on this Mac; this
   folder's `config.yaml` then takes its place,
3. download, check and run the 0.18 installer (step 2 above). Answer n if it asks about the
   gateway,
4. give the agent the model you had chosen in the dashboard, if `config.yaml` names another,
5. run `./install.sh` again.

0.18 cannot use a session file that a newer version has written, so the agent starts without
its old sessions; the conversations in the dashboard stay. If you have a copy of
`~/.hermes/state.db` from before the update, put it back before the last command. With
Telegram, run `~/.local/bin/hermes gateway install --force` at the very end.

### After the install

1. `$EDITOR ~/.hermes/.env` — at minimum `TELEGRAM_BOT_TOKEN` and
   `TELEGRAM_ALLOWED_USERS` if you want the Telegram reach-in. `RUNBOOK.md`
   walks through every integration.
2. Open the dashboard at <http://127.0.0.1:7788>, or launch **Hermes
   Assistant.app**. Setup runs on first launch — it reads your Mac's chip, RAM
   and free disk, shows what can leave the machine, recommends a model
   that fits, and sets your preferences (re-runnable from Settings › Overview).
   A model you pick there that still has to download is not made the assistant
   until its download has finished; if it fails, the sheet says so and your
   current model stays.
3. If you skipped the model in setup: Settings › Overview › Run setup again
   (sizes under [Requirements](#requirements)). Later you can change it: click the
   model's name at the bottom of the sidebar.

**First launch of a downloaded app.** An app you built with `./install.sh --app`
opens normally. The one from the Releases page is ad-hoc signed, not notarised by
Apple, so macOS blocks it the first time. Try to open it once, then go to
**System Settings › Privacy & Security**, scroll down and press **Open Anyway**.
macOS remembers the choice.

**Full Disk Access.** The Message Center reads `~/Library/Messages/chat.db`,
which macOS protects. Grant it in **System Settings › Privacy & Security › Full
Disk Access › + › Hermes Assistant.app**, then relaunch. Note that *rebuilding*
the app changes its ad-hoc signature, so macOS treats it as a new app — you must
remove and re-add it there after every rebuild.

---

[All guides](README.md) · [Hermes Assistant](../../README.md)
