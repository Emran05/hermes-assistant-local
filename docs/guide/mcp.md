# Use Hermes as context in Claude Code

Hermes can act as a **personal context MCP server**: another agent on this Mac —
Claude Code, primarily — asks Hermes what it already knows instead of re-reading
your calendar, notes and conversations for itself, and can also ask how the
assistant itself is doing.

```bash
claude mcp add hermes-assistant -- python3 /path/to/HermesAssistant/dashboard/hermes_mcp.py
```

That is the whole install. There is no extra daemon: Claude Code launches the
script, it speaks JSON-RPC over stdin/stdout, and it exits when the client does.
It is stdlib-only Python, so whatever `python3` you have will run it. The Hermes
dashboard has to be running (it normally is — it's a launchd agent); if it
isn't, every tool says so and tells you how to start it.

## The tools that appear

Your context:

| Tool | What it answers |
|---|---|
| `hermes_search(q, source?, limit?)` | one search across chats, notes, calendar and saved news |
| `calendar_next(hours=24)` | what is coming up, out to a week |
| `calendar_search(q)` | calendar events by title, about ±30 days |
| `notes_search(q)` | the Scratchpad |
| `chats_search(q)` | past Hermes conversations — returns a session id |
| `chat_get(session, last_n=20)` | the last turns of one conversation |
| `needs_you()` | the now / today / later buckets, with the reason for each |
| `memory_get()` | the facts Hermes remembers about you |
| `messages_search(q)` | iMessage rows — **allowlist** (off by default) |

How the assistant itself is doing:

| Tool | What it answers |
|---|---|
| `doctor(format?)` | the health checks: counts, then every warning and failure with its fix |
| `prompt_budget(profile?)` | what a fresh conversation costs before you type, and the three profiles — `profile` is a **write** |
| `context_recent(n=10)` | the last turns' prompt / cached / new tokens, prefill seconds, decode rate |
| `tool_budget(max_chars?, enabled?, spill?)` | the cap on one tool result and what it saved today — the three knobs are **writes** |
| `memory_facts(q?, preview?, limit?, add?)` | the per-message facts store, or the exact block a message would inject — `add` is a **write** |
| `evals(run?)` | the local eval suite: last run, pass rate of the last ten, schedule — `run` is a **write** |
| `trace_summary(days=7)` | turns, tool spans, tokens, prefill and cache hit over a window |

A tool marked **write** still reads by default. The write argument only exists
when you enable it, and none of them ever restarts a service or wakes a model:
the upstream flags that would (`restart`, `install`, eval `force`) are never
sent, whatever the model asks for.

## The allowlist

Scope is decided once, by you, at launch — never negotiated at runtime by a
model. `~/.hermes/mcp-allow.json` is created on first run, mode `600`:

```json
{
  "max_results": 20,
  "tools": {
    "hermes_search": true,
    "calendar_next": true,
    "calendar_search": true,
    "notes_search": true,
    "chats_search": true,
    "chat_get": true,
    "needs_you": true,
    "memory_get": true,
    "messages_search": false,
    "doctor": true,
    "prompt_budget": true,
    "context_recent": true,
    "tool_budget": true,
    "memory_facts": true,
    "evals": true,
    "trace_summary": true
  },
  "writes": {
    "prompt_budget": false,
    "tool_budget": false,
    "memory_facts": false,
    "evals": false
  }
}
```

A tool set to `false` is **not listed and not callable** — the model is never
told it exists. The same is true of a write: with its `writes` entry off, the
argument is absent from the tool's schema *and* refused by the tool, and the
refusal names the entry you would have to set. Every write defaults to `false`,
including in a file written before they existed. The file is read once at
startup, so an edit takes effect the next time your client starts the server; a
corrupt file falls back to these defaults, never to "allow everything".
`HERMES_MCP_ALLOW` points the server at a different allowlist file, for a second
client with a different scope.

## Privacy posture

- **Loopback only.** Every tool reads the dashboard on `127.0.0.1:7788` with
  an HTTP GET; the four optional writes are a POST to the same place. The server opens no port of its own, reads no store
  directly, and never touches the network.
- **Read-only by default.** Nothing sends, drafts, snoozes or approves
  anything, and nothing here can wake a model — not even the eval run, which
  refuses on battery and when the model is asleep. The four settings a tool can
  write are each off until you turn them on.
- **Messages stay off until you say otherwise** — and while they are off,
  message rows are filtered out of `hermes_search` as well, so turning the tool
  off is not a hiding place.
- **Conversations are scrubbed on the way out**: tool calls, approval prompts
  and status rows are dropped, and tokens, `Bearer` headers and `~/.hermes`
  paths are redacted with the same rules the conversation export uses.
- **Bounded plain text.** Any single result is capped at 8 KB — its text and
  its structured copy each fit that one cap and list the same items — and a non-JSON
  answer from the dashboard is discarded rather than forwarded — no HTML ever
  reaches the model. (`doctor(format="text")` is the one route that answers
  `text/plain`, and only that content type is accepted there.)

`needs_you()` reads the inbox with `mark=0`, so asking Claude Code what needs you
never counts as a sighting for the "now precision" trust metric — only what a person
actually saw in the Hub feeds it.

---

[All guides](README.md) · [Hermes Assistant](../../README.md)
