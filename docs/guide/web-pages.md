# Reading web pages

Finding a page and opening it are two different tools. Some web backends (ddgs,
SearXNG, Brave, Grok) only find pages. The `page-reader` plugin
(`hermes-plugins/page-reader`) opens them for the agent's `web_extract` tool, straight
from this Mac, with no account and no key.

- **What the site sees:** your internet address, as it does when you open the page
  yourself. No cookies and no sign-in are sent.
- **Where it can go:** public http and https sites only. Every address, also after a
  redirect, is checked before it is dialled, so no page can lead it to your Mac, your
  network or a private one behind your VPN. A VPN that carries all your traffic looks like
  the web itself, so public addresses that only your VPN opens stay reachable.
- **What it can read:** web pages, plain text, JSON and news feeds. PDFs, sign-ins and
  pages that only work in a browser get a plain "cannot read this" instead of a guess.
- **How a page is read:** each one in a small program of its own that is stopped after 10
  seconds at most, so a page built to stall the reader cannot stop Hermes.
- **What it leaves out:** menus, forms, footers, and text a page hides from you, where the
  reader can tell. It cannot always tell. Opening hours, telephone numbers and addresses in
  a footer stay, and so do the price, sizes and stock in a shop's form. When a longer text
  went, one line at the end says so.

It only opens pages. `hermes tools` sets up a web search.

`install.sh` and `update.sh` link it and make it `web.extract_backend`, once, and only
when you have no other page reader. Firecrawl, Exa, Tavily and Parallel are left alone,
and so is whatever you change later.

| To | Run, then restart Hermes |
|---|---|
| turn it off | `hermes plugins disable page-reader` |
| turn it on again | `hermes plugins enable page-reader`, then `hermes config set web.extract_backend page-reader` |
| use a service you added later | `hermes config set web.extract_backend <name>`, or pages are still read on this Mac |

To restart Hermes, run `launchctl kickstart -k gui/$(id -u)/com.hermes.serve`, and the same
with `ai.hermes.gateway` if you use Telegram.

[Doctor](doctor.md) warns when the assistant has no way to open a page, and names the fix.

---

[All guides](README.md) · [Hermes Assistant](../../README.md)
