# Dictation

Hold a key anywhere on this Mac, talk, let go, and the text lands where your
cursor is. Everything happens on this Mac: the audio never leaves it, no
recording is written, and by default nothing you dictated is stored either.

Dictation is a **separate helper app**, `Hermes Dictation.app`, and not part of
`Hermes Assistant.app`. macOS attributes the microphone and the keyboard to
whichever process it holds responsible, and a launchd-started python can never
durably hold either — while the main app is deliberately frozen, because
rebuilding it changes its ad-hoc signature and drops its Full Disk Access. So
the helper gets its own bundle, which can be rebuilt whenever dictation
changes without costing the Message Center its permissions.

**Build and launch.** `./install.sh` builds it for you when `swiftc` is
available; otherwise:

```bash
bash app/build-dictation.sh          # -> app/build/Hermes Dictation.app
open "app/build/Hermes Dictation.app"
```

It never launches itself, and it must not be started by launchd: a GUI launch
is what makes the helper the process macOS asks *you* about when it wants the
microphone. Grant **Microphone** and **Accessibility** in System Settings ›
Privacy & Security when it asks — Accessibility is what lets it see the hotkey
and place the text. Then hold **Right Option** and talk. The menu-bar item
carries the hotkey choice, a cleanup switch that mirrors the dashboard, *Start
at login*, and *Open Settings*.

> **Rebuilding resets both permissions.** The helper is ad-hoc signed, so macOS
> keys its grants to the code's hash, which changes on every build — the same
> mechanism that costs the main app its Full Disk Access. Grant Microphone and
> Accessibility again after each rebuild. Signing the helper with a self-signed
> code-signing identity of your own (`HERMES_SIGN_ID=…`) gives it a stable
> identity and the grants then survive; the repo does not create certificates
> for you.

**Transcription** uses Apple's on-device `SpeechAnalyzer` on macOS 26 — the
model is a shared system asset, so it costs no RAM of ours and competes with
nothing — falling back to `SFSpeechRecognizer` with on-device recognition
required. **Insertion** tries the Accessibility API first and falls back to a
clipboard paste that saves and restores what you had. Text only ever goes into
the app that was frontmost when you pressed the key, and secure input (a
password field, Terminal's secure keyboard entry) is refused with a reason
rather than silently swallowed.

**Cleanup** happens in the dashboard, in Settings › Dictation:
*off* inserts exactly what was heard; *rules* (the default) removes filler
words, doubled words and false starts, folds self-corrections into what they
correct, applies your dictionary, and fixes sentence case — pure Python, about
a millisecond; *model* runs the rules first and then a short pass on a model
lane **that is already awake**, with a four-second cap and the rules result as
the fallback. It never wakes a model. Per-app styles decide how far cleanup
goes: prose for Mail and Notes, casual for Slack and Messages, and verbatim for
Terminal and VS Code, where punctuation, capitalisation and even "um" and "uh"
are left exactly as spoken (only false starts are folded). A correction that
takes back a "don't" or a "not" is never applied: the words go in as you said
them, because flipping the meaning is worse than an untidy sentence. If the dashboard is down the helper inserts the raw transcript rather
than making you wait.

**Privacy.** Audio is never stored and never leaves this Mac. *Keep what was
dictated* is **off** by default: the dashboard records how many dictations,
how many words and how long they took, but not the words themselves, and
turning the switch off also deletes what was already kept. The store is
`~/.hermes/dashboard/dictation.json`, mode 0600, pruned to the window you set.

`GET /api/dictation`, `GET/POST /api/dictation/settings`,
`POST /api/dictation/finish`, `POST /api/dictation/status`,
`GET /api/dictation/install`; `python3 dashboard/doctor.py` has a **Dictation**
check that reports what the helper itself says about its three permissions.

---

[All guides](README.md) · [Hermes Assistant](../../README.md)
