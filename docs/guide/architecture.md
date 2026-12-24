# Architecture

```mermaid
flowchart LR
    subgraph mac [Your Mac]
        app[Hermes Assistant.app<br/>AppKit + WKWebView<br/>menu bar · hotkey · holds Full Disk Access]
        dash[dashboard/server.py<br/>stdlib HTTP :7788<br/>same-origin guard · widgets · permissions]
        upd[aux_update.py + update.sh<br/>version · channel · apply]
        serve[hermes serve :9119<br/>agent sessions over WebSocket]
        mlx[mlx server :8080 — primary<br/>Qwen3.8-27B 4-bit + MTP drafter<br/>ON DEMAND]
        bg[mlx server :8081 — background lane<br/>Qwen3.5-9B · briefs · watchtower<br/>OFF until you start it]
        app --> dash
        dash --> serve
        serve --> mlx
        dash --> bg
        dash -. wake / idle-suspend .-> mlx
        dash --- upd
    end
    tg[Telegram DM] --> serve
    web[explicit web tools] --> serve
    claude[Claude Bridge<br/>optional · off by default] -.-> dash
    gh[(GitHub Releases)] -.-> upd
```

- **Model:** on a Mac that is fast enough, Qwen3.8-27B (4-bit MLX) with its native
  speculative drafter — roughly twice the decode speed, ~17 GB resident. Others get a
  smaller Qwen3.5 ([Requirements](install.md#requirements)). Swappable from the dashboard;
  the model menu handles download → verify → promote.
- **Backend:** one `server.py` on the Python standard library — no pip tree to
  rot. Features arrive as drop-in `aux_*.py` / `aux_*.js` modules.
- **Safety:** manual approvals for the commands Hermes classes as risky,
  notify-only automations, read-only
  integrations where it matters (Gmail, Calendar and Contacts are read-only *by
  OAuth scope*, not by promise — a reply Hermes drafts is text you send
  yourself), and a same-origin guard in front of the whole local API.

## Design

The UI is a quiet workspace set in the Mac's own typeface. Panels are flat and
opaque, with one hairline border; hierarchy comes from type and spacing, and only
what floats (menus, pop-outs, sheets) casts a shadow. There is one accent colour,
and status colours appear only when something is wrong or needs you. Light and
dark themes, line icons — **zero emoji in the app** — 12-hour time, and
`prefers-reduced-motion` respected.

---

[All guides](README.md) · [Hermes Assistant](../../README.md)
