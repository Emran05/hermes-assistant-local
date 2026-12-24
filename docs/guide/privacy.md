# Privacy

- **The model runs on this Mac**, as a process on `127.0.0.1`, not behind an API
  key. Your conversations, memory, notes and index are files on this Mac. What
  leaves it, leaves by the paths below.
- **What does go out** is listed row by row in Settings › Connections › Data &
  Network, the same table the first-run sheet shows: the update check
  (GitHub), Hermes Agent's own checks (its update check on GitHub, public model
  lists, and its command scanner, below), Hugging Face (model downloads, a model start while files are still
  missing, and your searches in Settings › Models), the
  hourly news feeds and the Hub widgets' sources, the agent's web searches,
  Telegram (if you set it up), Google (if you connect it), GitHub (if you
  connect it: the repositories you pick, and the changes you approve), the
  sandbox computer (if you set it up: the sites it opens, only while a session
  runs), the agent's text-to-speech tool (Microsoft Edge's online voices unless `config.yaml`
  names a local one) and Apple's speech model the first time you dictate. Not
  all of it waits for you to ask: the feeds, the widget refreshes (and, while
  News is on and you have a price rule, a price check every 5 minutes) and the
  update check run on their own. The unattended web research — an hourly
  news-research pass while a model is awake and a test search every 6 hours —
  runs only while **Agent web research** is on (it is off until you turn it on)
  and News is on.
- **The agent's own tools are a path out too.** Inside a conversation the
  agent can run a command in its terminal (`curl`, `git`, `pip`, the `claude`
  CLI…), use its browser tools or fetch a page
  ([straight from this Mac](web-pages.md), unless you set a service), and those
  reach whatever address it chooses. There is no switch for that row: the controls are which toolsets
  the agent has and the approval prompts, and Hermes asks only before commands
  it classes as risky — a plain `curl` is not one of them.
- **Hermes Agent's command scanner** looks at terminal commands before they run. It is a
  program called tirith: Hermes downloads it from GitHub once, and it fetches a list of
  known threats from GitHub about once a day. For a command that installs a package, the
  package's name and version may go to OSV.dev, deps.dev and ecosyste.ms, to ask whether
  it is known to be bad. The commands themselves stay on this Mac.
  `hermes config set security.tirith_enabled false` ends the requests, and the check with
  them.
- **GitHub's notices are security notices.** If you connect GitHub, the
  Telegram message after each push and the one about a `hermes/` branch Hermes
  did not push are sent even with both notification switches off and in quiet
  hours.
- **The optional Claude Bridge** is the dashboard's one path to a hosted
  model (the agent could also run a hosted model's own command in its terminal,
  see above). It is off unless you turn it on. With it on, Claude gets the questions
  you escalate and the ones the agent asks it itself, plus whatever context the
  caller attaches. Hard chat questions go to it by themselves only if the mode of
  `auto_route` in `settings.json` is also set to `auto` (it is off by default).
  The bridge refuses outright, sending nothing, when the question or its context
  looks like it holds a password, key or token. **For-You's pass, about every 2
  hours,** would send your You-Model profile (goals, projects, interests, preferences,
  key people's names) and the headlines it matched, so it has **its own
  switch**, "For-You via Claude", also off by default; it needs both. The
  Claude child runs with no tools, no MCP servers and none of your
  `~/.claude` settings.
- **The optional "Uncensored" models** (`Qwen3.8-27B-Uncensored` and five more
  abliterated builds) have their refusal behaviour removed.
  They are **opt-in**, never the default and never recommended, and switching
  to one asks you to acknowledge that first. What they write is yours to own.
- **Google access is read-only**: `gmail.readonly`, `calendar.readonly` and
  `contacts.readonly`, nothing else; a grant that comes back wider is revoked
  and not stored. Google has no draft-without-send scope (`gmail.compose` can
  send), so "drafting" means Hermes writes the text and you send it. An older
  grant, made before the calendar scope was narrowed, also holds read/write
  `calendar`; the Google card says so and asks you to reconnect.
- **Battery.** The two model servers are installed **on demand**: they do not
  start at login and are not kept alive. The second one starts and stops only
  with its own button on Settings › Models; Pause and the ten idle minutes do
  not stop it. A chat turn, a Telegram message, or
  "Wake now" starts the primary (~30-50 s cold for the 27B on an M5 Max); after ten idle minutes it
  suspends itself and hands back its ~22 GB. That is why the first message after
  a while is slow — it is not stuck.

---

[All guides](README.md) · [Hermes Assistant](../../README.md)
