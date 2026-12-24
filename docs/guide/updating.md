# Updating

**Coming from 1.4.0?** Read the *Upgrade notes* of 1.5.0 in
[CHANGELOG.md](../../CHANGELOG.md): the Mac app has to be rebuilt once, and Full Disk
Access given again. If you follow the `main` channel, one more thing: the public
repository's history starts afresh with 1.5.0, so clone it again and run `./install.sh` in the new folder, or switch to `stable`.

This page is about Hermes Assistant. Hermes Agent, the program underneath, has an updater
of its own: **Do not run `hermes update` for now.** This app works with Hermes Agent 0.18.
On 1.x, new chats in it fail.

Two paths, same script underneath:

- **Settings › System & Data › Software update** — shows your version, checks
  GitHub Releases, renders the release notes, and applies the update with a live
  log. The dashboard restarts itself, and the page you update from reloads. Any other
  open window keeps the old page: press Command-R in it.
- **`./update.sh`** in the install directory, from a terminal. Press Command-R in an open
  window afterwards. Add `--dry-run`
  to see the plan, `--target v1.5.0` for a specific release, `--rebuild-app` to
  also replace the app bundle (when there is nothing to update, it does only that).
  Quit the app and open it again afterwards, and give it Full Disk Access again.

Two channels, in Settings or via `--channel`:

| Channel | What it tracks |
|---|---|
| `stable` (default) | the newest `vX.Y.Z` release tag |
| `main` | `origin/main`, the development branch — git checkouts only |

The updater looks at Hermes Agent first. If it finds a version the new release does not
work with, it stops before it changes the code and says so; `./install.sh` then prints the
way to the right one. It refuses to move a checkout with uncommitted changes (it tells you
which files), and the in-app Apply refuses while the assistant is answering a
message (restarting would lose that reply) unless you confirm. It leaves a
model server that is asleep asleep, keeps a running one running when the
update did not change its code, and logs to
`~/.hermes/logs/update.log`. If it had to stop the background model, it says so: start
that one again under Settings › Models › Background jobs. It does not touch your data — chats, memories,
settings, `.env`, `state.db`. What it does write under `~/.hermes`: its own log,
state and lock (`dashboard/update-state.json`, `dashboard/update.lock`), the
`plugins/tool-budget`, `plugins/approval-gate` and `plugins/page-reader` links
back to this checkout, all three in `plugins.enabled` of `config.yaml`, and
once, when no other page reader is set, `web.extract_backend` there (with the
note `dashboard/page-reader-set`), each after a timestamped backup (a
`config.yaml` in a form it cannot edit safely is left untouched and the log
says which line), and what `./install-services.sh` writes (the serve token if
it is missing, and the on-demand markers on a fresh install). A real folder that
stands where one of these links belongs moves to `plugins-old/`. It also restarts
the Telegram gateway, when one is running under launchd, so Telegram runs the
updated plugins. The steps after the code swap run from the NEW `update.sh`,
so an update always finishes with the version it installed; if one is ever
interrupted after the swap, `./update.sh --post-update` finishes it. If a release changes `app/`, it
says so rather than silently replacing a bundle whose Full Disk Access grant
would be dropped.

---

[All guides](README.md) · [Hermes Assistant](../../README.md)
