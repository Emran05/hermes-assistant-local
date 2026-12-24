# Hermes Assistant (this Mac's local AI assistant)

An always-on personal assistant: NousResearch **Hermes Agent** + a local MLX
model + a custom dashboard. LLM inference is local unless the owner switches on Claude
escalation; the known paths to the internet are rows of `NETWORK_FACTS` ("Trust made visible").

## Architecture
- **Model server** — `mlx-server.sh` → `mlx-vlm-launch.py` (mlx_vlm, or
  `--mlx-lm` for the mlx-lm fallback) on `127.0.0.1:8080` (OpenAI-compatible).
  Default model `mlx-community/Qwen3.8-27B-4bit` + its MTP drafter (see backends).
- **Hermes Agent 0.18, and only 0.18** — `~/.local/bin/hermes`, config in `~/.hermes/config.yaml`
  (points at :8080, `approvals.mode: manual`). Source checkout:
  `~/.hermes/hermes-agent/`.
- **The Hermes version check (`dashboard/hermes_version.py`)** — on 1.x new chats fail
  (`session.create`) and an approval no longer reaches the page, so nothing may start a turn
  there, and nobody may be told to run `hermes update`. This file is the ONLY place that names
  the supported version: to move to another Hermes change `SUPPORTED`, `_TAG`, `_COMMIT` and
  `_SHA256` there, then the copies of its commands in README, docs/guide/install.md and
  RUNBOOK (`t_k12_docs_drift.py` compares them). Python 3.9 has to run it, also from stdin.
  * *What it judges:* `default_bin()`, that is `~/.local/bin/hermes`, because the serve plist
    starts that one. A Hermes elsewhere on PATH is only named, with the `ln -s` line, and only
    when its files or its own words say Hermes Agent (a JavaScript engine has the same name).
    server.py's `HERMES` and doctor.py take the same path first, then PATH.
  * *`installed()`* reads files and runs nothing: every chat turn calls it, a handful of
    `os.stat` when nothing changed. It answers only when it is plain which files the command
    runs: a straight shell script with one `exec`, pip's Python script with its own Python, or
    1.1's own layout. Any other shape is "could not tell", never a refusal. "Another version"
    wins over all other evidence. *`look()`* also runs `hermes --version`.
  * *Command line:* `check [--quick]` exits 0 supported, 3 another version, 4 could not tell, 5
    not installed. `config` exits 0 (the agent uses the model served here), 3 (another server),
    4 (could not judge), 5 (no file) or 6 (this Mac's server, but another model than
    active-model, which the server refuses). `steps [--back]` prints the way to 0.18 for this Mac
    as it is now; `model` and `set-model` name the served model and the command that gives it to
    the agent.
  * *Chat:* `hermes_rpc.wrong_hermes()` (its `refusal()`, one sentence) is asked by `/api/chat`
    before the message is stored, so the page puts it back in the box; by `_chat_worker` before
    a wake; by the prewarm; and by `run_turn` before serve is asked. Only a KNOWN other version
    refuses. The `hermes -z` one-shots (briefing, intel pass) and the Telegram gateway are not
    covered.
  * Tests: `t_hermes_version.py`, `t_hermes_version_scripts.py` (the three scripts with stub
    commands in a scratch home; the step from 1.4.0 runs `fixtures/update_v1.4.0.sh`).
    Unit suites that run a real chat turn look at the Hermes of the Mac they run on, so on one
    with 1.x they get the refusal.
- **Serve backend** — `hermes serve --port 9119 --host 127.0.0.1`: JSON-RPC over
  WebSocket at `ws://127.0.0.1:9119/api/ws?token=<t>`. Token pinned via
  `HERMES_DASHBOARD_SESSION_TOKEN` env in the plist (0600 from birth); shared
  secret at `~/.hermes/dashboard/serve-token` (600). The plist sets
  `HERMES_WEB_DIST=/dev/null/…` so 0.18's token-embedding web UI is never
  mounted (C117; no `--skip-build`, it needs a dist; re-verify on upgrade) and
  `HERMES_TUI_CHECKPOINTS=1`, the ONLY way serve snapshots writes for Flight
  Recorder Undo (C114; gateway writes never can). Key RPCs: `session.create`
  (returns `session_id` + durable `stored_session_id`), `session.resume`,
  `prompt.submit {session_id,text}`, `approval.respond {session_id,choice}`.
  Events (`method:"event"`, params `{type,session_id,payload}`):
  `message.delta/complete`, `tool.start/complete`, `status.update`,
  `approval.request`, `error`.
- **Dashboard hub** — `dashboard/server.py` (stdlib-only) on `127.0.0.1:7788`,
  flat-panel UI (`dashboard/index.html`; see "Design system"). One collapsible sidebar
  switches its three pages: **Hub** (ambient widgets), **Agent** and **Settings**
  (internal id `tab-mind` / `view-mind`, the old "Mind" view; the self-improvement story
  lives there). `#tab-console`, `#tab-desktop` and their views stay in the DOM, hidden:
  those two names open panes of the Agent page's activity panel.
  Chat is job-based: POST `/api/chat` → `{job}`; GET `/api/chat/poll?job=` for
  streaming text, tool status, the turn's steps ("The figure and the steps") and
  approvals; POST `/api/chat/approve`. Turns run
  through the serve backend via `dashboard/hermes_rpc.py` (hand-rolled RFC 6455
  client, stdlib only) with per-chat serve sessions persisted in the chat JSON
  (`serve_sid` ephemeral, `serve_key` durable). **No one-shot fallback**
  (C36/C118): with serve down the turn is refused, "nothing was run".
  **A reply lost to a restart (2026-11-09 audit E18):** jobs live only in
  memory, so `/api/chat` stores the user message with `awaiting_reply: true`
  and `_finish_chat_job` clears it (`_clear_awaiting_reply`) in the write that
  stores the reply. A conversation whose LAST message still carries the marker,
  stamped before this process started (`_CHAT_PROC_START`), with no turn
  running, lost its reply (`_lost_reply_due`): GET `/api/history` appends a
  `virtual: true` lost-reply row (`kind: "lost_reply"`, `err`) and **never
  writes** — a GET is reachable by cross-site navigation and MCP `chat_get` —
  while the next POST `/api/chat` stores the notice once, in the write that
  adds the next message. Old data without the marker never gets a notice; the
  reply is not fetched back. `chat_jobs_active()` (public, resolved by name)
  is what Update Apply asks before restarting the dashboard (409 `chat_busy`
  unless `force:true`). **Conversation ids are case-insensitive on this disk**
  (APFS: `chats/NEEDSYOU.json` IS the drafts file): every hidden-session check
  casefolds — server.py's `session_hidden(sid)`, and the same `casefold()`
  test in aux_branch, aux_convos and MCP `chat_get` — and the
  one-turn-per-conversation check and delete tombstones key on
  `session_key(sid)` (E69). A new hidden check must casefold too. The main
  window's approval card and Quick Ask's render the command line for line
  (`white-space: pre-wrap`, no inner scroll), mark hidden characters ⟦U+XXXX⟧,
  a bare CR, a blank run of 40 characters OR 80 columns (the server's
  C-longline rule: a tab is 8 columns, U+3000/U+2800 are 2) and 4+ stacked
  combining marks, show the Trust policy's reason (`approval._policy.reason`)
  as one quiet line, and add a "N lines — scroll up and read all of it" line
  above the buttons for a long command: index.html's `shape` and
  aux_quickask.js's `qaShape` share ONE body between `SHAPE-BODY` markers
  (ASCII escapes only, compared line by line by `t_s3_shape_copies.py`), and
  both carry a copy of the hidden-character class — change both or neither
  (E15; `t_e15_approval_multiline.py`). The reason's first part is the pattern
  key, which the approval-gate plugin builds from the AGENT's tool call
  (`computer_use:<action>`), so `permissions.decide()` shows a one-line,
  96-character form of it (`_reason_key`) and the policy's own words always
  follow.
- **Serve turn invariants (`hermes_rpc.py`, 2026-10-21)** — `approval.respond`
  has no request id and resolves serve's OLDEST pending entry, so `_Approvals`
  mirrors serve's FIFO and EVERY verdict (card or policy) goes through it; a
  card has a minted `approval_id`, only the head is answered, once, as
  `"once"`/`"deny"` (never `"approve"`: MCP elicitation reads it as decline);
  TTL `min(HUB_APPROVAL_TTL=290, gateway_timeout − ≤10 s)` → deny; an answer of
  unknown delivery denies all pending; `_chat_approve` 409s `{stale:true}`
  unless the `approval_id` matches (B01/C33). One turn per conversation:
  `/api/chat` 409s `{busy:true, busy_job, reply}` — never `job`, which clients
  read as "your turn started" (B11/C113). `clarify.request` gets a "pick the
  safest option" answer, `sudo`/`secret.request` an EMPTY value (C115). Only
  `message.complete.status == "complete"` is ok (C121); a failed resume seeds
  a new session with the transcript (C23), and so does a conversation with
  earlier replies but NO stored agent session ("no agent session was stored
  for it"; not a Needs-you draft, not a branch its seed hook already seeded —
  E70). An Approve accepted after serve had already dropped the request runs
  nothing and the reply says so, as the TTL path does; a late Deny adds no note
  (E71). `RPCError` = serve answered with an
  error (not "dropped after submission"). Test: `t_b01_approval_gate.py`.
  **The owner's Stop (2026-11-12):** `POST /api/chat/stop {job}` → `_chat_stop`
  → `hermes_rpc.request_stop` (404 `{gone}` unknown, 200 `{already_done}`, a
  second stop 200 `{stopping}` and nothing sent twice). A stop and the decision
  to submit share `_STOP_LOCK` (`_claim_submit`): BEFORE submission the route
  itself ends the job ("Stopped by you before it reached the agent, so nothing
  was run", persisted, `awaiting_reply` cleared; the wake is not undone, a
  session this turn created is closed and never saved); AFTER it `run_turn`
  sends `session.interrupt` once (`_interrupt_once`, retried on a fresh
  connection), denies through the mirror, keeps the streamed text and ends
  with `stopped_reply()` — within `STOP_GRACE` (10 s, `HUB_STOP_GRACE`), which
  nothing extends; an undelivered interrupt or a turn that did not end says the
  session may still finish in the background. **Once `request_stop` returns
  only `deny` leaves for that job:** every approving answer (a card click or a
  Trust "auto") goes through `_Approvals._send()`, claimed under `_STOP_LOCK`
  (`_claim_approve`; never held across the socket call — `_approving` counts a
  send in flight, and a stop that lands mid-send sets `stop_after_approval` so
  the reply says the approval had already gone); `_respond` sends deny only;
  `_publish` shows no card after a stop; `_chat_approve` 409s `stale`. Lock
  order `_approve_lock` → `_STOP_LOCK`. A stopped job has `ok` false and
  `stopped` true (row `stopped: true`, not drawn as an error); the poll adds
  `can_stop`/`stopping`/`stopped`; `_finish_chat_job` claims `_finishing` under
  `_jobs_lock` (the request thread and the worker may both finish a job).
  Claude's parallel auto-route answer for a stopped turn is dropped. UI:
  `#stopbtn` takes `#send`'s slot (`chatJobMark`/`syncStop`/`stopTurn`), Quick
  Ask has the same; Esc is not bound. Tests `t_stop_run_turn.py`,
  `t_stop_route.py`, `t_stop_ui.py` force the interleavings. **Pause**
  (`agent_power`) waits `PAUSE_DOWN_WAIT_S` (20 s) for the server to go and
  sets `_pause_busy` meanwhile: `/api/chat` refuses as paused, Wake now 409s
  `{pausing}`, a running worker waits, and `agent_wake()` itself refuses
  (`t_stop_pause_window.py`, `t_stop_pause_slow_exit.py`).
  **Trust policy verdicts (`permissions.py` `decide()`, 2026-11-09 audit E03):**
  serve reports only the FIRST dangerous pattern a command matches, so
  `decide()` re-scans the command text against `_DANGER_PATTERNS` — a COPY of
  upstream `tools/approval.py` `DANGEROUS_PATTERNS` (Hermes 0.18.0; 73
  regexes, same order and flags, its descriptions = the terminal keys of
  `PATTERN_CLASS`; `t_e03_compound_auto.py` pins it) — and resolves
  most-restrictive over EVERY match, so Never and the floors apply to each
  part. **Auto is honoured only for one simple, fully judged command:** no
  command text, more than `SCAN_MAX` (512) characters, a shell operator or
  substitution (`;`, `&`, `|`, a newline or CR, a backtick, `$(`, `<(`, `>(`, `<<`), a redaction mark serve left
  (`***`, `...`, `[REDACTED`, `«redacted`), `( ) { }`, a control character or
  a quoted / backslashed / `$`-expanded command word each turn Auto into Ask
  (`unjudged`; the reason says why, e.g. "more than one command — asking").
  Two upstream patterns backtrack exponentially and are compiled as
  equivalent unambiguous forms (`_DP_LINEAR`; `t_e03_scanner_evasion.py`
  checks equivalence) — a new `(…)*`/`(…)+` group must be audited the same
  way, because `decide()` is reachable from GET `/api/permissions/test` and
  regex time holds the GIL. **Re-compare the table with upstream on every
  Hermes upgrade** (update `PATTERN_CLASS` with it). Residual by design: Auto
  still approves ONE command ≤512 chars that matches only Auto-tier patterns,
  plain `>`/`<` redirects and `sudo`/`env`/`xargs`/`find -exec` forms included.
  GET `/api/permissions` carries the policy file's `sha`; Review & re-trust
  and any save over an UNTRUSTED policy must send it back (400 without, 409
  when the file changed since it was shown — E115). A file that is not a policy
  (a syntax error, or JSON that is not an object) is never re-trusted: 422,
  nothing is signed, the last good signed copy survives, and the card shows no
  re-trust button; saving a tier still writes a new file, after the review. A
  file that cannot be READ is tried again on every load (never remembered by
  mtime); meanwhile the last good policy applies, untrusted, and the card sends
  no save. That last good policy lives in memory: after a restart over an unusable
  file `_signed_nevers()` applies only the Never entries of the signed copy (hash
  checked) and the shipped defaults for the rest, so it can tighten a default but
  never loosen one. **Shortcuts (`aux_shortcuts.py`):** Approve asks `decide()` again, so
  a class set to Never since the request was made answers 403 and spends the
  ticket; pending rows in GET `/api/shortcuts` carry `tier`, and the card offers
  only Deny for `never`. A config restore MERGES
  the imported policy and lands it UNSIGNED/untrusted, its plan listing every
  from→to tier change (E112).
- **API same-origin guard (2026-09-03)** — the API has no auth token, cookie or
  CSRF token and nearly every route mutates state (`/api/chat` runs the agent,
  `/api/access` grants folders, `/api/shortcuts/run` executes,
  `/api/config/import` overwrites config), so `Handler._guard()` runs
  pre-dispatch in do_GET/do_POST (the only verbs implemented; others get a 501)
  (`server.py` `_request_allowed(method, headers)` is the pure, unit-tested
  decision function). **Peer first (C131):** loopback or
  `HERMES_DASH_ALLOWED_PEERS` (IPs/CIDRs), else 403 `forbidden peer` — but
  containers and other macOS accounts arrive FROM 127.0.0.1, so only the B02/F05
  per-launch secret closes that. Rules: **Host** must be in
  `ALLOWED_HOSTS` = {127.0.0.1, localhost, [::1]} × {with `:DASH_PORT`, without}
  + comma-list env `HERMES_DASH_ALLOWED_HOSTS`, else 403 `{"error":"forbidden
  host"}` — that closes DNS rebinding, and it covers `/` and the static
  `aux_*.js` too so a rebound page can't even load the app shell. **Origin**,
  when present, must be `http://<allowed host>` (checked on GET as well as
  POST; `Origin: null` fails), and **Sec-Fetch-Site: cross-site** is refused on
  state-changing verbs only (a cross-site NAVIGATION to the hub sends that
  header with no Origin and must still work). Requests with NO Origin stay
  allowed — browsers always attach it cross-origin, so this is token-less CSRF
  protection that leaves curl, the launchd scripts and the Swift app's
  MessagesSync `/api/messages/ingest` POST untouched. **No CORS headers are
  ever added.** Denials log one stderr line (method, path, peer, host, origin).
  A port-less Origin (`http://localhost` = port 80, some other server) counts
  only when it is exactly the request's own Host — for
  `HERMES_DASH_ALLOWED_HOSTS` names too — and an `https` Origin is accepted
  only for such a configured name, only as its own Host (a tunnel), never for a
  loopback name (R2-4, E125).
  Every response sends `X-Frame-Options: DENY` + CSP `frame-ancestors 'none'`
  (B17); `Handler.timeout = 20` (C13) is per read, so `header_deadline = 20.0`
  also bounds the request line plus all headers by wall clock and closes an
  idle keep-alive connection at the same 20 s (E122). Aux modules are compiled
  with their real path, so a failure logs `at aux_<name>.py:<line>`, and a 5xx
  an aux route RETURNS logs one `[route] VERB path failed: HTTP <n>: …` line
  (non-printables escaped, capped); wrong-typed query/path/body values are a
  400, never a 500 (E123, E124). **POST bodies are parsed ONCE in
  do_POST's preamble (`_load_body`, B12)** — bad JSON/non-object 400, >8 MB 413,
  stalled 408; `_body_json()` is always a dict; only `/api/upload` reads
  `rfile`, so never read it in a route.
- **Agent pause/resume** — power row in the model menu. Pause `bootout`s
  com.hermes.mlx-server (KeepAlive means plain kill won't stick) and writes
  `~/.hermes/dashboard/agent-paused`; resume bootstraps the plist. Endpoints
  `/api/agent/pause|resume` (`agent_power()`); `/api/models` carries `paused`
  + cached `ram_gb`. Guards: memory_guard skips while paused, switch_model
  auto-resumes, `/api/chat` fails fast with a friendly reply, app relaunch
  does NOT auto-resume (kickstart no-ops on a booted-out service).
  **Every start/stop of the primary is serialised on `_lifecycle_lock`
  (R2-6, extended by the 2026-11-09 audit E98/E101)** — pause, resume, a
  switch's bootout/bootstrap, the Thinking-toggle restart, "Free memory",
  memory_guard's restart, the always-on watchdog and idle-suspend's bootout —
  and each re-checks the pause (and the asleep marker) INSIDE the lock: a
  pause that lands mid-restart wins, "Free memory" refuses while paused or
  asleep, and idle-suspend re-runs its activity checks right before the
  bootout. The background workers take it NON-blocking (whoever holds it is
  already changing the server; the next tick re-measures). A switch that
  lands under a pause answers `paused: true` and leaves the files naming the
  new model. `agent_wake()` does not take the lock (a ms gap the
  mlx-server.sh pause check makes harmless). **mlx-server.sh itself refuses to
  load while `agent-paused` exists, always-on installs included**, so a pause
  survives a re-login, the app's blind kickstart and an update (E102). Resume,
  a switch, Wake now and the Thinking/Free-memory restarts call
  `note_user_activity()`, so idle-suspend counts from the owner's start (E21).
- **Idle-suspend (auto RAM reclaim)** — `idle_suspend_loop()` boots
  com.hermes.mlx-server out after `_idle_min()` (default 10, `IDLE_SUSPEND_MIN`
  env / `~/.hermes/dashboard/idle-suspend-min`) of no USER activity, freeing its
  ~26GB, and writes `~/.hermes/dashboard/agent-idle-suspended` (a unix-ts).
  DISTINCT from a manual pause: a pause stays down + fails fast (`agent-paused`);
  an idle-suspend AUTO-WAKES on the next turn. "USER activity" = dashboard
  `/api/chat` (`note_user_activity()`) ∪ newest Telegram/hub turn in state.db —
  background briefing/watchtower does NOT count and never wakes it. The chat
  worker calls `agent_wake()` (bootstrap + poll `/v1/models`, ~30-50s cold
  start) BEFORE the turn; while asleep the loop also wakes on a fresh
  telegram/hub turn (best-effort — the dashboard can't intercept that path, so
  the first Telegram msg after sleep may miss). Guards: memory_guard + the loop
  both skip while suspended; the two marker files never coexist (pause/resume/
  wake clear the other). Endpoints `/api/agent/wake`, `/api/agent/idle_config`
  {enabled,minutes}; `/api/models` carries `idle_suspended`/`idle_enabled`/
  `idle_min`; model menu shows a "sleeping · Wake now" row. Disable: touch
  `~/.hermes/dashboard/idle-suspend-off` (or the settings toggle).
  Direct model-server work (drill, evals) must hold it up: `with
  model_hold(reason, user=):` — the loop treats `_model_held()` like a chat in
  flight (C07). **The drill (`aux_promotion.py`) and the eval suite exclude each
  other** (checked and claimed under aux_evals' `_EV_LOCK`, by name — E117); a
  drill refuses while paused or while a chat turn runs. Its temporary swap
  records a restore point in `~/.hermes/dashboard/drill-restore.json` (0600,
  atomic) and `_pro_restore_original` never undoes the owner: if the active
  model is no longer the drilled one it touches nothing (`skipped: "switched"`),
  if the agent is paused or asleep it re-activates only the original's FILES
  (`_activate_model`, nothing starts), else `switch_model(orig)` (E19). A
  restore point left by a dashboard that died mid-drill is applied the same way
  at the next start, and a successful owner switch while no drill runs deletes
  it (E103). A failed drill or restore is shown to the owner (E119).
  **"Test the model" (Settings › Models, `#mind-extra-evals`):** GET `/api/evals`
  carries `run_error`, why the last run
  asked no case (no row is stored for one). When the answer is `wakeable` the
  button reads "Wake and run" and posts `{force:true}`; on battery the server
  refuses even that. The settings rows stay in the page through every repaint,
  the time is saved when its field is left or on Enter (a browser says `change`
  at every digit), saves go out one at a time from a queue, and the card is read
  again each time its panel is opened, with no timer.
  `_mlx_start()` clears the asleep marker (B20); the loop marks
  asleep only once `_mlx_primary_down()` confirms the bootout (C24).
  `model_always_on()` disables idle-suspend and `_boot_model_state()` starts the
  model with the dashboard (C65).
- **Prewarm after wake (backlog #1)** — `agent_wake()` returned as soon as
  `/v1/models` answered, so the model was LOADED but nothing was PREFILLED and
  the user's first real turn paid the cold prefill of the ~18k-token Hermes
  system prompt (~25s; every later turn is ~0.2s off the APC exact-prefix
  cache — see `docs/plans/post-v1-baseline.md`). Now `agent_wake()` fires
  `_prewarm_kick("wake")` the moment `model_online()` FIRST returns true (only
  there — the `wait=False` path returns before the server answers, so there is
  nothing to prefill), and `_prewarm_after_wake()` runs on a detached daemon
  thread. It does ONE trivial turn (`PREWARM_PROMPT` = "Reply with exactly:
  ok") through the SAME `hermes_rpc.run_turn` serve WebSocket the dashboard and
  Telegram use — the byte-identical system prompt is the whole point, a
  `hermes -z` no-op is a different invocation and need not share the trie
  entry. The synthetic turn is invisible to every "is a human using this"
  signal: NOT registered in `CHAT_JOBS`, never calls `note_user_activity()`,
  writes no `chats/*.json` (`PREWARM_SESSION` = `__prewarm__` is skipped by
  `list_sessions()` and refused by `/api/history`), and its serve session
  carries `source: "prewarm"` + title `__prewarm__` — both excluded in
  `_newest_external_turn_ts()` (the title too, in case a future serve build
  ignores the source we pass), or it would reset the idle clock on every wake
  and the model would never sleep again. `run_turn(..., source=)` is the only
  `hermes_rpc.py` change; real turns still default to `"hub"`. Skips when:
  disabled, no serve client, paused, a real chat job in flight, the briefing is
  generating, or `mlx_admission()` refuses. Holds no lock the chat path needs
  (a `/api/chat` arriving mid-prewarm goes straight through — serve handles
  concurrent sessions); 120s cap (`HERMES_PREWARM_TIMEOUT`), one stderr line
  with the elapsed ms. Toggle: settings.json `prewarm: {enabled}` (default
  true) via `GET/POST /api/agent/prewarm {enabled}`; state also rides in
  `models_payload().prewarm {enabled,last_ms,last_at,last_result}`.
- **Code knowledge graph (Graphify)** — `graphifyy` (official double-y pkg) in
  an ISOLATED venv `~/.hermes/graphify-venv` (never the fragile framework
  Python). `graphify update .` re-extracts the repo via tree-sitter (no LLM,
  ~2.8k nodes/5.1k edges when it was first built in July — the checked-in graph
  predates round 3, so a rebuild would be larger; re-measure, E154)
  → `graphify-out/{graph.json,graph.html,GRAPH_REPORT.md}`;
  `graphify watch .` rebuilds on change. `aux_graphify.py` serves it read-only:
  `GET /api/graph/stats` (counts + god-nodes) and `/api/graph/query?q=` (node +
  neighbors — cheap "explain" the agent/dashboard use instead of grepping).
  graph.json is mtime-cached. `graphify install --platform claude|hermes`
  registers the `/graphify` skill into those agents' configs (harness-gated —
  run via `!`). `graphify-out/` is generated (~5MB) — gitignore unless you want
  it versioned.
- **Unified local index (1.1.0)** — `dashboard/aux_index.py`: SQLite **FTS5**
  (stdlib `sqlite3`, no extension, no embeddings, no network) at
  `~/.hermes/dashboard/index.db` (**0600**, and the WAL/-shm sidecars inherit
  it). Closes the §2 gap in `docs/plans/purpose-and-direction.md` — every
  context source was wired but nothing could search ACROSS them. Schema:
  `items(id TEXT PRIMARY KEY, source, ts, title, body, ref, meta)` + an
  **external-content** `items_fts(title, body)` (text stored once, FTS keeps
  only the inverted index) kept in sync by three triggers — a missed `'delete'`
  row is a permanent phantom hit, so never write `items` around them.
  **Five adapters**, one row per unit: `chat` (one per conversation, user+bot
  turns only — tool/approval/status rows and `__prewarm__` are skipped, the
  same invariants aux_convos' search has), `note` (notes.json Scratchpad),
  `message` (Message Center rows; nothing while the app lacks FDA),
  `calendar` (icalBuddy `eventsFrom:/to:` over ±30 days with `-df %Y-%m-%d`,
  falling back to `macos_calendar()`'s today-only data), `watchtower`
  (intel.json items + curated, deduped by URL). **An adapter returns `None` for
  "store absent" (nothing is pruned) and a list for "store present" (anything
  not returned IS pruned)** — that distinction is the whole reason a
  transiently unreadable or half-written intel.json does not silently empty
  the news half of the index. **Freshness, two paths:** `index_touch(source,
  id)` on the write paths the module reaches WITHOUT editing them — `save_chat`
  is wrapped (the runtime-override pattern aux_shortcuts uses for
  `access_preamble`) and `POST /api/notes` is re-registered as an aux route
  (POST_ROUTES is checked before server.py's inline chain); both routes call
  server.py's `notes_post()`, aux_index only adds the touch. A conversation
  delete prunes its row at once (`sync=True`, C58; Hermes' state.db copy
  remains); `_ix_conn()` recreates a deleted index.db (C108). Touches are
  COALESCED on a 2s drain thread so three saves in one turn cost one re-index and no request waits on
  sqlite. Plus a sweep at start+60s and every 30 min that upserts changed rows
  (mtime for file-backed sources, full content compare otherwise, so a
  no-change sweep writes ZERO rows) and prunes deleted ones.
  `GET /api/search?q=&source=&limit=` → `{ok,q,results[{id,source,title,ts,
  snippet,mark_start,mark_len,ref,untrusted}],took_ms,sources{},notice}`
  (`notice`/`untrusted` because the agent reads it via an unfenced terminal
  tool, C39; `HIDDEN_SESSIONS` are never indexed). BM25 with the title
  weighted 10×, `q`≤200 chars, `limit`≤50, `sources` counted over the WHOLE
  match set (so the UI's filter row is right even when filtered).
  `GET /api/search/status` = per-source counts + last sweep. **The server never
  emits markup** — FTS5's own `snippet()` is deliberately unused; a result is
  plain text plus `(mark_start, mark_len)` offsets and the client escapes the
  three slices itself (same contract the chat search already shipped, so
  `cvHi()` was untouched). **Query sanitisation is not optional**: `_ix_tokens`
  keeps `\w+` runs only, double-quotes each (a quoted token is a literal
  phrase, never an operator, so `OR`/`NEAR`/`NOT`/`title:`/a lone `"` are all
  searched as words) and re-attaches one trailing `*` as the prefix operator —
  never interpolate user text into a MATCH expression any other way. UI: the
  search box (`#cs-q` in the sidebar on Agent, or "Search everything" in the
  title's menu) shows its results in one place, `#cvfind` over the top of the
  conversation, with a source filter row (All · Chats · Notes ·
  Messages · Calendar · News, with counts), results
  grouped by source with a chip; a chat hit opens the conversation and flashes
  the bubble as before, note→`openPop('notes')`, message→`messages`,
  calendar→`today`, news→its own URL (or the News Feed pop-out). `cvFetch`
  falls back to `/api/sessions/search` when `/api/search` 404s, so a dashboard
  that has not been restarted since the upgrade keeps its old chat-only search
  instead of going dead. Agent-visible via `skills-snapshot/hermes-search/`
  and one stable line in `access_preamble()`. Load order: aux files exec
  SORTED, so aux_index runs BEFORE aux_messages/aux_watchtower — it must not
  read their `MSG_STORE`/`INTEL_FILE` at module load (it resolves them by name
  at sweep time, with its own literals as the fallback).
- **Needs-you inbox (1.1.2)** — `dashboard/aux_needsyou.py` + `aux_needsyou.js`
  (one `<script>` tag in index.html after aux_onboarding.js, plus one CSS line
  `.w[data-cat="assistant"]{--wac:var(--iris)}`). Closes the §2 "Attention"
  gap in `docs/plans/purpose-and-direction.md` — delivery existed, triage did
  not — and implements §4 item 1 / §4b "Needs-you inbox" (attention router v1).
  **Seven collectors, each CONSUMING a store nothing else owns** (`github`, round 3,
  is in the GitHub bullet): `message`
  (Message Center rows unread or incoming in the last 48 h), `calendar`
  (`macos_calendar()`; next event <2 h, overlaps flagged), `watchtower`
  (breaking rows from `watchtower-log.jsonl` **filtered on `suppressed == ""`**
  — that field IS "it passed the masters", `_master_on` is never re-evaluated
  here — plus intel.json `curated`), `approval` (live `CHAT_JOBS` entries with
  `state == "approval"`), `reminder` (a richer osascript than `w_reminders`,
  because names without due dates cannot be triaged; falls back to it),
  `email` (**absent by design** — aux_google holds read-only OAuth but ships no
  message reader; a future provider only has to appear under one of
  `_NY_MAIL_PROVIDERS`). A collector returns `[]` when its store is absent and
  never raises; `sources{}` reports present/absent per source, so the inbox
  degrades one source at a time. **Nothing fetches, polls a feed, or duplicates
  a store.**
  **`_ny_classify(item)` is the §4b decision tree, pure and rules-first**:
  `now` = VIP (two-way history ≤30 days OR a resolved contact) AND a concrete
  time-bound ask (question / deadline ≤24 h / event <2 h / an approval
  waiting); `today` = wants a reply with no hard deadline, a thread you have
  replied in, or an event later today; `never` = automated sender, no history,
  no deadline; **confidence <0.6 collapses to `today`, never to `now`** (a
  low-confidence `never` is a silent miss, so both ends fall to the bucket that
  costs least to be wrong about). `now` is capped at five and the overflow
  falls to `today` rather than vanishing. **Sender order (2026-11-09 audit
  E04), messages and email alike:** (1) the HANDLE says machine (an SMS short
  code, `no-reply`/`notifications`/`alerts@`/`automated` —
  `_NY_AUTOMATED_HANDLE_RE`) → automated; (2) recent two-way history or a
  contact name → a person; (3) only then may the BODY's words
  (`_NY_AUTOMATED_BODY_RE`: "newsletter", "out for delivery", "verification
  code"…) say automated — so a friend's "did you see the school newsletter?"
  is never filed under Never. Trade-off measured on a 60-case table: some
  automated senders (bank/toll-free numbers you replied to, businesses saved as
  contacts, `marketing@` with no trigger word) now land in today, never in now. **TAG, NEVER MOVE**: snooze/done/
  reclassify write only to this module's store, so no upstream row is read,
  archived or deleted and every decision is reversible.
  **The model pass is off by default and never wakes anything.** settings.json
  `needs_you.model_pass` (default false) is checked BEFORE `bg_online()`, so a
  disabled pass does not even probe the lane; enabled + a genuinely online lane
  sends the **`today` bucket only** (never `now` — the model must not
  manufacture urgency) as a 4-shot JSON prompt to `bg_lane()["chat_url"]` with
  a 20 s timeout. It may promote to `now` **only** at confidence ≥0.8 AND with
  a concrete deadline INSIDE the rules' own window (due within the deadline
  window or missed by at most `NY_PAST_DUE_W`) AND a `vip`/`known` sender —
  never an automated sender or a stranger (E74), and demote only at ≥0.8, never a row with a reply ask or
  deadline, `never` only for an automated sender (C42); any failure, malformed
  answer or unknown id leaves the rule result standing. "today/tomorrow…" is a
  deadline only after by/due; a past deadline is live for 6 h (B09/C60).
  **Every needsyou.json read-modify-write goes through `_ny_update(mutate)`**
  (B08/C10). On threaded sources (`_NY_THREADED`, messages) a decision covers
  only the message the row SHOWED (`*_through` stamps; `_ny_supersede` clears
  it when something newer arrives, B04). Messages is `present` only with FDA
  and a fresh sync; blind sources are named via `payload.source_notes` (C18).
  Store `~/.hermes/dashboard/needsyou.json` (**0600**, it holds message
  previews): per-item `bucket/reason/confidence/snoozed_until/done_at/
  reclassified_to`, a `history` map (ident → last time you replied — the VIP
  signal, remembered because the Message Center keeps only the LAST message per
  conversation), and `shown`/`acts` rows pruned to a rolling 7 days. Two
  breaking alerts from one watchtower pass keep separate ids (E73).
  **Metrics (§5 now has a source)**: `now_precision` = acted (done|open|draft)
  within 24 h ÷ shown-as-now, `now_snooze_rate`, `reclass_rate`. A snooze
  counts AGAINST precision, per §5. **`shown` is recorded only where a person
  could see it** (C06/C57): a plain GET (not `?mark=0` — aux routes get
  parse_qs LISTS), the pop-out, and the widget's visible-only `POST
  /api/needsyou/seen {ids[]}` beacon; `w_needsyou` and the brief hook never mark.
  The widget's reload after an act is a READ (`?mark=0`), so it never marks
  every row shown (E79).
  Routes: `GET /api/needsyou` (60 s cache, rebuilt on a background thread,
  **never blocks** — a cold call answers `{building:true}` and kicks the
  thread; **the payload lists `never` rows (≤ `NY_NEVER_MAX` = 50, newest
  first) only for an explicit `?never=1`** — they carry message previews, so
  the widget, scripts and MCP get only `never_count`, while the pop-out
  (`/api/expand`) lists them and they can be re-filed (E04). **The rebuild loop
  runs only while a reader came in the last `NY_CLIENT_IDLE_S` = 180 s** and
  writes needsyou.json only when something changed (`last_seen` at most hourly);
  the brief/midday/evening lines refresh through `_ny_fresh()`. After a long
  idle the first read returns the old payload while a rebuild starts — an
  hourly MCP `needs_you` call may see a stale inbox with no age shown (E97).
  With Briefings off or watchtower.json unreadable, the empty state promises
  no "next brief" (E78)), `POST /api/needsyou/act {id,action:done|snooze|open|reclassify|
  draft,until?,to?,seen?}`, `POST /api/needsyou/seen`, `GET
  /api/needsyou/metrics`. `draft` starts a real chat job on the PRIMARY lane
  **only when `model_online()` is already true** — otherwise `{ok:false,error:
  "model asleep",wakeable:true}` and the UI offers the wake button. Drafts run
  in the reserved **`DRAFT_SESSION` (`needsyou`)** — server.py's
  `HIDDEN_SESSIONS = {__prewarm__, needsyou}` are never listed, read back,
  searched, indexed or chatted in, so MCP never sees one (C38); the quoted
  message rides only in the live prompt, each draft gets a fresh serve session,
  one at a time, and `no_escalate` keeps it from Claude (C37).
  Widget `needsyou` (title "Needs you", size wide, cat **assistant** — a new
  category, hence the new `--wac` line) is **inserted at the FRONT of the
  layout when layout.json has never seen the id** (§4 item 6) and an existing
  user order is never reordered. UI: "Now" group (≤5), collapsed "Today (n)",
  a "Later n · Never n" footer, one quiet trust line ("now precision 78% · 12
  snoozed"); pop-out adds every bucket, reclassify buttons and a "Why?" toggle
  showing the RULE reason even when the model moved a row. Flat rows (no cards
  inside cards), ≥40 px targets, explicit `transition-property`, bucket colours
  straight off `--bad`/`--warn`/`--muted`.
  Rhythm: `_wt_needsyou_line()` in aux_watchtower.py appends one counts line to
  the morning brief (**after** `_brief_compose`'s synthesis, so the LLM rewrite
  cannot drop or reword it), the midday pulse and the evening wrap.
  **Load order:** aux files exec SORTED, so this module runs AFTER aux_messages
  (MSG_STORE exists) but BEFORE aux_watchtower — every watchtower global
  (`INTEL_FILE`, `WT_LOG`, `_wt_log_read`, `_wt_load`) is resolved BY NAME AT
  CALL TIME with local literals as the fallback, the discipline aux_index
  documents.
- **Model toggle** — the model row at the sidebar's foot opens the switcher (`/api/models`, `/api/models/switch|download|add`). `mlx-server.sh` reads the chosen repo id from `~/.hermes/dashboard/active-model` (falls back to Qwen3.8-27B). Switch = `_activate_model()` (active-model + chat-template-args/server-backend + `hermes config set model.default`, all or none — C26) + bootout/bootstrap, then poll until the new model loads. Roster seeded (`_SEED_MODELS`) with Qwen3.8-27B (primary/default) + Qwen3.5-9B (background lane) — see roster policy; user-extendable via models.json (`_model_registry()` merges NEW seed entries into an existing models.json by id). **Every models.json read-modify-write goes through `models_update(mutate_fn)`** (under `_state_lock`, read fresh, mutate in place / return a list / return False for no write; an unreadable file raises and nothing is written — 2026-11-09 audit E113): two writers used to lose one another's change. Model ids are matched CASE-INSENSITIVELY for the curated facts — seeds (`_seed_entry`), `_id_get` tables — so the uncensored badge, the sticky flag and both ack gates hold for every spelling, and `add_model` never stores a second row for the same repo in another letter case (E104). The download disk check counts the GB still to come for downloads already in flight and is re-judged at the claim, so two clicks cannot both pass (E105; the menu's own pre-check does not yet). A sampling value too large to be a float is dropped like any other invalid one, never raised (E106). Per-model `template_args` (roster field) → written on switch to `~/.hermes/dashboard/chat-template-args` → mlx-server.sh passes it as `--chat-template-args`; Qwen3.8 defaults `{enable_thinking:false}` (its template thinks at xhigh by default, ~22k tokens on trivial prompts). `POST /api/models/thinking {enabled}` flips it (on = low effort) and restarts the server; the model menu shows a Thinking on/off row when `/api/models`.thinking.supported. Qwen3.8-27B is `model_type qwen3_5` (drill 6/6 on both backends).
- **Model-server backends (`mlx-server.sh`)** — roster entries may set `backend: "mlx_vlm"` (+ `draft_model`/`draft_kind`/`draft_block_size`); the switcher writes `~/.hermes/dashboard/server-backend` (JSON) and mlx-server.sh execs `~/.hermes/mlx-vlm-venv/bin/python mlx-vlm-launch.py` (mlx_vlm.server, OpenAI-compatible, uvicorn). A venv with mlx-vlm in it is also used although that file does not name it: when the file is missing or names no backend and the roster does not say mlx-lm, when the roster says `mlx_vlm` for this model, or when there is no mlx-lm on this Mac. The other settings then come from the roster row, a separate drafter repo is used only when it is on disk, one inside the model's repo is left out, and `trust_remote_code` is never taken from the row. Otherwise (or with the venv missing) the mlx-lm fallback runs as `python3 mlx-vlm-launch.py --mlx-lm <mlx_lm server args>` (pgrep `mlx-vlm-launch` matches both). The venv is ISOLATED (`install-mlx-vlm-venv.sh`: mlx-vlm 0.6.14 + mlx 0.32.1 + transformers 5 — never into the framework Python, it breaks mlx-lm). Qwen3.8-27B runs there with its NATIVE MTP drafter `mlx-community/Qwen3.8-27B-MTP-bf16` (0.9GB; the `-MTP-4bit` drafter ships NaN weights, mlx-vlm #1931) → speculative decoding: M5 Max 31 → 58.7 tok/s code / 47.8 prose at block 3 (63 is block 4, which is worse on prose; block 6 is SLOWER than AR; ~88%/55% acceptance; `tools/bench/README.md`, 2026-09-04), Hermes drill cases ~1.4-1.8x faster. `APC_ENABLED=1` (+`APC_EXACT_CACHE_ENTRIES=6`) = exact prefix cache — hybrid SSM models use "exact" whole-prefix snapshots, ~64KB/token; the ~18k-token Hermes system prompt goes 26s cold → 0.4s cached. Prefill is compute-bound at ~630-690 tok/s regardless of `--prefill-step-size` — first turn of a fresh session pays ~25s, nothing else does. `mlx-vlm-launch.py` shims: (1) mlx≥0.32 made `mx.random.state` read-only → mlx-vlm 0.6.14 crashed on every temperature>0 speculative request (`_restore_rng_state`); the launcher no-ops the restore (only RNG-stream separation, sampling stays correct); (2) `MLX_VLM_DEFAULT_REASONING_EFFORT` env → default `reasoning_effort` when thinking is on (template default xhigh); (3) atexit `os._exit(0)` because mlx 0.32 segfaults in the CompileCache destructor at teardown (that's the "Python quit unexpectedly" dialog — harmless but noisy); (4) `_patch_tokenizer_eos` (2026-11-12): after the model loads, the TOKENIZER's eos joins `processor.additional_eos_token_ids` (the batch path's stop set; the StoppingCriteria keeps it across reset) — mlx_vlm otherwise stops only on `config.eos_token_id`, and a fine-tune whose config names `<|endoftext|>` while its template ends turns with `<|im_end|>` (the DeepSeek-V4-Pro 9B builds) streamed a literal `<|im_end|>` after every reply; a no-op for a model that already stops there (checked live on the stock Qwen3.5-9B; `t_launcher_tokenizer_eos.py`). Thinking toggle on this backend = `--enable-thinking --thinking-budget 8192` + effort low (the budget only without a drafter: mlx_vlm refuses every request that has one beside a drafter). `_mlx_footprint_gb` pgrep matches both backends. mlx_vlm's `/v1/models` also lists every cached model; Hermes must send the exact model id. Downloads run in a bg thread via `huggingface_hub.snapshot_download` and never fetch `*.bin/*.pt/*.pth/*.ckpt/*.pkl/*.pickle`, nor `*.py` unless the entry is `trust_remote_code: true` (`_dl_ignore_patterns`, F01). Rationale: 30B MoE resident ~18GB; a dense 8B (~5GB) is plenty for tool-calling since Claude does the coding.
  **Lockdown (2026-10-21, C130/B03/C49)** — upstream served ANY request-named repo with `--trust-remote-code`, CORS `*`, no auth. `mlx-vlm-launch.py` now pins each server to its `--model` (anything else → 400 before the loader), drops CORS, refuses any `Origin`, a non-loopback Host, `/unload`, `/cache/reset`, `/v1/realtime` and non-GET `/settings`, and requires an optional bearer key (`~/.hermes/dashboard/model-api-key` 0600, owner-created, or `MLX_VLM_SERVER_API_KEY`) everywhere but the GET liveness probes — the dashboard sends it via `_ModelAuthHandler`, Hermes via config.yaml `api_key`. **No loopback call goes through a system web proxy (2026-11-09 audit E20):** urllib reads the macOS proxy and has no loopback exemption, so the process-wide opener server.py installs is `_LoopbackDirectProxyHandler` (a loopback URL connects direct; any other URL keeps the owner's proxy, and when unsure a URL counts as NOT loopback, so the key never goes to a proxy) + `_ModelAuthHandler`. `local_urlopen(req, timeout)` is the documented helper for anything aimed at a loopback service (the lanes, the dashboard): `ProxyHandler({})`, no redirect followed, the model key stamped, and a `ValueError` for a non-loopback URL — the drill and evals use it by name; doctor has its own `ProxyHandler({})` opener. A guard that cannot install exits 78. So active-model and `model.default` must agree (`_activate_model`); a hand-edited id gets a 400, not a hot-swap. **Media must arrive inline as a `data:` URI (E100):** any other image/audio/video reference (a local path, an http(s) URL, raw-base64 `input_audio`) is a 400 before the loader, every body parsed the way the route parses it (BOM/UTF-16 too), so a local process cannot use the server to read files or fetch URLs — `hermes -z` and the API server pass such media through unchanged and now get that 400. `--trust-remote-code` only for a roster entry with literal `trust_remote_code: true`, which no route ever sets. `/api/models/add` validates `org/name` and needs `confirm:true` outside the curated set (a speed bump, not owner auth). `--local-ready <model> [<drafter>]`: with every shard on disk both launchers start `HF_HUB_OFFLINE=1` + `MLX_VLM_LOCAL_ONLY=1`.
  **DO NOT UPGRADE mlx-vlm past 0.6.14 (measured 2026-09-04, backlog #23/#25).** 0.6.16 and 0.6.17 CORRUPT OUTPUT when two requests overlap while the native MTP drafter is loaded — exactly this configuration. Two-concurrent-stream probe: 0.6.14 **6/6 rounds correct**; 0.6.17 **2/6** (token-0 floods of `!`, semantic collapse, early `finish_reason=stop`); 0.6.16 **1/3** plus a hard GPU fault (`kIOGPUCommandBufferCallbackErrorPageFault`). Confounders ruled out: reproduced with the RNG shim disabled, and with 0.6.17 forced back onto mlx 0.32.1 — the regression is in mlx-vlm, 0.6.15-0.6.16. Failures are NON-DETERMINISTIC (a clean round follows a corrupt one on the same process), so in production it is occasional garbage whenever a Telegram turn overlaps a dashboard turn, with nothing in the log. Single-stream the upgrade buys nothing (TTFT/prefill/code decode within noise, prose −8%, footprint −2GB). Re-test before ever bumping: a `baseline.py`-style concurrency probe (two 200-token streams, different prompts) must be **6/6 clean**; `install-mlx-vlm-venv.sh` now pins mlx/mlx-metal/transformers/huggingface_hub too (it let mlx float, so a re-run silently built against 0.32.2) and its header carries the rename-aside rollback plan.
  **MTP does NOT disable continuous batching (#25 answered).** `mlx_vlm/server/generation.py` `ResponseGenerator._run_impl()` (identical in 0.6.14 L1745 / 0.6.17 L1779): `if self.draft_model is not None and self.draft_kind != "mtp": self._run_speculative(); return` — MTP *falls through* to the `BatchGenerator` loop (there is even MTP-specific batch coalescing below it), the opposite of mlx-lm's `is_batchable=False`; `/health` reports `continuous_batching_enabled: true` with the drafter loaded. Nothing queues: two streams both start within ~0.5s. **But MTP is a single-stream win and a two-stream LOSS**: under 2-way load each stream collapses to **21.2 tok/s (42.5 aggregate)** vs **59.8 aggregate with no drafter** — ~29% worse, because speculative decoding and batching compete for the same GPU and the drafter's wasted work is charged twice. Keep it: the primary lane is effectively single-user (one human, one surface at a time) and solo MTP is ~47.8 tok/s vs 30.6; the concurrency that would flip the trade (briefings, watchtower, For-You) is exactly what the 9B background lane already absorbs.
  **Shim verdicts (2026-09-04):** (1) `_patch_rng_restore` can never fire in THIS configuration — `_restore_rng_state` is reached only via `_SpeculativeSamplerRNG`, constructed only by `_run_speculative()`, which MTP does not take (gate above); verified 3/3 sampled requests succeed with the patch commented out on both 0.6.14 and 0.6.17. It is insurance for a NON-MTP drafter (DFlash/EAGLE-3) only. Upstream fixed the bug in 0.6.17 (`mx.random.state[i][:] = value`), but the launcher's probe is stale and would keep no-opping the now-working function — delete the probe if 0.6.17 ever ships. (2) The `atexit`/`os._exit(0)` teardown shim is **still load-bearing on mlx 0.32.1**: SIGINT A/B without it exits `-11` with a real `EXC_BAD_ACCESS … CompileCache::CacheEntry::~CacheEntry()` crash report; mlx **0.32.2 fixes it** (exit 0, no report), so it dies with the same upgrade. SIGTERM cannot tell the difference either way (uvicorn shuts down, then the process ends by signal before module teardown). **The same destructor also fires on a THREAD exit (2026-10-27, two live crash reports):** when mlx_vlm swaps models in process ("New text_generation model requested … Stopping response generator"), the generator thread exits, dyld's thread-local cleanup runs `CompileCache::~CacheEntry` and the server segfaults — the atexit shim cannot cover that. The trigger was two Hermes sessions naming different models (Hermes stores a model per session in state.db; a conversation started before a switch kept the old id). Never let the server swap models in process on mlx 0.32.1: the C130 model pin (any other id is a 400) and `hermes_rpc._align_session_model` (an idle session is moved to the configured model every turn) are what keep it from happening. A crash leaves the launchd job LOADED but stopped, and `launchctl bootstrap` then answers "5: Input/output error" with no "already" in it, so `_mlx_start` checks `launchctl print` before giving up and kickstarts a loaded job.
  **Open question — temperature may be ignored on this path.** With `temperature=1.0, top_p=0.95` and the MTP drafter loaded, three identical prompts returned **byte-identical completions** on both 0.6.14 and 0.6.17, drafter or not. The server appears to sample greedily (or reseed identically per request) on the batch path, i.e. the dashboard's Thinking/temperature knob may not do what it claims. Not investigated — backlog item.
- **Background lane (2026-08-18)** — a SECOND, optional model, `com.hermes.mlx-bg`
  (off until the owner starts it — see its control below and Services;
  `mlx-server-bg.sh`, :8081, Qwen3.5-9B-4bit via the mlx-vlm venv — its
  tokenizer_config uses transformers-5's `TokenizersBackend`, which mlx-lm's pinned
  transformers<5 can't load; mlx-lm hangs on the first request). server.py:
  `BG_MODEL_URL`, `bg_model()` (`~/.hermes/dashboard/bg-model`), `bg_online()`
  (15s-cached probe), `bg_lane()` → `{lane, chat_url, model, hermes_args}` falling back
  to the primary when :8081 is down. `run_agent(..., lane="bg")` adds `--provider
  custom:bg -m <bg>` (named custom provider `bg` in `~/.hermes/config.yaml`
  `custom_providers:` — the ONLY way to point one `hermes -z` at another base_url;
  `OPENAI_BASE_URL` env is ignored when config has base_url). Producers on the lane:
  briefing (`run_agent(lane="bg")`, tools-free), watchtower synthesis + the opt-in
  intel agent pass (web_search only), For-You
  (`_model_chat_url/_active_model`, `_fy_chat_url/_fy_active_model` consult `bg_lane()`).
  Chat/clip/drill stay on the primary. `_mlx_footprint_gb` sums both lanes;
  `/api/models.bg {model,online,label,state,next}`; model menu shows a "Background: …" row. Pause
  parks only the primary (the 9B lane is an estimated ~9.3-9.6 GiB with its 4 APC
  entries — the model advisor's figure; the old "~7GB" predates that tier; re-measure
  with footprint). Verified: briefing regenerated on :8081 while :8080 saw zero
  requests; 9B tool suite 6/6. ~88 tok/s is its SHORT-prompt speed: at the 24-40k
  contexts the lane actually runs it decodes at 32-42 tok/s (mlx-bg.log medians: 42.0
  at 24-32k, n=171; 32.3 at ≥32k, n=552).
  **Its control (`aux_bglane.py`, 2026-12-23):** the Background jobs line under the table on
  Settings › Models. `GET /api/bg-lane` → `{model, online, state: running|starting|failed|off,
  next}` (a fresh probe); `POST /api/bg-lane {action: start|stop}`. Start mints
  `model-start-ok-bg`, then bootstrap + kickstart as `_mlx_start` does; it is refused (409)
  for a model that is not complete here, a pair that does not fit, or when what the
  assistant holds NOW plus the lane reaches the soft ceiling; `bg.no_room` then stays true
  while that is so, and the model menu's memory row offers Free memory now below the ceiling
  too. Stop boots the job out, waits
  up to 20 s and writes `bg-lane-stopped` (the advisor then stops counting the lane). A
  start happens only on that POST: not at login, on a wake, in a schedule or an update, and
  Pause and idle-suspend never touch the lane, so it holds its memory until Stop, a crash
  or a restart of the Mac. The model is chosen through `/api/onboarding/apply {background}`
  as before (`next` = a pick that waits until the running one stops).
  **What the pair costs:** `_adv_lane_pairs` (aux_advisor.py) puts `as_lane {verdict, text,
  total_gb, …}` on each `/api/models` row: that model as the lane beside the ACTIVE
  assistant, against the advisor's limit. With the lane running, a row whose model would no
  longer fit beside it carries `advice.beside_lane`, and the switch confirm says it.
  **`background_model_up()`** (the lane, else the un-paused assistant) gates the brief's
  synthesis, the news picks, the briefing and For-You; they used to ask `model_online()`, so
  with the assistant asleep a running lane got none of their work. The two watchtower calls
  and For-You wait `background_answer_wait(max_tokens)`: max_tokens + 2,048 of thinking at
  20 tok/s, + 30 s (Muse thinks first).
  Tests: `t_bg_lane.py`, `t_bg_lane_ui.js`.
- **Roster policy (2026-08-18, user call): TWO models** (the default pair; the opt-in
  alternatives — orcarouter since 2026-09-03, five more in round 3 — are below) — Qwen3.8-27B (primary,
  active, hermes `model.default`) + Qwen3.5-9B (background lane). Everything else was
  removed from models.json AND the HF cache (Qwen3-30B-A3B, Hermes-3-8B deleted;
  re-download from the menu if ever needed). The only official Qwen3.8 sizes are 27B
  and a 2.4T MoE — there is no small 3.8; 3.5-9B is the nearest sibling (same
  architecture/template). **+ one opt-in alternative brain (2026-09-03, user call):
  `orcarouter/Qwen3.8-27B-Uncensored-MLX`** — the abliterated ("jailbroken", no
  refusals) build of the same 27B, MLX 4-bit g64, identical layout/tokenizer/template
  to the primary (mlx_vlm backend, Thinking toggle, template_args all carry over).
  Never the default — pick it in the model menu. Optional roster fields it introduced
  (seeds backfill them into models.json): `ignore_patterns`/`allow_patterns` (passed
  to `snapshot_download` by `download_model()` — the repo holds 2/4/6/8-bit
  subfolders, 95GB, plus a root mirror of 4-bit; we pull root + `mtp/` ≈ 17GB),
  `draft_subfolder` (drafter INSIDE the repo — `_draft_model_path()` resolves `mtp/`
  to the local snapshot path written into `server-backend`; `_draft_ready()` gates
  `downloaded`), `hf_offline` (→ `server-backend.hf_offline` → mlx-server.sh exports
  `HF_HUB_OFFLINE=1` + `MLX_VLM_LOCAL_ONLY=1`; the latter makes `mlx-vlm-launch.py`'s
  `_patch_local_snapshot_resolution()` map a repo id to `refs/main` → `snapshots/<sha>`
  itself, because huggingface_hub ≥1.x throws `IncompleteSnapshotError` for a partial
  mirror even offline, and online `get_model_path()` would fetch the skipped 62GB of
  subfolders at every start). Same change: `download_model()` runs through
  `_hf_python()` (venv → framework → PATH python) — the dashboard's Homebrew python
  has no huggingface_hub, so menu downloads had been failing silently. And
  `_model_downloaded()` now means COMPLETE: `_weights_complete()` checks every file in
  `model.safetensors.index.json` exists in the snapshot (HF links a shard only when its
  blob finishes) — the old "any .safetensors under the cache dir" flipped `downloaded`
  true the moment the first shard (or the 0.85GB `mtp/` drafter) landed, so the menu
  offered "switch" mid-download.
  **+ five curated opt-in alternatives (round 3, 2026-10-26)** — the stock MoE
  `mlx-community/Qwen3.6-35B-A3B-4bit` (faster; an advisor ALTERNATIVE until a local
  drill passes) and four uncensored builds: `PocketAiHub/Qwen3.8-27B-Abliterated-MLX`
  (weights in `4bit/`), `AutisticAF/Huihui-Qwen3.8-27B-abliterated-mlx-4Bit`
  (TEXT-ONLY: no image or computer-use screenshot turns),
  `Youssofal/Qwen3.6-35B-A3B-Abliterated-Heretic-MLX-4bit` (uncensored MoE) and
  `vanch007/Huihui-Qwen3.5-9B-abliterated-mlx-4bit` (background lane; its repo states
  NO licence and the converter is anonymous). All `verified:false`, no drafter,
  `allow_patterns`-scoped, re-verified at a pinned sha plus a header-only strict-load
  dry run on mlx_vlm 0.6.14 (record `tools/tests/unit/t_r3_roster_hfmeta.json`, checked
  offline by `t_r3_roster_catalog.py`; re-verify by hand before editing an entry). None
  has run on this Mac yet; the two MoE `ram` figures (23, 26) are estimates.
  **+ one more (2026-11-12, owner request):**
  `digiflow/DeepSeek-V4-Pro-Qwen3.5-9B-UNCENSORED-MLX-4bit` @6471ad9 — the MLX build of
  xtools-at's DeepSeek-V4-Pro-Qwen3.5-9B Heretic (the source is bf16 transformers and
  does not run here). Chosen over laewr's mlx_lm build because it keeps the vision
  tower; tied to the abliterated weights by comparing dequantized rows with laewr's
  (fixture `weights_check`). No `role` (usable as the assistant or written to bg-model);
  its template is the source's own, so the catalog test compares it with the xtools-at
  repo (`stock_templates`), not with stock Qwen3.5. Verify a new entry with
  `tools/bench/hf_strict_dry.py` (header-only strict load + processor + tool parser).
  Ran live on 2026-11-12 through mlx-vlm-launch.py on a side port (not drilled through
  aux_promotion): correct answers, the right tool with clean arguments (streamed too),
  a tool result used, image input works, no thinking leak, ~24-30 tok/s for 220 tokens,
  after the eos shim (4) above. `verified` stays false until the 6-case drill passes.
  **+ Muse (2026-12-23), for BACKGROUND JOBS, not the assistant (owner's decision):**
  `lmstudio-community/Muse-Glimmer-1.5-30B-MLX-4bit` @1b47fc5 — `muse_glimmer`, vision, no
  drafter, licence apache-2.0 (its card and LICENSE; the repo also has Meta's USAGE_POLICY.md, named in the row's note), `verified` false until drilled. Roster
  `role: background` + the seed-only `lane_only`, advisor facts role `lane`: no plan makes it
  the assistant, drilled or not, [Use] in the table sets it for background jobs, and the
  model menu's switch (still the owner's click) says first what it is here for. The advisor
  does not suggest it as the lane either (`_ADVR_BG_IDS`): it is as big as the 27B. Nothing
  makes it active or starts it. Lane estimate on this 64 GB Mac: 18.8 GB (4 cache entries,
  ~0.3 GB each, so mlx-server-bg.sh's tiers fit it), ~21 tok/s, ~24 s cold. Beside a
  27B or 35B assistant that is 42-46 of the 48 GB a model may use (soft ceiling 50): TIGHT,
  never over, except that "Long documents" among the saved uses counts a 128K-token turn and
  puts the 27B pair at ~51 (refused; the line names that answer); beside a 9B, 30 GB. mlx-server-bg.sh starts it with thinking off = low effort,
  what the primary script does with the Thinking switch off, and the launcher installs the
  same reader. Dictation's model cleanup (4 s) and the optional Needs-you pass (20 s) are too
  short for it and fall back to their rules. NOT the Qwen format: messages
  `<|start|>assistant to=NAME<|message|>…<|eom|>`, one `<atem:function_calls>` block per
  tool message. **One message is one call:** the reader ends a value only before another
  parameter the tool's schema names or at the very end of the message, and runs a call only
  when its name is the recipient's (or the recipient is `tool`), so call markup copied from
  a page into an argument stays its text (residual: a quoted parameter the schema does name
  and the call has not set yet still becomes an argument). mlx_vlm 0.6.14 takes
  "to=self<|message|>" for a tool call and drops every plain answer beside tools, so
  mlx-vlm-launch.py `_patch_muse_format()` replaces its text helpers (decided by the loaded
  chat template, never the name; working on control TOKENS, so spelled-out markers stay
  text; anything out of shape = exit 78 — re-check on every mlx-vlm bump, `t_muse_reader.py`
  section 7 runs it on the installed venv). The template takes only `reasoning_effort`
  low|medium|high|xhigh, raises on others and thinks at xhigh without one: the launcher
  always sets it. It cannot answer without thinking (seed-only fact `thinking_always`): the
  Thinking switch is low (off, tested best) / medium (on), and thinking gets its own room
  beside `max_tokens` (`_MUSE_THINK_ROOM`, or `--thinking-budget`), closed by `_MuseBudget`,
  which also ends the reply with `length` once `max_tokens` tokens are written outside
  thinking (hook: `GenerationBatch.next`). ~31 tok/s, 21 s cold on a 16k prompt.
  Seeds cannot be removed from models.json (the migration re-inserts them; hiding one
  would need a roster flag). **New OPTIONAL roster fields, validated wherever they are
  read** — models.json is hand-editable and config-importable, so server.py's
  `_roster_subfolder`/`_roster_sampling` and mlx-vlm-launch.py's
  `_clean_subfolder`/`_clean_sampling` are deliberate COPIES that drift guards in
  `t_r3_roster_launcher.py` keep identical (change all or none):
  * `model_subfolder` — the weights live in a repo subfolder (PocketAiHub: `4bit/`
    beside 2/6/8-bit and bf16 in one 134 GB repo); ≤4 segments, ≤64 chars, no `.`/`..`,
    no absolute path, no backslash. `download_model()` honours a stored allow list only
    when every pattern lives under the subfolder, else pulls `<sub>/*`; an invalid value
    starts nothing and `_model_downloaded()` is False for it (`_model_subfolder_invalid`);
    completeness, `_model_download_gb()` and doctor's model check judge
    `<snapshot>/<sub>` (`_catalog_dl_gb` gives no estimate once the owner repoints a
    seed's subfolder). server-backend now always names its `model` and may carry
    `model_subfolder` (which forces `hf_offline`) and `sampling`; mlx-server.sh applies
    them only when that `model` equals active-model, and both launch scripts export
    `MLX_VLM_MODEL_SUBFOLDER`/`MLX_VLM_SAMPLING_DEFAULTS`. Without the env the launcher
    reads the model's own models.json row (`HERMES_MODELS_FILE` overrides the path), so
    `tools/bench/*` and manual launches load the subfolder too. It resolves the launch id
    to `<snapshot>/<sub>` for the loader, `--local-ready` and the C130 pin aliases (the
    snapshot ROOT is never an alias); a missing subfolder is a load error, never a Hub
    download, and an invalid one exits 78.
  * `sampling` — per-model request defaults applied SERVER-side to fields a request did
    not set (an explicit value or null always wins): temperature 0-2, top_p 0-1, top_k
    0-1000, min_p 0-1, repetition_penalty 1-2, repetition_context_size 1-4096,
    presence/frequency_penalty -2..2 (`_ROSTER_SAMPLING_BOUNDS`); invalid values are
    DROPPED, never clamped; `{}` = none. Hooks: mlx_vlm
    `request_normalization._build_gen_args` (every OpenAI/Anthropic route and the batch
    path), mlx-lm `APIHandler.validate_model_parameters`. Server-side because a Hermes
    custom-provider `extra_body` would miss the dashboard's own model calls (the drill).
    No shipped entry sets it; the temperature open question above may apply here too.
  * `uncensored` — STICKY: a curated seed's `true` beats an edited or imported `false`
    (`_roster_uncensored`). Never the default, never in `_ONB_CATALOG`/`_onb_tier`,
    never the advisor's Recommended slot; the menu shows an Uncensored badge and "no
    refusals — the approval gate is the only brake", and a switch needs the
    acknowledgement (Model advisor bullet).
  * `verified` — true only after the 6-case tool drill. A BADGE ("unverified until
    drilled" while false), never a gate; a config import can set it, so the advisor
    never reads it (it reads drill records).
  * `license` — as published, validated by `_roster_license` (aux_config's regex);
    None = the repo states none.
  Seed-only facts (`_SEED_ONLY_KEYS`: size_gb, draft_size_gb, trust_remote_code, thinking_always, lane_only) are
  never stored in models.json; `models_payload()` rows carry the normalized
  `uncensored`/`verified`/`model_subfolder`/`sampling`/`license` (`_roster_badges`).
  Pre-round-3 helpers that unit suites ast-extract by fixed name lists
  (`_model_registry`, `_model_downloaded`, `_draft_model_path`, `_catalog_dl_gb`) reach
  the new helpers through `globals().get(...)` — do not "simplify" those lookups
  without updating the suites. A `../` `draft_subfolder` is now refused too.
- **Browse Hugging Face (`aux_hfhub.py` + `aux_hfhub.js`, 2026-11-12)** — find an MLX
  model on the Hub and add it to the roster. `GET /api/models/hf/search?q=&limit=`
  (`filter=mlx`, chat pipelines only, ≤40), `GET /api/models/hf/inspect?id=` and `POST
  /api/models/hf/import {id, confirm:true, sha?, download?}`. **The only outbound path
  is `_hfx_fetch`** (https://huggingface.co, no token, a redirect handler that refuses
  any other host, ≥0.35 s between requests, 10-minute cache, size caps); a
  `Sec-Fetch-Site` of cross-site/same-site gets 403 because a navigation GET would
  otherwise make the dashboard query the Hub. **`_hfx_derive()` is the pure judgement**
  (tests drive it): MLX only (a non-MLX repo lists its `base_model:quantized:` MLX builds),
  no auto_map, not gated/private, safetensors present, a loader for the `model_type` —
  mlx_vlm when the venv has `mlx_vlm/models/<type>/` (a directory listing), else mlx-lm
  (found with `find_spec`, never imported; `-E`, not `-I`, because mlx-lm is a user-site
  install) unless the tokenizer needs transformers 5 — and `_model_fit` not "no" (the
  refusal names the most memory a model may use on this Mac, asked of `_model_fit`). One
  build per repo: root weights take the standard globs, root weights BESIDE other
  builds take an exact file list (≤16, aux_config's limit; `*` crosses `/` in
  huggingface_hub's filter), a single weights subfolder (or the one named `4bit`)
  becomes `model_subfolder` + `hf_offline`. Warnings, never refusals: a non-affine
  quantization mode, no licence, no chat template / no tool section, full precision,
  the mlx-lm fallback, a tight fit, code files in the repo. The derived row carries
  backend/thinking/template_args/ctx/ram (weights GiB × 1.08 + 1)/uncensored (name or
  tags: abliterat/uncensor/heretic/decensor)/`verified:false`/license, never
  trust_remote_code. **Import re-inspects on the server** (the client's shape is never
  used), needs `confirm:true` (a curated id goes through `add_model` instead), 409s a
  `sha` that moved (the card checks the repo again and keeps the reason on screen) and
  a case-variant id, writes through `models_update` (re-import
  updates the row in place) and records `{sha, download_gb, …}` in
  `~/.hermes/dashboard/hf-imports.json` (0600) — `_catalog_dl_gb` reads it by name
  (`_hfx_import_size_gb`) so the menu quotes the size and the disk gate judges it. An
  imported uncensored row is behind the switch acknowledgement like a seed. UI: the card
  (`#mind-extra-hfhub`, "Search Hugging Face") is part of "Find another model" in
  Settings › Models (Model advisor bullet): hidden while that fold is closed, joined under
  the table's card while it is open (`hermesAdvisor.sync()`), and an add or a download
  that failed is also handed to `hermesAdvisor.failed("hf:"+id, text)`, so the closed fold
  says it. `hermesHF.open()` (the model menu's "Browse Hugging Face…" row) goes
  there with `settingsShow("models", "mind-extra-hfhub")`, which opens the fold and holds
  the place while the cards above are still being drawn (never a `scrollIntoView` of its
  own), and focuses the search box again after a delay, because
  the closing menu hands the focus back to the model row. Nothing
  is fetched until the owner types, presses "Most downloaded" or pastes a link; a repo id
  typed by hand is checked once, after the typing pause, and a paste, a drop or Enter
  checks at once. A repo
  whose `model.safetensors.index.json` names shards it does not have (an index left over
  from the source model — mlx-community's gemma-3-27b-it-qat-4bit, lmstudio's
  Mistral-Small-3.2 and gemma-3n builds) is REFUSED: mlx_vlm copes, but server.py
  `_weights_complete` and the launcher's `_weights_ready` (mirrors) read the index, so
  it could never count as downloaded — fixing that means changing both. A template in
  `chat_template.json` (Gemma) is read; a config file over 8 MB is skipped, not fatal.
  Tests: `t_hfhub.py`, `t_hfhub_ui.js`, `t_settings_models.js`.
- **Claude auto-route (`aux_autoroute.py`, 2026-08-18)** — the local model almost
  never used the think-with-claude skill by itself, so routing is
  now decided in code per chat turn: `ar_score()` over the USER message (+3 explicit
  "think hard/ask claude", +1 per judgment cue, +1 long, +0.5 "?", −1 per mechanical
  cue, −2 very short, −3 command-like); ≥ `min_score` (2.5) → Claude runs IN PARALLEL
  with the local turn (`quick`=Sonnet, `deep`=Opus only on an explicit "think hard"/
  "deep dive"/"go deep"); a `no_escalate` job and text inside a third-party data
  fence are never scored or sent (C37);
  the answer is persisted as a bot message with `deep:{model,ms,reason,…}` and shown
  as the deep-card. Wraps `_chat_worker` only (aux_metrics redefines `_new_job` —
  don't rely on job subclassing); `/api/chat/poll` carries `deep`, UI polls
  `/api/claude/autoroute/job?job=` after done while state=thinking. Modes
  `auto|suggest|off` in settings.json `auto_route` (`GET/POST /api/claude/autoroute`,
  `POST /api/claude/autoroute/score {q}` dry-run). Verified live: hard question →
  local + Sonnet (21s, parallel) persisted in order; routine → local only.
- **Claude escalation master switch (2026-09-03; default OFF and fail-closed
  since 2026-09-10, audit A02)** — `auto_route.mode` only ever gated the
  auto-router, so one global switch: settings.json `claude_escalation:
  {enabled}`, default **false**, ON only for an explicit boolean `true` (missing
  key, non-boolean, unparsable settings.json → OFF); `claude_escalation_enabled()`
  + `GET/POST /api/claude/escalate {enabled}` in `aux_claudebridge.py`. Enforced
  at the CHOKE POINT — the top of `claude_think()`, before `_cb_gate`, the only
  function that shells out to `claude -p` — so it covers the router, the button,
  For-You and anything added later. Refusal = the module's existing shape
  (`{ok:False, refused:True, reason:"escalation_off", text}`), NOT logged to
  claude-bridge-log.jsonl (that log measures USAGE), one stderr line per
  process. `_ar_before` short-circuits on it without mutating the stored mode;
  `AR_DEFAULT_MODE` is `"off"`, `_ar_escalation_on()` and `_onb_prefs()` fail
  CLOSED, the first-run JS treats only `=== true` as on. What the Settings › Claude
  Bridge row says while the switch is on follows `auto_route`'s mode, read from GET
  `/api/claude/autoroute` when that panel is shown (no polling); a mode that could
  not be read promises no routing. Settings read fresh per
  call. An unparsable settings.json is surfaced as `config_error` on `GET
  /api/claude/bridge` (`_cb_settings_dict()` reads the file itself) — until the
  next settings write moves it aside (C27); then the key is simply missing (OFF).
  **For-You has its own switch on top (C35, 2026-10-21):** its unattended
  ~hourly pass sent the You-Model profile + headlines, so it also needs
  `foryou_claude: {enabled}` (same rules; `GET/POST /api/claude/foryou`); aux_foryou
  checks both before building profile text and `claude_think(caller="foryou")`
  re-checks; the log records `caller`; entries `_ml_looks_secret` flags are
  withheld (C44). Both POSTs accept only a JSON boolean (`_cb_bool_body`; C59 —
  `bool("false")` used to turn escalation ON). The watchtower ops (`set_master`
  via `_wt_bool_args`) and `POST /api/memory/layer` (E121, the last C59 case)
  now refuse a non-boolean too. **`claude_think()` also refuses a credential
  (2026-11-09 audit E80):** after the escalation check it runs
  `_ml_looks_secret` (resolved by name) over the task AND the context; a hit
  is `reason: "secret_in_prompt"`, and a missing or raising check is
  `secret_check_unavailable` — fail closed, nothing sent; the usage log keeps
  only a redacted summary. For-You drops just the headline that trips the
  intent filter instead of refusing the whole Claude pass (E86).
- **Bridge gate rewrite (`_cb_gate`, 2026-08-18)** — the old keyword regexes refused
  5/18 realistic escalations ("memory leak", "password field", ".env approach", "wipe
  the cache", "should I create a component"). Now INTENT-based: secrets = action verb
  within ~50 chars of a secret noun (or noun … "to send/upload"); destructive =
  imperative rm -rf/wipe/format/delete-everything (question sentences exempt);
  approval-bypass always; codegen = imperative produce-verb + code artefact in a
  NON-question sentence, or filename + write/implement/refactor. Test set:
  25/25 benign allowed, 12/12 harmful + 10/10 codegen refused, injected-context
  caught. The tool-lockout remains the real control.
  **The child is allow-listed (B25):** `_cb_argv()` adds `CB_HARDEN` (`--tools
  ""`, `--strict-mcp-config` + an empty `--mcp-config`, `--setting-sources ""`,
  `--permission-mode dontAsk`, `--disable-slash-commands`,
  `--no-session-persistence`; none changes auth); a CLI that rejects a flag
  fails the call (`_cb_flag_error`), never runs unhardened.
- **Notification master toggles (2026-09-01)** — watchtower.json `master:
  {briefings, news}` (normalized in `_wt_load`, flipped via `/api/watchtower`
  op `set_master`): `briefings` gates the morning/midday/evening ticks, `news`
  gates `_breaking_pass`, EVERY watch rule (C54) and the watchtower's own feed
  egress (`_wt_news_on`, C48; hub widgets still fetch); each push re-reads the
  config at send time (`_wt_push_allowed`, C09); manual "send now" is ungated.
  New op `set_evening` (+`evening` and `master` now in the GET payload — evening previously had NO toggle
  anywhere). UI: two accent master switches + Evening wrap + breaking
  "can override quiet hours" controls in the Mind-view Watchtower card. GET
  `/api/watchtower` also carries `evening_warning` ("" or the sentence that the
  wrap falls in quiet hours and is never sent); the Evening wrap row is the one
  place it is shown.
  Also: brief/midday/evening ticks now hold during quiet hours, and a wake
  after 6 PM marks the morning brief done WITHOUT sending (the widget still
  refreshes via briefing_loop; the evening wrap covers the day). Every dashboard
  push goes through `_wt_send_telegram`, so both masters off = no background
  push from the dashboard — **except GitHub's security notices**: the drift
  notice and the per-push notice go out whatever the masters say and in quiet
  hours (`GH_SECURITY_NOTICES_IGNORE_MASTERS = True` in aux_github.py, owner
  decision D8; 2026-11-09 audit E77; the NETWORK_FACTS GitHub rows say so).
  Hermes' own cron jobs and gateway replies are OUTSIDE these gates. The
  watchtower ops take only JSON booleans (`_wt_bool_args`, E146), and a held
  Space/Enter on a master or the escalation switch flips it once (ignores
  `KeyboardEvent.repeat`, no second flip while one is in flight; E28).
  **watchtower.json fails closed (C20):** corrupt/unreadable (not absent) keeps
  the last good config with both masters forced OFF + `config_error`; a save
  copies a corrupt file aside, never writes an unreadable one. **Agent web
  research is opt-in (C50):** `web_research.enabled` (explicit `true`, default
  off), run with `toolsets=["search"]` only. Feeds are https-only (C47); brief
  strings are `untrusted.line()`s and a rewrite that adds a URL falls back to
  the deterministic brief (B19/C01).
- **Watchtower/idle bug fixes (2026-09-01, second pass)** — (1)
  `_wt_send_telegram` calls `hermes send --json` (NOT `--quiet`, which prints
  nothing on failure), parses `{error|skipped|success}`, `SEND_TIMEOUT=60` (20s
  lost briefs under load). (2) `_intel_agent_pass` skips (one log line/hour)
  unless a lane is genuinely up — `bg_lane()` silently falls back to the PRIMARY
  when :8081 is down; background work never wakes the model. (3)
  `_slept_through(cur, sched, cutoff)` measures the "mark done without sending"
  cutoff from the SCHEDULED slot (+120 min grace), so late schedules still send.
  (4) `_chat_worker` wakes a model that is down WITHOUT the asleep marker;
  `idle_suspend_loop` self-heals the marker only after ≥60s down across ticks
  with no server process (`_mlx_proc_alive()`), no fresh start token and no job
  in flight (the ~4s bootout→start gap must never mark a loading model). (5)
  Schedule inputs write back the clamped value (`timeSaved()`): the ops clamp
  hours yet answer ok:true.
- **Live System widget** — `/api/sys` (2s cache) + a 5s client updater (`liveSystem`, Hub shown + window visible only, C90) patches the meters in place without a full hub re-render; shows a pulsing "live" dot. Background timers skip while `document.hidden` (C88), and `hub_prewarm_loop` runs only within 180 s of a `/api/hub` client (C53).
- **Markets widget** — Yahoo chart; sparkline is anchored at the previous close so its shape matches the daily %; meta shows "at close · <date>" / "live" from `marketState`+`regularMarketTime` (don't present holiday/last-session data as live).
- **Modular widget hub** — the Hub view is a widget registry, not fixed HTML.
  Backend: `WIDGETS` catalog in server.py (20 in its base dict; aux modules add five more — foryou, needsyou, claude_usage, framing, trends — so 25 at runtime; E149), each with a provider;
  `/api/hub` returns the enabled layout + fetched data (each provider `safe()`-
  wrapped + cached), `/api/catalog` lists all, `/api/layout` POST does
  add/remove/move/set, layout persists in `layout.json`. Frontend: `renderHub()`
  builds widget shells + a per-id `RENDER{}` map; "Widget Center" modal adds
  widgets; Customize toggles edit mode (reorder/remove). Widget types are told apart by
  their glyph and body layout; the per-category `--wac` colours are gone since
  the 2026-12-17 rework (`data-cat` stays on the card as data only). New widgets: markets (Yahoo chart, sparklines), crypto (CoinGecko),
  hackernews (HN API), rss, github trending, messages (local iMessage chat.db,
  needs Full Disk Access), agent_pulse (state.db recent sessions), worldclock,
  reminders (osascript), notes, quicklinks. Network providers use `_ssl_context`
  (certifi) + `_cached`. Widget config (tickers/coins/rss_feeds/quicklinks/
  timezones) rides in settings.json via `/api/settings`. **`_cached()` never
  lets a FAILED fetch (an `{"error"}` dict, all-error rows, or fn raising)
  replace the last good payload (C12)** — that is served for ≤3× ttl while
  retries back off (60 s, doubling per failure up to the ttl); a fetch that
  RAISED with nothing good to fall back on is backed off the same way and the
  stored exception is re-raised until the next retry (E96), so an outage does
  not hit the network on every hub poll; a provider must say `error` to be treated as failed, and
  `_widget_cache` pop/del/clear also drop the last-good copy. **layout.json is
  `{order, seen}` (B07):** `get_layout()` is a catalog-filtered VIEW, so never
  save it back at module load; `/api/layout` ops go through the locked
  `layout_update()`. **Links open only over http(s) (B18):** `wireLinks()` →
  `httpUrl()`; server `_http_url()` blanks/drops other schemes; Recent Activity
  rows reveal (`/api/files/reveal`), never open. The Swift half is `enum Shell` (App bullet).
- **Three views beside Agent** (`setView()`): **Hub** (widgets), **Settings**
  (`tab-mind`/`view-mind`: skills/memory/insights and the settings shell) and
  **Console** (no visible tab: `setView('console')` opens Agent with the activity
  panel on Record, `'desktop'` on Screen). A stored view name the app does not know falls
  back to the Hub (E91). Customize and Add widget live in the Hub's own first
  row (`#hubctl`, the first child of `#view-hub`), not in the sidebar. The model
  row (`#model-pill`) doubles as a live agent-state
  indicator (thinking/writing/running-tool) driven by `setAgentState()` from the
  chat stream. The app's chrome has no greeting (removed 2026-10-28, owner
  request) and no date (went with the header, 2026-12-21). The Swift `NSWindowDelegate`
  still sets `:root[data-fullscreen]`; the place of the sidebar's button follows it.
- **Agent Console** — GET `/api/console` (`console_activity()`): reads state.db
  `messages.tool_calls`/`tool_name` JOIN `sessions.source` → a live timeline of
  every tool the agent runs across ALL surfaces (dashboard/Telegram/CLI), polled
  every 3s. This is the research-validated "watch it work" edge.
- **MLX memory ceiling (stability)** — the KV/prompt cache can balloon under
  concurrent load and take the Mac down. Two layers in server.py: `mlx_admission()`
  (15s-cached footprint) makes /api/chat + _generate_briefing REFUSE new model work
  at/above `MLX_SOFT_GB` (50 here) — and briefing_loop gates itself via
  `_briefing_skip_reason()` (aux_watchtower rebinds `_generate_briefing`): widget
  shown, nothing generating, no chat job, 5 min since the last user turn,
  admitted, model already up (C67); `memory_guard_loop` polls every 30s and above
  `MLX_HARD_GB` (56 here) does a `_mlx_restart()` (bootout→bootstrap — NOT kickstart -k)
  to free the balloon. User override: `/api/model/mem_override {allow}` touches
  `~/.hermes/dashboard/mem-override`; `/api/model/mem_free` = manual cache-clear
  restart (since 1.0.1 it returns `{started}` and `GET /api/model/mem_free/status`
  carries the real `_mlx_restart()` outcome — the menu polls that instead of a blind
  4 s timer; `set_model_thinking()` likewise reports `ok:false` when the restart failed). Surfaced in models_payload().mem + the model-menu memory row. When
  running many model-drilling agents concurrently, expect the ceiling to engage —
  that's it working, not a bug.
  **RAM-AWARE DEFAULTS (1.0.3)** — both numbers used to be hardcoded for this 64GB
  Mac, which on a 16GB Air means a soft ceiling of 50 that never engages while the
  machine swaps to death. `_machine_ram_gb()` reads `hw.memsize` once (GiB, i.e. the
  capacity Apple prints on the box; falls back to 64 if sysctl fails) and the PURE,
  unit-tested (`t_c78_memory_ceilings.py`) `_mem_ceilings(ram_gb, env)` derives the pair:
  **RAM ≥ 64 GB → (50, 56)** — byte-identical to the old constants, and FLAT rather
  than a percentage because the ceiling bounds the KV-cache balloon, whose useful
  size is set by the workload (~2GB per ~20k-token sequence), not by installed RAM;
  **below 64 GB → soft = round(0.72 × RAM), hard = round(0.82 × RAM)**, with
  **hard ≥ soft + 2** and a floor of **(min(8, RAM−2), min(10, RAM))** (round 3,
  advisor D9: below 10 GB the old flat (8, 10) floor put soft at or above ALL of RAM,
  so admission control could never engage on the Mac that needs it most; from 10 GB
  up it is unchanged). So 8→(6,8), 16→(12,14), 24→(17,20),
  32→(23,26), 36→(26,30), 48→(35,39). `MLX_SOFT_GB`/`MLX_HARD_GB` still win and are
  taken verbatim (a soft-only override drags hard to soft+2; unparseable values are
  ignored rather than raising at import). Same idea in the shell: `mlx-server.sh`
  and `mlx-server-bg.sh` read `hw.memsize` and tier `APC_EXACT_CACHE_ENTRIES` +
  `--prompt-cache-size/-bytes` (primary 6/8GB ≥64, 4/5GB ≥48, 3/3.5GB ≥36, else
  2/2GB; the bg lane has its own lower table anchored on today's 4/3GB because it
  shares the Mac with the ~19GB primary). `models_payload().mem.machine_gb` carries
  the number to the UI, and each roster row gains `fit: "ok"|"tight"|"no"`
  (`_model_fit`: no if `ram` > 0.85 × machine, tight if > 0.60 ×) which the model
  menu renders as "needs ~19 GB · this Mac has 64 GB" — muted, `--warn` when tight,
  `--bad` plus an inert row (`onModelClick` refuses it, not just CSS) when it cannot
  fit, so a user never starts a 17GB download for a model their Mac cannot load.
- **Message Center (P2.4)** — the APP (holds FDA; launchd python cannot) reads
  ~/Library/Messages/chat.db via MessagesSync in main.swift: the LIVE file, read-only
  (E26: no copy, no temp file; `temp_store=MEMORY`), 60s timer, POSTs token-guarded /api/messages/ingest
  (token ~/.hermes/dashboard/messages-token 0600). aux_messages.py rebinds
  WIDGETS["messages"] provider + EXPANDERS["messages"].
  * Apple epoch: message.date = NANOSECONDS since 2001-01-01 on modern macOS
    (seconds pre-High-Sierra): unix = 978307200 + (d/1e9 if d > 1e11 else d).
  * attributedBody: modern rows leave text NULL; body is an NSKeyedArchiver blob —
    byte-scan: find b"NSString", skip to next '+', length prefix 0x81→u16LE /
    0x82→u32LE / else 1 byte, slice UTF-8. Same logic in expand_messages (py) and
    MessagesSync.decodeBody (Swift) — CHANGE BOTH OR NEITHER.
  * FDA probe = open(2) on chat.db returns EPERM when denied.
  * The chats statement stays open while the per-chat ones run, so all of them see one
    moment of a WAL database and Messages never waits. Without a `-wal` the file is opened
    `immutable=1` (a plain read-only connection fails there; this one also makes nothing in
    the Messages folder) and dropped if its date changed meanwhile. A read cut short (busy,
    damaged, a `-wal` whose `-shm` cannot be made) posts NOTHING, so the last list
    stands; only a missing column still reads as empty. Suite `t_messages_live_read.py`,
    on databases it makes itself.
  * ⚠ REBUILDING THE APP DROPS THE FDA GRANT (ad-hoc cdhash changes) — after any
    build-app.sh run, the user must re-add the app in Full Disk Access. main.swift
    is FROZEN after P2.4 for this reason; batch Swift changes.
    **Rebuilt 2026-09-11, owner-approved:** `HermesWebView` drag regions + the two dictation
    usage strings. **Rebuilt 2026-12-23, owner-approved:** the window's buttons are
    centred in the 52px top bar (App bullet), and the window's first colour and the
    splash page use the redesign's greys, plus the batch that was waiting: E26, E108,
    E109, B18's Swift half and the macOS 13 target. After installing, FDA must be re-granted
    before the Message Center works again. The file is FROZEN again from here.
- **AUX MODULE GOTCHA — never `from datetime import datetime` in an aux_*.py.**
  aux modules exec into shared server.py globals; `from datetime import datetime`
  rebinds the global name `datetime` to the CLASS, so any other code that later
  calls `datetime.datetime(...)` / `datetime.timedelta(...)` silently breaks
  (returns None / raises). Import under a private alias instead:
  `import datetime as _mymod_datetime`. (aux_config/aux_recorder currently do the
  bare import — tolerate it, but new modules must alias.)
- **Third-party text enters a prompt only through `dashboard/untrusted.py`
  (B19/C01/C39/C45/C46)** — stdlib: `line()` (one inert line, newlines/controls
  flattened, ChatML tokens and `<<<`/`>>>` defanged), `body()`, `block(label,
  text)` (a labelled `<<<BEGIN …>>>` data fence) and `NOTICE` (above any fence).
  `neutralise()` splits EVERY run of 3+ `<` or `>` into pairs ("<<<<<" → "<< <<
  <"), last, so no `<<<`/`>>>` survives any input (2026-11-09 audit E75); a
  module's own fallback copy must do the same. Clipboard transforms put the
  clipboard inside the fence too, with the NOTICE in the system prompt
  (aux_clip.py builds its fence from `block()`'s own lines + `neutralise()` so
  indentation survives — E120): text carrying `<<<`, `>>>` or `<|…|>` reaches
  the model with spaces inserted. aux modules reach it by name with a fallback.
  Defence in depth; the approval gate and reduced toolsets are the controls.
- **NEVER write `settings.json` or a `chats/*.json` directly (2026-09-10, audit
  A01/A03).** Both files have many writers, and the old habit — read the whole
  object, do some work, write the whole object back with only the final
  `write_json` under `_state_lock` — is a lost update, not a transaction.
  `write_json`'s tmp+`os.replace` is atomic and that is NOT the same thing.
  * settings.json: `settings_update(mutate_fn)` (read + mutate + write under
    `_state_lock`; `mutate_fn` mutates in place or returns a replacement) or
    `settings_set(**fields)` for a flat merge. Touch only the keys you own, and
    do NOTHING slow inside — no network, no subprocess, no model call; every
    other settings reader/writer in the process is waiting on that lock. Do the
    slow part first and pass in the result (`weather()` geocodes, THEN calls
    `settings_set` with its three keys — it used to write a pre-network
    snapshot back and that is how a background widget refresh could turn the
    Claude bridge back on after an explicit opt-out).
  * conversations: `save_chat_update(session, mutate_fn)` for any
    read-modify-write; append inside the mutate fn
    (`chat["messages"].append(...)`), never assign a list built outside it.
    Every conversation carries a `rev` that each locked save bumps, and the raw
    `save_chat()` now raises if your snapshot's rev is BEHIND the file on disk
    (the append-only length guard cannot see that case — two workers each
    appending one reply to the same N-message copy both save N+1). Messages get
    a stable `id` on save; `truncate=True` still skips both guards and nothing
    passes it. `aux_index.py` wraps BOTH `save_chat` and `save_chat_update` for
    `index_touch`, so a new writer keeps search fresh for free.
  * a chat job's `done` is set ONLY by `_finish_chat_job`, and only AFTER the
    reply is persisted; `persisted: true/false` rides with it and the chat view
    toasts on false. `hermes_rpc.run_turn` sets `state="done"`/`reply`/`ok` and
    must not set `done` itself.
  * `hermes_rpc.run_turn` also stamps `submit_sent`/`submitted`/`tool_events` on
    the job. There is NO one-shot fallback (C36/C118): before submission the job
    ends "nothing was run"; after it, never re-run — finish with the "check the
    conversation before repeating an action" reply.
  * **Corrupt stores are quarantined, never overwritten (C27):**
    `settings_update()` reads via `read_json_for_update()` — an unparsable or
    wrong-typed file is moved aside as `<file>.corrupt-<ts>` and the write
    starts from the default; an unreadable one raises and nothing is written.
    Use it for any new read-modify-write. `write_json()` also moves an
    unparsable target aside, fsyncs before the rename (C107) and never leaves a
    file wider than 0600 (C110).
- **Config-as-Code export/import (`dashboard/aux_config.py`) validates
  `timezones` as `[label, tz]` PAIRS (2026-09-10, audit A10)** —
  `_cfg_clean_settings()` used to accept only bare strings in `timezones`, but
  the world-clock widgets (`expand_worldclock`/`w_worldclock` in server.py)
  have always stored `["label", "Area/City"]` pairs, so a real configuration
  like `[["Paris", "Europe/Paris"]]` silently became `[]` on export and an
  import then restored the default clocks over the owner's chosen ones.
  `_cfg_valid_tz()` now validates the zone against `zoneinfo.available_
  timezones()` (cached; this repo requires Python 3.12+) and falls back to a
  loose Area/City shape only if zoneinfo is ever unavailable; a bare string is
  still accepted for backward compatibility. Invalid pairs (bad zone, empty
  label, wrong shape) are dropped, never rewritten. **The export lives at
  `~/.hermes/dashboard/state-snapshot.json` (C64)**, never in the checkout (the
  old `docs/state-snapshot.json` is only read while no new export exists). The
  models section carries the full roster schema (never `trust_remote_code`) and
  import MERGES into models.json (B27).
- **Store contracts (2026-10-21)** — Scratchpad: notes.json `{text, rev}`;
  `notes_post()` gives 400 non-string text, 413 above `NOTES_MAX_CHARS` (never
  truncates), 409 `{conflict,text,rev}` on a stale `base_rev`; hub-card editor
  state lives in `window.__notesEd` (C19/B05). Recorder: undos serialise on
  `_rec_undo_lock`, `_rec_lock` never spans a `_ckpt()` subprocess (C08).
  **Undo removes a file only when the agent PROVABLY created it (2026-11-09
  audit E01)** — the checkpoint store never snapshots `.env*`, `*.log`,
  `build/`/`dist/`/`venv/`, anything gitignored or files over 10 MB, and
  git's "pathspec did not match" used to send the owner's `.env` to the undo
  trash. `_rec_created_proof()` (PURE) demands ALL of: a `write_file` (a patch
  edits an existing file), a non-gateway source (`_REC_GATEWAY_SOURCES`:
  Telegram & co. are never snapshotted), a regular file left and present, the
  driver's `probe` op on the store answering "not in the snapshot", no case /
  Unicode-form twin there, git saying the store would NOT have skipped it,
  unchanged .gitignore files, under the size cap (`_ckpt_size_cap()`, never
  trusted upward), mode exactly `_REC_NEW_FILE_MODE` 0600 (Hermes' write_file
  creates 0600 and keeps an existing file's mode) and no recorded touch before
  the write. Anything else is refused with `undo_why` (the row says why before
  the click; an undoable one carries `undo_effect` trash|restore), and the
  file is left where it is. Undo of a created-file undo restores from the
  trash and never overwrites (`undo_by` + the trash path in `after_state`,
  trusted only on `origin = 'dashboard'` rows); restores use literal pathspecs
  (`GIT_LITERAL_PATHSPECS=1`), so a file named `*.txt` restores only itself.
  It depends on upstream `_git_env`, `_store_path`, `_normalize_path`,
  `CHECKPOINT_BASE` and the 0600 creation mode — **re-verify on every Hermes
  upgrade** (missing → Undo refuses; a changed mode → every created file
  refuses, failing safe). The one gap left: a file that was itself 0600,
  absent from the matched snapshot (over 10 MB before, or a stale snapshot)
  and never touched by the agent before can still be classed created (closing
  it needs a Hermes write-time hook). The detail pane survives the 3 s poll
  and its diff is cached (`_REC_DIFF_CACHE`, ≤ 32, 120 s, keyed on the file's
  size+mtime, single-file rows only — E33); filter chips are buttons (E93).
  The memory index (memory-meta.json) and config exports/pre-restore backups
  follow the C27/C110 rules too (read_json_for_update; created 0600, backups
  folder 0700 — E114, E116). USER.md and MEMORY.md are created and saved with
  `entries`, never `content` (400 `bad_entries`). Once a memory file is on disk
  a failing index is only logged (`_mem_meta_note`): save and create answer ok,
  because the text IS stored; delete and restore still fail on it.
  memlayer `facts.archived` 1 = owner, 2 = stale — test `= 0`/`!= 0` (C105). Any
  Trust-panel save over an UNTRUSTED policy shows the re-trust review first
  (every save re-signs the file, C126).
- **Adding a hub widget from an aux module**: mutate `WIDGETS[id]={title,icon,
  size,cat,provider}` + `EXPANDERS[id]=fn` at module load, call
  `layout_inject(id, front=False)` (adds the id only if layout.json's `seen` has
  never held it, so a Remove sticks across restarts), and in aux JS set
  `RENDER[id]` (body), `EXPAND_RENDER[id]` (pop-out), and `WICONS[id]` (icon). See aux_claude_usage.py/.js.
- **WKWebView JS dialogs** — the app implements `runJavaScriptAlert/Confirm/
  TextInputPanel` (NSAlert sheets). WITHOUT them WKWebView silently returns
  false/nil for `confirm()`/`alert()`/`prompt()` — which is why the model
  switch/pause buttons (gated on `confirm()`) "didn't work". Any new `confirm`
  in the web UI now works in the app.
- **Pop-outs open instantly + abortable** — `openPop` no longer awaits
  `/api/hub` (uses `window.lastHub` cached meta), shows a loader shell, fetches
  only `/api/expand` via an AbortController; `closePop` aborts it (bumps
  `popToken`) so slow feeds don't queue a backlog. Clicking outside cancels.
- **Custom widget icons** — `widgetIcon(id)` / `WICONS` map: bespoke SVG per
  widget, used in widget shells, pop-out headers, and the Widget Center. They
  are `--muted` line glyphs with no tinted badge behind them (stroke 1.5, no
  faint fill). Add a `WICONS[id]` when adding a widget.
- **exec-include ORDER RULE** — `expanders_extra.py` is exec'd **just before
  `class Handler`** (after every inline def). It MUST stay there: functions it
  redefines (console_activity, expand_markets, expand_rss, expand_weather,
  expand_system…) only win because they run last. Its header imports
  collections/concurrent.futures/datetime/sqlite3 — exec'd code can't rely on
  server.py's function-local imports. New wave-2 routes: `/api/markets/search`,
  `/api/mind_extra`; `system_sampler_loop` thread starts in `main()`.
- **Chat lives only on the Agent tab (2026-11-12, owner decision)** — the Hub and
  Settings have no chat column, no floating "show chat" button and no
  full-screen chat mode: `setChatMode`, `deck[data-chat]`, `#chat-max`,
  `#chat-hide`, `#chat-restore` and the Settings collapse
  (`hermes_chat_settings`) are gone, and the stored `hermes_chat` /
  `hermes_chat_settings` keys are deleted on load (a saved "full" used to make
  the main window open with the chat covering the widgets — Quick Ask's
  "Continue in main" and the Expand button set it). aux_agent.js still
  re-parents the live `.chatcol` into `#agent-stream` on entering Agent and
  puts it back (hidden) on leaving. **`openChat()`** is the one way anything
  outside the Agent tab reaches the chat: it switches to Agent, and every
  former caller goes through it — `askAbout` (pop-out ask box, selection and
  right-click ask, For-You, clipboard), `hermesOpenConversation` (Needs-you's
  Open, search results), the You-Model interview, the end of first-run setup,
  Quick Ask's "Continue in main" and `openApproval`. **The view is never
  switched on the owner's behalf:** an approval card drawn while they are
  elsewhere raises a toast that takes a click ("An action is waiting for
  your approval. Click to open Agent." — `toastGo`, inert the moment its line
  is replaced or fades, aux_github.js's contract). It stays while the approval
  waits, because a closed sidebar says it only as an amber dot on its button: another toast
  takes its place and `approvalAgain()` puts it back after that one, or when the
  owner leaves Agent without answering; an answer or the end of the turn takes
  it down. The model row still shows
  the turn's state and the Needs-you approval row leads there too.
  `#chat-side` (`renderChatSide()`: conversations, Tools, Local AI) sits in the
  sidebar for good (`#side-slot > #agent-side`, drawn on Agent only); only
  `.chatcol` moves. The app starts with a NEW conversation at every load, also while a
  turn still runs in the last one: that one is opened from the sidebar, and then its
  turn goes on being drawn where it stands.
  `/api/sessions` lists the 30 newest + `total`; `?limit=all` lifts the cap
  (C32). Test: `t_hub_no_chat.js`.
- **The figure and the steps (2026-12-22)** — what a turn is doing, said in the
  conversation it does it in. **Server** (`hermes_rpc._Steps`, contract at its head):
  `job["steps"]`, one small dict per tool call in order of start (`{id, tool, kind,
  label, detail, at, ms, state[, exit][, count][, sources][, unknown][, after]}`), in the poll with
  `coming` (a call still being written), `submitted` (the agent has the message) and
  `elapsed`, and stored with the reply in the write that stores it (`stored_steps()`; ≤60
  steps, 6 sources a step, 40 a turn, ~8 KB). `status` is word for word what it was.
  **Nothing is claimed that was not reported:** `ended` means over, never "it worked"
  (no check mark, no "done"); a step whose end nobody reported is `ended` + `unknown`; a
  command that waits for the owner is `running` too, so say the poll's `approval` first.
  `after` is how many characters of `text` were written when the step began (code points, so
  `Array.from` in JS; absent for none; not stored, the stored reply is another text).
  Every string is one scrubbed line, and without the scrubber there is no detail and no
  source. Search, the index, export, a session's seed and MCP never see steps.
  **Words** (index.html): `STEP_SAY` has one row per tool: `figure|icon|doing it|did it|to
  do it|on what`. `turnSum()` makes the one sentence over a reply ("Searched the web 3
  times, read 2 pages, 1 step failed") from the stored steps, so it is the same after a
  reload; failed, refused and unknown ones are counted, never added to what was read or
  edited. A page is "read" only where the result counted it, else "opened"; what failed or
  was left open is "Tried to ...". **A tool new in `_STEP_TOOLS` needs a row in
  `STEP_SAY`**; without one it is said in the server's words. `TURN_BEFORE` and `TURN_NOTE` know status sentences of
  server.py and hermes_rpc.py by their first words: change both (`t_turn_words.js` fails
  on a sentence it does not know).
  **Drawing:** `turnLive(host)` is one streaming turn. `.turn-now` is the only line that
  lives, always last: the figure, what is being done, on what, for how long. A state
  stands at least `NOW_HOLD` 500 ms, what came of a step `NOW_GOT` 650. Finished steps
  stand above it as plain rows (`TURN_KEEP` 4 in sight, "N earlier steps" opens the rest; a
  row with the focus or a selection in it is not folded away);
  with the reply they become `turnFold()`, one button that opens them again. Tool cards and
  the typing dots are gone. `#turn-live` says each step once. *Several at once* (`side()`):
  each has its row from then on and keeps it, and the line says one sentence for all.
  *Words before a step* stay in their bubble: `streamJob` cuts the text at each `after`
  (`heads`, `live.cut()`), and the steps and words that follow get a list and a bubble of
  their own under it. *While a card waits* the rows are drawn once and then held, so nothing
  moves Approve.
  *A denial* is said as "You denied it" and nothing more: which step it was is known when
  that one comes back `blocked`. A poll without an answer for `POLL_LATE` 5 s is said and
  the seconds stop; it is given up after `POLL_DEAD` 15 s and asked again.
  **How words come in** (`dashboard/aux_flow.js`, `window.hermesFlow`, used by index.html `streamJob` and
  aux_quickask.js): `open(el, o)` lets a reply in word by word at the speed the words come, never more
  than `LATE` (450 ms) behind, whatever it waits for (a word's end, a table cell, what a sign means);
  only the block that grows is laid over the old one, so read text and a selection keep their nodes.
  `glide()` moves the page's end down; ANY move up by the reader lets go, and following resumes only at
  the end. `end()`/`land()`, a hidden page, reduced motion and a box off screen empty the buffer at once,
  and the finished element holds exactly `renderMd(reply)`. aux_md.js `draft()` renders the unfinished
  text: a sign nothing explains yet is drawn as written, never guessed away. An approval card on the page
  stops the glide (`chatStick`: `ap` is looked up at the end of the page too — keep it so).
  Test: `t_text_flow.js`.
  **The figure** (`dashboard/aux_figure.js`, `HermesFigure.create(el, {size, state})` →
  `set/hit/rate/near/tap/still/destroy`): one canvas of a few hundred fine dots, a state for
  each kind of work (`HermesFigure.states`), colours from the page's tokens. It shows the KIND of work, never progress; only `hit(n)`
  (results that came) and `rate(cps)` are facts. **One figure on a page:** `pageFig` in
  index.html, 44px in the turn, 152px and at `home` in an empty conversation; whoever draws
  one calls `figGone()` first. Up to 60 pictures a second. No frame while still, hidden, off
  screen or under Reduce Motion (there each state is its own still picture), nor once it is
  at rest: `waiting` breathes for 20 seconds and then stands, `home` rests 40 seconds after
  the last hand.
  **On a Hermes upgrade** re-read the tool names, `_TOOL_VERBS` and the result shapes
  `_step_outcome()` knows. Tests: `t_turn_steps.py`, `t_turn_words.js`, `t_live_turn.js`,
  `t_figure.js`; whole turns `browser/t_live_turn_real.js`, `browser/t_agent_live_real.js`.
- **UI council rules (2026-11-12, three rounds of blind judging; notes at the end of
  `docs/audits/2026-11-12-visual-audit.md`)** — shared type rules every surface now
  follows: read text is 12px or larger, in `var(--muted)` or `var(--ink)`;
  `var(--faint)` for meta text, captions, decoration and
  disabled controls; text a person reads reaches 4.5:1 in both themes; one sans. Two of
  that round's rules were replaced by the 2026-12-17 rework (see "Design
  system"): labels are sentence case at 12px/500, never tracked upper case, and
  figures are in the UI sans with tabular digits, the mono only for code, paths
  and commands. (The Settings chat collapse this round added was superseded the same
  day: the chat column is gone from Hub and Settings, see "Chat lives only on
  the Agent tab".)
  **Model menu rows** are one title line (name, at most one verification state,
  one right-aligned action pill or quiet state chip), an optional badge line
  (Uncensored badge + state together), a spec line that wraps only between facts,
  and the warnings that must stay visible; the Drill button, drill record and
  licence live in the Details sibling (`aux_promotion.js` appends them there);
  `aria-current` is the row that looks selected and takes focus when the menu
  opens from the keyboard (`t_climb_model_menu_rows.js`). **Trust tiers** are a
  `role=radiogroup` per rule with one tab stop; arrows/Home/End move focus only
  (every pick saves, one save per rule at a time), skip an `aria-disabled` locked
  Auto, and Space/Enter pick through the click path, ignoring `repeat`
  (`t_climb_trust_keyboard.js`).
  **Settings › Overview "At a glance"** is built in aux_settings_shell.js from
  GETs that never run anything (`/api/models`, `/api/needsyou?mark=0`,
  `/api/messages`, `/api/google/status`, `/api/github/status?scan=0`,
  `/api/version`) plus the doctor result the page already holds — `/api/doctor`
  is never called by it — once per showing, no timer; a failed read drops only
  its row (`t_climb_settings_glance.js`). A row opens what it warns about:
  Connections opens the Messages pop-out for a Messages warning, the Google or
  GitHub card for theirs, and a card that is only "not connected" when nothing
  is amber. **Needs-you** folds off or unconnected
  sources behind an "N sources off" toggle (blind sources stay in plain sight)
  and hides "Never 0" and the unmeasured trust line while empty. **Agent state
  words** are Awake/"Watching", "Asleep" (idle-suspended) and "Paused" on every
  surface, from state the page already holds. Small Hub tiles carry a foot line
  of data they already have; quick-action chips stand only in an empty conversation, in one
  row at any width: `fitActionChips()` hides what has no room, and the composer's + has all.
- **Design system (2026-12-17 rework, branch `feat/ui-revamp`)** — every surface
  was the same loud glass card with boxes inside boxes; the whole front end now
  follows one set of rules. **Tokens** live in index.html's four palette blocks
  (base `:root`, the dark media query, `[data-theme=light]`, `[data-theme=dark]`
  — each still re-declares the full palette) and are COPIED into
  aux_quickask.js (`_LIGHT`/`_DARK`/`_RADII`) and aux_clip.js: change all three or none. New tokens: `--raised` and `--float-shadow` (floating layers),
  `--radius` 12 / `--radius-sm` 8 / `--radius-xs` 6 (floating sheets 16), `--scrim`, `--sans`, `--mono`.
  `--glass` is now an OPAQUE panel fill. **Rules:** (1) a panel is flat — one
  fill, one hairline (`.glass`: `background:var(--glass)`, `border:1px solid
  var(--edge)`, `isolation:isolate`, no blur, no gradient, no shadow; the class
  keeps its name because 28 aux modules and expand.js use it, and `isolation` is the stacking
  context the pointer-light `::after{z-index:-1}` needs now that no
  backdrop-filter makes one); (2) shadow only for what floats — menus, pop-outs,
  sheets, toasts take `--raised` + `--float-shadow`; (3) no bordered box inside
  a panel: group with hairline dividers, spacing or a `--glass-2` tint; real
  inputs keep `--field`/`--field-edge`; (4) one accent, `--iris`, and at most
  one filled `--iris` button per surface; `--ok`/`--warn`/`--bad` only for a
  state that is abnormal or actionable, never as decoration (a status tag is a
  borderless tint, radius 6, sentence case); (5) titles and labels are sentence
  case, never tracked upper case, and nothing a person reads is under 12px (the
  type scale and weights are in the "Unslop pass" bullet below); (6) figures are in the UI sans with
  `tabular-nums`; `--mono` only for code, paths and commands; (7) no hover lift
  — hover is a `--chip` fill or a stronger hairline; a hovered `.w` keeps the
  `18px 40px` shadow `t_c02_press_origin.js` pins; (8) a segmented control is a
  `--glass-2` track whose selected option is `--chip` + an inset hairline at
  weight 500, like the others (Trust tiers, advisor, evals, traces; the activity
  panel's tabs are the same plate without a track);
  on a Settings line it is `.set-seg`, on a `--field` track, whose options are buttons,
  never radio inputs; (9) the one
  switch is index.html's `.pf-tog`/`.wt-tog` (off = a 20%-ink track with a
  contrasting knob, on = `--iris` with an `--iris-ink` knob); modules that draw
  their own (`.onb-sw-t`, shortcuts, tool budget, Apple apps, GitHub) match its
  38×22 geometry.
  **Sidebar** (2026-12-21, owner-approved; it replaced the header; one state and a fixed
  button since 2026-12-22): ONE left
  column for every page. It is still the `<header>` element (`#side`) because
  aux_window.js, aux_anim.js and the model menu know it by that name, so every
  rule says `body>header` and none may say a bare `header` (`.set-head` is a
  `<div>`: a panel title once inherited the app's chrome and covered it). Top to
  bottom: `.side-top` (the window buttons' row; `#side-toggle` stands over it); `.seg`, a
  vertical tablist (`#tab-hub`, `#tab-agent`, which aux_agent.js inserts, and
  `#tab-mind`, labelled Settings); `#side-slot`, the page's own list
  (`#agent-side` on Agent, `#set-rail` in Settings, nothing on the Hub);
  `.side-foot`, the model row and its menu. Nothing else goes in it: a view's own
  controls sit in that view's `.pstrip`.
  *There or gone, one choice for the whole app.* `window.hermesSide` is defined by the
  first script in `<head>`, so `:root[data-side]` and `:root[data-page=hub|agent|mind]`
  are set before the first paint. `open` = beside the page; `closed` = gone, all but
  `#side-toggle` (`--side-w` is then 0 and it is hidden and `inert`); `over` = over the
  page with `#side-scrim` between them (the page is `inert`), which is what the button
  does in a window under 1000px, where there is no room for both; a focus that would be lost
  there goes to the button (`sideFocus()`). Default: open from
  1100px, live. `toggle()` is the owner's act and the ONLY thing stored (localStorage
  `hermes_side`, `{open}`; the choice per page of an earlier build reads as the default),
  and only in a window with room for both: `over` is never stored, and a pick in it
  (`picked()`), Esc or a press outside (`away()`) takes it away. `page(v)` follows the
  shown view (`setView()`, aux_agent.js and aux_desktop.js call it) and leaves a docked
  sidebar as it is; `show()`, `open()`, `focus(el)` (focus without the ring WebKit would
  draw after a mouse press) and `cue(kind, text)` (what waits behind a closed one: a dot on
  the button, and words in its label) are for the rest of the page.
  Every change fires `hermes:side` on window (`detail {open, over, page}`); `toggle()`
  fires `hermes:side-will` first, while the old layout is still up. Control-Command-S is
  the shortcut (exact modifiers, a held key counts once); it and Settings' "/" do nothing
  behind a modal sheet (`covered()`: an `[aria-modal="true"]` on screen).
  **Its button** is `position:fixed` outside the sidebar. In the app's window it stands right of
  the window's own buttons and never moves (`--side-btn` 80px). In full screen and in a browser
  (`:root[data-browser]`: no `hermesWindow` bridge) those are gone: closed it is at x 10, its
  icon on the page's edge, and over an open sidebar a `translate` of 12px puts the icon on the
  sidebar's own line, x=36.
  *The slide:* the page is laid out once, for the width it ends with, then the sidebar,
  every part of the strip and each `[data-slide]` column travel there by `transform`
  alone (240 ms, CSS; nothing under Reduce Motion or in a hidden window). `slide(change)`
  gives a page's own column (the activity panel) the same way in and out. Never animate
  a width.
  It is always 240px wide. Icons centre on x=36, words start at x=52, a list's own labels
  at x=28, rows are 32px and 2px apart. The Settings list tightens with the
  window's height so that all fourteen rows show from 738px up: closer groups at ≤1008px,
  30px rows at ≤928px, no group labels (an 8px gap instead) at ≤896px, a 4px gap, nothing
  between rows and none over Pause at ≤776px. One more section needs these measured again.
  In Agent's list a section with less than 64px to show (`SIDE_MIN`, `fitSide()` in
  aux_agent.js) folds behind its heading until there is room, unstored; the one the
  owner opened by hand is always shown whole, and then the column scrolls. `z-index:30`: the model menu
  opens over the page and over the Agent page's panel (20), and every sheet
  (50 and up) covers the sidebar.
  *`.pstrip`* is the first row of every page, `--strip-h` (52px): `#hubctl`,
  `#agent-bar`, each Settings panel's `.set-head` (a one-line `.set-sub`, `.set-hact` at
  the right). It begins with the page's name, 14px/500; the Hub's is for screen readers only
  (owner, 2026-12-23). It is sticky, on `--glass` with a hairline under it, always, from the
  sidebar to the window's right edge: beside the page's column `main::before` draws the bar
  (the page's scroller would cut it there), over the docked activity panel the panel's own
  background does. It is the window's drag handle together with `.side-top` (App bullet).
  **One line for the whole top row:** what it holds is 28px tall with its middle on
  `--strip-mid` (y 26). The window's own buttons are at x 9-69 with their middle on that line
  (App bullet; y 9-23 in an app built before this): put nothing to press or read there. While the sidebar is not beside the page the strip
  keeps `--strip-room` free at its left, for them and `#side-toggle`.
  *Page layouts ask the page, not the window:* a page's breakpoint is
  `:where(.stage[data-room~="760"]) .x{…}` ("760px of page or less"; `:not()` for more),
  never an `@media` width (the sidebar takes 240px of the window, or nothing) **and never
  `@container`**: the app's WebKit lays a size container out once before what was just
  written into it exists, so every repaint pulled a scrolled page back up, and at a page
  zoom it took the wrong width. `window.hermesRoom(box, [widths])` (index.html's first
  script) measures the box's content width and writes the widths it is at or under into
  `data-room`: at once, on `hermes:side` and `resize`, and in a ResizeObserver (a box that
  gets other rules there is observed again only from the next frame, or WebKit reports a
  ResizeObserver loop error). Boxes:
  `.stage`, the Markets card's body, the recorder card and the advisor's `.adv`. **A new
  width must be added to its box's list, or its rule never applies** (`t_app_webkit.js`
  compares them). The Hub's grid is 4 columns, 2 at ≤760px of page.
  A new width wraps every line above the reader anew, so `keepPlace()`
  (index.html, on `#msgs`, `#view-mind` and `#view-hub`; what lies under the strip is not at
  the edge) keeps a chat at its end at its end, a
  waiting approval's buttons in view, and otherwise the words at the top edge (between
  two blocks the nearest edge below; a line the other width does not draw, its nearest
  ancestor that is drawn): it notes the place on scroll and on `hermes:side-will` and
  puts it back in a ResizeObserver, before the paint. Until the reader scrolls it keeps
  the line it first noted, so closing and opening ends where it began. A change INSIDE
  `#msgs` goes between `const keep=chatStick()` and `keep()`: the end is followed from the moment
  it is reached until the reader scrolls away from it, however little (`chatAtEnd()`),
  any other reader stays where they were. The streamed reply is not written again while its
  text is the same, and `keepSel()` carries a selection over one that is rewritten; a list
  marker with no word after it yet is held back (`hermesMd.soFar()`, Quick Ask too).
  **The approval card is the last direct child of `#msgs`** (`order:1`, below the live line
  and Claude's answer) **and has no entrance**: Deny takes a click from the
  first frame, so it is drawn whole in that frame. **Approve takes no press that began in its
  first half second in sight** (a sheet, pop-out or toast over it puts it out of sight),
  nor the rest of a double click begun elsewhere (`hold`, one text in index.html's
  `streamJob` and aux_quickask.js's `approvalBox`: change both or neither,
  `t_approve_hold.py`). Nothing that comes in above moves them:
  where the page is too short to scroll, `chatStick()` puts the room under the card. A
  reply's end gives the message box the keyboard only when nothing else has it, and
  `refreshHub()` skips a card whose field holds typed text, unless the field is marked
  `data-stays` (Tasks, Folder Access): its renderer leaves it standing and draws the rows
  around it. `refreshHub(id)` draws that card whatever has the focus or is open. The toast
  centres on the page (`--side-w` and `--panel-w` taken off) and on Agent stands above the
  composer, or at the top of the chat while an approval
  waits (`toastPlace()`).
  *Gone with the header:* the date, weather and Claude chips, the gear and its
  menu (Theme, Reduce motion and Customize are rows of Settings › Appearance &
  Layout), aux_topbar.js, the sliding tab thumb, `--hdr-h`, the Settings chip row
  and the stacked layout of narrow windows (the page always scrolls inside its
  `.view`). The page does not poll `/api/topbar`, but **keep the route
  (aux_topbar.py): app/main.swift's `fetchMenuInfo()` reads it every 15 s for the
  menu-bar menu**, which is why NETWORK_FACTS' widgets row names the menu-bar menu
  for weather. Tests: `t_side_shell.js`, `t_agent_side.js`, `t_side_window.js`,
  `browser/t_side_real.js`.
  **Model row** (`#model-pill`, 44px): the bead `#p-model`, the name `#p-model-n`
  over the state word `#p-model-t`. Its `title` says
  model, state and Claude escalation. It is the sidebar's ONE
  statement of the model's state: the Pause row and Local AI do not repeat it.
  **Model menu:** it opens UP from that row, 416px wide, never taller than the window
  less 100px (it stops at the top of the Hub row), and scrolls inside. "In use",
  directly under it the agent's own controls (wake / pause, Thinking, memory, the
  Claude escalation row, the background lane), then "On this Mac" (downloaded),
  then "Available to download" (downloading ones included, `mmGroup`) with
  "Browse Hugging Face…" last. While Asleep it offers both Wake and Pause.
  **Hub:** Needs you with nothing waiting is ONE row
  (CSS only, `#wgrid .w[data-id="needsyou"]:has(.ny-empty)`, the head set to
  `display:contents`); its sources are text with a state dot, only an
  actionable one in `--warn`. Tiles share one layout (28px/500 figure, one muted
  line, a foot line on the bottom edge). **Row actions that show on hover AND
  `:focus-within`, never hover only:** Needs-you's Done / Snooze / Open / Draft
  on the Hub (always visible in the pop-out), For You's and Watchtower's Useful
  / Noise (in Watchtower both stay visible once one is given), memory rows' edit /
  remove. **Approve** is `--iris` in the main window's card and in Quick Ask; the card's text
  rules (pre-wrap, hidden character marks, the reason line, the "N lines" line) were not
  touched. The recorder's "irreversible" is muted text, colour kept for rows that can be
  acted on.
  **Agent page** (2026-12-22, owner request): the conversation and nothing beside it. No
  card, no second header row, no state line over it: one centred column of at most 720px
  (`.chat{--column}`), replies as plain text, the owner's messages a `--user-bubble` tint, the
  composer one field-like container. It has the focus nearly always, so it says it with a
  `--muted` edge, no ring and no halo (`t_r2_c102_focus_rings.js`); its buttons keep the
  ring, and Send is neutral while the field is empty. Copy and Branch are a row of 24px
  under a bubble whose room is always there.
  *The strip* `#agent-bar`: `#ag-title`, the conversation's name, opens the page's ONE
  menu (`#chat-menu`: New conversation, Search everything, Rename, Pin, Export as
  Markdown, Delete last; the last four are `aria-disabled` while nothing is saved).
  `#ag-note` at the right only for what cannot wait for a click: an approval in another
  conversation (a button that goes there) or scrolled out of sight in this one (it scrolls
  to the card, focus on the message field), and Paused / Offline while neither the model
  row nor the panel is in sight to say it. `#ag-railbtn` ends the row at the window's
  right edge; `#agent-bar` leaves it 40px.
  *Empty conversation:* the figure at `home`; one line; the quick actions. The figure gives way
  to the pointer (`near`), takes a key as a ring (`tap`) and shows the work of the quick action
  under the pointer or the focus (`homeFig()`, only while it can be seen). Once it has
  begun the quick actions are only in the composer's + menu (`#plus-menu`, after Attach a
  file). **`#actions` is the one list of them:** the menu is filled from its chips
  each time it opens, so a new action goes into `#actions`, before `#clip-launch`.
  Both menus are `pageMenu()`; Esc, arrows and focus are the overlay list's (`OVL`).
  *The activity panel* `#agent-rail` (Record, Screen, Pulse; Undo lives in Record) is
  closed until it is asked for and the choice is stored (localStorage `hermes_panel`,
  `{open}`): a second column beside the chat (`--panel-w`) while `.stage` has `RAIL_DOCK`
  (1050) px, over its right edge below that, where Esc or a press outside closes it and nothing
  is stored. Crossing that line keeps its tab and, when the owner is in it, its focus and
  open state; otherwise a narrower page folds it behind its button. **Over the page it lies
  on the composer's Stop**, so its foot has one (`#ag-stop`, drawn by `syncStop()`, pressed
  through `#stopbtn`), and while that shows the foot keeps one height (the sentence is one
  line, cut, its row kept when empty) and the rows it had: a context chip or "Claude dialogues"
  that first comes during the turn waits for its end (`stopHolds()`, `data-late`), so Stop never moves from under a press; a card that comes up closes it (`uncover()`), and opened again while
  one waits it covers the whole page, never Deny alone (its tabs then keep `--strip-room`). When the agent uses
  the screen, that tab is picked once per turn and an `--iris` dot stands on the button of a
  closed panel from the first screen step to the end of the turn; it never opens by itself. *Its foot* `#agent-hero` is what the old strip said:
  state bead and word, its sentence (while a card waits, a button that goes to it), the ticker, the context chip `#ctx-chip`, the model
  read-out `#ag-brain`, "Claude dialogues". `#ag-s2` shows only a measured speed while
  awake and idle (the sentence is always the state word's tooltip); asleep, paused,
  starting and offline always keep theirs. The context chip belongs to one conversation (`follow()` in
  aux_context.js): another one shows its own last number of this page life, or none.
  Gone: the chat head as a row (its hidden `#sessions` select stays, `chatTitle()` reads
  the names from it), the state line and the rail that were always there, and the tool
  cards (the steps replaced them). Tests: `t_agent_page.js`, `t_agent_rail_collapse.js`,
  `t_agent_side.js`, `browser/t_agent_rail_real.js`.
  **Settings:** the shell builds `#set-rail` (search, the fourteen sections, the
  Pause row) and appends it to `#side-slot`, outside `#view-mind`, so the
  relocator never sees it; `#view-mind` holds only `#set-panels`, each panel one
  centred column of at most 880px (the side padding `--set-pad` does it; 0 at
  ≤720px of page). "/" brings up a closed sidebar and focuses the search. The Trust list
  is grouped and sorted by risk for DISPLAY only; the group heading's dot carries the
  severity and each row's dot is neutral (the
  `.tp-chip` element and its word are kept for assistive tech). **Log lists**
  (Recent decisions, Recent fires, Recent shortcut runs): the date starts at the
  card's text edge in a mono track as wide as the longest one (`--tw` characters
  × 1ch) and the text gets the rest, whole. "Show all" is measured, never judged
  on text length (`fitLong`, a ResizeObserver on the card's h2); cut a text that
  holds links by max-height, not `-webkit-line-clamp`, because WebKit moves the
  last hidden link onto the cut line. `CMD_KEPT` in aux_trust.js mirrors
  `CMD_TRUNC` in permissions.py: change both or neither. **Appearance &
  Layout** is no longer empty: aux_prefs.js exposes
  `window.hermesPrefs.mountSettings()`, which the shell calls from `relocate()`;
  its rows are Theme, Reduce motion and a "Customize the Hub" link, and nothing
  else in the app sets the first two but the theme choice in first-run setup
  (aux_prefs.js also applies Reduce motion at load and gates script motion). **What the tests pin, so a
  restyle must keep it:** motion tokens in the FIRST `:root` block
  (`t_anim_tokens.js`), `button.primary{…color:var(--iris-ink)…}` and no literal
  white on an accent fill (`t_v41_on_accent_ink.py`), `.deck` columns
  `minmax(0,1fr)` (`t_hub_no_chat.js`), the Hub, Agent and Settings tabs visible and
  `#tab-console` hidden (`t_c93_switcher_prefs_keys.js`), the network card's grid rule and ARIA roles
  (`t_v01`), GitHub's `.ghd-body`/`.ghd-l`/`.gh-b` rules (`t_gh_ui.js`), the
  SHAPE-BODY mirror. The mini-DOM cascade (`unit/_a11y_dom.js`) THROWS on a
  pseudo-class it does not know (it knows not, is, where, has, first-child,
  last-child, focus, focus-visible, focus-within, hover, active, checked,
  disabled, scope, root).
- **Unslop pass (2026-12-21, same branch; method: github.com/heydamir/unslop, CC BY 4.0)** —
  a measured detail pass over every surface, reviewed and fixed in four rounds.
  It sharpens the Design system above; where the two differ, this is current.
  **Neutrals are graphite** (dark ground #141415 / panel #19191B / raised
  #232325, ink #EDEDED, muted #A1A1A6, faint #8C8C92; light ground #FAFAFA /
  panel #FFF, ink #171717, muted #525252, faint #737373). `--faint` now reaches
  4.5:1, so it is a real third text role (meta, captions). Dark `--bad` is
  #EA5A5F so 12px red text passes on a panel. The ambient wash (`--a1..--a4`,
  `--vignette`) and the pointer glow (`--glare`) are transparent; aux_glass.js
  still runs and draws nothing. aux_quickask.js's palette copy matches.
  **Spacing is a 4px grid** (2px only inside a small control; a value that
  exactly centres something may stay — the composer's 6px).
  Card head `12px 16px`, card body `16px`. **Type:** 12 (meta, labels), 13
  (body, rows, buttons), 14 (page, card and section titles), 16 (sheet titles), 24
  (the title of a full-window sheet: setup, GitHub review), 28 (figures); weights
  400 and 500 only (the approval
  card keeps its 600s: that card was limited to spacing, radius and size; the `#drop`
  overlay and the first-run network table's caption are 600 too); no
  half-pixel sizes, no negative tracking under 16px; `--mono` 12px for log
  timestamps, counts beside a label, chart axis labels, keycaps, code and
  paths. Chart axis labels are HTML over the SVG so they stay 12px at every
  width (`.mx-tick`, the Fuel and evals History charts). **Radii** 6 / 8 / 12 /
  16; pills only on switch tracks and dots. **Base controls:** `button`, `input`,
  `select` are `padding:4px 12px; min-height:32px`. That floor OPTS OUT for
  controls that draw their own shape — `button[role=switch|checkbox|radio]`,
  `button[aria-checked]`, `.tbsw`, `.evsw`, `.vk-qlx`, `.tk-chk`, `.tk-del`,
  `#cs-new`, and native radio / checkbox / range / color / file inputs. **A new
  self-sized button needs `min-height:0`** or it is stretched to 32px (this
  distorted switches and radios once). A hidden control with an enlarged hit
  area is `pointer-events:none` until revealed, and its `::after` grows into its
  own row or tile only (a Quick Links tile could remove its neighbour).
  **Motion:** `var(--ease-out)`, 150 ms for hover; a press is `scale:.97` over 90 ms on
  `var(--press)`; the model menu fades and rises 8px (`riseIn`), the pop-out and
  the Widget Center fade and drop 8px (`glassIn`), with no overshoot and no blur; `--gel`/`--pop` stay defined
  for the tests and HermesAnim but plain controls no longer use them. A loop
  runs only on something live: `lpulse` on the model row's bead and the
  model menu row while a turn runs or the model loads, and on a downloading model row;
  `mktPulse` only while the payload's state is REGULAR; `agBead` on the Agent page's bead
  (in the activity panel's foot) only while a turn runs or the model starts; the figure of
  a live turn draws its own frames ("The figure and the steps"). The System tile's live dot is static.
  **The state bead is the product's one glyph for model state**, drawn the same
  in the sidebar's model row (`.pdot`), the model menu row, the Agent panel's foot
  and Quick Ask (`.qa-dot`): awake = solid 8px `--ink`;
  working (a turn or a model load) = solid `--iris`, pulsing only then; asleep
  = hollow 1.5px `--muted` ring; paused = hollow `--warn` ring; offline = solid
  `--bad`. The words and the
  verdict are in the "One state, one failure shape" bullet below.
  **Colour:** status colour only for an abnormal or actionable state — a
  healthy figure has no dot (Vitals), a normal battery is ink, a zero change is
  neutral, Trust row dots are neutral (the band header keeps the severity
  colour), `drilled 6/6` is muted. A selected state is a `--chip` step with a
  hairline, never an accent tint. One filled accent button per panel; a card's
  Apply / Save is quiet until there is a change to commit. Charts: one accent
  series, neutral steps for the rest (System CPU and Claude usage today in their pop-outs, Model mix
  leader with 2px gaps); Hub tiles draw neutral lines only. GitHub's "Pause writes" switch
  is `--warn` when on, on purpose.
  **Copy:** no greeting headline (Overview reads "Learning on this Mac since
  <first_seen>"), placeholders without an ellipsis, no trailing period on a
  one-line hint, one number format per surface. **Never write "asks before it
  acts"** — the assistant asks only before actions it classes as risky; the
  empty chat says it "can act on your Mac". Quick Ask's empty line does not say
  where the question goes (Claude escalation may answer too).
  **Rule learned the hard way: nothing that was readable may become less
  readable.** A reading that exists only in an SVG `<title>` is not shown. The
  weather pop-out lists every hour as text under its chart; Markets index cells
  keep their traces; System's Memory and Network charts keep their scale.
  Model menu: `mmGroup` puts a model that is still downloading under
  "Available to download". Shared Markdown (`.md`) follows the type rules;
  Claude's deep-answer card body carries `md` too.
  **Tests added:** `t_unslop_shell_core.js` (pill classes and words, crypto
  price format, Markets freshness and neutral sparks, drawSpark), `t_unslop_weather_hourly.js`,
  `t_unslop_usage_vitals.js` (usage weekday labels from the payload's
  `generated`, Vitals over-target and RAM-limit captions), `t_qa_state_bead.js`, plus cases in
  `t_climb_model_menu_rows.js`, `t_climb_agent_state_words.js` (offline),
  `t_climb_settings_glance.js`, `t_onboarding_steps.js`. `t_c03_reduce_motion.js`
  now proves Reduce motion on a real animating pseudo-element (the aurora it
  used to test is gone). **Vitals** judges RAM against this Mac's own ceilings
  (`ram.limit_gb` = `MLX_SOFT_GB`, amber; `ram.restart_gb` = `MLX_HARD_GB`, red),
  never a fixed idle target: a loaded 27B is normal. `targets.idle_gb` and
  `moe_idle_gb` carry the same limit only because the agent's mirror-check skill
  reads those names (nothing syncs that skill: copy `skills-snapshot/`'s SKILL.md
  to `~/.hermes/skills/` by hand after a change). The 24h and 7d ranges are the
  daily files plus the ring records that are not in them (`_met_window`), so a
  restart does not empty them. Approvals and Undo are all-time, and unanswered =
  requested − approved − denied. **Known and left:** Vitals mixes "50 GB" with
  "1.2 s" style units by metric (tests pin the durations).
- **Homogeneity rules (2026-12-21, same branch; owner: "keep random elements and
  colours to a min")** — sharpen the two bullets above; where they differ, this is
  current. **Colour:** `--iris` means one of three things only: the one filled
  primary button of a surface, a selected thing a neutral step cannot carry, or
  work really running (in a chart: the one highlighted series). `--ok`/`--warn`/
  `--bad` mark a state the owner should notice or the sign of a figure; as TEXT
  use `--ok-ink`/`--warn-ink`/`--bad-ink` (4.5:1 on every surface and on their
  own 12% tint), never a per-module `color-mix`. The Hub has no accent at rest.
  Routine states ("connected", "pass", "verified", "Auto") are muted text. Claude
  is named, not coloured. `--quick`, `--iris-2`, `--user-ink` stay DEFINED in the
  palettes and are used nowhere; `--wac` and `--claude` are no longer defined at all: do
  not bring one back.
  Icons are line glyphs, 16px, stroke 1.5, no faint fill.
  **Placement:** a view's actions sit at the right end of that view's first row (its `.pstrip`);
  one home per control, plus at most one fast path in the model menu; a card's
  refresh / re-check is a ghost button at the right of its head, its commits one
  row at the bottom, primary to the RIGHT of secondary (**the approval card is the
  exception on purpose: Approve left, Deny right, unchanged**); "Add" goes at the
  bottom of the list it adds to; a mode is left where it was entered (Customize
  becomes Done). The Agent page's activity panel has ONE button, "Activity and undo", in
  the same corner open or closed and at every width (`RAIL_DOCK` in aux_agent.js: its
  `UNDOCKED` rules and `railNarrow()` both ask `.stage`), so Undo is always reachable.
  Settings: the order
  of a panel's cards is the shell's `CARD_ORDER`
  table, not load order (a module's own CSS `order` is overridden) — **a new
  Settings card needs a row there**; a search hit
  or Overview row scrolls to its card and flashes it (`.set-flash`). **The six
  Models cards and the Dictation card mount at once:** their `mindExtras` wrappers start
  the chain without awaiting `prev()` first (every other module still waits for it).
  expand.js clears every `mind-extra-*` card when `/api/mind_extra` answers, so a
  card that is there earlier must be ONE element for the page's life and call
  `window.hermesCardStays(card, body)` (aux_promptbudget.js, looked up by name),
  which puts it back with its typed text, caret and focus (the wrappers of the
  other six also mount their card again at the end of the chain if it is still
  missing). A card that redraws while a number field is being typed in keeps the
  live input element (aux_context.js `redraw()`), because a number field tells
  nobody where its caret is.
  **One line per setting (Settings › Models, `sec-models`, and Settings › Dictation,
  `sec-dictation`; 2026-12-22):** the line is a name, one sentence, the control and a
  chevron for the rest. The shell owns the classes and
  `window.hermesSetOne {row, seg, wire, left, once}`: `.set-one` is the line;
  `.set-seg` its choices (`role=radiogroup`, one tab stop, arrows / Home / End move focus
  only, a pick saves at once, a held key counts once); `.set-chev` opens `.set-fold`, and
  `left(sec, fn)` closes it when the page is left; `data-join="first|mid|last"` draws
  neighbouring cards as one. **A failure is never only behind a chevron:** a failed read
  (with Retry), a refused save and whatever keeps the setting from working stand on the
  line. **A fold's id must not start with `mind-extra-`** (expand.js removes those).
  Models holds the table of the models on this Mac with "Find another model" (Model
  advisor bullet); "Tools it can use" (`#mind-extra-promptbudget`; a pick never restarts
  anything), "Long tool results" (`#mind-extra-toolbudget`) and "Long conversations"
  (`#mind-extra-context`), joined; and "Test the model" (`#mind-extra-evals`).
  **When Hermes really compacts:** never before 64,000 tokens, or 85% of a window no
  larger than that, so at 65,536 every threshold the card accepts comes to 64,000 and
  the line offers no choice. GET `/api/context/compression` sends that rule as
  `compact_rule {min_tokens, small_window_ratio}`; the two numbers are copied from Hermes
  0.18 (`MINIMUM_CONTEXT_LENGTH`, `_MIN_CTX_TRIGGER_RATIO`; `t_context_fixes.py` reads the
  installed ones) — **re-verify on every Hermes upgrade**. The settings search
  finds the old names through the shell's `CARD_WORDS` and the panel's `kw`. A line inside
  a card of several is found by its own name when it (or its `<details>`) carries a
  `data-row`; `LINE_WORDS` names the ones not drawn until a fold opens. A link that names a card opens the page whose `CARD_ORDER`
  has it, and a target inside a closed fold opens the fold through its own button.
  Settings › Data & Sources lists what is set (stocks, coins, feeds,
  clocks, links, folders, city); a row whose pop-out can edit it has an Edit
  button, and coins, feeds and clocks name the settings.json key instead. Its
  rows follow the page's own hub reads (the shell wraps `renderHub` and
  `refreshHub`), and "Could not load the sources" with Retry is said once, only
  when no read is left and no hub came.
  A surface's name is written through index.html's `srcName()` (CLI, TUI, ACP
  and SMS in capitals).
  **Defined once in index.html, never again in a module:** the disabled button
  (drawn with `--field`/`--faint`, no opacity), the select caret and its 32px
  padding, the 16px radio and checkbox (drawn here, `--iris` with an `--iris-ink` mark;
  never `accent-color`, under which WebKit puts a white tick on the dark theme's light
  accent), the focus ring (`:where(:focus-visible)`), the
  field focus border, the placeholder colour. Quick Ask is a window of its own and has a
  COPY of the checkbox for the ticks in a reply. A saved on/off setting that is a
  native checkbox takes `class="sw"` and is drawn as the switch.
  `t_reaudit_foundation.js` fails a module that fades a disabled button or sets
  `accent-color`, and
  `t_reaudit_palette.js` compares index.html's four palette blocks with the
  copies in aux_quickask.js AND aux_clip.js, and measures the ink tokens.
- **One state, one failure shape (re-audit, 2026-12-21)** — 16 reviewers, every
  finding re-checked by a second one; most of the majors were older than the
  rework. **State:** `window.hermesModelState()` → `awake|asleep|paused|starting|
  offline` is the ONLY verdict about the model; it asks nothing, and a failed
  `/api/hub` or a malformed answer is "no verdict", never "offline". Words:
  Awake (Agent page: Watching), Asleep, Paused, Starting ("Loading the model"),
  Offline ("The model is not answering"); "Unreachable" and "Waking…" are
  retired. Quick Ask has its own document and derives the same words from
  `/api/models`. `/api/models` carries `starting` (`model_starting()`: this
  process asked launchd for the primary under 180 s ago; mlx-server.sh deletes
  the start token at once, so the file's age cannot say it) and `paused_at`; read
  `starting` only together with the hub's `model_online === false`. Before
  `/api/models` first answers, the model row says "Checking…" with a hollow muted
  ring, never the awake dot. The Settings Pause row has no bead and no state word:
  it says only "Could not read the state" when that read failed, or why a press
  was refused.
  **Turns:** `window.hermesTurns()` → `{winner, all}` (`{job, session, state,
  approval}`, copies). An approval waiting beats everything (`--warn` bead, no
  pulse), then the conversation on screen, then the first one still running; `setAgentState(null)`
  means NO turn is left, not that one ended. While an approval waits no surface
  may say nothing needs the owner or that a command is running. The page never
  invents an outcome: a denied or unknown command says "ended", never "exit 0".
  **Failure:** what did not arrive is said once — "Could not load <noun>", with
  Retry on a card or pop-out — and a default is never drawn as a stored value: an
  unread switch is disabled with "Could not read" beside it. A refused save puts
  the control back, KEEPS what was typed (except a refused credential, below) and
  gives the reason next to the control. A success is said there too
  (`role=status`; `alert` when it did not happen); only what concerns a whole
  card stands at its top. "not available", what `_plain_5xx` sends for an
  exception without a sentence, is never given as the reason a press failed:
  that reads "<Not saved / Not changed / …>: the dashboard hit an error".
  **Typed text** lives in page memory only and outlives a tab change, a redraw
  and a refusal; aux_memory.js holds one draft per file (`MEMP.held`), and a
  free-form draft keeps its own base version, so a newer file is a conflict,
  never an overwrite. There, a refusal that waits for the owner is drawn through
  `question()` and blocks every other change to the file, and creates, deletes
  and restores go through `inTurn()`. **Double clicks:** a row button that
  deletes, approves, archives or opens an editor ignores `event.detail > 1` and
  acts once while its request is out, because a redraw puts another row's button
  under the second click. Raw exception names never reach the page:
  server.py's `_fail_why`/`_fail_text`/`_fail_detail` (aux modules look them up by
  name) put the owner's words in `error`/`reason` and the exception in `detail`,
  which no page draws. `_hub_last()` serves a failing widget's last good payload
  for at most `HUB_STALE_MAX_S` (1 h) and stamps `stale_since` past 2 minutes; the
  tile then says "as of h:mm". When `/api/hub` stops answering, System's "live"
  becomes "not updating" and the Hub's strip says since when the data is old.
  `/api/memory/facts` sends `refused: true` when the credential check refused (or
  could not run): only then is the typed text dropped. Memory in the System
  pop-out is GiB like the box; disk stays decimal like Finder. After a Retry or a
  redraw, focus returns to the control or the card's heading with
  `preventScroll`, never to the page body. Suites: `t_reaudit_*`,
  `t_homog_toolbar.js`, and `t_settings_*` for the Settings panels. **WebKit:**
  these rounds were checked in a WKWebView driver outside the app as well as in
  Chromium. On 2026-12-22 the Hub, the Agent page, the sidebar and every Settings panel
  (Models and Dictation included) were checked again in a window built from
  main.swift's own web view and window settings and never shown; the
  packaged app itself is still the owner's pass.
- **Scroll-end cue (`scrollCue(el, withEl)` in index.html, visual audit V04)** —
  a scroller that can end mid-row gets `[data-more]` while content is hidden
  below its edge (scroll, ResizeObserver and MutationObserver driven, one rAF
  read, no timer) and CSS draws a short `pointer-events:none` fade there. The
  model menu, the Widget Center and the Settings list carry a sticky zero-height `<i class="scue">`
  kept as the LAST child (put back after every `loadModels()` rebuild); the
  pop-out's fade rides on its `.askrow`, which is `position:sticky;bottom:0`
  so the ask box is always on screen. It is `data-more`, not a class, because
  aux_glass's observer watches `class`; never `mask-image` on a glass surface.
  The model menu is an opaque floating layer (`--raised` + `--float-shadow`, no
  blur, no alpha) since the 2026-12-17 rework, which replaced V06's 98%-opaque
  glass. **A label on the accent fill is
  `color:var(--iris-ink,#fff)`, never `#fff`** — `--iris` is a LIGHT lavender
  in the dark theme, so white on it reads 2.35:1 — and a TINTED accent fill
  (`color-mix(... var(--iris) 24% ...)`) takes `var(--ink)` instead (V41/V42;
  `t_v41_on_accent_ink.py` scans every dashboard script for the pairing).
- **Rich pop-outs (every widget; the 20 base ones here)** — clicking any widget opens `/api/expand?id=`
  detail. Providers: the first ~10 live inline in server.py (`EXPANDERS` dict);
  the rest are in **`dashboard/expanders_extra.py`**, which server.py `exec()`s
  into its own globals (so helpers resolve) and which ends with
  `EXPANDERS.update({...})` (this is why `markets` etc. are the richer versions).
  Frontend renderers: inline `EXPAND_RENDER{}` for the first ~10, plus
  **`dashboard/expand.js`** (served at `/expand.js`, loaded last so its
  assignments win) for the 11 agent-built ones. To add/edit a rich widget:
  edit those two aux files, not the giant inline blocks. Both were built by an
  `ultracode` Workflow (one agent per widget). VERIFY renderers headless by
  evaling expand.js in node with stubbed helpers + live `/api/expand` data
  (catches the `esc`-on-number class of throw). Weather glyphs are custom SVG
  (`weatherGlyph`), NO emoji anywhere, all times 12-hour.
- **Contextual ask** — right-click any widget/row or select text → "Ask Hermes
  about this" injects `Regarding "<data>" — ` into chat; widget cards pop out
  (`openPop`/`#wpop`) with a built-in ask box. `widgetGist()` builds per-widget
  context. Widget grid uses `grid-auto-flow:dense` to pack any enabled set.
- **Capabilities surface** — GET `/api/capabilities` (server.py `capabilities()`)
  reads Hermes's OWN state, not a copy: skills scanned from
  `~/.hermes/skills/**/SKILL.md` frontmatter (grouped by category folder; of
  the dot folders only `.archive` is walked, `.hub` and `.git` are not). A skill
  in `.archive` is retired, not learned: the payload keeps it (category
  `.archive`, counted in `skills.archived`; `skills.total` is everything on
  disk), and every count on the page is `total - archived`. It also reads
  memory facts from `~/.hermes/memories/USER.md`, usage/insights from a
  read-only `state.db` query (`mode=ro`, WAL-safe) — sessions, tool calls,
  tokens, per-platform split, 14-day activity series. The Mind view renders
  growth stats, a category-filtered skill browser (a chip is matched on
  `data-cat`, never on its text; the last one, "archived N", is the only way to
  the retired skills), remembered facts, and an
  inline-SVG activity sparkline. This is how the "gets better over time" story
  is made visible; the machinery itself is Hermes's (curator prunes skills on a
  7-day cycle, memory flushes each session).
- **Telegram gateway** — launchd `ai.hermes.gateway.plist` (installed via
  `hermes gateway install`). Your own bot (created with @BotFather); the
  allowlist is `TELEGRAM_ALLOWED_USERS` in `~/.hermes/.env` — only the numeric
  user ids listed there may command it. All `TELEGRAM_*` keys live in that file.
- **Computer use** — cua-driver 0.7.0 (`/Applications/CuaDriver.app`,
  `com.trycua.driver`), TCC granted (Accessibility + Screen Recording).
  `computer_use` is in `_HERMES_CORE_TOOLS`, auto-enabled on all platforms
  when the driver exists. Background control — does not steal cursor/keyboard.
  `hermes computer-use doctor` for the health matrix. Upstream asks for approval
  ONLY when a CLI callback is registered, so in serve, Telegram and `-z` it is
  ungated except through the approval-gate plugin below (C111).
- **Hermes plugins (`~/.hermes/plugins/`)** — **approval-gate (C111/C116)**:
  `hermes-plugins/approval-gate`, a `pre_tool_call` hook, linked + enabled by
  install.sh/update.sh via `plugin_enable.py` (like tool-budget). It sends
  mutating `computer_use` actions (all but capture/wait/list_apps and a
  non-raising focus_app; unknown ones gated) and `write_file`/`patch` to shell
  rc files, `~/Library/LaunchAgents`, ~/.hermes (except dashboard/inbox),
  `~/.claude` and the install dir through `tools/approval.py`'s own gateway
  queue: serve's `approval.request` card (Trust keys `computer_use:<action>` /
  one per path class) or Telegram's prompt. With NO surface (`-z`, cron, a
  subagent's canned auto-answer) the call is BLOCKED; YOLO and `approvals.mode`
  are ignored; its own errors fail closed. **Path forms (2026-11-09 audit
  E10–E13):** a target is judged in every form it can take — a relative path
  resolved by Hermes' own task resolver (this process's cwd only when that is
  unavailable), an absolute one as written, each with symlinks resolved,
  without a `/System/Volumes/Data` firmlink prefix, and as the kernel names it
  (`F_GETPATH` on the deepest existing ancestor); a path through `/.vol`,
  `/.nofollow`, `/.resolve` or `/.file` is refused outright, reads and searches
  too. A path is judged by the layer that opens it: write_file's `path` by the
  task resolver, while a V4A header and read_file/search_files `path` reach
  Hermes' shell layer RAW, so they are judged where IT puts them (the
  terminal's `$HOME` for `~/`, the terminal env's live cwd for a relative path)
  by asking the live env, failing closed when it cannot; a `~name` that is not
  a user (`~0`, `~-`) is refused. Patch headers are read the way upstream
  `tools/patch_parser.py` reads them (newlines only, a lone CR kept; its
  parser called when importable); a header-shaped line the gate cannot read,
  or one with a control or hidden character (a CRLF end aside), asks under
  its own key **`v4a-unread`** (Trust class unknown, so it always asks). A
  classified V4A target is NEVER dropped on the strength of Hermes' own
  refusal (it checks the raw header against a different cwd — E12); only a
  write_file `path` Hermes itself refuses is left to Hermes. The rc class now
  covers files rc files commonly source (`~/.cargo/env`, `~/.rokit/env`,
  `~/.curlrc`, `~/.wgetrc`, `~/.netrc`, `~/.p10k.zsh`, the alias files,
  `~/.config/zsh`, `~/.oh-my-zsh`, `~/.zprezto`, `~/.orbstack/shell`,
  `~/.opam/opam-init` — E68). The card shows long text as head AND tail with
  the omitted count, says `replace_all`, marks bidi/default-ignorable
  characters ⟦U+XXXX⟧ and stays under 3,000 characters (`_CARD_MAX`; Telegram
  drops past 3,800 — E14); only "once", "session", "always" and "approve"
  approve, any other answer refuses (`_APPROVING`, E67). A payload in the
  MIDDLE of a very long text stays behind the omitted count (inherent). It
  leans on private Hermes internals (`_await_gateway_decision`,
  `_active_environments`, `_resolve_container_task_id`,
  `ShellFileOperations._expand_path`, `env.cwd`, `_file_ops_cache`,
  `_last_known_cwd`, …) — re-verify on upgrade. Hermes' OWN denials outside
  the gate's classes (`~/.aws`, `~/.gnupg`, reads of `~/.hermes/auth.json`)
  still miss the firmlink spelling and case variants — an upstream gap the
  gate does not cover. Opt-out: a key in
  `command_allowlist` (applies unattended too) or disable the plugin. A path
  denylist, not a sandbox (terminal/execute_code, memory/skill tools are not
  covered — round 3 adds only GitHub tripwires on terminal/execute_code/process
  (and `process_manage`, its name in Hermes 1.x: every text argument is judged unless the action only reads)
  and a read block on the GitHub key folder; see the GitHub bullet). **page-reader** (2026-12-23): the
  provider behind `web_extract`; ddgs, searxng, brave-free and xai only search, so without it every
  page failed. `__init__.py` fetches, `page_text.py` turns HTML, feeds, JSON and text into Markdown,
  standard library only. Every hop: http(s), port 80/443, a name and never a number, looked up once,
  EVERY address public by a COPY of `tools/sandbox/app/gate.py`'s rules AND by `tools/url_safety.py`,
  then the checked address is dialled; no proxy, cookie or referrer; `website_policy` asked. This
  Mac's own IPv4 networks and those behind its VPN are refused too (`mac_networks()`, a COPY of
  sandbox_box.py's). Known limit: a site sees this Mac's public address and can lead the reader to a
  name that points at it, so a router that answers there from the inside could show its own page; the
  Sandbox computer's gate has the same gap, and the reader cannot learn that address without asking an
  outside service. A `<meta>` refresh (`page_text.Onward`) is a hop like a redirect. Limits are
  constants (20 s a page, 5 MB unpacked, 5 redirects, 5 pages, 4 at once). **`page_text.py` never runs
  inside Hermes:** four review rounds found six different pages that kept it busy for up to minutes, and
  a pattern holds Python's lock meanwhile. So `read_apart()` starts one program per page,
  `sys.executable -I -S -B page_text.py <seconds> <bytes>` (under launchd and in the gateway that is the
  venv's Python; `-S` also keeps Hermes' own packages out), with an empty environment, cwd `/`, its own
  process group and no stderr: page on stdin, one JSON object on stdout. The parent waits at most
  `READ_S` (10 s) and never past the page's 20 s, measures the program's memory every 50 ms
  (`MEMORY_MAX` 600 MB; the worst 5 MB pages took 180), reads at most `ANSWER_MAX`, and always kills the
  group. The program limits itself too, by the kernel's hand (`_limits`: timer, CPU, no byte written to a
  file, no fork, and RLIMIT_AS, which is only a loose second fence on macOS), and ends when its stdin
  closes, so it does not outlive Hermes. It is NOT a sandbox: it can still make an empty file, empty an
  existing one, read what the owner can read and open connections. There is NO fall-back to
  reading inside Hermes: no start, no page (`SAY_NO_START`; one that
  ends with an error code and no answer: `SAY_ENDED`, which blames the program and not the page). `_checked()` treats the answer as the page's
  own words (exact fields, types, lengths; an `onward` address goes through every address rule), and
  `page_text.finish()`, called by Hermes and not by the program, breaks up the chat tokens and puts a blank
  into every `![` without a `]` and every `data:image/` without a `;` (`calm()`): Hermes' own search for
  inline pictures is quadratic on these and runs inside Hermes (1 MB of `![` held it for 12 minutes). Do not call
  `read()` or anything else that goes over page text more than once from `__init__.py`. Hidden text is dropped as
  far as the page itself says it (attributes, `style`, simple selectors in `<style>`, `_Sheet`): BEST
  EFFORT, never a wall. When nothing else is left, a page that is only transparent until its scripts
  run is read all the same, with a note. Chat tokens, tool tags and `<<<` are broken up in text, title
  and errors by a COPY of untrusted.py's rules (only a `>>> ` at the start of a line stays). **What
  is left out** is decided by a block's OWN text, the characters outside links, and never by a list of
  sites: mostly links = a menu, it goes; a footer, form, cookie note or window over the page goes only
  while it names itself so and is small (`_off`, `_OFF_KINDS`). **A footer's facts** (a time of day, a
  telephone number, a mail address, an `<address>`) stay WITH what they are about (`_contact`): a small
  footer whole but for its menus, of a larger one each such line with the headings, `<dt>` or name over
  it, its table or list, and the lines up to the next heading ("closed on Sunday"). A number that nothing
  names is not shown: it could be the other branch's. Whatever is missing beside a fact, or past
  `FACTS_MAX` characters, brings the note at the end however little it is. **A form** goes, unless it
  holds a price, or in the content a choice (option or radio buttons) or a number and no field to write
  into (`_offers`); one in the content with both goes and is named in the note. Option and radio buttons
  are written one to a line, "(not available)" behind a disabled one; a `<select>` is never read. Every other text stays wherever it
  stands, beside `<article>` and outside `<main>` too (`_around`), and a `<nav>` in the content with 40
  characters of its own (the steps of a guide). One kind of menu stays in the content: up to 20 links
  that all lead below this page's own address, or below the one over it when that is linked too
  (`_parts`: the other chapters of a guide). In doubt it stays: a menu too many
  costs lines, an ingredient list or a warning too few makes the answer wrong. From 400 characters on,
  what went and was no menu is said in one line at the end (`LEFT_NOTE`; hidden or folded text in
  `HIDDEN_NOTE`); a line of text inside a menu is not counted. A page with under 200 characters and a
  block that only says "Loading" gets `PARTLY_NOTE`. **Known limit:** the reader never fetches a style
  sheet, so text that only such a file hides (`hidden`, `d-none`, `tab-pane`, `tooltip`...) reaches the
  model, and since text beside the content stays, from there too. Only screen-reader classes (`sr-only`,
  `visually-hidden`, `screen-reader-text`) are dropped, and only OUTSIDE main/article (`_drop_spoken`;
  `_hush` for a footer, where a number that only such a word explains goes with it):
  in the content they hold "N/a" cells, ratings and, in WooCommerce shops, the only price that is not
  `aria-hidden`. Inside main/article never judge content
  by an id or by part of a word ("mwAds" was a table row once). The HTML scanner is our own
  because html.parser is quadratic on broken pages: keep it one pass, every regex linear, and the one
  clock through scanner, `choose()`, writer and feeds (`t_page_reader.py` times 5 MB of garbage): the
  program around it saves Hermes, not the page. `_around()` takes a block apart only once: one it made
  itself (`_LINE`) is kept or dropped whole, or it would go on for ever. Its refusals start with "Blocked: " (that is how
  `_step_outcome` calls a step blocked); no other error may. `plugin_enable.py page-reader
  --extract-backend` enables it AND sets `web.extract_backend`, both or neither, only when no other
  reader is set, and ONCE: the note `~/.hermes/dashboard/page-reader-set` keeps an owner's later
  change (the other plugins have no such note: only `plugins.disabled` keeps them off). Hermes loads
  EVERY folder in `~/.hermes/plugins` and the last of a name wins, so an old copy goes to
  `~/.hermes/plugins-old` (`plugin_enable.py <name> --aside`, all four installers), never beside the
  link. doctor's `hermes_drift` warns when nothing can open a page. **On a Hermes upgrade** re-read
  `_is_blocked_ip`, `_ALWAYS_BLOCKED_*`, `_BLOCKED_HOSTNAMES`, `check_website_access`,
  `_get_backend`'s key list (`READER_KEYS`) and the search-only backends (`SEARCH_ONLY`, also in
  doctor.py, with `_PAGE_READERS`), and the three patterns of `convert_base64_images_to_links()` in
  `tools/web_tools.py` (`calm()`; `t_page_reader.py` times a copy of them, `pictures()`). **loop-breaker** (a plain COPY of
  `skills-snapshot/_plugins/loop-breaker`, version 1.1.0) blocks only
  idempotent READ tools on the 3rd identical call per (session, turn) **with
  the same successful answer** and nothing state-changing in between: its
  `post_tool_call` hook hashes each result, so a changed answer restarts the
  count and a failure never counts toward it (three identical failures block
  the next retry) (C134/C135, E66;
  without a post hook it falls back to the old count). Re-copy it to
  `~/.hermes/plugins/loop-breaker` after a change. **tool-budget** wraps
  reads of its spill as `<untrusted_tool_result>` (C41). **update.sh restarts
  the Telegram gateway** (`ai.hermes.gateway`) whenever launchd has it loaded,
  so it loads the updated plugins (E145); after a hand-copied plugin change,
  kickstart it yourself.
- **Services** — `install-services.sh` installs launchd agents. Dashboard +
  serve are always-on (RunAtLoad + KeepAlive); the MODEL services
  (`com.hermes.mlx-server`, `com.hermes.mlx-bg`) are ON-DEMAND since
  2026-09-01 (battery): RunAtLoad=false, KeepAlive=false, plus a gate at the
  top of mlx-server.sh / mlx-server-bg.sh. For the background lane
  (mlx-server-bg.sh, unchanged) the gate is still "with
  `~/.hermes/dashboard/model-autostart-off` present, exit unless a FRESH
  (<180s) `model-start-ok-bg` exists". **The primary's gate (mlx-server.sh)
  was tightened 2026-09-10, audit A09**: nothing ever created that marker, so
  a fresh install (no marker, no state at all) fell through to always-on —
  `app/main.swift`'s `ensureServices()` kickstart at every launch could load
  the ~18GB model with no chat behind it. mlx-server.sh's on-demand check is
  now unconditional (marker present or not): it always requires a FRESH
  `model-start-ok`, unless `HERMES_MODEL_ALWAYS_ON=1` is set — which
  `install-services.sh` bakes into `com.hermes.mlx-server`'s own
  `EnvironmentVariables` when the owner passes that env at install time (once
  opted in, `~/.hermes/dashboard/model-always-on` makes the choice sticky
  across a later reinstall/update that does not re-pass the env). Both
  `install.sh` and `install-services.sh` create `model-autostart-off` on a
  genuinely fresh install (no `settings.json` yet, i.e. this Mac has never
  been set up) purely for `doctor.py` and other tooling that reports on its
  presence — the primary's gate no longer needs it to enforce on-demand, but
  it is still what mlx-server-bg.sh keys off. Only server.py's `_mlx_start()`
  mints the primary token (used by agent_wake / resume / switch_model /
  `_mlx_restart`), so the app's blind `ensureServices()` kickstart at launch
  and login autostart are inert; a crash stays down until the next
  chat/Telegram wake. Only the owner's Start mints the bg token (`POST
  /api/bg-lane`; Background lane bullet), or `touch` + kickstart in a terminal. `main()` marks a down, un-paused model
  idle-suspended at dashboard start so chat/Telegram/"Wake now" wake it
  transparently. A pause now genuinely survives reboots (it didn't before —
  RunAtLoad used to resurrect the model at login). `--uninstall` removes.
  Telegram gateway separate (`hermes gateway`). Logs in `~/.hermes/logs/`.
  install-services.sh bootstraps dashboard + serve before the model plists.
  A LOADED model lane whose plist did not change is left running only when
  `HERMES_MODEL_CODE_UNCHANGED=1` (update.sh sets it when its fingerprint of
  mlx-server.sh / mlx-server-bg.sh / mlx-vlm-launch.py is unchanged across the
  swap); otherwise it is reloaded, which stops a running lane, and the summary
  says which happened to each lane (E129).
- **Doctor (`dashboard/doctor.py`, 24 checks)** — `danger_patterns` compares
  Hermes' installed `DANGEROUS_PATTERNS` with `permissions._DANGER_PATTERNS` by
  reading both files as source (nothing imported; WARN on drift, a quiet pass
  when Hermes' source is absent). `hermes_drift` (F03) reads
  ~/.hermes/config.yaml with a stdlib YAML-subset reader (PyYAML-equivalent for
  what Hermes writes; anything it cannot read is reported by line, never
  guessed) and WARNs on unpinned `approvals.mode`, cloud TTS, `computer_use`
  without approval-gate enabled and on disk, the `local-anything` key, MCP
  servers/sampling and non-loopback providers. Read-only. Config WARNs on
  `*.corrupt-*` copies; Services WARNs while serve would mount its web UI; the
  model/serve/gateway.error logs rotate like dashboard.log (C14).
  `t_k12_docs_drift.py` pins README/RUNBOOK's counts to the code. The Health card
  draws failed checks, then warnings, then the rest in the server's order (the
  data is not reordered) and says a failed run at its top. The Hermes check judges the
  `hermes` the services start, through hermes_version.py (another version = FAIL), and
  `danger_patterns` says so when the list is missing for that reason. `mlx_vlm_venv` never
  promises a fallback that is not there: without the environment it says that no model can
  run, or, where the services' python3 has an mlx-lm (`_mlx_lm_types`, looked up, never
  imported), names the downloaded models that one cannot load (`_needs_mlx_vlm`). The script's
  loopback probes use a `ProxyHandler({})` opener (E20). A cached "vX is
  available" is re-judged against VERSION, so it never offers what is already
  installed (E127). Dictation WARNs when the helper bundle is gone although it
  ran here before (a heartbeat exists) — `app/build-app.sh` no longer deletes
  it (E126). **The YAML-subset reader is shared:** `hermes-plugins/plugin_enable.py`
  carries a byte-identical COPY of doctor.py's reader (from `_HC_KEY_RE` to the
  end of `_hcfg_parse`), which the config.yaml editors use to verify every
  edit — change both or neither (`t_e16_config_editors.py` checks the copy).
  **The three config.yaml line editors** (`plugin_enable.py`, and
  `aux_promptbudget.py` / `aux_context.py`, which load it by path) call
  `precheck()` first and REFUSE a form they cannot edit safely — a tab in the
  indentation, a second YAML document, the section key quoted, duplicated or
  in flow style, anchors/aliases/tags or a merge key `<<` inside it, a quoted
  or duplicate child key — writing NOTHING and naming the line
  (`ConfigEditError`; plugin_enable.py exits 2 and install/update print
  "could not enable <plugin>: …" with that line; the dashboard
  POSTs answer 409 `{config_error:true}`). Every edit is re-read with the
  copied reader and verified (`verify_edit`) before the backup and the atomic
  replace; a header-line comment, an indentless list and CRLF line ends are
  handled in place (E16/E17). Older behaviour still standing: a symlinked
  config.yaml is replaced by a regular file, `hermes config set` does not take
  `config.yaml.lock`, and plugin_enable's backups are never pruned.
- **Menu-bar Quick Ask (rebuilt 2026-09-04)** — `dashboard/aux_quickask.js` IS the
  popover: the Swift skeleton is frozen (380px wide; height only via bridge
  `{action:"resize",h}` clamped 320..620; bridges `close`/`openMain`/`openApproval`,
  `hermesClip` read → `__clipDeliver`, `hermesClipWrite`; Swift calls `__qaFocus()` on
  show). Status strip = control surface (tap wakes/pauses via /api/agent/*, `Claude
  on|off` pill on /api/claude/escalate, update pill from /api/update/check, `⋯` menu:
  open main / clear session). Input is never disabled by model state — POST /api/chat
  wakes an asleep model, the old health gate locked the popover most of the time.
  `/` filters the action row (clip actions from /api/clip/actions → /api/clip/transform;
  Plan my day; Ask Claude → /api/claude/think quick; Continue in main). Thread renders
  `d.status` tool lines, inline Approve/Deny via /api/chat/approve, and `d.deep` as a
  Claude card (previously dropped). Dual-role contract: inside index.html the file only
  defines `window.hermesQuickAskResume`. Verify headless with the scratch harness
  pattern: serve the skeleton on the dashboard origin via a Playwright route, stub
  `window.webkit.messageHandlers`, and MOCK /api/chat + /api/chat/poll + /api/clip/
  transform so tests never wake the 19GB model.
- **Dictation cleanup is conservative (B16/C124)** — the default `rules` mode
  must never change what was said: filler phrases go only as comma-set asides, a
  self-correction applies only with a close `_dct_splice` anchor (never a lone
  pronoun), doubled words collapse only for `_DCT_STUTTER_WORDS`, never in
  verbatim. **A correction is left exactly as spoken when the kept part holds
  ANY negation** ("Don't send it, no wait, send it" — `_dct_negation_dropped`,
  2026-11-09 audit E27). Single-word fillers match case-sensitively (lower or
  sentence case, never ALL CAPS — "the ER", "AH-64"; "Er" only lower case), a
  hyphen is part of the word ("uh-huh" stays), "mhm" is an answer, not a
  filler, and **verbatim removes no fillers at all** ("echo um" is data — E107). The helper's pure Swift pieces (`PushToTalk`, UTF-16 `AXSplice`) are
  unit-tested by compiling them out of app/dictation/main.swift; the helper
  itself is only typechecked. **Its settings are a page of their own**
  (`#settings/dictation`, one card `#mind-extra-dictation` of one-line rows), which the
  helper's own menu opens; a helper built before 2026-12-22 opens `#settings/models`
  until it is rebuilt, and rebuilding it drops its Microphone and Accessibility grants
  unless it is signed with an identity of the owner's (`HERMES_SIGN_ID`).
- **Keyboard/glass invariants (C02–C05, C92–C100)** — keep `loadModels()`'s
  `mmFocusKey()`/`mmRefocus()` (menu focus survives the 30 s rebuild); a new
  overlay joins index.html's Esc/focus block via an `OVL` entry; Enter/Space
  handlers on div/span controls ignore `KeyboardEvent.repeat` (native buttons, links
  and summaries get it from one capture listener in index.html, because `hubRemove()`
  and expand.js's `xpHold()` hand focus to the next row's Remove); reduce motion
  wraps `Motion.animate` — never capture it into a local at load. **WebKit, the app's
  engine:** Tab passes over every button, link, summary and tick box while macOS's
  "Keyboard navigation" is off, unless its tabindex is written down, so one capture
  listener in index.html writes `tabindex="0"` where there is none just before Tab acts
  (aux_quickask.js has the same; a conversation's Copy and Branch are one stop each, Up
  and Down go between messages);
  and a script's `focus()` after a mouse press draws no ring, so an arrow-key handler
  calls `focus({focusVisible:true})` (`t_app_webkit.js`). Enter and Escape that belong to
  an input method (`isComposing`, keyCode 229) are swallowed by one window listener in
  both windows, so no field sends or clears on them; aux_glass.js's
  `--gsy` must never be sticky/inherited (the light layer props the scroll range
  open); no hover lift on `.w`/`.mcard`.
- **Motion system (round 3, `docs/plans/motion-system-2026-10.md`)** — **Vendored,
  never a CDN:** `dashboard/vendor/` holds Motion 14.6.0
  (`motion/motion-14.6.0.min.js`, global `Motion`, MIT), GSAP 3.15.0 core + Flip +
  CustomEase (`gsap/{gsap,Flip,CustomEase}-3.15.0.min.js`) and anime.js 4.5.0
  (`anime/anime-4.5.0.umd.min.js`, MIT), byte for byte from the npm builds and pinned
  in `vendor/MANIFEST.json` (path, file, version, bytes, sha256, npm integrity/resolved,
  licence + its sha256). **GSAP is NOT MIT**: it is under GSAP's Standard "No Charge"
  License (Webflow), effective 2025-04-30 (re-read on the live page 2026-10-26,
  unchanged); `gsap/LICENSE.md` is our NOTICE, every `@license` banner stays
  byte-intact (the sha256 test enforces it), and nothing here may become a no-code
  visual animation builder on GSAP (the licence's prohibited use). `tools/vendor-anim.sh`
  (bash + `python3 -I`, never npm, never the network) is the only writer; `--check`
  re-verifies the committed tree. A version bump edits its PINS, runs it, then edits
  server.py `VENDOR_JS`/`VENDOR_ALIAS` and aux_anim.js `LIBS`/`MOTION_V` together —
  `t_r3_vendor_manifest.py` and `t_anim_runtime.js` fail until all agree
  (`dashboard/vendor/README.md`). **Serving:** `/vendor/*` comes only from the
  exact-key dict `VENDOR_JS` — no path joining, so `..`, `%2e%2e`, `.map`, LICENSE.md
  and MANIFEST.json are 404 and the prefix never falls through to an API route — as
  `application/javascript; charset=utf-8`, `Cache-Control: public, max-age=31536000,
  immutable` and a content-hash ETag (304 on If-None-Match). `/motion.min.js` is
  `VENDOR_ALIAS`: the same Motion 14 file with `no-cache` + ETag, kept because the
  FROZEN Quick Ask skeleton in main.swift still requests it (index.html loads the
  versioned URL); the old `dashboard/motion.min.js` (11.11.13, provenance never
  verified) is gone. The server has no HEAD handler: check headers with `curl -s -o
  /dev/null -D - <url>`, never `curl -I` (501). Motion 14 vs 11: controls have
  `.finished`, x/scale run as one WAAPI transform, and transforms on SVG children now
  render with an inline `transform-box: fill-box`, so a px `transform-origin` pivots
  wrongly (write `transform-origin:50% 50%`).
  **Runtime `dashboard/aux_anim.js` → `window.HermesAnim` (frozen, `v:1`)**, the only
  way new code animates: an ES5 IIFE loaded right after the vendored Motion tag and
  BEFORE the inline shell; no index.html globals, no interval timer, no HTML-string
  writes. Roles: Motion runs one element or a flat list (`enter`/`exit`/`stagger`/
  `spring`, 13 presets), GSAP runs layout FLIPs and sequences (`flip`/`sequence`/
  `hold`), anime runs values, SVG and words (`count`/`draw`/`words`); CSS keeps every
  infinite loop, hover/press and the popover entrances. GSAP and anime are injected
  from `LIBS` on first need, on the first pointerdown on `#edit-toggle` /
  `body>header .seg` / `#model-pill`, or by ONE prefetch 2.5 s after load — NEVER under reduced
  motion, one attempt per page life, a failure is permanent. **Rules:** every call is
  synchronous, never throws and never waits. When `!live()` — reduced (`:root
  [data-reduce]`, the in-app switch, OR the OS query, read on every call),
  `document.hidden`, or inside `quiet()` — or the library is missing, it takes the
  INSTANT path: the end state at once (an exit's `done` runs before the call returns,
  `flip` runs only `mutate`, `sequence` runs `opts.instant(T)` then `opts.done`).
  Going hidden settles everything (holds fire) and nothing schedules a timer or rAF
  while hidden. `hold()` is reading time, not motion, so it still waits under reduced
  motion. ONLY transform and opacity animate: `spring()` and GSAP vars (keyframes
  frame by frame) drop any other key with a warning. flip/sequence/count/draw/words
  refuse any target inside `body>header` (the sidebar stays put while pages change:
  such a call lands at once and says so once in the console; the model menu closes
  with a Motion WAAPI exit). Nothing moves on a periodic refresh — pollers repaint inside
  `HA().quiet(...)`; `once(key)` and `{key}` on enter/stagger animate once per page
  life (keys are spent even while quiet or reduced); `count()` to an unchanged value
  only writes the text. Caps: flip 24 targets, stagger 12, count 8, draw 2. Every live
  animation fires one bubbling `hermes:animstart`/`hermes:animend` (`detail{ms,kind}`);
  aux_glass re-measures the pointer light on them (`detail.ms` stretches its window,
  capped at 1.5 s). **Ordering rules (each found against the real libraries):** start
  follow-up motion from a sequence's `done()`, never `tl.call()` inside the builder
  (GSAP's context owns and reverts whatever its callbacks create; a natural-end
  `done()` runs from a microtask AFTER the context revert); an exit's clean-up (the
  prior inline opacity/transform restored, `Motion.releaseElement`) runs BEFORE its
  `done()`, so an enter started there, or from the handle's `finished`, begins from
  the page's own state. `enter` pre-paints its from-state and restores the PRIOR
  inline opacity/transform at the end — never pre-hide with inline `opacity:0`;
  `spring`'s end value persists. `flip()` takes only the OUTERMOST `[data-flip-id]`
  under its scope (`outer()`) and `hubFlip()` also passes `targets:'#wgrid>.w'` —
  Needs-you's own flip ids inside a card would move twice and eat the 24 cap.
  `draw()` snapshots and restores `pathLength`/`stroke-dasharray`/
  `stroke-dashoffset`/`draw` and the inline `stroke-linecap` (anime's revert leaves a
  blank path and an inline butt cap; index.html's `drawIn()` restores the cap too).
  **The GSAP individual-transform trap:** GSAP bakes a running CSS animation on
  `rotate`/`translate`/`scale` into an inline `transform` and leaves
  `translate/rotate/scale: none` inline, which also kills the `:active` scale press —
  never Flip or sequence an element whose CSS animation drives an individual
  transform property (hence the Customize rules below).
  **index.html:** `animate()` routes to `HermesAnim.legacy` (turns the WAAPI `easing`
  Motion ignores into `ease`), `revealStagger()` to `stagger`, and `HA()` returns the
  runtime or `ANIM_NULL` (lands everything at once; its `hold` is one setTimeout).
  `renderHub(pre, how, flipOpts)` = fetch + synchronous `buildFrom(d)`: the first
  default render of the page life is the boot entrance (`once('hub:boot')`), every
  later one and `how='quiet'` are quiet (refreshHub included), and `how='flip'`
  (remove, Widget Center add with `{enter:'pop'}`, Alt+Arrow, `layoutOp`) flips with
  the rebuild itself quiet, so widgets' own renderers replay nothing. Customize toggles
  `.editing` on the SAME cards (`setHubEditing`/`hubCardMode`, no rebuild); the jiggle
  is CSS `rotate`, so `hubFlip()` adds `.flipping` (`.wgrid.editing.flipping
  .w{animation:none}`) for the flight and `#view-hub` carries `data-anim="off"` while
  Customize is on; `hubRemove` hides the leaving card with `visibility:hidden` (never
  display:none — it keeps its slot until Flip has measured); the remove buttons pop
  in via `.editing-in`, which a rebuild drops. Meters (`.meter i`, `.mmmem-bar i`,
  `.cs-ai-membar i`, aux_memory/aux_youmodel) are `transform:scaleX(var(--p))` with
  `--p` 0..1 — writers set `--p`, never `width`; the radius sits on the track. The
  pop-out and the model menu close through `HA().exit` (its done hides them; a reopen
  cancels the exit; without the runtime the pop-out keeps its native WAAPI fade + 170 ms
  timer). The model-swap overlay is `'swap'` sequences chained from `done()` (`swapGen`
  retires stale steps), reading time through `hold()` (`T.hold` ready 1.3 / slow 2.2 /
  fail 2.6 s) and a drawn check mark — no setTimeout. Settings Overview figures
  `count()` from the last shown value (from a million up they read "1.2M", the whole number
  in the title: seven digits do not fit) and the sparkline draws once per change
  (`sparkIn`, `once('spark:'+hash)`); `springHome()` clears the identity values a
  spring leaves inline. A `.stage>.view` un-hide gets `sequence('view')` (opt out with
  `data-anim="off"`; the boot view is skipped while `readyState !== 'complete'`), but a
  `.pstrip` never moves (`noStrip`) and in Settings only the shown panel's parts do; the
  old `.view{animation:fade}` is gone.
  **Other surfaces:** aux_needsyou.js and aux_agent.js look `HA()` up by name on every
  call and never touch a library. Needs-you: an ok Done/Snooze/re-file is
  `exit(row, done ? 'dismiss' : 'defer')` (hidden in place), then — once the exit AND
  the reload have both arrived — `flip(host, draw, {duration:.32})` keyed on
  `data-flip-id` (item ids plus `ny-grp-*`, `ny-more-today`, `ny-foot`, `ny-blind`,
  `ny-src`, `ny-err`); only the repaint answering the owner's own act counts the Now
  number down; an error moves nothing and keeps the row;
  `.w-body:has(>.ny-wrap){overflow-x:hidden}` stops the Done slide flashing a
  scrollbar. Agent page: the ticker crossfade is `exit('fadeOut')` then `enter('fade')`
  from the exit handle's `finished`, the EKG blip a 3-keyframe `spring` tween, and
  **neither runs while the activity panel is closed** (`panelShown()`): anything started
  behind it asks for frames nobody sees. In a live turn a finished step's row and the line
  over the reply `enter('fade')`, what moved glides home (`turnLand()`), and nothing else
  but the figure moves. The Record pane's 3 s poll runs in `quiet()`. aux_recorder
  animates only NEW rows
  (`once('rec:'+id)`, ≤12 staggered) and its Undo flash is the `.rec-flash` class (an
  opacity keyframe on an `::after`): no JS library ever tweens a colour. The Claude
  Usage pop-out and the Vitals card count up once per open / 24h-7d switch with
  UNIT-LOCKED formatters (`fmt(final)` byte-identical to the static text); their polls
  repaint with no motion; Vitals waits until its card is on screen
  (IntersectionObserver). Onboarding motion is in the onboarding bullet.
  **Tests:** unit — `tools/tests/unit/t_anim_{runtime,tokens,glass,shell,hub,surfaces,
  popouts}.js` and `t_onboarding_steps.js` on the recording stubs in `_anim_stubs.js`
  (real GSAP and anime cannot run in the mini DOM; the real Motion 14 bundle is
  driven), plus `t_r3_vendor_{manifest,route}.py` and `t_r3_vendor_legacy_calls.js`
  (every remaining legacy Motion call site run on the real file); a suite that evals
  extracted index.html functions must carry `_chat_ui`'s ANIM_NULL/HA block.
  Real engine — `tools/tests/browser/t_anim_real.js`, `t_anim_hub_real.js`,
  `t_anim_surfaces_real.js`, `t_onboarding_real.js` (for layout and focus
  `t_side_real.js`, `t_agent_rail_real.js`, `t_overlays_real.js`; for a turn as it
  runs `t_live_turn_real.js`, `t_agent_live_real.js`): node 22+ over the DevTools
  protocol on a Playwright-cache Chromium (or `HERMES_CHROME`), each with its own
  loopback server — no dashboard, no Playwright, no model; they SKIP without a Chromium
  or the vendored files, and run.sh's browser tier reaches them only with Python
  Playwright AND a live dashboard, so run them by hand (Commands). Only Chromium has
  been measured: WKWebView/JavaScriptCore frame cost, the full-hub glass Flip, the
  optional `.anim-lite` gate (not implemented) and the design's WebKit frame probe are
  still open — the owner's manual WKWebView pass covers behaviour, not frame budgets.
- **App** — `/Applications/Hermes Assistant.app`, real Swift/AppKit WKWebView
  shell (source `app/main.swift`, rebuild `app/build-app.sh`). The window has no
  native title bar, so `HermesWebView.mouseDown` starts the drag itself from the
  band the page reports over the `hermesWindow` bridge (`dashboard/aux_window.js`);
  double-click in the band zooms. The band is ONE rectangle: the window's full width ×
  `--strip-h`, that is the sidebar's top row, its button and every `.pstrip`. **Swift tests a press
  against the no-drag list BEFORE the page hears of it, so a control in the band
  that is not listed is dead.** Nothing registers itself: aux_window.js finds what is
  really on top there by hit test (`elementFromPoint`), anywhere in the page — an open
  dialog, menu, listbox or toast whole (unless it spans the window, like first-run setup
  and the GitHub review: its ground moves the window), then every native control, control role,
  `[onclick]`, `[tabindex]` (not -1), `[data-nodrag]`, and anything in a strip with a
  pointer, text, grab or move cursor — pads each 4px and joins what touches (≤ 40
  rectangles). A new control made of none of those needs `data-nodrag`. While a menu, a
  listbox or `#cvfind` is open the whole band is the page's, so a press there closes it;
  the dimmed ground beside a pop-out or the Widget Center still moves the window, but the
  one beside a sidebar over the page is the page's (a press there closes it). The
  spot of a click in the band stays the page's for 500 ms (`TWICE`): what was pressed may be
  gone or have moved over (a Settings title, that dimmed ground), and the second press of a
  double click would zoom the window. It
  measures when
  the pointer comes within 92px of the top (always before a press), and on a click, focus,
  resize, `hermes:side`, the end of an animation, or a child of `<body>` (or an open menu)
  opening or closing: one rAF, never on the page's own repaints, and no timer but those
  500 ms; the same report is not
  sent twice. Without the bridge (a browser) it does nothing. Before the page reports,
  the top 52 px is the band, so the splash and the error page are movable too.
  **The window's buttons** sit in the middle of that bar (y 26, x 9-69 on macOS 26, 11 px
  left of the page's `#side-toggle` at x 80) because `TitleBar.apply` tells AppKit once
  that its title bar is 52 px tall (`NSWindow.titlebarHeight`, a private setter behind
  `responds(to:)`: without it they stay where the system puts them, 10 px higher).
  AppKit then keeps them and their hover areas there by itself and drops the height
  in full screen. Command-W is the Window menu's Close, with no target: the front window closes (the
  app stays in the menu bar), and in Quick Ask `QuickAskController` closes the popover, whose own
  window would only beep. Not an NSToolbar (it puts them at x 19-79 on macOS 26) and not moved by
  hand (AppKit moves them back on every resize and title change). `TitleBar.height` is
  a COPY of the page's bar height: change both or neither
  (`t_window_buttons.py`, in a window that is never shown); an entry into full screen that
  fails puts the height back itself (`windowDidFailToEnterFullScreen`).
  **What the page may ask (`enum Shell`, E108/B18):** every bridge message must come from
  the MAIN frame of the web view it belongs to (`hermesWindow` the window's, `hermes`
  Quick Ask's, the clipboard either) at exactly `DASH_URL`'s scheme, host and port; the
  splash has no origin and needs no bridge. The window shows only that origin and
  `about:blank` (the splash): a direct or `_blank` link to any other http(s) page, another port of
  this Mac and `localhost` included, opens in the browser, `Shell.fdaPane` opens System
  Settings (a COPY of `FDA_URL` in aux_messages.js: change both or neither), and
  everything else (file:, mailto:, any app's scheme, another settings pane, a frame) is
  refused without a word. A new kind of link needs an entry there AND a rebuild. In the
  window itself only a CLICKED link leaves (`navigationType == .linkActivated`): a redirect,
  or a script setting `location`, goes nowhere (the page uses `window.open`). Another
  program on port 7788 that redirected used to open the browser again with every retry; for
  the same reason a failed load is tried again after 1.5 s, never at once (`startRetry(now:)`).
  **The icon** (owner's pick, 2026-12-23) is a black disc opened by one curved cut, on warm
  off-white. `app/render-icon.swift` draws every size itself (nothing is scaled down), 32 px and
  below in a simpler drawing with a larger mark. The mark is in three places: there, its
  MARK-BODY copy in main.swift (the menu bar) and the splash's SVG path; change all or none
  (`t_app_icon.py`).
  **A page whose process died (E109)** is loaded again, 3 times in 60 s at most
  (`CrashLimit`, one each for the window and Quick Ask); then the splash says to press
  ⌘R. Quick Ask is reloaded with `loadHTMLString`, never `reload()`, which would show the
  dashboard in the popover; closed, it waits for the next opening. That load "finishes" even
  when the server is away and its scripts are missing, so `didFinish` asks for
  `window.__qaFocus` and without it (or while the page is still loading) the next opening
  loads it again: **aux_quickask.js must always define `__qaFocus`**. `pendingResumeJS`
  is kept until the page answers `true` (it has `hermesQuickAskResume` and ran it), so a
  hand-over outlives the splash, a load and a crash. **A file input needs `runOpenPanelWith`**
  (WebKit cancels it without a word otherwise): a sheet on the window, for the window's own
  page only, never Quick Ask or a frame. Suite `t_app_shell.py`: all of
  main.swift with the owner's Mac swapped out by name (`SWAP`; a new system call there
  must be added to it), real web views, a throwaway server. build-app.sh builds with
  `-target …macosx13.0`, the same as `LSMinimumSystemVersion`; CI typechecks for it. The live
  regions are mirrored to `~/.hermes/dashboard/window-regions.json` for hand checks (no
  code reads it).
  `-webkit-app-region` is Electron-only and has never worked here.
- **Versioning + self-update (2026-09-03)** — repo-root `VERSION` is the single
  source of truth; `app/build-app.sh` stamps it +
  `git rev-parse --short HEAD` into `CFBundleShortVersionString`/
  `CFBundleVersion` (and honours `HERMES_SKIP_INSTALL=1`, which CI uses to build
  without touching /Applications). `dashboard/aux_update.py` serves
  `/api/version`, `/api/update/check|status`, POST `/api/update/apply|channel`;
  the check tries GitHub Releases (ETag + 6h cache in
  `~/.hermes/dashboard/update-check.json`, ≤5s budget), then the same call with
  a token (`GITHUB_TOKEN`/`HERMES_UPDATE_TOKEN`/`gh auth token` — for a private
  repo), then `git ls-remote --tags origin`; a daemon thread re-checks at
  boot+60s and every 6h. **Release repo slug** (`_upd_repo()` in aux_update.py,
  `repo_slug()` in update.sh): env `HERMES_UPDATE_REPO` → the github.com slug
  parsed off `git remote get-url origin` → default
  `Emran05/hermes-assistant-local` (the PUBLIC repo releases are published
  from; this private working repo is never hardcoded). Channel
  `update.channel` = `stable` (tags) | `main` (origin/main, git checkouts only)
  in settings.json. `aux_update.js` renders
  ONE card into Settings › System & Data (it mounts inside `#sec-system`'s
  `.set-body`, before the shell's `[data-legacy-slot]`, or falls back to
  `#view-mind` and lets the shell's relocator re-home it — no edit to
  aux_settings_shell.js) plus a dot on the sidebar's Settings row (`#tab-mind`, seen open
  and closed). **A Settings card
  needs both** (visual audit V02/V03): its content inside a `<div class="body">`
  (that wrapper carries the card padding) and its mount inside the panel's
  `.set-body` (the flex column that spaces cards) — a card appended to the
  section itself touches its neighbours and clips its own text
  (`t_v02_settings_card_mounts.js`; aux_doctor.js still appends outside
  `.set-body`). Applying starts
  root `update.sh` DETACHED (`start_new_session`, log
  `~/.hermes/logs/update.log`) so it survives the dashboard restart
  install-services.sh performs; state in
  `~/.hermes/dashboard/update-state.json`. **Apply refuses while a chat turn
  runs** (409 `chat_busy`, from server.py's `chat_jobs_active()` by name)
  unless the body says `force: true` — the restart would drop that reply
  (E18). A check that reaches GitHub/origin but gets no good answer still
  records `attempted_at`/`attempt_signed` in update-check.json (`checked_at`
  stays the last GOOD answer — E85), and on the `main` channel a checkout with
  local commits on top of origin/main is not "behind" (E130).
  **Post-update hand-over (E29):** bash runs a script through an open fd and
  the swap gives `update.sh` a new inode, so everything after the swap used
  to run from the OUTGOING text. Now the outgoing run, right after the swap,
  `exec`s the INCOMING `update.sh --post-update` (plugins, services, gateway,
  summary) when that file carries the marker line
  `# hermes-update-post-protocol: 1` AND passes `bash -n` (else it finishes
  with its own steps, as for a downgrade to an older release); state goes over
  in `HERMES_UPD_*` env, the update-lock fd survives the exec, and a
  provisional failure state is written first. An OLDER update.sh (1.3.2 and
  earlier) still runs the new `install-services.sh` by path, which then calls
  `update.sh --post-update --from-install-services` (only when an update ran
  it: `HERMES_UPDATE_FROM=dashboard` or an update.sh parent; never from a plain
  install). `HERMES_UPD_IN_POST=1` stops any loop. A hand-run
  `./update.sh --post-update` takes the lock itself and finishes an
  interrupted update; one interrupted after the swap still reads "already up
  to date" next time, so run that by hand. `update.sh` handles both git and
  tarball installs (SHA256SUMS-verified — that catches corruption, not a
  tampered release, since the sums come from the same place — E128), refuses a dirty tree
  (`clean_tree`, right before the swap: a run that installs nothing neither refuses nor
  stashes), leaves
  `~/.hermes` DATA alone (it does write update.log/-state/-lock, the plugin
  links + `plugins.enabled`, and what install-services.sh writes — C69), and
  only PRINTS instructions when `app/` changed (a rebuild drops FDA — see the
  Message Center note; `--rebuild-app` builds it, and on an up-to-date checkout does only that).
  **The update gate (`hermes_gate` in update.sh):** right before the code is swapped, the
  hermes_version.py OF THE RELEASE COMING IN judges the Hermes on this Mac (fed to python on
  stdin; a release without the file: this checkout's own). Only a KNOWN other version (exit 3)
  stops the update, with nothing installed; "could not tell" and "not installed" are said and it
  goes on. On the `main` channel `common_history` stops before it when the local main shares no
  commit with origin/main (the public history was replaced) and names the two ways out. After the swap nothing is stopped any more: half an update is worse, and the new
  dashboard refuses chat turns by itself. The update.sh of 1.4.0 has no gate, so the update from
  1.4.0 only warns. A background model that ran and was stopped is named at the end.
  install-services.sh only warns (`HERMES_VERSION_CHECKED=1`: the caller has said it).
  **`install.sh`:** the same check before anything is changed; another version ends the run
  (exit 1) with the printed way back, and so does "could not tell" on a Mac that was never set
  up; a missing Hermes does not. It says "Done." only when, as
  far as files tell, a chat can work: 0.18 where the app starts it, config.yaml on the served
  model, that model whole on disk (`mlx-vlm-launch.py --local-ready`), the model environment,
  the services, no pause. Otherwise the headline is "Installed.
  Before the first chat, pick a model (step 3)." (normal on a new Mac), "Installed. The agent is
  paused: …" or "Installed, but whether chat works could not be checked: see the end.", all exit
  0, or "Installed, but not finished: what is missing is at the end.", **exit 3**, with one "Not
  finished: …" paragraph for each missing thing as the last lines. **A new thing chat needs must
  be added there, and to the table in docs/guide/install.md.** The model block of a config.yaml that was
  already here is never edited, only judged. `~/.hermes/mlx-vlm-venv/.hermes-ready` means that the model
  environment passed its import check (install-mlx-vlm-venv.sh writes it last; an environment
  without it is tried once). The PYTHON-LOOKUP block is the same in install.sh and
  install-services.sh: change both or neither. `install.sh` is the fresh-Mac bootstrap (seed
  `config.yaml`: only keys 0.18 reads, manual approvals, cron deny, local TTS,
  the `bg` provider, no MCP server — C119); `.github/workflows/{ci,release}.yml`
  gate syntax + home-path hygiene and build/sign/publish on a `v*` tag,
  `release.yml` only after `ci.yml` passes as a required job. **Releasing
  (`tools/release.sh`, B30; two steps since 2026-12-23):** stage exactly what
  ships (the script never stages), then `tools/release.sh [--dry-run] <ver>
  "<title>"` with the body on stdin; once CI is green on the public commit,
  `tools/release.sh --tag <ver>`. **`public/main` is ONE commit per release (owner
  decision, 2026-11-13):** the release commit's tree without the paths in
  `tools/public-exclude.txt` (read from the release itself; a line that names
  nothing there stops it), its only parent the old `public/main`, author and
  committer the noreply address in `git config release.publicEmail` (any other
  kind is refused). The private history is never pushed there: `public/main` is NOT
  an ancestor of `main`, never merge it into `main` and never push `main` to
  `public`. **NEVER push a tag to `public` by hand** (`git push public v<ver>`, `git push
  --tags public`): the tag in this checkout names the PRIVATE commit, so that one
  command publishes the whole private history and cannot be taken back; `--tag` gives
  `public` its own (and prints this warning before its first check, as step 1 does at its
  end). **The remotes are checked first**, before
  either step and again right before a push: every fetch and push address of `origin`
  and `public` is reduced to owner/name in lower case; `public` must be `PUBLIC_REPO` at
  github.com, `origin` must not be (paths on this Mac pass, for the test; `public` may not
  mix a path with GitHub). Both are asked for `main` once more right before the commit.
  **Every check runs before anything is committed or pushed:** the
  INDEX's VERSION and `## [<ver>]` CHANGELOG section, a new tag, fast-forward on
  origin, a `public/main` this checkout knows as a release (`refs/hermes-release/*`
  or the last tag's tree; else `--public-head <id>`, or the release would undo what
  was added there), a scan of exactly the public commit (every file and file name,
  binaries too, the message and the author's name: home paths, never-publish paths,
  addresses outside `EMAIL_OK`, and the words in
  `~/.config/hermes-release/private-words.txt`, which are never printed), CI's static
  checks on both trees and the strict unit tier on the PUBLIC tree. It shows the files,
  size, author and message, names each new or changed binary file (no scan reads what a
  picture shows: look at them), and you type the version (without a terminal:
  `RELEASE_CONFIRM=<ver>:<public tree id>`), then it pushes `main` to `origin` and the
  public commit by its id, no tag. `--tag` wants CI passed on that commit (`--ci-seen`:
  you looked yourself) and pushes tag `v<ver>` as an annotated tag of the private
  commit to `origin` and as a plain ref to the public commit on `public` (a tag object
  would carry the owner's address), so it names a different commit on each remote
  (`remote.public.tagOpt` is `--no-tags` in this checkout). It can be run again after
  half of it failed. **When a push was refused:** `origin/main` moved = MERGE it, never
  rebase (a rebase makes another commit of the release; `--tag` then refuses and names
  the merge that brings the noted one back). `public/main` moved = look at it, bring in
  what is needed, run step 1 again with `--public-head <id>`; with nothing staged and the
  release commit still HEAD, only `public`'s commit is made anew. A test or the installer must not need a path that is left out.
  **`--fresh-history <ver> "<title>"`** (owner decision, 2026-12-23: replace the public
  history once) is the same step with a public commit that has NO parent. It is the only
  forced push: `public`'s `main` alone, with an exact lease on the old head it showed; it
  asks for a sentence of its own; `origin` gets its ordinary push. It deletes nothing
  else: it lists the tags, branches, pull requests and releases that still hold the old
  history, for the owner to handle. The next release goes on top of the new commit. An
  install that is a git clone on the `main` channel cannot update across it (clone again,
  or `./update.sh --channel stable`).
  Test: `t_b30_release.py`, on local bare repositories; it also runs the script's own scan
  over this repository's tracked and new files, so a line the scan refuses is found there
  (build an address in a test from two strings, or add it to `EMAIL_OK`).
  **One process lock across both entry points (2026-09-10, audit A08)** —
  `~/.hermes/dashboard/update.lock` is an `fcntl.flock` reserved BEFORE spawning
  (a loser gets 409 "an update is already running") and held for the updater's
  ENTIRE run: aux_update.py passes the locked fd through `Popen(...,
  pass_fds=(fd,))`, so it survives the exec into update.sh and its children and
  the kernel releases it on exit (no stale-lock cleanup; `_upd_running()`'s PID
  flag is reporting only). A bare terminal `./update.sh` takes the same lock (fd
  9, via a python3 one-liner — macOS has no `flock(1)`), skipped when
  `HERMES_UPDATE_FROM=dashboard`; `--dry-run` is exempt.
- **First-run onboarding (1.1.1)** — `dashboard/aux_onboarding.py` +
  `aux_onboarding.js` (one `<script>` tag in index.html, after aux_update.js).
  A four-step full-viewport sheet that auto-opens when
  `~/.hermes/dashboard/onboarded` is absent and **never** when it is present.
  Asks for nothing: chip (`sysctl machdep.cpu.brand_string`), RAM
  (`_machine_ram_gb`), free disk (`statvfs(~)`, `f_bavail` — the space a
  non-root download can really use), macOS (`sw_vers -productVersion`),
  laptop (`pmset -g batt` mentions `InternalBattery`) and cores are DETECTED,
  and the model recommendation falls out of RAM. Routes: `GET
  /api/onboarding/state`, `POST /api/onboarding/apply|done|reset`.
  **The model catalog is STATIC and there is no network at request time** — the
  four entries (Qwen3.5-2B/4B/9B + Qwen3.8-27B) are FULL roster shapes (backend,
  template_args, drafter) whose ids and download sizes were verified against the
  HF API by hand (2026-09-05: 1.75/3.06/5.98/16.08 GB + the 0.87 GB MTP
  drafter); re-verify by hand if you edit them. `_onb_tier(ram_gb)` is PURE (so
  every machine size is testable without the hardware): `<16` 2B only, "chat
  only, small context"; `16-23` 4B, no bg lane; `24-35` 9B + 2B; `36-47` 27B
  *tight* + 9B (with a battery alternative of 9B + 2B); `>=48` 27B + 9B.
  **It is deliberately stricter than `_model_fit`** — the tier budgets for the
  whole running system (primary + always-on lane + OS + app + browser) while
  `_model_fit` judges ONE model, so a 4B reads `ok` on an 8GB Air and is still
  not recommended there, and the 27B+9B PAIR is tight at 36-47GB though the 27B
  alone reads `ok` from 32GB up. Don't "fix" the divergence: the per-model
  badges in the sheet ARE `_model_fit` (1.0.3 phrasing/tokens, identical to the
  model menu), shown right next to the recommendation, so the honest per-model
  verdict is never hidden. `apply` validates every field and writes ONLY through
  existing helpers — idle marker files, `set_prewarm_enabled`,
  `_cb_set_escalation`, and watchtower's own `set_master`/`set_quiet_hours` ops
  via `watchtower_post_handler` (same clamping, same lock). Roster writes are
  ADDITIVE with the full catalog shape (an `add_model`-style stub would download
  fine then load on the wrong backend with thinking on); the background lane is
  the `bg-model` file; **apply never RESTARTS the model server**; it activates
  the primary pick (`_activate_model`) only while the server is down AND the
  pick is COMPLETE on disk (weights and drafter), and says so in
  `applied.primary_active`/`primary_note` (C63). A pick whose download only
  STARTED is PENDING (2026-11-09 audit E22): `~/.hermes/dashboard/onboarding-primary.pending`
  holds two lines (the id, and active-model as it was at pick time), apply and
  state carry `primary_pending`, the sheet offers "Make it the assistant" (a
  second apply with `download:false`) once it is downloaded, and one watcher
  thread (`_onb_primary_promote`) activates it after the download completes —
  only while the server is down and active-model is unchanged since the pick
  (a menu switch since always wins; a stale pick is dropped). A failed download
  never completes, so it never activates, and the sheet shows the error and
  stops polling (known gap: on a RE-RUN, a pending pick whose download failed
  still reads "still downloading" — the state route lacks the error). On a download request `bg-model` is repointed only at a model
  that is complete or whose download really started (E111). Continue stays off
  until a real state has loaded, so a failed state read never posts defaults
  (E23). "Downloaded" = weights AND
  drafter (C70). A download is refused when free disk `< needed + 5GB`.
  **Secrets:** `telegram_configured`/`google_configured` are BOOLEANS —
  `_onb_env_has()` compares the `~/.hermes/.env` value to `""` inside the
  function and never returns, logs or stores it. `fda` is True/False/**None**
  (the Message Center's own verdict from messages.json); None means "the app has
  not reported yet" and must render as unknown, never as denied. **Load order:**
  aux files exec SORTED, so this module runs BEFORE aux_watchtower — every
  watchtower/foreign global is resolved by name at REQUEST time through
  `_onb_g()`, never captured at module load (the discipline aux_index uses).
  UI notes: the "what leaves this Mac" table is generated from ONE constant
  (`NETWORK_FACTS`) by ONE reusable function (`networkTableHTML`, `inputs:false`
  for a read-only render) — that is deliberately the seed of the Data & Network
  panel (#16), so extend the constant rather than copying the markup. Claude
  escalation is shown only when `claude_cli` is detected. Esc does nothing until
  the final step on a first run, and works everywhere on a re-run
  (`window.hermesOnboarding.open()`; a "Run setup again" row is injected into
  Settings › Overview the aux_update way — **aux_settings_shell.js is never
  edited**). The sheet lives in index.html's own document and therefore INHERITS
  the app palette — re-declaring a fifth copy of the tokens would be the bug.
  **Round 3 (ONB_VERSION 1.4.0).** **Extra-steps hook:** a module adds an optional
  step WITHOUT editing aux_onboarding.js — push an entry onto
  `window.hermesOnboardingSteps` (before or after the file loads; the array is
  adopted, never reassigned) or call `hermesOnboarding.registerStep(entry)` (refuses an
  invalid entry with one warning; a same-key entry replaces the earlier one in place;
  `hermesOnboarding.steps()` lists the live order). Entry `{key
  /^[a-z][a-z0-9_-]{1,23}$/ (not welcome|models|prefs|done), title, sub, eyebrow?,
  after:"prefs" (v1's only slot), optional:true, render(ctx)→html, wire(node, ctx),
  save?(ctx)→Promise<{err?, applied?:string[]}>, statusRow?(det)→[cls,label,text],
  summary?(ctx)→string[]}`; `ctx = {rerun, data, repaint(), setErr(msg)}`. Extra
  steps sit after prefs and before done in registration order ("Step n of m" counts
  them); `save()`'s `err` keeps the step, Skip always goes on and never calls save, a
  save still pending after 20 s counts as failed, `setErr` updates the error line in
  place (typed text survives), `applied` (≤12 lines) and `summary()` reach the Ready
  step, `statusRow` rows join the prefs step's Connections list; anything an entry
  throws is caught and logged once (a render throw shows "This step could not be
  shown."). **Models step:** `window.hermesAdvisor` is looked up at RENDER time
  (aux_advisor.js loads after this file); when `hermesAdvisor.step` exists it renders
  the models body and the sheet keeps its own action row under it, `ctx` adds
  `getPick()`/`setPick({primary, background, download_gb?, uncensored?})` (repaints only
  the action row; `download_gb === 0` = everything already local), Next awaits
  `step.save()` and stops on `{err}`, then posts the picks to `/api/onboarding/apply`
  with `ack_uncensored:true` only for an uncensored pick. No advisor, or one that
  throws, renders the legacy body. **Backend:** the state route's recommendation is
  `_adv_recommend_compat` by name (`_onb_recommend`/`_onb_tier` stay the fallback);
  `GET /api/onboarding/state?brief=1` answers the done marker alone (the per-load boot
  check and the Settings row); `_onb_known_model` and `_onb_cat()` accept `_ADV_BY_ID`
  ids (labels, RAM, the background fit check); apply's uncensored gate is in the Model
  advisor bullet. **Motion (§8.9)** goes through `HA()` only: `sequence('onb-open')` on
  open, `sequence('onb')` + `words(h1)` ONLY on a step change, a count-up on the Ready
  figures, nothing on toggles or the 2.5 s download poll; the CSS keyframe entrance is
  gone. Tests: `t_onboarding_steps.js`, `browser/t_onboarding_real.js` (CDP on the real
  libraries, no Playwright); `browser/t_onboarding_ui.py` needs Python Playwright and
  answers the step modules' scripts with 404 so its legacy assertions stay
  deterministic.
- **Trust made visible (1.1.3)** — backlog #15/#16/#17: the three places the
  product asked to be believed without showing its work.
  **(a) Data & Network card** — `dashboard/aux_network.js` (one `<script>` tag
  in index.html, AFTER aux_onboarding.js). **A module cannot register a new
  Settings panel id**: `aux_settings_shell.js` builds its list and its fourteen
  panels ONCE from a `PANELS` array captured in its IIFE, `ensureShell()`
  early-returns on the second call, and `window.SETTINGS_PANELS` is a read-out,
  not a hook — so this is a CARD, the last one in **Settings › Connections**
  (its place is the shell's `CARD_ORDER`). It mounts DIRECTLY into
  `#sec-connections` and, unlike aux_update.js, **never falls back to
  `#view-mind`** — the relocator sends an unknown id to sec-system, which is
  right for the update card and wrong for this one. Content is
  `hermesOnboarding.networkTableHTML({prefs, inputs:true, last})` over the SAME
  `NETWORK_FACTS` the first-run sheet uses, so **adding an egress path means
  adding one row to that constant** and both surfaces update; the sheet's table
  CSS was extracted into `netCSS(scope)` (exported) and is emitted here
  re-scoped to `#mind-extra-network`, so markup and styling cannot drift apart.
  The toggles are the EXISTING switches (`setClaudeEscalation()` →
  `/api/claude/escalate`; `POST /api/watchtower {op:"set_master"}`), optimistic
  with revert, and the card listens to `hermes:claude-escalation` so the model
  menu, the Bridge panel and this card never disagree. **NETWORK_FACTS has 20
  rows** (C52; HF whenever a model start finds files missing, the 6-hourly web-search probe, the gateway,
  Edge TTS and Apple's speech model included). Two are Hermes Agent's own requests, not the
  dashboard's: `hermes_agent` (its update check and the public model lists) and
  `command_check` (its command scanner **tirith**, `~/.hermes/bin/tirith`: downloaded once from
  GitHub, a list of known threats about once a day, and for a command that installs a package
  its name and version to OSV.dev, deps.dev and ecosyste.ms; the commands stay here;
  `security.tirith_enabled: false` ends the check too) — re-read both on a Hermes upgrade.
  `sandbox` stands right after `agent_tools`. `agent_tools` is the widest path: the agent's own terminal
  (`curl`, git, pip, the `claude` CLI…), browser tools and web extract, inside
  a turn, with no switch — Hermes asks only before commands it classes as
  risky, never about a plain `curl`. The rows also state the real cadences
  (watch rules poll Yahoo Finance and CoinGecko every 5 minutes while News is
  on and a price rule exists — E84) and that GitHub's notices ignore both
  masters (E77). A switchless row may carry an `off` how-to — keep it as short
  as the others or the Switch column overflows (see Table fit). **"Last outbound" is evidence, not status**: `GET
  /api/network/last` (`aux_network.py`, file reads only) gives per fact id when
  a request really LEFT the Mac (update check, intel `updated`, Telegram
  deliveries, spawned `claude -p` rows by caller, Google); absent = "not
  tracked", null = "no record"; the card re-reads on mount and visibilitychange
  (C72). The lede and footer claim only what the table covers (no
  "everything Hermes sends" / "Everything else runs on this Mac" any more —
  E25), then a read-only "What stays local" list (inference, index, chats,
  notes, recorder). **Table fit:** the
  Settings panel is ~700px and this card adds a fifth column — the sheet's own
  min-widths plus the nowrap row header come to 732px of intrinsic minimum
  against 673px of room, and `.onb-tablewrap{overflow-x:auto}` then silently
  scrolls the **Switch** column out of view. A `max-width` on the table does
  NOT fix that (table-layout:auto overflows a max-width below its minimum);
  relaxing `tbody th` to `white-space:normal` and the When/What `min-width` to
  0 **in the card scope only** does. **Since the 2026-11-12 visual fixes (V01)
  the card no longer draws columns at all:** in the card scope each `tr` is a
  two-line grid (name, "Last outbound" and the switch on top in a fixed 132px
  track whose text wraps; When and What side by side under it), the `thead` is
  visually hidden, and `tableRoles()` in aux_network.js puts explicit ARIA
  table roles on the same elements after every render (WebKit drops table
  semantics once the parts change `display`). `networkTableHTML()`'s markup is
  unchanged and the first-run sheet stays a real four-column table; the shared
  `netCSS` only lets a switchless row's how-to wrap.
  **(b) Per-model details** in the model menu (`.mmi` rows, index.html) —
  context / thinking / backend / drafter / RAM / download size / lane as a
  `<dl>` behind a 40×40 "Details" chevron. The panel is a **SIBLING after
  `.mmi`**, never a child, so expanding does not change the row's height
  (measured identical collapsed and expanded); open rows live in a module-level
  `mmOpen` Set because `loadModels()` rebuilds the menu every 30 s and would
  otherwise collapse what the user just opened. `ctx` (262144 for the whole
  Qwen3.5/3.8 family) is a ROSTER field on `_SEED_MODELS` + `_ONB_CATALOG`, not
  a served one — the menu must answer "how big is its context" for a model that
  is not loaded, and asking the model server would wake it.
  **(c) Download estimate before confirm** — `models_payload()` gains
  `download_gb` per row and `disk_free_gb`/`disk_headroom_gb` once.
  `_model_download_gb()` measures the on-disk snapshot when the model is
  COMPLETE (`_dir_size_gb` uses `os.stat`, which follows HF's blob symlinks —
  `lstat` would report ~137 bytes per shard), main repo plus a separate-repo
  drafter; a PARTIAL download is deliberately not measured (it would understate
  the pull still to come) and falls back to the onboarding catalog's verified
  `size_gb + draft_size_gb`, resolved through `globals().get("_ONB_BY_ID")` at
  call time. 300 s cache. `_disk_free_gb()` is `statvfs(~).f_bavail` in GiB.
  The menu quotes "~17 GB download · 412 GB free" in the confirm and refuses
  with `data-disk="short"` + a `--bad` reason line when
  `free - download < 5 GB`; **`download_model()` enforces the identical rule**
  (`{"ok": false, "error": "not enough free disk"}`) because the route is
  reachable from curl and Quick Ask. Unknown size or unknown free space never
  refuses — same fail-open rule `fit` follows. `_model_fit` is untouched.

- **Model advisor (round 3, `docs/plans/model-advisor-2026-10.md`)** — "what fits
  this Mac, for what you use it for". aux files exec SORTED, so `aux_advisor.py`
  (ranking, answers, routes) is the FIRST aux_*.py to run, BEFORE `aux_advisor_hw.py`
  (detection + estimator): every cross-module name is resolved at CALL time (`_adv_g`
  / `_advhw_g`); shared names are `_adv_*`/`_ADV_*`, private ones `_advr_*` /
  `_advhw_*`, and `t_advisor_hw.py` fails if any other module defines a name
  aux_advisor_hw.py defines.
  **`aux_advisor_hw.py` — no routes, threads, writes or network; never wakes a
  model.** Detection runs sysctl/ioreg/pmset/system_profiler/sw_vers by ABSOLUTE path
  through `_adv_run()` (3-5 s timeouts; the module-level `subprocess`, so harnesses
  stub it), no sudo; every parser is pure and total, and a fact it cannot read is None
  plus a `source`, never a raise. The SPHardware parser is a WHITELIST (the serial
  number, platform UUID and UDID never leave it). GPU budget precedence:
  `iogpu.wired_limit_mb` > 0, then the Metal probe (stdlib ctypes in a `python -I -c`
  child, 2 s, env = PATH only; it creates a Metal DEVICE, never a model — 51.84 GiB =
  0.81 × RAM on this Mac), then an assumed 0.75 × RAM at ≥36 GB / 0.66 × below; a
  FAILED probe is retried on `bust` and at most every 10 min, a good answer is final. Any other static fact a timed-out or failed command left blank is retried the same way (Re-check / `bust`, ≤ every 10 min) instead of being kept until restart (2026-11-09 audit E94; a permanently failing `system_profiler` costs one slow `_adv_hw()` per 10 min).
  Static facts are cached per process, keyed on `kern.boottime` +
  `iogpu.wired_limit_mb` (key re-read ≤ every 60 s); dynamic ones (power, thermal,
  disk) expire after 60 s. A cold `_adv_hw()` holds one lock (~0.3 s + ≤2 s probe):
  call it once per request, never in a loop. **Plan limit** = min(`MLX_SOFT_GB` − 2,
  GPU budget, RAM − reserve), soft from the real `_mem_ceilings` by name, reserve 6 GB
  at ≥24 GB, 4.5 at ≥16, else 3.5 (soft wins ties); verdict fits ≤ 0.85 × limit,
  tight ≤ limit. `_adv_apc_entries` mirrors mlx-server.sh / mlx-server-bg.sh
  (`t_advisor_hw.py` parses both — change all three or none). `_ADV_CHIPS` (38 rows) is
  DATA: llama.cpp #4167 pp512/tg128 + bandwidth, `e_chip`/`p_index` relative to the
  reference M5 Max 40c (a test recomputes them). `_ADV_FACTS` (11 ids) holds exact HF
  byte counts and config numbers read by hand on 2026-10-26; facts never CURATE a
  model — only the seeds, `_ONB_CATALOG` and `_ADV_EXTRA` do. Units: memory GiB,
  downloads decimal GB, bandwidth decimal GB/s. Every estimate carries
  `estimate:true`, a `basis` (measured-here | reference | formula), the substituted
  `formula` and a `range` (±10% measured here, ±15% on the reference chip, ±25% for a
  measured chip row, ±40% for a scaled row or an assumed constant — the 2B, 4B,
  35B-A3B and uncensored-27B speed constants stay labelled assumptions until the AC
  calibration). "Measured here" = medians (n ≥ 5) from this Mac's own model-server
  logs through aux_context's `_cx_rows`, read only when `hw.local`; the setup-prompt
  size S is the newest cold read of a STREAMED conversation turn ≤ 32,000 tokens (a
  pasted document or the compression summariser must never become S). MTP multipliers
  only where measured (stock 27B: chat 1.56, code 1.92, agent 1.74); an unmeasured
  drafter gets 1.0. `tools/bench/advisor_calibrate.py` reads logs only (refuses on
  battery, in CI and in the unit tier; writes nothing; procedure
  `tools/tests/ac/advisor-calibration.md`). The golden fixture
  `tools/tests/unit/fixtures/advisor_golden.json` is regenerated only after a
  DELIBERATE constant change (`t_advisor_estimate.py --write-golden`, review the diff).
  **`aux_advisor.py` — ranking, answers, routes.** It ranks what the estimator says
  over `_adv_catalog()` (seeds, then `_ONB_CATALOG`, then `_ADV_BY_ID`; ids with
  facts): every primary × background lane in {none, 9B, 4B, 2B}, the lane strictly
  smaller, offered only at ≥ 24 GB, and a plan with a lane must FIT. **The lane counts
  as running only when it can run** (`_advr_lane_runs`, files only: a
  `model-start-ok-bg` token, or an mlx-bg.log written in the last 48 h and not followed by a
  Stop — E95);
  otherwise the result's `lane {running:false, optional}` names the lane that would
  fit next to the Recommended primary and a note says where to start it. Exclusions, first
  match wins: memory > vision > small (agent quality < 4, code < 6) > slow (< 6 tok/s
  at the turn or a cold setup read > 180 s). Priorities weigh quality vs speed
  (faster 0.30/0.70, balanced 0.55/0.45, best 0.80/0.20); on battery the weights ×0.75
  and battery 0.25. **Recommended = the best VERIFIED usable recommendable plan, else
  the best usable recommendable one** — usable = fits at ≥ 8 tok/s in a typical turn;
  recommendable = never uncensored (owner decision D4), and a `role: alternative`
  build (the stock 35B-A3B) only once a drill verified it (D3); a `role: lane` one (Muse) is
  no plan's assistant at all; verified = the facts'
  reference drill or a LOCAL drill record in promotion.json (a pass ≥ 5/6 adds it, a
  fail removes it) — the roster's own `verified` is NEVER read. Relaxation docs → code
  → agent while nothing usable survives, always stated in the notes. Alternatives: ≤ 2
  stock plans with different primaries, plus ONE uncensored plan only when
  `uncensored` is a use AND the acknowledgement is STORED. "What you run now" is
  always evaluated. Answers live in settings.json **`advisor`** `{uses, priority,
  power, uncensored_ack, saved_at}`, written only by `POST /api/advisor/answers`
  through `settings_update` (merge, strict types; a failure inside the lock writes
  nothing; `uncensored` in uses needs the ack; `{uncensored_ack:false}` always revokes
  and drops the stored use) and NOT exported by Config-as-Code (`CFG_SETTINGS_ALLOW`
  lacks it). Routes: `GET /api/advisor/state` (`?bust=1` re-checks detection), `GET
  /api/advisor/rank?uses=&priority=&power=` (never writes; it cannot assert the ack, so
  it answers `needs_ack:true`; both GETs carry `models`, the primary-lane estimate of every
  catalog model, in `rank` for the turn that was ranked), `POST /api/advisor/answers`. A
  guarded models_payload
  rebind (`_adv_wrapped`) adds per-row `advice` and a top-level `advisor`, cached 30 s
  as `_widget_cache["adv_advice"]` (dropped on a POST), one `_adv_hw()` per build, no
  port probe, never raises; `fit` stays `_model_fit`'s.
  `_adv_recommend_compat(ram_gb, downloaded)` returns `_onb_recommend`'s exact keys plus
  `advisor` and falls back to `_onb_recommend` whenever the advisor cannot answer.
  `_ADV_EXTRA` is empty today (both MoE ids are seeds; froggeric's Heretic has facts
  but is not curated, D4(b)); `_ADV_BY_ID` is consulted by name by
  `_curated_model_ids`, `add_model` (never stores `verified`) and `_catalog_dl_gb`.
  **`aux_advisor.js` → `window.hermesAdvisor` `{v:1, step, mountCard, explain, fmt,
  ackText, sync, openFold, failed}`** (script tag right after aux_evals.js): the
  onboarding "models" step body
  (one `GET /state` per page life; re-ranks through the pure `GET /rank`, debounced
  150 ms, replace only `.adv-res`, so focus survives); the Settings › Models
  card `#mind-extra-advisor`, FIRST in `#sec-models` (`CARD_ORDER`; never
  `#view-mind`); and a guarded
  `modelDetailsHTML` wrapper (`__adv`) adding "Speed here", "First reply after wake",
  "Memory with cache" and "Advisor" to the model menu's Details — TEXT ONLY (the menu
  lives in the sidebar's `<header>`; refusals stay `fit==='no'` + disk-short). Uncensored rows carry
  `data-uncensored="1"`, the Uncensored chip, "no refusals — the approval gate is the
  only brake" and "unverified until drilled" while `verified===false`; `onModelClick`
  asks ONCE (the switch and the acknowledgement together, quoting the server's ack
  text) and keeps the 409 → confirm → one-retry fallback. The questionnaire's
  uncensored use never turns on before the acknowledgement is STORED. Motion: only
  `HermesAnim.enter` after the owner's own change.
  **The Settings card is a table of the models on this Mac** (here, downloading, or a
  download that failed): tokens per second, memory, first reply (`~` = not measured here),
  at most one tag (Uncensored always wins the place), what changes the row's meaning on a
  line of its own, and one button. Its rows are read from the live model menu
  (`.mmi[data-id]`), so the list costs no request. [Use] and [Retry] go through
  `onModelClick` with the LIVE row's `data-*`, never a switch or download of their own.
  **`onModelClick` answers `true` only when a switch began, the reason as a string when a
  download did not start, and otherwise `undefined`** (the full-disk refusal included: it
  has its own toast). Under the rows, the Background jobs line (Background lane bullet).
  The last line, "Find another model",
  is a fold (`#advisor-fold` plus the Hugging Face card): the three questions, stored only
  on "Use these answers" (leaving the page drops what was only tried out; every ranking
  carries the answers it was `asked` for, and one that is not for the saved answers is asked
  for again there, `rankedFor()`); the plans that
  still offer something (an uncensored one only while the acknowledgement is stored), with buttons that act only on their own click (Download behind
  `confirm()`; "Use … as background lane" through `/api/onboarding/apply`; "Add to model
  menu" only while a model of the plan has no row there) and a figures line that leaves out
  what its `why` already gives; the search; and "How this is worked out" (`#advisor-how`:
  what runs now, this Mac, the memory limit, the sums, Re-check with "Last analyzed h:mm
  AM/PM"). What failed inside the closed fold is said on that line;
  `hermesAdvisor.failed(key, text)` is how another card puts its own failure there (`""`
  takes it back). Tests: `t_advisor_rank.py` (GOLDEN,
  11 machines × 6 profiles; `--print-golden`), `t_advisor_routes.py`,
  `t_advisor_switch_gate.py`, `t_advisor_ui.js`, `t_settings_models.js`, `t_models_table.js`,
  `browser/t_advisor_ui.py` (Playwright,
  else a stdlib CDP driver, else SKIP).
  **Uncensored gates (server-side, strict boolean, fail closed):** `POST
  /api/models/switch` to a row `_roster_uncensored` (or the advisor facts / extra)
  marks uncensored answers **409** `{ok:false, needs_ack:true, error:"uncensored_ack",
  id, label, message, ack_text}` unless the body carries `ack_uncensored: true` (any
  other value, null included, is a 400) or settings.json `advisor.uncensored_ack` is
  exactly `true`; an unreadable settings file means no ack. `_switch_ack_refusal`
  (server.py) is the check; `switch_model()` itself is ungated, so wake/resume, the
  config import's `apply_active` and the drill's temporary swap can still load one
  (known, by design). `POST /api/onboarding/apply` refuses an uncensored primary OR
  background pick the same way (`_onb_ack_gate`; 409 with NOTHING applied, 400
  `bad_ack` for a non-boolean) — it reads `_roster_uncensored` ∪ `_adv_is_uncensored`
  directly because `t_advisor_switch_gate.py` pins server.py as the only file naming
  `_switch_ack_refusal`, so a new uncensored source goes into both gates or neither.
  The stored ack is global and one-time, and any same-uid process (the agent's
  terminal included) can POST it — the approval gate stays the only brake.
  **What the advisor never does (design §8.4):** no auto-switch, auto-download or
  auto-activation; no restart of either lane; no write to `model.context_length`,
  idle-suspend or the prompt profile (it only suggests); no probe of
  :8080/:8081/:9119 (no `model_online`/`bg_online`/`mlx_admission`); no new egress
  (no NETWORK_FACTS row). Its only write is settings.json `advisor`.
- **GitHub sandboxed changes (round 3, `docs/plans/github-sandbox-2026-10.md`)** — the
  agent works on repositories the owner connected only inside a local sandbox, and
  only as a change REQUEST the owner reviews. **The agent never holds the token.**
  `dashboard/gh_api.py` + `dashboard/gh_git.py` are stdlib sibling modules (imported
  like permissions.py); `aux_ghchanges.py` (pipeline) sorts before `aux_github.py`
  (connector), both before aux_needsyou/aux_network/aux_watchtower, so every
  `_gh_*`/`_ghc_*` and foreign name is resolved at CALL time.
  **Connector (`aux_github.py`, `gh_api.py`).** Only a FINE-GRAINED `github_pat_`
  token is stored (classic `ghp_`/40-hex and app tokens are refused), and only after
  the SCOPE WALL passes: a token that can administer, read secrets/variables, add
  webhooks, run Actions, read or add the account's SSH, GPG or SSH-signing keys
  (`/user/keys`, `/user/gpg_keys`, `/user/ssh_signing_keys` — E50) or reach
  unlisted repositories is refused and NOTHING is
  written (its probes write a tiny unreferenced `hermes-probe` blob to each connected
  repo, and TRY one on up to three public repos per owner, for at most two owners, it
  did NOT connect — that write lands only if the key can reach them, which refuses the
  key; disclosed in NETWORK_FACTS). **`write_reach` is a sample, never a proof
  (E08):** new connects store only `sampled` (a sampled public repo refused the
  write) or `unchecked` (nothing to sample — itself a warning finding); an
  older store's `contained` is reported as `sampled`; the status payload
  carries top-level `write_reach` + a plain `write_reach_note`, and the card
  warns whenever it is not proven. Store `~/.hermes/dashboard/github/` (0700): `credential.json` (0600),
  `state.json`, append-only `ledger.jsonl`, `changes/`, `mirrors/`. The token is NEVER
  in a response, log line, recorder row, state.json, settings.json, config export,
  argv, remote URL or `.git/config`: it reaches git only as `_gh_git_env()`'s
  `GIT_CONFIG_COUNT`/`GIT_CONFIG_KEY_0`/`GIT_CONFIG_VALUE_0` extraheader triple for ONE
  network call, and HTTP only as an Authorization header to the resolved API base;
  every surfaced upstream string goes through `gh_api.scrub()`. The REST client never
  follows a redirect and fails closed on 5xx, timeout, rate limit or redirect;
  `HERMES_GITHUB_API`/`HERMES_GITHUB_GIT` are honoured only with
  `HERMES_TESTS_OFFLINE=1` AND a loopback/file:// value. Not in Keychain, deliberately
  (a `security`-created item answers the agent's terminal without a prompt; real
  isolation waits for F05's signed-app ACL). Routes: anyone — `GET
  /api/github/status|ambient|create_url`, `POST /api/github/pause {paused:true}`,
  `/repos {op:remove}`, narrowing `/settings`, `/disconnect`, `/revoke`; OWNER-ONLY
  (each handler 403s when `ctx.nonce_ok is False`; `_gh_route_gated` is registered in
  `ROUTE_OWNER_GATES` for F05) — `/connect`, `/repos {op:add}`, `/check`,
  `/drift/ack`, widening `/settings`, `/pause {paused:false}`. **Pause asymmetry:**
  whatever REDUCES capability needs no proof of owner, whatever widens it does —
  so `remove` needs no owner proof either, and a removed repository is no longer
  checked (an agent that removes rows hides later drift or an Actions
  permission there; holds already set, ledger and drift rows survive). Holds
  (expired, unauthorized, forbidden permission) pause writes and cannot be switched
  off by hand (409 `held`). A hold records its CAUSES and is cleared only when
  a check re-observes each cause gone (or by a reconnect); `expired` is never
  stored — `_gh_holds()` computes it from the key's expiry (E51). **A renamed
  or transferred repository (a 3xx on its read) is marked `moved`** instead of
  raising a false "reaches a repository you did not list" hold; `remove`
  DROPS the row (freeing its slot — only active rows, listed or enabled and not removed, count toward the 10: `_gh_row_active`) and
  deletes its mirror, and `forgotten` remembers the removed ids for the reach
  check until the next connect (E07, E53). **Disconnect and revoke delete
  every mirror** (answers carry `mirrors_deleted`/`mirrors_left`/
  `sandboxes_kept`/`cleanup_note`; the sandboxes are the owner's and are kept —
  E09). Owner
  decisions fixed in code: `ping_on_push` and `draft_prs` are always true,
  `max_pushes_day` ≤ 10 (`GH_LIMITS`: 10 repos, 200 files / 5 MB / 2 MB per file / 1 MB
  diff, 2 GB repo, 24 h pending TTL, 3 requests per repo per 10 min). A repo whose
  workflows read secrets on a `hermes/*` push (`workflow_run` counts), or whose
  workflows cannot be read, cannot be enabled. **The 6-hourly check is GET-only**
  (first look 90 s after start; no write reaches GitHub): protection, expiry,
  read-only permission probes, private reach, CI, and DRIFT — a `hermes/*` head the
  ledger did not write gets ONE summary Telegram notice per repository per check,
  sent after `_GH_NET_LOCK` is released (E54). A failed check is retried on a
  back-off of 10, 20, 40… min capped at 6 h (`check_fails`,
  `GH_CHECK_RETRY_BASE`), and a rate-limited workflow read no longer wipes a
  repository's workflow verdict (E52). Drift and push notices ignore the
  watchtower masters (`GH_SECURITY_NOTICES_IGNORE_MASTERS`, E77).
  **Ambient GitHub access** (gh login, git osxkeychain/store/gh helpers, SSH keys, env
  token names) is DETECTED and shown with exact commands for the owner, never changed:
  `gh` is never executed, `security find-internet-password -s github.com` runs without
  `-g`/`-w`, a credential helper's value is reduced to its kind. Only a plain GET
  `/api/github/status` or `/api/github/ambient` may run those local probes (5-minute
  cache; mutating routes answer `ambient: null` until one has); `GET
  /api/github/status?scan=0`, which the UI's poll and the onboarding step send, never
  does. The status payload carries `pending_ids` (≤ 50, newest first) for the UI's poll.
  **Change pipeline (`aux_ghchanges.py`, `gh_git.py`).** Two git stores, ONE trusted:
  the dashboard-owned bare mirror `~/.hermes/dashboard/github/mirrors/<owner>__<repo>.git`
  (its config regenerated from a template before EVERY git call and compared
  with it after: a config changed mid-call is tampering — `gh_git.GitTampered`,
  reported through `gh_git.TAMPER_HOOKS` — and every git transport is pinned
  in the hard flags (`protocol.allow=never`, https always, file only where
  allowed, every per-protocol key set) (E56; a writer that restores the bytes
  before the compare is not detected);
  alternates/commondir/grafts/shallow/info-attributes deleted; `gc.auto=0`, but
  PRUNED: over-limit content is refused 413 `too_large` BEFORE anything is
  snapshotted, a pending/pushing change pins its commit with
  `refs/hermes-hold/<change id>`, and objects a blocked, rejected, withdrawn or
  expired change left are removed with `git prune --expire=now` — E09) and the agent's clone
  `~/HermesSandbox/github/<owner>/<repo>` (dead pushurl `hermes-no-push://…`,
  `credential.helper=`, hooks and ssh off). **The dashboard never runs git with the
  sandbox's `.git`**: it reads only the work tree's files, through a separate
  `GIT_INDEX_FILE` in the mirror. Every git call gets an env built from nothing
  (`PATH=/usr/bin:/bin`, empty HOME, no system/global config) plus
  `gh_git.hard_flags()`; file:// only in the unit tier or to clone our own mirror.
  **The parent is GitHub's API truth, never a local ref** (`rev-list <commit> --not
  <parent>` must be exactly `[commit]`). One push shape,
  `<sha>:refs/heads/hermes/<slug>` (hermes/* only; no force, no tags; slugs
  main/master/head/trunk/default and the default branch's name are refused); retract
  is a `--force-with-lease` compare-and-swap deletion, allowed only while the ledger
  head, GitHub's head and the change's sha all match. **§3.4 checks** (`C-*`, at
  request time): known-secret canaries (secret-keyed `.env` values, serve-token,
  messages-token, the Google token/client secret, `auth.json`, `mcp-tokens/*.json`,
  the GitHub key; raw, base64 at any alignment, hex, URL-encoded; in content, title,
  slug and file names) and PEM blocks are HARD blocks — `.env` values are parsed
  the way python-dotenv parses them (`_ghc_dotenv`: an inline `# comment` cut,
  quotes and escapes, multi-line values), the raw remainder of the line kept
  as a canary too, and a parser failure falls back to the old reading, never
  to fewer canaries (E06); vendor-shaped values are
  warnings that need a tick (aux_convos' regexes by name — missing means FAIL CLOSED);
  workflow paths, gitlinks, the size limits and push-exposed CI block; hidden unicode
  is marked `⟦U+XXXX⟧`; a public repo needs a strict `confirm_public:true`, and
  decide re-reads the visibility from GitHub (`_gh_repo_visibility_fresh`, by
  name) and answers stale when it changed (E55); @mentions
  are neutralised outside text that is certainly code (an @ counts as part of a
  URL only where GFM really autolinks it; `_@user_` and a non-ASCII neighbour
  are still mentions — E60), and PR text keeps its leading indentation (E59).
  **Content the diff cannot show needs a tick (E02):** every file git calls
  binary is a `C-binary` WARN (never `info`); one that is mostly text (≤ 5%
  undecodable/control characters with NULs left out, `GHC_TEXTISH_BAD`) is
  still line-scanned and carries `files[i].text_preview` (a `--text` patch) +
  `text_preview_truncated`, the check carrying `preview`/`preview_truncated`,
  and a file that was TEXT before says so (`was_text`). **`C-longline`** warns
  on an added line over `GHC_LONGLINE` (400) characters or holding a run of
  `GHC_WS_RUN` (40) blank characters / `GHC_WS_COLS` (80) columns before more
  text — every Unicode space, the braille blank and the Hangul fillers count,
  hidden characters inside a run do not end it. The change carries
  `diff_lines` and `diff_truncated`. An edited body over `GHC_BODY_MAX` (8 KB
  after cleaning) is refused 422 `body_too_long` at decide, never cut. A decision carries the change's
  **digest** (repo, target ref, parent, tree, title, body, acks, confirm_public);
  anything else is 409 stale. **Decide re-runs Pause/holds, the Trust tier and
  the daily push budget AFTER taking `_GH_NET_LOCK`** (`_ghc_decide_gate`; an
  approval may wait up to `GHC_NET_WAIT` = 90 s there, and push rows are only
  appended under that lock, so the budget read is exact — E05). **The ledger
  push row is appended BEFORE the push, under
  `_GH_NET_LOCK`**, and compensated (a `ref_delete`, or a push row whose change id ends
  `:undo`, which the push budget skips) when the push provably did not land — so the
  drift check never flags Hermes itself. A change left in `pushing` by a
  restart is settled by `_ghc_reconcile` (under the lock, before a decide or
  retract): GitHub's head is read and the compensating row written when the
  commit never landed (E57; an interrupted push still uses one of the day's
  ten). A successful retract marks every earlier pushed change on that branch
  retracted too (E58); a retract whose mirror is missing builds an empty one
  first (else 503 `mirror_unavailable`). Pushes open DRAFT PRs, ≤ 10 a day, with a
  Telegram notice per push. Fail closed: no Flight Recorder → 503 (a reject alone does
  not need it). Rates also cap GitHub reads at 30 per repo per 10 min. Finished change
  files are kept 30 days, ≤ 300. Trust class **`github-write`** ("GitHub pushes & pull
  requests", the 19th, floor ask). Exports `_ghc_pending`, `_ghc_cancel_all`,
  `_ghc_cancel_repo`, `_ghc_last_push_ts`, `_ghc_delete_mirror(owner, repo)`,
  `_ghc_delete_all_mirrors()`, `_ghc_reconcile(full=None, net_held=False)`. **B02: decide/retract are OWNER-ONLY by a
  SPEED BUMP, not a boundary** — `_ghc_from_dashboard` wants a PRESENT allowed
  `Origin` equal to `Host` plus `Sec-Fetch-Site: same-origin`, read from the new
  `RouteCtx.headers` slot (a lower-case copy, first occurrence wins); any same-uid
  process can forge both until F05's app-held nonce. `decide {decision:"reject"}` and
  `withdraw` are ungated (they only reduce capability). Meanwhile the bounds are the
  token's scope and expiry, hermes/* only, draft PRs, the push budget (held
  under the lock since E05), the per-push Telegram notice and the drift detector. The PR footer names this Mac's host name
  (visible on a public repo).
  **Agent surface.** The agent reaches GitHub only through the skill
  `skills-snapshot/autonomous-ai-agents/github-sandbox/` (SKILL.md +
  `scripts/gh-sandbox.sh`: status, prepare, refresh, request, changes, withdraw — six
  routes, JSON built with `json.dumps` and sent on stdin, no Origin header). **Nothing
  syncs or installs it** (install.sh installs only plugins, and `.gitattributes` marks
  skills-snapshot/ export-ignore, so a release tarball lacks it): copy it to
  `~/.hermes/skills/` by hand (deploy checklist). No skill or script under
  skills-snapshot may name decide, retract, connect, drift/ack or pause off
  (`t_gh_gate.py` scans for it). **The `[context]` line:** aux_github.py wraps
  `access_preamble(user_text="")` and INSERTS `_gh_preamble_line()` right after
  server.py's local-index line (`_GH_PREAMBLE_AFTER`, the last STABLE line) — never
  after the volatile tasks/calendar/memory/clock lines (APC prefix cache);
  disconnected or unprepared, the preamble is byte-for-byte server.py's; cached on the
  stat of credential.json + state.json and a 300 s TTL. **If the local-index line's
  opening words change, update `_GH_PREAMBLE_AFTER`** (the fallback, just before the
  first volatile line, is correct but less precise). **approval-gate additions are
  TRIPWIRES and defence in depth, NOT a boundary** (string matches: encoding, a script
  written first or a renamed remote evade them, and the terminal can still `cat` a
  0600 file it runs as the owner): class `secret` hard-blocks `read_file`,
  `search_files` and MCP read tools on `~/.hermes/dashboard/github/**` in every path
  form, and a search rooted at `~/.hermes` or `~/.hermes/dashboard` (search tools skip
  hidden folders only below their root); class `sandbox-git` ASKS before a write inside
  any `.git` under `~/HermesSandbox` (it sorts before `git`, so a `git` allowlist key
  does not pass it); terminal/execute_code/process tripwires hard-block (never ask,
  ignore `command_allowlist`) under the keys `github:decide`, `github:retract`,
  `github:connect`, `github:unpause`, `github:drift-ack`, `github:credential`,
  `github:gh-token`, `github:credential-fill`, `github:keychain`, `github:push`. Every
  `mcp_*` tool now passes through the gate. **Needs-you `github` source:**
  `_ny_collect_github` consumes `_gh_attention()` (hold/drift → now, an expiring key →
  today, open_to `connections`) and `_ghc_pending()` (each pending change → today,
  open_to `#github-review=<id>`), file reads only, absent while disconnected (in
  aux_needsyou.js, Open calls `hermesGitHub.openReview(id)` / `openCard()`, falling back
  to setting the hash / the Settings-shell opener); ids
  `github:attn:<id>@<since>` / `github:change:<ghc-id>` (long ones hashed); hold/drift
  rows bypass the VIP rule for `now` by the owner's mapping (the five-item cap still
  applies), and `_NY_MODEL_SKIP` keeps EVERY github row out of the optional model pass.
  NETWORK_FACTS rows `github_repos` and `github_push` (their last-outbound comes from
  `_gh_last_read_ts`/`_gh_last_push_ts`).
  **UI (`dashboard/aux_github.js`, one `<script>` tag after aux_network.js) →
  `window.hermesGitHub` v1** (`openCard()`, `openReview(id)`, `closeReview()`, plus the
  pure `connectHTML`/`gate`/`decideBody`/`markHidden`/`ghUrl` the tests drive; guard
  `window.__auxGitHub`). Every call is a same-origin `/api` route; nothing in the page
  talks to GitHub. Four surfaces: **(a) its own page, Settings › GitHub**
  (`sec-github`, the card `#mind-extra-github`; Connections keeps one line that leads there,
  `#set-gh-line`; the server's sentences name this page). Top to bottom: account and what
  Hermes may do now, what needs attention, waiting for review, repositories, recent pushes,
  Pause, then four folds (Key, Protect the default branch, Other GitHub access, How this is
  protected). **Whatever is wrong stands outside every fold**, and a list that could not be
  read never says "nothing". A redraw keeps the row under the pointer where it is
  (`placeOf()`). Not connected it says so first and is the connect wizard — ONE
  component (`connectHTML` + its wiring) shared with the onboarding step: "Open GitHub to
  create the token" opens the prefilled `create_url` INSIDE the click (WebKit lets
  `window.open` through only while the click is handled, so the URL is fetched when the
  pointer reaches or focuses the button; a cold first press may need a second), then
  "Check token". Connected: account and expiry, Update key, Pause (strict boolean), Check
  now, Disconnect / Revoke now (behind `confirm()`), repositories with protection/CI chips,
  Enable and Remove (behind `confirm()`), sandbox paths (Show in Finder only inside a
  folder granted in `/api/access`,
  through `/api/files/reveal`), the recommended ruleset with Copy, other GitHub access
  from `GET /api/github/ambient`, waiting changes, recent pushes and drift alerts with
  "That was me". **Update key** opens the same connect form inside the card, filled in
  with the connected repositories: the new key turns every listed one on (`offNow()` names
  those that are off now) and drops the rest as Remove does (`_gh_connect_cleanup`: waiting
  changes cancelled, mirror deleted; one that could not be deleted is a warning on the card),
  and `syncList()` keeps the open list in step with Remove and Enable. The form refuses an
  empty list, which the route would read as "whatever was on stays on". A moved row shows `moved_reason` and has no Enable; a removed row
  that is kept (it has a sandbox) is tagged Removed. An answer is drawn once, beside the
  control pressed (`noticeAt(slot)`), and scrolled into view unless the owner has gone on
  to something outside the card (`movedOn()`). While a key is being checked every action
  but Pause waits. The Pause word is the switch's own state; a hold is a separate Held tag.
  **Token custody in the page:** the token is read out of its password
  field when Check token is pressed, the field is emptied in the same task, and the
  value lives only in that call's local variable until the POST leaves — never in module
  state, a DOM attribute, a log line, localStorage or a re-render; a repaint the owner
  did not cause never wipes a focused field, and a token pasted but not sent survives any
  repaint because its own input node is moved into the new form (a repaint never reads its value).
  Only `https://github.com/…` URLs (no
  userinfo) reach `window.open` (`ghUrl`), because the app shell hands `_blank` to
  NSWorkspace, which opens ANY scheme. **(b) The review sheet `#gh-review`** (full
  viewport, `role=dialog`, inherits the palette): every diff line through `esc()`
  (the first 3,000 lines, then "Show the remaining"), every check, the PR text exactly
  as it will be sent. Diff lines WRAP; a blank run of 40 characters or 80
  columns (the cards' rule, above) is drawn as
  ⟦N spaces⟧, 4+ stacked combining marks as ⟦N combining marks⟧ and a bare CR
  as ⟦U+000D⟧ (E02, E61). Hidden characters are shown as `⟦U+XXXX⟧` by a JS mirror of
  `_GHC_HIDDEN_RE`, the title input's 120-character cap mirrors `GHC_TITLE_MAX`
  and `BODY_MAX` mirrors `GHC_BODY_MAX` (an edited description over it is
  refused in the sheet, and a 422 from decide is shown with the edits kept —
  E64) — **change both or neither**. **The sheet approves only what it showed
  (E02):** (1) Approve stays off until every diff line is shown (past
  `DIFF_LINES` = 3,000 the owner must press "Show the remaining"); (2) a file
  counts as SHOWN only when the diff draws it — a text section, or a binary
  section with its WHOLE text preview (never a preview cut short, empty, or a
  header two files share); (3) on top of the server's acks, the sheet asks its
  own ticks keyed `ui:` — `ui:warn:<i>` for a warn check with no ack string,
  `ui:binary` for files not shown that no warn/block `C-binary` names,
  `ui:cut` when the server cut the diff at 1 MB — which are NEVER sent (the
  server checks only its own acks). No header reads "nothing blocks" or "the
  whole change" while anything is not shown. `gate()`: Approve ("Push and open draft PR" / "Push
  branch only") stays disabled until no block check remains, every warn ack is ticked,
  the public-repo confirm is given and there is a title. After the push the
  sheet says "draft" only when GitHub really opened a draft (E62). Decide is a plain same-origin
  `fetch` POST `{id, digest, decision, acks, confirm_public?, title?/body? only when
  edited}` with `credentials: "same-origin"`, so the browser itself attaches the `Origin`
  + `Sec-Fetch-Site` the speed bump wants; every POST adds `X-Hermes-Nonce` when
  `window.hermesNonce` exists (the F05 hand-off). A 403 `owner_only` is explained, never
  retried; Esc and Close never decide; a retract asks `confirm()` first; opening the
  sheet closes `#wpop`/the Widget Center so the overlay watcher cannot pull focus.
  **(c) The toast and the deep link:** `GET /api/github/status?scan=0` at most every
  60 s, only while the page is visible and GitHub is connected. The first read of a page
  life only SEEDS the pending ids (no toast for what already waited); a later NEW id
  raises "Hermes has a GitHub change for you" once — never for the change open in the
  sheet — and `#toast` takes a click only while that line is up (it is
  `pointer-events:none` otherwise) and goes inert the MOMENT the line is
  replaced by another toast or hides (a MutationObserver; E63). `#github-review=<ghc-id>` opens the sheet on load
  and on hashchange, and closing consumes it with `history.replaceState`. **(d) The
  onboarding step `github`**, registered through the extra-steps hook
  (`registerStep` when present, else `window.hermesOnboardingSteps`); its wire() makes
  only its own `?scan=0` status read, and Skip falls back to the hook's own Skip
  button, since the hook has no `ctx.next()`. Motion: `HA()` `enter('fade')` /
  `exit('fadeOut')` only.
  Tests: `t_gh_connect*.py` against `_gh_fake.py` (loopback; never real GitHub),
  `t_gh_sandbox.py`, `t_gh_changes*.py`, `t_gh_gate.py`, `t_gh_needsyou.py`,
  `t_gh_ui.js` (the UI on index.html's real helpers), and `browser/t_gh_review.py`
  (hermetic Playwright: the real index.html with every `/api/**` from fixtures; it SKIPs
  without Python Playwright). The real-GitHub acceptance run is the owner's (deploy
  checklist).

- **Sandbox computer (optional, 2026-12-22)** — one goal, worked on by the local model in
  a throwaway Linux computer with its own browser, then deleted. The owner always reads
  "Sandbox computer": plain "sandbox" already means the GitHub folder. OFF until
  `tools/sandbox.sh setup` runs in the owner's own terminal (it lists its ~406 MB, asks for
  `yes`, builds, self-tests, writes `~/.hermes/dashboard/sandbox/setup.json` last and links +
  enables the plugin); **install.sh and update.sh never set it up, build it or name the
  plugin** (`t_sbx_trust.py`). Files: `tools/sandbox/` (recipe, `image.lock`, gate, inside
  client), `dashboard/sandbox_box.py` (docker calls, checks, goal and answer parsing; also a
  small CLI), `aux_sandbox.py` (session, routes), `aux_sandbox.js` (the page),
  `hermes-plugins/sandbox-computer`.
  **On the Agent page it uses what is there:** the screen, Stop and the result are a card in the
  panel's Screen tab; while a session runs, index.html's own `nowLine()` stands over the message
  box (`#sbx-now`, a button that opens that tab) with the newest step. The panel is never opened
  for the owner. The line is not `put()`, so the one figure stays the turn's, and it is not in
  `#msgs`: a session outlives the reply that asked and belongs to no conversation. Its words
  come from a page, so they cannot be selected and index.html offers no "Ask Hermes" on them or
  on the card. The asking itself is a step of its turn (`_STEP_TOOLS`, `STEP_SAY`), and
  `hermes_rpc._STEP_SANDBOX` holds the starts of the plugin's `SAY_*` that mean no:
  change both or neither (`t_turn_steps.py`).
  **Two containers, because `--internal` is not enough** (measured on this engine): a container
  on a normal network reaches the dashboard on :7788 as `host.docker.internal`, the Mac's own
  address and every other container; on an `--internal` one it still reaches ports other
  containers publish, through that network's gateway address. So `hermes-sbx` (screen,
  Chromium, NVIDIA's three controllers) runs with `--network none` and its only way out is a
  unix socket on a small volume it mounts read-only. Behind it `hermes-sbx-gate` runs only `gate.py`: names, never addresses; it
  resolves itself, every address must be public, and it connects to the address it checked;
  the Mac's own networks are sent to it at the start. **The image is ours, the engine is
  shared:** the engine is pinged on OrbStack's socket before the docker program runs at all
  (we can never start it), every command names that socket and our own empty docker config,
  and containers are addressed only by the ID from their cidfile — never a prune, never a
  name or ID that is not ours. The container is the only wall around a Chromium without its
  own sandbox, and a break-out reaches the owner's other containers first.
  `started_ok()` compares a NAMED list of what docker says it started (its docstring says
  what is not compared). **A start in which a part fails is tried once more** with two new
  containers, and a second failure names the part (`Computer.start`, `AGAIN`); no other fault is
  tried again. `sandbox.sh remove` drops an image only when it carries our label.
  **"The Mac's own networks"** are every IPv4 network of its interfaces plus the public ones
  its VPN routes to (`own_networks()`: ifconfig and netstat, once per start; more than 64
  refuses the start, never cut short). Known limits, by design: a tunnel that carries the
  whole web says nothing about which addresses are private, so those stay reachable, and a
  network joined after the start is not known. `LOCAL_SUFFIX` and the name rule are the same
  in `gate.py` and `sandbox_box.py`, compared by `t_sbx_gate.py`: change both or neither.
  **The browser's proxy comes ONLY from the managed policy (`hermes.json`)**, so the policy
  must be readable: `COPY --chmod=0644` gives the folders it creates 0644 too, uid 10001 could
  not enter them and Chromium ran with no proxy at all (its debug port readable by any page),
  hence the recipe's own `install -d -m 0755` before the COPYs, and the self-test's "the
  browser goes through the guard". Its bypass list names three hosts Chromium and browser-use
  call by themselves (update check, spelling dictionary, extensions); no policy stops them, and
  "direct" leads nowhere (`--network none` + `--host-resolver-rules`).
  Both `docker run -i` are children of the dashboard: when it dies their input ends, their
  own programs end after 22 minutes at the latest, and `--rm` removes both. That is what
  SHOULD happen: a program inside runs as the same user as `start.py` and can stop it
  (SIGSTOP). Only docker's kill from outside guarantees the end, which `end()`, the sweep and
  the looks after it do; the card says "not gone yet" until docker itself says it is, and
  after 23 minutes "still there. Restart OrbStack." No docker call on a request thread, only
  the 0.3 s ping.
  **Everything from the sandbox is hostile, `client.py` included:** `read_reply()` takes one
  JSON object of known fields; `safe_png()` writes a NEW picture from the pixels; page text
  reaches the model only in `untrusted.block()` and the page only by `textContent`; nothing
  of a session is written to disk (memory only: the agent runs as the owner and could open a
  0600 file) and no text of it reaches a log, the recorder (site NUMBERS), an error or
  another conversation. **The agent's own CALL is not a session:** the recorder and
  permissions-log.jsonl record that it asked and leave the goal out, but Hermes' state.db and
  the conversation hold every tool call with its arguments, so there the goal stays, and the
  Console, which reads state.db, shows it. The loop is a fresh request per turn with no
  Hermes tool; the chat goes first; `_sbx_running()` excludes the drill, evals, briefing, prewarm and Update.
  Limits are constants: 60 steps or 20 minutes, 10 starts in 24 h counted in memory AND by
  `recorder_count_local()` (None = refuse), 60 s apart.
  **Routes:** `GET /api/sandbox/state` (status only, for anyone; `asked` is the time a waiting
  request came in, 0 without one, never its words), `stop`, `ask` (makes one
  waiting goal, starts nothing) and dropping a goal are open; `start`, `view`, `shot`, `use`,
  clearing a session, and **approving this card** need `_sbx_owner_ok` (`_ghc_from_dashboard`
  + `nonce_ok is not False`), registered in `ROUTE_OWNER_GATES` for F05. **That owner check is
  a speed bump and proves nothing against a program on this Mac:** any same-uid process, the
  agent's terminal included and by a detour its browser, can send the same headers and so
  pretend to be the owner until F05's app-held secret. The bounds until then are the limits
  above, a computer with nothing of the owner's in it, a start that is always said (the live line,
  or a toast where that is not on screen) and the record.
  Every OTHER approval card still lacks even this check.
  **The agent's side:** the plugin registers ONE tool, `sandbox_computer(goal)`, only when
  `setup.json` is good, and never starts anything. It runs `check_goal(goal, "tool")` (one
  line, 200 characters, no full address), refuses what `redact_sensitive_text(force=True)`
  would change (serve redacts the card with force, so the card would show another goal than
  the one that runs), and asks through `_await_gateway_decision` with the one key
  `sandbox-computer`, never consulting the allowlist or the session's approvals. The start is
  `hermes_rpc.SANDBOX_HOOK(goal, job) -> sentence` (set by aux_sandbox.py), called in
  `_Approvals._forward` only after serve took an owner's Approve for a card whose
  `pattern_keys` are exactly that one key; a Trust "auto" becomes a card, and a second request
  in the same turn is denied unseen, and the reply says so. A turn that was stopped or failed
  drops the goal, also when the Stop came after the Approve and the reply still finished, and
  run_turn's `_end` then swaps the hook's sentence (`SANDBOX_STARTS`, the same words in both
  files) for `SANDBOX_DROPPED`. index.html reads the card once when a turn that showed this
  card ends, else it follows at its next 30 s look. Telegram: one plain POST to `ask`;
  that request waits one hour, is announced once by a toast (`S.asked`), stands on the card
  above whatever is there while nothing runs, and starts from there too. `-z`, cron and
  subagents are refused. It gets back status words built from our own numbers, never text.
  Trust class `sandbox-computer` (the 20th, floor ask; Never also refuses the page's Start);
  recorder kind `sandbox`, no Undo.
  **approval-gate keeps the agent's browser off the dashboard** (its clicks carry the
  dashboard's own Origin): any `browser_*`, `web_extract`, `vision_analyze` or `video_analyze`
  call whose arguments name the dashboard's port in any spelling is refused; every other
  browser action first asks which page is open (`browser_cdp` and `browser_dialog`: every tab)
  and is refused on the dashboard, or when it cannot tell while a browser is open; leaving is
  allowed. browser_navigate reads the page it lands on by itself, so a
  `transform_tool_result` hook replaces its answer when a redirect ended on the dashboard.
  A number typed into a page (a room, a price) is not the dashboard. A page that
  answers no script (a confirm() dialog is open, or it is slow) is looked up in the browser
  program's own tab list instead, and a refusal says why: the dashboard is named, a dialog
  waits, or the page cannot be read. Shell tripwires `sandbox:owner-route`, `sandbox:docker`,
  `dashboard:approve`, whose sentence names the words that matched. Hard refusals, no
  allowlist, and string matches only: a script written first evades the last three.
  **Re-verify on every Hermes upgrade:** `_last_session_key`, `_active_sessions`,
  `_browser_eval`, `_run_browser_command`, `_is_camofox_mode`, `_get_cdp_override`
  (tools/browser_tool.py), `SUPERVISOR_REGISTRY`, browser_camofox's `_sessions` and `_get`, and
  `browser_cdp` for the gate (a missing one never lets a call through: the gate takes the
  next way to the address, or refuses); for the plugin
  `_await_gateway_decision`, `_gateway_notify_cbs`, `_lock`, `_is_gateway_approval_context`,
  `_get_approval_callback` and `get_session_env` (missing → it refuses). Its four copied
  helpers are compared with approval-gate's by `t_sbx_plugin.py` — change both or neither.
  **NVIDIA:** the controllers are NOCA v0.0.1, Apache-2.0, unmodified, downloaded from NVIDIA
  on the owner's Mac and not part of this repository; Hermes is not from or approved by NVIDIA
  (`tools/sandbox/NOTICE.md`). v0.0.1 has known faults that `client.py` hides (up scrolls down,
  the scroll position is always 0, a field shows the value of the page's source instead of what
  was typed; its command program waits for whoever still holds the output and loses output that
  is not text, so `client.py runner` runs the command and hands back ASCII, and a program
  started with `&` goes on without holding the step). The image gets no browser updates: doctor's `sandbox` check
  warns after 45 days and when `recipe_hash(tools/sandbox)` differs from setup.json's.
  Tests: `t_sbx_*` against `lib/fake_docker.py` (the unit tier refuses the installed `docker`);
  the unit suites prove nothing about the real image. That is `tools/tests/live/t_sbx_live.py`
  (`HERMES_SBX_LIVE=1`, about 2 minutes, opens example.com): run it after every change in
  `tools/sandbox/`. Measured 2026-12-22 on an M5 Max: 1009 MB on disk, start 2 to 6 s, 160 to 217
  programs and 0.9 to 1.8 GB with an ordinary page, 239 and 3.0 GB with three heavy tabs.

- **Personal context MCP server (1.1.4)** — `dashboard/hermes_mcp.py`, a
  stdio **Model Context Protocol** server (JSON-RPC 2.0, newline-delimited, no
  embedded newlines — `json.dumps` guarantees that, which is why every write
  goes through `_send()`). Ships §4 item 3 / §4b of
  `docs/plans/purpose-and-direction.md`: shape 3, "Hermes becomes
  infrastructure". Install is one line the owner runs — `claude mcp add
  hermes-assistant -- python3 <repo>/dashboard/hermes_mcp.py`; nothing in the
  repo touches `~/.claude.json`. `initialize` echoes a known
  `protocolVersion` (`2025-11-25`/`2025-06-18`/`2025-03-26`/`2024-11-05`; never
  the initialize-less 2026-07-28) and otherwise answers with the latest;
  annotations/outputSchema follow the negotiated revision. It declares
  `capabilities.tools {listChanged:false}` and `serverInfo {name:"hermes-assistant", version:<VERSION>}`; `tools/list`
  is one page (no `nextCursor`), `tools/call` returns
  `content:[{type:"text",text}]` + `isError`, `ping` returns `{}`, an unknown
  method is `-32601`, an unknown **or disabled** tool is `-32602` (indistinguishable
  on purpose), a malformed line is `-32700` and the loop continues — a line
  nested too deep for the decoder included; one incoming line is capped at
  `MAX_LINE` = 1 MiB (the newline not counted), read in bounded chunks and
  answered `-32600` "Request too large", never held whole (E81).
  **It is a PROXY, never a second reader.** No sqlite, no icalBuddy, no
  `chats/*.json`, no `USER.md` — every tool is a `urllib` GET against
  `http://127.0.0.1:7788`, so the dashboard stays the one place that knows the
  store invariants (`PREWARM_SESSION` reserved, FTS query sanitisation, absent
  store ⇒ degrade not raise). A second reader would drift the first time
  either side changed. **It sends NO `Origin` header** — the same-origin guard
  refuses a *present* cross-origin Origin and allows requests carrying none
  (verified live: `Origin: http://evil.example` → 403, no Origin → 200), and
  its `Host` (`127.0.0.1:7788`) is in `ALLOWED_HOSTS`. `HERMES_MCP_DASHBOARD`
  overrides the base URL (that is how the down-case is tested), loopback
  `http://` only, through an empty `ProxyHandler` and no redirects (C55). A
  refused connection becomes `isError:true` with the `launchctl kickstart` line, and
  the server stays alive.
  **Nine tools, one per source (§4b: never one blob tool)** — `hermes_search`
  → `/api/search`; `calendar_next(hours=24)` → `/api/expand?id=today`
  (`expand_today`'s `eventsToday+7`, parsed back into datetimes, all-day
  events kept, in-progress ones marked, 60-min lookback, ≤168 h);
  `calendar_search`/`notes_search`/`messages_search` → `/api/search?source=
  calendar|note|message`; `chats_search` → `/api/sessions/search`;
  `chat_get` → `/api/history?session=`; `needs_you` → `/api/needsyou`;
  `memory_get` → `/api/capabilities`.`memory.facts`. **No new dashboard route
  was needed** — the calendar and memory reads both already existed, so the
  MCP server has no aux module of its own (`dashboard/aux_context.py` exists,
  but it is the context-meter/compaction module, unrelated — E151). `files_search` is **omitted, not stubbed**:
  granted folders have `/api/access` and a `recent_files()` widget provider but
  **no search route**, and inventing one would have meant a dashboard restart.
  **Static launch-time allowlist** `~/.hermes/mcp-allow.json` (0600 from birth
  via `os.open(..., O_EXCL, 0o600)`, created on first run), read ONCE at
  import: scope is the owner's decision at launch, never negotiated at runtime
  by a model. A disabled tool is **not listed**, so it never enters the model's
  context as an option; unknown keys in the file are ignored, and a corrupt
  file falls back to the defaults (messages **off**) rather than to "allow
  everything". **Only a literal JSON `true` enables a tool or write** (`"false"`
  used to enable it, B06). `messages_search:false` also **filters `message` rows
  (and their counts) out of `hermes_search` and `needs_you`** — otherwise
  switching the tool off would hide the tool and leak the content through the
  general one.
  **Output discipline:** ≤ 8 KB per result (`_bound`, cut on a codepoint
  boundary); `_plain()` runs every upstream string through control-character
  stripping, an `&lt;`-escape of `<script`/`<iframe`/`<html`-style openers and
  `_redact()` — the WHOLE aux_convos.py scrubber between the `MIRRORED SECRET
  BLOCK` markers, **byte-identical, copied not imported** (the unit tier
  compares the bytes; since B21 it also catches JSON-quoted keys, `*_KEY=`
  names, Basic auth and prose passwords — some code identifiers get redacted
  too, deliberately — and since the 2026-11-09 audit E82 the unlabeled shapes
  `ya29.`, `1//0`, `GOCSPX-` (Google OAuth), `hf_`, `sk_`/`rk_` live+test
  (Stripe), `npm_`, `glpat-`, `passcode:`/`passphrase:` and the `user:password`
  of a `scheme://user:password@host` URL; like the older `ghp_`/`sk-` shapes
  they miss a token glued to a word character or in upper case). aux_memlayer's
  `_ml_looks_secret` (the memory-fact check, also what the Claude bridge and
  For-You use) runs the same block's prose rule too, so "my password is …" is
  never stored as a fact (E24); it fails closed. Stored third-party fields go through `untrusted.line()`
  under `NOTICE` (C46). **F21:** every tool carries annotations;
  `hermes_search`, `calendar_next` and `needs_you` declare an `outputSchema` and
  every success returns `structuredContent` from the same capped strings —
  **ONE bound (E83):** `_fit()` picks how many items a list result shows so that
  BOTH the text and the structured object fit `MAX_TEXT` (8 KB;
  `MAX_STRUCT = MAX_TEXT`) and both carry exactly those items — with a
  `notice` (never on an error) — change schema and builder together (`t_f21`).
  And a dashboard body that is not JSON is **never forwarded**, which is the only way
  an HTML error page could have reached a model. `chat_get` keeps only
  `role in (user,bot,assistant)` rows with no `tool`/`tool_name`/`approval`/
  `status`/`kind` key — the same two constants aux_convos uses — and never
  reads the chat payload's `serve_sid`/`serve_key` at all.
  **stdout is the protocol channel**: all logging is stderr, one line per call
  (`hermes-mcp tool=<name> ms=<n> ok=<0|1>`).
  Read-only in practice too: `GET /api/needsyou?mark=0` (1.1.4; actually honoured
  only since C57) skips the sighting bookkeeping and the MCP `needs_you()` uses
  it, so only the Hub/pop-out (real eyes) feed `now_precision`; `needs_you`
  prints the dashboard's `source_notes` as a caveat over a blind source.
  **+ seven harness tools (1.2.4)** — `doctor` (`/api/doctor`, plus
  `format:"text"` through the one `text/plain` front door `dash_get_text`
  accepts), `prompt_budget`, `context_recent`, `tool_budget`, `memory_facts`
  (`/api/memory/facts` + `/api/memory/preview`), `evals` and `trace_summary`
  (`days` convenience window, ≤31). Reads stay GETs. **Four of them take ONE
  write argument**, each gated by its own key in a new `writes` block in
  mcp-allow.json — `prompt_budget` (profile), `tool_budget` (max_chars/enabled/
  spill), `memory_facts` (add), `evals` (run) — **all default false**, including
  in an allowlist written before they existed. Rule 4 now applies to arguments
  too: with the key off the argument is **absent from the tool's schema** AND
  refused by the handler (a client may send an off-schema key), and the refusal
  names `writes.<entry>`. **The upstream flags that would restart a service or
  wake a model are never forwarded** — prompt-budget `restart`, tool-budget
  `install`/`restart`, evals `force` — whatever the caller sends; each payload
  is rebuilt key by key. `memory_facts(add=)` re-runs aux_memlayer's own
  `_ml_looks_secret` test (the mirrored block again) BEFORE the round trip, so a
  key never reaches the store's process. `HERMES_MCP_ALLOW` overrides the
  allowlist path — that is how the harness tests a different scope without
  touching the owner's file. Harness: `tools/tests/live/t_mcp.py` (the live
  tier, E150). `needs_you` reads GET `/api/needsyou?mark=0`, which lists
  `never` rows only for an explicit `?never=1`, so the MCP answer carries
  their count, never their previews.
- **DeepSeek Harness (`dsh`) spike — 2026-08-18, NOT integrated** — installed
  locally (not global) at `~/.hermes/dsh` (`@deepseek-ai/dsh@0.1.0-rc.7`, MIT,
  Node 22 via nvm, 306MB); `DSH_HOME=~/.hermes/dsh/home` holds `settings.yaml`
  (pi-ai route `hermes-local` → `http://127.0.0.1:8080/v1`, `api:
  openai-completions`, both roster model ids; needs a dummy `apiKeyEnv` —
  `HERMES_LOCAL_API_KEY=local-anything` — pi-ai refuses keyless routes) and
  `cordis.patch.yml` (agent-default-model → hermes-local/Qwen3-30B). Verified:
  `dsh --profile headless "<task>"` did a real shell tool round-trip on the local
  30B and answered correctly in 7.8s. Telemetry off (`DSH_TELEMETRY_MODE=DISABLED`,
  also the default). Web UI: `dsh web` on :3080; programmatic: Python SDK
  (`deepseek-harness-sdk`, JSON-RPC stdio) — that's the hook if it ever gets a
  dashboard surface. Model ids sent by dsh must match the loaded model (see
  backend note above).

## Commands
```bash
./install.sh --dry-run                # fresh-Mac bootstrap (preflight + plan)
./install-services.sh                 # (re)install the four launchd agents; starts dashboard + serve (the two model lanes start on demand)
./update.sh --dry-run                 # what an update would do (stable channel)
python3 dashboard/hermes_version.py check   # is the Hermes on this Mac one the app works with (`steps`: how to get it)
cat VERSION; curl -s localhost:7788/api/version   # what's running
launchctl kickstart -k gui/$(id -u)/com.hermes.dashboard   # restart dashboard
tail -f ~/.hermes/logs/{dashboard,serve,gateway}.log        # logs
hermes gateway status                 # Telegram gateway health
hermes -z "hi"                        # test the agent directly
curl -s localhost:8080/v1/models      # is the model up
tools/ci-local.py                     # all of GitHub's CI on this Mac, from ci.yml itself (--here, --quick)
tools/tests/run.sh                    # unit tests (CI runs exactly this)
tools/tests/run.sh live|browser|all   # the tiers that need the dashboard
node tools/tests/browser/t_anim_real.js   # real Motion/GSAP/anime in headless Chromium (no dashboard)
node tools/tests/browser/t_anim_hub_real.js; node tools/tests/browser/t_anim_surfaces_real.js
node tools/tests/browser/t_onboarding_real.js; node tools/tests/browser/t_side_real.js
node tools/tests/browser/t_agent_rail_real.js; node tools/tests/browser/t_overlays_real.js
node tools/tests/browser/t_live_turn_real.js; node tools/tests/browser/t_agent_live_real.js   # same; all nine SKIP without a Chromium
tools/vendor-anim.sh --check          # vendored libraries still match MANIFEST.json
```
**Unit tier rules (C81–C85):** Python and Node refuse all non-loopback egress
plus :7788/8080/8081/9119 (a fresh-process self-check proves it), and Python
also refuses the installed `shortcuts`, `osascript` and `icalBuddy` (the
owner's Shortcuts, Reminders, calendar — a suite uses a stub of that name in a
scratch folder; `t_s3_unit_owner_tools.py`); `SKIP
<reason>` is counted, never credited, and CI fails any skip not in ci.yml's
`HERMES_TESTS_EXPECTED_SKIPS`; `TESTS 0 passed` or no summary line is a FAIL.
Suites use the REAL server.py helpers (`lib/server_real.py`) and real `esc()`,
never copies; UI suites run real JS on a small DOM (`unit/_a11y_dom.js`,
`_k14b_dom.js`). CI also parses index.html's inline `<script>`, typechecks the
Swift app and runs Python 3.12/3.13/3.14. The model-wake guard counts only REAL
launcher processes (a python running mlx-vlm-launch.py — not its `--local-ready`
probe — or `-m mlx_lm server`, as pid@start-time pairs parsed from `ps`; R2-61,
E153) and trips in either direction. Each suite has a time limit
(`HERMES_TESTS_SUITE_TIMEOUT`, default 600 s, 0 disables; the suite runs in its
own process group and the whole group is killed — a child started with
`start_new_session` escapes it) and a hung suite fails by name; CI jobs have
timeouts too (E137), and each Python runs the tier in two parts there
(`HERMES_TESTS_SHARD=1/2`), because the whole of it takes over an hour on a hosted Mac. **In a private repository
every job of ci.yml is skipped** (Actions minutes cost money there) unless started by
hand (`gh workflow run CI`), so run `tools/ci-local.py` before a push; it takes its steps and allowed
skips from ci.yml. The public repository runs all of it. A release tag in the private one builds nothing. The tier also sets `GIT_ALLOW_PROTOCOL=file`; a child
started with a stripped environment (`python -I`, gh_git.py's own git env) is
NOT covered by the egress guard (E138). A suite that imports the installed
`tui_gateway.server` must replace `hermes_cli.banner.prefetch_update_check` first (no variable turns it
off): that import starts a `git fetch` in the owner's Hermes checkout (`t_c111_approval_gate.py`).

## Hard-won gotchas (do not re-learn these)
- **transformers must stay <5**: mlx-lm 0.31.x *claims* it needs
  transformers>=5 but 5.x crashes it (`AutoTokenizer.register` AttributeError).
  `pip install 'transformers<5'`. Ignore pip's dependency warning.
- `mlx_lm.server` is not on PATH (user-site install); the fallback is `python3
  mlx-vlm-launch.py --mlx-lm <args>` — never a bare `python3 -m mlx_lm server`
  (it serves any request-named model).
- Hermes real config keys: `model.default`, `model.context_length`,
  `approvals.mode`. Use `hermes config set`, don't hand-copy config files.
- `hermes serve` needs neither `web_dist` nor `--skip-build` any more (C117); a
  hand-run `hermes serve` without `HERMES_WEB_DIST` still serves the
  token-bearing web UI when a built dist exists.
- **`hermes -z` is fail-OPEN (C36):** oneshot.py sets `HERMES_YOLO_MODE=1` and
  every non-hardline command is auto-approved outside the interactive CLI and
  gateways — `approvals.mode: manual` changes nothing — and `-z` ignores
  `--continue`. The tool list is the only control: `run_agent(...,
  toolsets=[...])` passes an explicit `--toolsets`; an empty list becomes
  `UNATTENDED_NO_TOOLS` (`clarify`, answered in-process). Never pass
  `toolsets=None` for unattended work.
- launchd bootout→bootstrap needs `sleep 3` or "Bootstrap failed: 5".
- Framework Python 3.12 lacks SSL roots — dashboard uses certifi in
  `_ssl_context()`. `sysctl` needs `/usr/sbin` in PATH under launchd.
- Serve auth on loopback: `Authorization: Bearer <token>` or `?token=` on the
  WS URL. No auth = 401 on all `/api/*`.
- **The hub runs in a WKWebView** (native app). After editing index.html you
  must reload the WebView (⌘R in the app) — restarting the dashboard service
  alone won't refresh an already-open window. The old Liquid Glass CSS
  (`backdrop-filter` blur, inset specular, `::before` sheen) is gone since the
  2026-12-17 rework: `.glass` is now a flat opaque panel (see "Design system").
  Still true if glass ever returns: WebKit renders SVG `feDisplacementMap`
  edge-refraction blank. The ambient aurora (`body::before`) was removed by the
  unslop pass (2026-12-21): the ground is one flat neutral. The rework
  was checked in Chromium and in a stand-alone WKWebView, not in the packaged app.
- **Theme toggle trap**: `:root[data-theme="light"]` and `["dark"]` must each
  re-declare the FULL palette. Setting only `color-scheme` leaves a dark-OS
  `@media (prefers-color-scheme:dark)` block's color tokens active while the UI
  claims to be light. (Hit and fixed 2026-07-04.)

## Not yet done (needs the user's accounts)
- Google Workspace — `aux_google.py` is READ-ONLY by scope
  (gmail/calendar/contacts `.readonly`, C51; a wider grant is revoked or flagged
  `scope_excess`); never wire send/compose — user's explicit safety posture,
  enforced by absence of the scope (`GOOG_FORBIDDEN`). A dead refresh token
  shows `needs_reauth` (C21). Connecting needs OAuth Desktop JSON from Google
  Cloud Console (browser required).
- Discord (bot token + channel IDs from dev portal; browser required).
- Phase 2 (iMessage/Teams/Slack/Notion) only after user asks.
- The hub approval UI (`/api/chat/approve` + inline buttons) is wired but has
  not yet been exercised by a real dangerous-command approval — verify the
  first time one fires (B01: once, for THAT command; deploy checklist §4).
- macOS TCC: if the agent can't read ~/Documents/~/Desktop when running under
  launchd, grant python3 (or the service) Full Disk Access in System Settings.
