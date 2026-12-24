# Tool output budget

Prompt budget is the *fixed* cost of a conversation. This is the *variable*
one: every tool result is appended to the transcript exactly as the tool
produced it, so a single `read_file` of a build log, a chatty `terminal`
command or a large page can spend a quarter of the 65,536-token window in one
turn — and every later turn in that conversation prefills it again.

The agent caps three tools on its own, with three different numbers and three
different config keys: `terminal` at 50,000 chars, `read_file` at 100,000, and
`web_extract` at 15,000 (that one already stores the full page and hands back
a pointer). `search_files`, `web_search`, `session_search`, `process`,
`execute_code`, `memory` and every MCP or plugin tool are uncapped. And even
the capped ones are sized per tool rather than against the window — 100,000
chars is about 28,000 tokens, 42 % of the context, in one result.

**Tool output budget** is the floor underneath all of that, applied at the one
seam every tool result passes through, and quoted as a share of your context
window:

| Budget | Tokens | Share of a 65k window |
|---|---|---|
| 8k chars | ~2,200 | 3.4 % |
| 16k chars | ~4,400 | 6.8 % |
| **24k chars** (default) | ~6,700 | **10.2 %** |
| 48k chars | ~13,300 | 20.3 % |

Over the budget, the start and the end are kept and the middle is replaced by
a marker. The split is biased per tool: `terminal`, `process` and
`execute_code` keep 35 % head / 65 % tail, because a command's exit status and
stack trace are at the end; files, pages and search results keep 65 % / 35 %.
Cuts land on line boundaries, and a result that is valid JSON is kept **whole**
if minifying it gets under the budget — a parseable result is worth more intact
than head-and-tailed.

The full, untrimmed output is written to
`~/.hermes/dashboard/spill/<date>/<tool>-<id>.txt` (0600, kept seven days) and
the marker names the path, so nothing is lost:

```
[… 3,921 lines / 277,347 chars omitted by tool-budget — full output saved to
~/.hermes/dashboard/spill/2026-09-07/terminal-360b8bbf.txt; use read_file with
an offset, or search_files on it — the tool SUCCEEDED and its output was
complete; this text was TRUNCATED to fit the context window, it is not an
error and not a partial result …]
```

That last clause is the point. A model that sees an ellipsis and concludes the
command failed will simply run it again — truncated is not incomplete, so the
marker says so in words.

It runs **inside the agent**, as a plugin (`hermes-plugins/tool-budget`, hooked
on `transform_tool_result`), not in the dashboard — so it applies to the hub,
to Telegram, to `hermes` in a terminal and to background runs alike. `install.sh`
and `update.sh` link it into `~/.hermes/plugins` and add it to
`plugins.enabled` in `~/.hermes/config.yaml` (once, after a timestamped
backup); **Settings › Models › Long tool results** does the same on
demand and is where you change the size, turn it off, or stop saving full
outputs. Plugins load when the agent backend starts, so switching it on needs
one restart of that service; changing the size or turning it off does not —
the plugin re-reads `settings.json` on the next tool call. `GET/POST
/api/tool/budget` for scripts, and every truncation is one JSON line in
`~/.hermes/dashboard/tool-budget.jsonl`, which is where the card's savings
figure comes from.

---

[All guides](README.md) · [Hermes Assistant](../../README.md)
