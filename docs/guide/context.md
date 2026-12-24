# Context meter and compaction

The prompt budget is what a **new** conversation costs. This is what an **old**
one costs: a conversation grows with every turn, and when it approaches the
model's window the agent summarises the earlier part of it and carries on. That
is a compaction, and it is the moment detail gets quietly lost.

On the Agent page, the button at the top right opens the activity panel. At its
foot stands, after each finished turn:

```
26.9k ctx · 96 % cached · 9.8 s prefill
```

— the context the turn ended at, how much of it the prefix cache served for
free, and the prefill seconds that bought. It turns amber past 70 % of the
window and red past 90 %. Hover it for the full numbers, including how many
model requests the turn actually took (a tool loop re-sends the whole
conversation after every tool result, so one turn is often five requests).

Nothing is measured by asking the model — no model is ever started for this.
The MLX server logs `Prefill completed` and `Request completed` for every
request to `~/.hermes/logs/mlx-server.log`, and the dashboard reads the tail of
that file, reusing the parser from `tools/bench/prompt_size.py`. Requests are
matched to a turn by time, and to the conversation lane by `stream=True` (the
auxiliary traffic that shares the same server — conversation titles, the
summariser itself — is `stream=False` and two orders of magnitude smaller).

The background lane is read too. `~/.hermes/logs/mlx-bg.log` is the second
model server's log (`:8081` — the briefing, the watchtower synthesis, the news
pass, For-You), and the context those spend is context spent on this Mac, so
every row in the table names its lane: **chat** or **background**. Each log is
tailed separately, 512 KB apiece, and the "compacted" heuristic only ever
compares a request to the previous request *of the same lane* — a briefing's
40k-token prefill landing between two chat turns is not a conversation and must
not look like one. The chip in the panel stays chat-only on purpose:
it describes the turn you just had.

When a compaction happens, the line under your message reads **Compacting
context** while it runs and the transcript keeps a one-line note afterwards:

> Context compacted — prompt went from 31.2k to 12.4k tokens

**Settings › Models › Long conversations** sets when it happens; open the row for
the window, all four knobs and the last ten requests as a table — time, lane,
prompt, cached, prefill, compacted:

| Setting | Range | What it does |
|---|---|---|
| Compact at | 0.3 – 0.9 | When to compact, as a fraction of the window |
| Summarize down to | 0.1 – 0.5 | How small the summary comes out, as a fraction of that threshold |
| Keep the last | 2 – 60 | Recent messages that are never summarised |
| Keep the first | 0 – 10 | Opening messages that are never summarised |

A new install starts with 0.70 / 0.25 / 20 / 3 (`config.yaml`; Hermes' own
defaults are 0.5 / 0.2 / 20 / 3). Hermes never compacts before 64,000 tokens (or
85 % of a window that is no larger than that), so with a 65,536-token window it
compacts at 64,000 whatever the first setting says, down to roughly 16,000; the
row then says so and offers no choice. Applying writes
the `compression` block of `~/.hermes/config.yaml` after a timestamped backup;
a no-op leaves the file byte-identical, and the next **new** conversation picks
the values up with no restart (an open one keeps the compressor it was built
with). The card also names the model doing the summarising —
`auxiliary.compression.model` if you set one, otherwise the main model.

`GET /api/context/recent?n=20` (add `&lane=primary` or `&lane=bg` to narrow it;
each row carries `lane`), `GET /api/context/turn?job=<id>` and
`GET/POST /api/context/compression` for scripts.

---

[All guides](README.md) · [Hermes Assistant](../../README.md)
