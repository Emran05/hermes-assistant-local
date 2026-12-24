# Evals

The model menu has always had a **Drill**: six canned tool-calling cases run
straight against the model server at temperature 0 — call a simple function,
nest the arguments correctly, *don't* call a tool for "what is 2+2", chain a
second call off a tool result, refuse an impossible ask gracefully, and
actually run a command instead of predicting its output. It answers "can this
model be an agent at all", once, per model. It has no history and it will
restart the model server to drill a model that is not loaded.

**Evals** is the other half. It reuses those same six cases — the same
functions, not a copy — and adds three format contracts, because what actually
breaks downstream is rarely tool-calling and usually formatting:

| Case | Passes when |
|---|---|
| `json_strict` | the answer parses as one JSON object with exactly the three named keys |
| `table_format` | there is a GFM header row, a `---` separator, and at least three data rows under the requested column names |
| `one_sentence` | the answer is one sentence, at most 30 words, with no list markers |

Nine cases, all deterministic, all sent to `/v1/chat/completions` with the
drill's synthetic three-tool schema. **No tool is ever executed** — the schema
names tools that exist nowhere in the agent — no approval surface is involved,
and **no model is ever switched**: the suite runs against whatever is loaded,
or it does not run.

Each run appends to `~/.hermes/dashboard/evals.db` (0600, SQLite, never leaves
this Mac): one `runs` row with the score, the total and the median case
latency, and one `results` row per case with its detail string. That is the
history the card charts — pass rate as bars, median latency as a line, over 14,
30 or 60 days — next to the per-case table of the last run, failures first.

**The schedule is built for a laptop.** It is on by default, set to 1:00 PM,
and it still costs nothing until you are plugged in: the gate is *on AC power*
**and** *the model is already loaded* — that is, you were using it anyway. On
battery it logs a skip and keeps checking for the rest of the day; it does not
mark the day done, so the first moment the conditions are met is the moment it
runs. It also holds during your quiet hours, skips while the agent is paused or
a chat turn is in flight, and gives up for the day only after 23:00 (a 1 PM
suite at 11 PM is a stale catch-up, not a late run). Waking a sleeping model
for a scheduled run is a separate opt-in switch, and it is refused on battery
whatever that switch says — the same rule the rest of the dashboard follows:
background work never wakes the model. **Run now** is refused on battery too,
with the reason beside it. Plugged in with the model not loaded, the button
reads **Wake and run**, and pressing it wakes the model first.

The Drill and its `N/6` badge are untouched. A 9-case score cannot be written
into a 6-case record without changing what the badge means, so the two keep
separate stores: `promotion.json` stays the Drill's, `evals.db` is this
suite's, and a scheduled run can never overwrite a drill result.

`GET /api/evals` (settings, last run, the last 60 runs, the last run's cases),
`POST /api/evals/run`, `POST /api/evals/settings`. Settings › Models ›
Test the model.

---

[All guides](README.md) · [Hermes Assistant](../../README.md)
