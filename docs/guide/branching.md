# Branching a conversation

Hover any message — yours or the assistant's — and a small branch action
appears next to the copy button: **Branch from here**. It opens a new
conversation carrying that message and everything above it, and leaves the one
you were in exactly as it was. Use it to try a second answer without losing the
first, or to fork a long thread before taking it somewhere narrow.

Nothing is ever rewritten. The branch is a new `chats/<id>.json` holding a copy
of the prefix (timestamps and all) plus a `forked_from` record; the source
gains one appended row in a `branches` list and not a single edit to its
messages. `save_chat` enforces that: a save that would shorten either list is
refused unless the caller explicitly asks to truncate, so a checkpoint you can
branch from is still there tomorrow. The sidebar shows the lineage quietly —
*from &lt;title&gt; · turn n* on a branch, *n branches* on its source — and
`GET /api/sessions/tree?session=<id>` returns the whole line: ancestors, the
cut point each was made at, and every child with its title and message count.

**What a branch carries.** The new conversation gets its own agent session, and
it gets it lazily — nothing talks to the model until you actually send
something. On that first message the session is created with the copied prefix
as seed history, so the assistant opens the branch already knowing the
conversation. What the seed cannot carry is tool activity: `session.create`
accepts user, assistant and system **text** only, so tool calls and their
results from before the branch point do not come across. The UI says so when
you branch, and it is the one thing to keep in mind — if a branch depends on
something a tool found earlier, the assistant will need to look it up again.
(The copied prefix is also written into the agent's own `state.db` when the
source conversation still has a live agent session to link the branch to; with
no such link the context lives in the running session only.)

`POST /api/sessions/branch {session, at_index, title?}` — `at_index` is how
many leading messages to carry (1 … length) — and
`GET /api/sessions/tree?session=<id>`. `GET /api/sessions` gained
`forked_from`, `forked_title`, `forked_turn` and a `branches` count.

---

[All guides](README.md) · [Hermes Assistant](../../README.md)
