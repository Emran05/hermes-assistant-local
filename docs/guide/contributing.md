# Contributing

Issues and pull requests are welcome. CI compiles every Python file, parses
every shell script, syntax-checks every dashboard JS file, fails on a
committed home-directory path, runs the unit tests and typechecks the Swift app.
Run those checks locally before you push: `tools/ci-local.py` reads them from the
same file and runs them on your Mac, with two Python versions. It needs
`python3.12` and Node, and the unit tests take a while.
`CLAUDE.md` is the architecture map and the list of hard-won gotchas; read it
before changing anything under `dashboard/`.

## Tests

The suites live in [`tools/tests/`](../../tools/tests/README.md) and run through one
script — no test framework, stdlib and bash only, like everything else here:

```bash
tools/tests/run.sh              # unit (the default) — CI's longest part
tools/tests/run.sh live         # needs the dashboard on 127.0.0.1:7788
PWENV=/path/to/venv tools/tests/run.sh browser    # Playwright
tools/tests/run.sh all
```

Four tiers by what a test *needs*: `unit/` (no dashboard, no network, no model —
and the runner enforces it by making those ports unreachable), `live/`,
`browser/`, and `ac/` (may load a model; refused unless the Mac is on AC, never
in CI). Two rules for anything you add: **never wake a model**, and **capture
any owner setting you change and put it back on every exit path** — an early
acceptance script left the Claude escalation switch on for days.

## Roadmap

- [x] Speculative decoding (~2× throughput on MLX) with a native MTP drafter.
- [x] A real update path — in-app checks plus `./update.sh`.
- [ ] **One-download `.app`** — bundle the model bootstrap and services into the
      app so there is no `install.sh` step; signed, notarised DMG.
- [x] Voice in: local push-to-talk dictation (1.3.0).
- [ ] Voice out (local text-to-speech by default).
- [ ] Agent-authored widgets from a declarative `{url, template}` spec.
- [ ] Screenshot-grounded computer use with snapshot/undo on every action.

---

[All guides](README.md) · [Hermes Assistant](../../README.md)
