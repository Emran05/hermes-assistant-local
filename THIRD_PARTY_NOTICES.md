# Third-party notices

Hermes Assistant is MIT-licensed (see `LICENSE`). These parts were written by
others and keep their own licence.

| Part | From | Licence |
|---|---|---|
| The table of risky command patterns and its helper patterns in `dashboard/permissions.py` (`_DANGER_PATTERNS`, `_DP_*`) | [Hermes Agent](https://github.com/NousResearch/hermes-agent) 0.18.0, `tools/approval.py`, by Nous Research. Two patterns were rewritten into an equivalent, faster form | MIT, text below |
| `dashboard/vendor/motion/` | Motion 14.6.0 | MIT, `dashboard/vendor/motion/LICENSE.md` |
| `dashboard/vendor/anime/` | anime.js 4.5.0 | MIT, `dashboard/vendor/anime/LICENSE.md` |
| `dashboard/vendor/gsap/` | GSAP 3.15.0 | GSAP Standard "No Charge" License, **not MIT**, `dashboard/vendor/gsap/LICENSE.md` |

The interface was cleaned up with the method of
[unslop](https://github.com/heydamir/unslop) by Damir Sokolovsky
([@heydamir](https://x.com/heydamir)), licensed
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The method was applied to
this project's own code; no file of unslop is in this repository.

What `tools/sandbox.sh setup` downloads to your own Mac is listed in
`tools/sandbox/NOTICE.md`.

## Hermes Agent

```
MIT License

Copyright (c) 2025 Nous Research

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
