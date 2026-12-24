# The sandbox computer: what is in its image, and whose it is

The image is put together on the owner's Mac by `tools/sandbox.sh setup`, after
the owner has seen the list of downloads and said yes. This repository contains
only the recipe and Hermes' own programs (`app/`). It contains no file from
NVIDIA, Debian or Chromium.

| Part | From | Licence |
|---|---|---|
| NOCA controllers v0.0.1 (`computer_controller`, `browser_controller`, `terminal_controller`) | NVIDIA, <https://github.com/NVIDIA/NOCA>, the release archive for Linux arm64 | Apache-2.0. The licence, notice and third-party files of the archive are in the image at `/opt/noca` |
| Debian 13 base image and packages, Chromium among them | Debian, `debian:trixie-slim` on Docker Hub and snapshot.debian.org | Each package's own, in the image at `/usr/share/doc/<package>/copyright` |
| `/opt/hermes`, the policy file for Chromium | this repository | the repository's licence |

The controllers are NVIDIA's, unmodified. Three helper scripts of the archive
are left out, because Hermes starts the programs itself.

Hermes Assistant is not made, sponsored or approved by NVIDIA, Debian or the
Chromium project. NVIDIA, Debian and Chromium are names of their owners, used
here only to say what the parts are.

Exact versions and checksums: `Dockerfile` (base image, NVIDIA's archive) and
`image.lock` (all 276 Debian packages).
