# Troubleshooting

## Quick ones

Start with **[RUNBOOK.md](../../RUNBOOK.md)** — setup, integrations, and the "if
something breaks" section. Quick ones:

```bash
tail -f ~/.hermes/logs/dashboard.log        # the hub
tail -f ~/.hermes/logs/mlx-server.log       # the model
curl -s localhost:7788/api/version          # what am I running
curl -s localhost:8080/v1/models            # is the model up
launchctl kickstart -k gui/$(id -u)/com.hermes.dashboard   # restart the hub
hermes doctor                               # agent-side diagnosis
./install-services.sh --uninstall           # remove the services
```

**New chats say that this Mac has another Hermes Agent.** Something updated it. The way
back to 0.18 is under
[Installing, in full](install.md#if-you-have-another-version-of-hermes-agent).

**`./install.sh` says it is not finished.** What is missing is named at the very end, with
what to do. All its endings are under
[Installing, in full](install.md#what-it-says-at-the-end).

**It finds web pages but cannot open them.** Run `python3 dashboard/doctor.py`: it names
the setting. More under [Web pages](web-pages.md).

After an update, press Command-R in a window that is still open.

After editing `dashboard/index.html` you must reload the app window (⌘R) — the
window caches the page, so restarting the service alone won't refresh it.

---

[All guides](README.md) · [Hermes Assistant](../../README.md)
