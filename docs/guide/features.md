# Everything it does

## Why

A **[Hermes agent](https://github.com/NousResearch/hermes-agent) driving a model on
your own Apple silicon** (a 27B one on a fast chip with 48 GB of memory or more, a smaller
one on other Macs), with memory you can edit, permissions you set per kind of action, a
record of every tool call, and a dashboard that briefs you and watches your feeds through the day.

No inference API keys. No token bills. The model runs on this Mac. Some things
do leave it: what you send through Telegram (it travels through Telegram's
servers), what you escalate to Claude (off unless you turn it on), the news
feeds and widgets, and whatever address the agent's own tools open. The whole
list is under [Privacy](privacy.md).

<table>
<tr>
<td width="50%"><a href="../../docs/assets/agent.jpg"><img src="../../docs/assets/agent.jpg" alt="The Agent page during a turn: the finished steps, the line that says what is being done now, a Stop button, and the activity panel with Undo buttons"></a></td>
<td width="50%"><a href="../../docs/assets/models.jpg"><img src="../../docs/assets/models.jpg" alt="Settings, Models: four models with tokens per second, memory and first reply, and the Background jobs line under them"></a></td>
</tr>
<tr>
<td align="center"><em>The Agent page during a turn: every step, and what can be undone.</em></td>
<td align="center"><em>Settings › Models. A figure with ~ is an estimate for the Mac shown (M5 Max, 64 GB).</em></td>
</tr>
</table>

## What it does

- **Standalone Mac app** — a native AppKit/WebKit shell that launches and
  babysits its own local services; menu-bar dropdown (weather · model state ·
  system meters) and a global-hotkey Quick Ask (⌃⌥Space).
- **World Brief** — an 8 am daily brief, a midday pulse, breaking alerts and an
  evening wrap, from a curated full spread of feeds (wire · public · left ·
  right · Mideast), hard-filtered to the last 24 hours.
- **Every Lens** — the same story as framed by each outlet's lean, side by side.
  *"Hardline war backer dies"* vs *"Trump ally dies"* — spot the spin instead of
  absorbing it.
- **Trend Radar** — which topics are *accelerating* across your feeds, from a
  rolling daily ledger. No model calls needed.
- **Two model lanes** — a primary for you that starts on demand, and an
  optional second one for background work (a small 9B, or the larger Muse).
  It is off until you press Start under Background jobs on Settings › Models;
  until you do, background work borrows the primary while it is awake and
  never wakes it.
- **Idle-suspend** — the primary sleeps after 10 idle minutes (frees ~22 GB) and
  wakes transparently on your next message.
- **Visible, editable memory** — read, edit and delete what the agent remembers
  about you. A flight recorder logs every tool call. Undo covers only the files
  it marks reversible: writes and edits made inside a project folder from the
  dashboard, never a terminal command and never a Telegram turn. It moves a file
  to the trash only when it can prove the agent created it; Hermes' snapshots skip `.env` files, logs, `build/`, anything
  gitignored and files over 10 MB, so an edit to one of those says it cannot be
  undone and leaves your file alone rather than guessing.
- **Graduated trust** — 20 action classes, each Auto / Ask / Never, with hard
  floors. Hermes asks before commands it classes as risky (recursive delete,
  changing credential files or system files in `/etc`, and so on). A plain delete,
  overwrite, `git push` or web request is not on that list. Screen control,
  writes to protected folders, GitHub changes and the sandbox computer have
  their own prompts. Auto approves only one
  simple command it has fully checked: anything chained (`;`, `&&`, `|`, a
  newline), longer than 512 characters, partly redacted or written so it cannot
  be read plainly still asks, and every part of a command is held to the
  strictest class it touches.
- **Code knowledge graph** — optional [Graphify](https://github.com/Graphify-Labs/graphify)
  integration maps the repo into a queryable graph, synced to Obsidian as
  interlinked notes (`obsidian_sync.py`, `obsidian_daily.py`).
- **Modular widget hub** — 20+ widgets (markets, HN, GitHub trending, RSS,
  iMessage, Claude-plan usage…), each with a rich pop-out; add, remove, reorder.
- **Model advisor** — Settings › Models lists the models on this Mac with their
  speed, memory and first reply, marks the ones that suit it and what you use it
  for, and suggests others under *Find another model*. Every figure is an
  estimate with its formula and range, replaced by this Mac's own measurements
  where its logs have them. It never downloads, switches or restarts anything
  itself.
- **Opens web pages** — it fetches a public page straight from this Mac and reads its
  main text, with no account and no key. PDFs, sign-ins and pages that only work in a
  browser it cannot read, and it says so. [How it works](web-pages.md).
- **GitHub, sandboxed (optional)** — connect a fine-grained token limited to the
  repositories you pick. The agent edits a local sandbox and asks; only after you
  approve in the dashboard does Hermes push a `hermes/` branch and open a draft
  pull request, with a Telegram message per push. Hermes never hands the agent
  the key, but it is a file your account can read, so the agent's terminal could
  too: see [SECURITY.md](../../SECURITY.md).
  The review sheet approves only what it has shown you: a binary file, a very
  long line or a long run of blank space needs its own tick, and Approve stays
  off until every line of the diff is on screen. Disconnecting deletes the
  local mirrors Hermes kept (your sandbox folders stay).
  [How to set it up](github.md).
- **Sandbox computer (optional, off until you set it up)** — a throwaway computer
  with its own web browser works on one goal you approve, and is deleted
  afterwards. It has none of your files, accounts or messages.
  [How it works](sandbox-computer.md).
- **One motion system** — layout changes slide and numbers count up on vendored
  Motion, GSAP and anime.js; nothing moves on a background refresh, and Reduce
  motion (in the app or in macOS) lands everything at once.
- **Apple Reminders/Notes automation, off by default** — reading either app via AppleScript
  launches it and leaves it open, so the Reminders/Notes widgets, their pop-outs, and the
  Needs-you inbox's reminders collector are gated behind two Settings › Connections switches
  (`apple_apps.reminders` / `.notes`, both off) that show a quiet "off" state instead of
  triggering the app. Calendar is separate: the Today widget, the briefs, Needs-you, search
  and the MCP calendar tools read the macOS Calendar through `icalBuddy`
  (`brew install ical-buddy`; without it they show no events). Only the chat's context line
  uses Google Calendar instead, when Google is connected.
- **Updates that come to you** — Settings › System & Data checks GitHub
  Releases, shows the notes, and applies the update with a live log.

---

[All guides](README.md) · [Hermes Assistant](../../README.md)
