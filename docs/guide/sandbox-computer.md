# Sandbox computer

A small Linux computer with a web browser, in [OrbStack](https://orbstack.dev),
that exists only while it works. You give it one goal on the Agent page, in the
activity panel under Screen ("Find the opening hours of the city library"); the
model on this Mac looks at its screen, does one action, looks again, and writes
down what it found. Meanwhile a line over the message box names the step it is
on; click it to see the screen. Then the computer is removed with everything on
it.

It is **not installed** until you run this yourself, in Terminal:

```bash
tools/sandbox.sh setup     # shows what it downloads, then asks
tools/sandbox.sh status    # changes nothing
tools/sandbox.sh remove
```

`setup` needs OrbStack running and 3 GB of free disk. It downloads about 406 MB
(a Debian base image, Debian packages with Chromium, and NVIDIA's controllers),
checks every file against a fixed checksum, and builds an image of about 1 GB
inside OrbStack. It writes `~/.hermes/dashboard/sandbox/setup.json` and a link in
`~/.hermes/plugins/`, turns the plugin on in `~/.hermes/config.yaml`, and
installs nothing on macOS itself. The page works at once; for the agent to be able to
ask for it Hermes has to restart, and `setup` prints that command and leaves it to
you. `./install.sh` and `./update.sh` never do any of this.
After an update, `python3 dashboard/doctor.py` says when the image should be
rebuilt.

**Who can start it.** You do: on the page, or by approving the card when the agent
asks for it in a chat. The card shows the whole goal, there is at most one per
turn, and no setting approves it for you. A goal asked for by Telegram
waits for one hour on the Mac (Agent page, activity panel, Screen) until you
press *Start this*; the app says once that it is there.

**What one session may use.** Up to 60 steps or 20 minutes, whichever comes
first; ten sessions in 24 hours. It starts in 2 to 6 seconds and
needs about 1 to 1.8 GB of memory beside the model with an ordinary page, about
4.3 GB at most. Every
step makes the model read the whole screen again, so a slower Mac gets fewer
steps: by calculation, an M1 Pro with the 27B gets 13 to 24 in 20 minutes. On
such a Mac switch to the 9B first; a session uses the model that is in use.
A chat reply goes first, and the session waits for it.

**What it can reach.** Public websites, by name, and nothing else: not this Mac,
not your home network, not your other containers, and not the networks your Mac
reaches through a VPN. The networks are read once, at the start: after you join another
one, start a new session. A VPN that carries all your traffic looks like the web
itself, so public addresses that only your VPN opens to you stay reachable. Sites
see your internet address and whatever it types there, the words of your goal
included, so leave private details out of the goal and **never sign in to an account
there**.

**What to know before you use it.**

- The result comes from web pages and nobody checked it. A page can plant false
  text, or text that tells you to do something. *Use in chat* puts it in your
  message box, marked as untrusted, and sends nothing.
- Pictures, notes and the result stay in memory and are gone when the dashboard
  restarts. The Flight Recorder keeps the steps, without names or text. When the agent
  asked for the session in a chat, the goal is part of that chat and stays in it.
- The computer should end by itself within 22 minutes, whatever happens to Hermes. If
  something inside it prevents that, Hermes removes it, and the card says so while it is
  still there.
- The dashboard cannot tell your click from one that a program on this Mac makes
  look like yours. The agent is kept off the dashboard in its own browser and
  in its terminal, but those are trip wires, not a lock. The limits above bound
  what such a program could do.
- The container is the only wall around the browser, and all your containers
  share OrbStack's one Linux. For a site you distrust, stop the important ones
  first or do not go there.
- The browser inside gets no updates. Doctor warns after 45 days; `setup`
  builds a new one.

The mouse, browser and command programs inside are NVIDIA's NOCA controllers
v0.0.1, Apache-2.0, unmodified. They are not part of this repository: `setup`
downloads them from NVIDIA to your Mac. Hermes Assistant is not made or endorsed
by NVIDIA. The notice is in [`tools/sandbox/NOTICE.md`](../../tools/sandbox/NOTICE.md).

---

[All guides](README.md) · [Hermes Assistant](../../README.md)
