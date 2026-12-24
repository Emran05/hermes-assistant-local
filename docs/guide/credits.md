# Credits

Standing on: [NousResearch Hermes](https://github.com/NousResearch/hermes-agent) ·
[Apple MLX](https://github.com/ml-explore/mlx) ·
[Qwen](https://huggingface.co/Qwen) ·
[Graphify](https://github.com/Graphify-Labs/graphify) ·
[NVIDIA NOCA](https://github.com/NVIDIA/NOCA) (the optional sandbox computer)

The interface was cleaned up with the method of
[unslop](https://github.com/heydamir/unslop) by Damir Sokolovsky
([@heydamir](https://x.com/heydamir)), CC BY 4.0. No file of it is in this
repository.

## Third-party code

This repository is MIT-licensed except `dashboard/vendor/gsap/`. Parts written by
others keep their own notice, collected in
[`THIRD_PARTY_NOTICES.md`](../../THIRD_PARTY_NOTICES.md). One of them is the table of
risky commands in `dashboard/permissions.py`, copied from Hermes Agent (MIT,
© 2025 Nous Research). The dashboard
vendors three browser animation libraries under `dashboard/vendor/` (no CDN,
no build step); `dashboard/vendor/MANIFEST.json` pins each file's version and
sha256, and `tools/vendor-anim.sh --check` verifies them. Details are in
[`dashboard/vendor/README.md`](../../dashboard/vendor/README.md).

| Library | Version | License |
|---|---|---|
| Motion (`dashboard/vendor/motion/`) | 14.6.0 | MIT, © Motion B.V. |
| anime.js (`dashboard/vendor/anime/`) | 4.5.0 | MIT, © Julian Garnier |
| GSAP core, Flip, CustomEase (`dashboard/vendor/gsap/`) | 3.15.0 | GSAP Standard "No Charge" License (Webflow), **not MIT** |

The GSAP files are distributed under GreenSock's Standard "No Charge" License
(<https://gsap.com/standard-license>, effective 2025-04-30). Keep their
`@license` banners intact, and do not use GSAP to build a no-code visual
animation tool (the licence prohibits one that competes with Webflow), so this
project never ships an animation builder on it.
`dashboard/vendor/gsap/LICENSE.md` is the notice.

**Not in this repository:** `tools/sandbox.sh setup` downloads NVIDIA's NOCA
controllers v0.0.1 (Apache-2.0, unmodified) from NVIDIA, and Debian packages
under their own licences from Debian, into an image on your own Mac. Nothing of them is shipped or changed here.

## License

MIT — see [LICENSE](../../LICENSE), except `dashboard/vendor/gsap/` (see Third-party
code). © 2026 Emran Nasseri.

Hermes Assistant is a wrapper around, and is not affiliated with, NousResearch's
Hermes Agent. Model weights are distributed by their own authors under their own
licenses.

---

[All guides](README.md) · [Hermes Assistant](../../README.md)
