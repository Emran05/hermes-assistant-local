# Doctor

One command, one screen. Before you go log-diving, ask it what is wrong:

```bash
python3 dashboard/doctor.py            # the report
python3 dashboard/doctor.py --quiet    # only what needs attention
python3 dashboard/doctor.py --json     # the same run, machine-readable
```

Twenty-four checks in about a quarter of a second: the dashboard and the launchd
services, the two model lanes (probed, never woken), the Hermes Agent this app starts,
`~/.local/bin/hermes` (a FAIL when it is a version this app does not work with), the
mlx-vlm venv and its pin (without it: that no model can run, or which ones cannot), the
Python that does model downloads, every model in the roster (weights complete,
drafter ready, fits this Mac's RAM), free disk, RAM, macOS, Apple Silicon, Full
Disk Access, dictation, `config.yaml` / `settings.json` / `~/.hermes/config.yaml`,
**Hermes config drift**, the Claude bridge and its master switch, the
Reminders/Notes automation switches, the Google grant (a sign-in Google no
longer accepts shows here, not only on the Google card), the search index, the
Needs-you store, the sandbox computer (OrbStack is asked, never started),
first-run setup, the cached update check, and the log directory (with every
service log's size) plus a count of recent errors.

**Hermes config drift** reads `~/.hermes/config.yaml` itself (no `hermes`
process, no network) and warns on the keys that keep the agent local and gated:
`approvals.mode` not pinned to `manual` (0.19 makes LLM-reviewed "smart" the
default), `tts.provider` unset or a cloud voice (0.18 falls back to Microsoft
Edge), `computer_use` enabled for `cli` (the hub and `hermes -z`) or `telegram`
without the `approval-gate` plugin, the `local-anything` model key, any enabled
MCP server and its sampling switch, `sessions.auto_prune` or `agent.max_turns`
set to a risky value, a web backend that can search but not open a page, and any
`base_url` or provider that is not this Mac. It
never edits the file; each finding names the `hermes config set` (or `hermes
tools disable`) command to run.

| Status | Means |
| --- | --- |
| `PASS` | Nothing to do. |
| `WARN` | It works, but something is degraded or unset — the line under it is the fix. |
| `FAIL` | Something is broken now. The line under it is the fix. |

Exit code is **0** when nothing failed and **1** otherwise, so it drops into a
shell `&&` chain or CI. The same run is served at
`GET /api/doctor` (`?format=text` for the report) and rendered as the **Health**
card in Settings › System & Data, which also has a "Copy report" button.

Every check is read-only and **none of them can start or wake a model server** —
launchd is only ever `list`ed, the model lanes are HTTP probes, and nothing is
written. It is safe to run on battery.

**dashboard.log rotates itself.** launchd opens `StandardOutPath` once, before
the process starts, and never rotates it, so the hub's log used to grow for the
life of the Mac. The dashboard now rotates its own: at startup and once an
hour, a `~/.hermes/logs/dashboard.log` over 8 MB is moved to `dashboard.log.1`
(then `.2`, `.3`, and the oldest falls off). It is a *copy-truncate*, not a
rename — launchd holds the file open, and renaming it would leave the service
writing to an inode with no name. The fresh file opens with the same start
banner doctor scopes its error count to, so "*N* error lines since the last
start" still means what it says on the other side of a rotation.
The same copy-truncate covers the other launchd logs — `mlx-server.log`,
`mlx-bg.log`, `serve.log` and `gateway.error.log` — at the same 8 MB.
`~/.hermes/logs/errors.log` and `gateway.log` are the **agent's** logs, not the
dashboard's, and are left to it — it rotates them itself.

---

[All guides](README.md) · [Hermes Assistant](../../README.md)
