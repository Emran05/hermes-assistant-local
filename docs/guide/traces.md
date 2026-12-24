# Traces

The three stores that already describe a turn were never joined: the per-turn
metrics log (`~/.hermes/metrics/metrics-*.jsonl` — job, TTFT, duration, model),
the flight recorder (`recorder.db` — one row per tool call from every surface),
and the model server's own log (prompt / cached / new tokens, prefill seconds).
**Traces** joins them and hands the result out as a file.

A trace is **one conversation on one local day**. Under it, one **turn span**
per chat turn — model, input and output tokens, TTFT, prefill seconds, how much
of the prompt came off the prefix cache, what share of the context window it
used, whether compaction ran, and the characters the memory layer injected —
and under that a **child span per tool call**, with its kind, target, status,
duration, whether it is reversible and whether it was undone. Tool results the
tool-output budget truncated appear as **events** on the turn they happened in.

The memory-layer figure used to be the one number that decayed: it lived only
on the in-memory chat job, and the dashboard drops a finished job after an
hour, so any trace exported the next day had a hole where it should have been.
It is written to the per-turn metrics row now, and the export reads it from
there whenever the job is gone.

There is no shared id between those stores — the metrics record carries the
dashboard job id, the recorder's `session` means Hermes-agent's own session id
on most rows, and there is no `job_id` column anywhere — so **the join is by
timestamp window**: a turn is `[end - duration, end]`, and a recorder row
belongs to the turn whose window contains it. Rows that fall in no turn window
are still exported under a synthetic parent, because a Telegram or CLI turn
writes recorder rows and no metrics row at all.

Two formats, from **Settings › System & Data › Traces** (today / 7 days /
30 days / custom, at most 31 days per export) or from `GET
/api/trace/export?since=&until=&format=jsonl|otel`:

- **`jsonl`** — one flat JSON object per line, attributes as dotted top-level
  keys, so `jq 'select(.["hermes.window_pct"] > 50)'` works with no unwrapping.
- **`otel`** — OTLP/JSON (`resourceSpans` → `scopeSpans` → `spans`, hex ids,
  nanosecond timestamps as strings). Load it straight into Jaeger, Tempo or
  OpenObserve. Attributes use the OpenTelemetry GenAI names where they fit
  (`gen_ai.request.model`, `gen_ai.usage.input_tokens`,
  `gen_ai.usage.output_tokens`, `gen_ai.operation.name`, `gen_ai.tool.name`);
  everything specific to this Mac is under `hermes.*`.

`GET /api/trace/summary?since=&until=` returns the same counts the card shows
without building the file.

**Raw tool arguments never leave this Mac.** The export carries a tool's
`target` and `summary` and no `args` field in any shape, and both of those go
through the same secret scrubber the conversation export uses — Hermes paths,
labelled `token=`/`api_key=` values, `Bearer` headers, and unlabelled shapes
(PEM blocks, JWTs, `sk-ant-…`, GitHub PATs, AWS key ids, Slack and Telegram
tokens). If that scrubber is somehow unavailable the export refuses rather than
shipping unscrubbed text. Nothing is collected that was not already on disk,
and nothing is sent anywhere: the route returns a file.

**The recorder keeps 90 days.** `recorder.db` had no expiry — a row per tool
call from every surface, forever. A sweep now runs once a day and deletes rows
older than the window, with two exemptions that are the whole point of a flight
recorder: a row you **undid** (it is the receipt for that restore) and a row
still holding a **snapshot** (it is undo material) are kept whatever their age.
For the same reason the window cannot be set below 14 days, which is how long
an undone file stays in the undo trash. Set it under the Flight Recorder's rows
(Agent page, activity panel, Record) — 14 / 30 / 60 / 90 / 180 / 365 days, or
*keep forever* — or with `GET/POST /api/recorder/retention {retain_days}`
(`0` = forever). The GET previews how many rows the next sweep would remove
before it removes them, and every sweep logs the count it deleted.

---

[All guides](README.md) · [Hermes Assistant](../../README.md)
