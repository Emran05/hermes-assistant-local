#!/bin/bash
# tools/sandbox.sh setup | status | remove
#
# The sandbox computer (optional): a throwaway Linux computer with its own web
# browser, in OrbStack. `setup` lists every download with its size, asks, and
# only then fetches anything. It asks only a person at a terminal. It never asks
# for a password and installs nothing on macOS itself.
#
# Everything about containers comes from dashboard/sandbox_box.py, so it exists
# once. Only the image, the settings folder and the plugin link are made here.
set -uo pipefail
umask 077

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)" || exit 1
PATH="$PATH:/usr/bin:/bin:/usr/sbin:/sbin"
BOX="$ROOT/dashboard/sandbox_box.py"
RECIPE="$ROOT/tools/sandbox"
ENABLE="$ROOT/hermes-plugins/plugin_enable.py"
PLUGIN_SRC="$ROOT/hermes-plugins/sandbox-computer"

say()  { printf '%s\n' "$*"; }
ok()   { printf '  ok    %s\n' "$*"; }
warn() { printf '  note  %s\n' "$*"; }
step() { printf '\n%s\n' "$*"; }
stop() { printf '\n%s\n' "$*" >&2; exit 1; }

usage() {
  say "tools/sandbox.sh setup    show what it downloads, ask, build and test it"
  say "tools/sandbox.sh status   say how it stands; changes nothing"
  say "tools/sandbox.sh remove   ask, then take it away again"
}

# ---------------------------------------------------------------- small helpers
find_python() {
  local c p
  PY=""
  for c in python3.14 python3.13 python3.12 python3; do
    p="$(command -v "$c" 2>/dev/null || true)"
    [ -n "$p" ] || continue
    if "$p" -c 'import sys; raise SystemExit(0 if sys.version_info[:2] >= (3,12) else 1)' 2>/dev/null; then
      PY="$p"
      return 0
    fi
  done
  stop "No Python 3.12 or newer was found. ./install.sh says how to get one."
}

box() { "$PY" -B "$BOX" "$@"; }

# The docker program with our own empty settings and nothing of this shell.
# Its input is never this terminal.
docker() { env -i PATH=/usr/bin:/bin HOME="$HOME" "${BASE[@]}" "$@" </dev/null; }

read_base() {
  local w
  BASE=()
  while IFS= read -r w; do BASE+=("$w"); done < <(box base 2>/dev/null)
  [ "${#BASE[@]}" -ge 5 ]
}

person() {
  if [ ! -t 0 ]; then
    say "This needs a person at the keyboard." >&2
    exit 2
  fi
}

said_yes() {      # $1 = the question; only the whole word counts
  local a=""
  printf '\n%s ' "$1"
  IFS= read -r a || true
  [ "$a" = "yes" ]
}

is_image() { [[ "$1" =~ ^sha256:[0-9a-f]{64}$ ]]; }

# Whose image is this? Prints ours, other, or nothing when it is gone. The record
# is only a file, so nothing is removed on its word: setup's own label must be on it.
whose() {
  docker image inspect --format '{{json .}}' "$1" 2>/dev/null | "$PY" -c 'import json,sys
c = json.load(sys.stdin).get("Config") or {}
print("ours" if (c.get("Labels") or {}).get("hermes.sandbox.image") == "1" else "other")' 2>/dev/null
}

drop_image() { [ "$(whose "$1")" = "ours" ] && docker image rm "$1" >/dev/null 2>&1; }

# ---------------------------------------------------------------- setup
show_downloads() {
  cat <<'LIST'

This will be downloaded:

  1. Debian 13, the base (debian:trixie-slim, arm64)               30,284,291 bytes
     from Docker Hub, registry-1.docker.io
     sha256 faa19aad47c2bab02ff384beff2e98af8a452d6a089015a639b502e123d48979
  2. 198 Debian packages: Chromium 156.0.8078.159, a screen,      209,992,708 bytes
     a window manager, fonts, Python, and what they need
     from snapshot.debian.org, as of 22 December 2026
     sha256 of each one in tools/sandbox/image.lock
  3. Debian's package lists, deleted after the build               10,180,765 bytes
     from snapshot.debian.org
     sha256 bfacad4ca61899ce20d4a0d439f29339f66541561b67506364efb88e27dee870
     sha256 e2bbd9e44cfdc8965357ce3ceabd4db72ed477f42f2ecc4e5ca06841afb78a04
     sha256 583e0084350ed44c95738e8ffcc90109bef96541777828844ba7086c9f3c2f43
  4. NVIDIA's NOCA controllers v0.0.1, Apache-2.0                 155,521,626 bytes
     from github.com/NVIDIA/NOCA
     sha256 7c95b7f645734ce7fa41940b741baae31adf52d85876af49b8fee0231841c844

  Together                                                        405,979,390 bytes
  That is about 406 MB, give or take 2 %. What Docker still has from an earlier
  setup is not downloaded again.

All of it goes into one image inside OrbStack, about 1 GB on disk.
Nothing is installed on macOS itself.
A checksum that differs ends the build, and nothing is switched on.
tools/sandbox.sh remove takes it away again.
LIST
}

checks() {
  local bytes gb free ids
  step "Checks"
  [ "$(id -u)" != "0" ] || stop "Run this as yourself, without sudo."
  [ "$(sysctl -n hw.optional.arm64 2>/dev/null)" = "1" ] || stop "The sandbox computer needs a Mac with Apple silicon."
  ok "Apple silicon"

  bytes="$(sysctl -n hw.memsize 2>/dev/null)"
  [[ "$bytes" =~ ^[0-9]+$ ]] || stop "The size of this Mac's memory could not be read."
  gb=$((bytes / 1073741824))
  [ "$gb" -ge 16 ] || stop "This Mac has $gb GB of memory. The sandbox computer needs at least 16 GB."
  if [ "$gb" -lt 24 ]; then
    warn "$gb GB of memory. It needs up to 4.25 GB beside the model, so this will be tight."
  else
    ok "$gb GB of memory"
  fi

  free="$(df -Pk "$HOME" 2>/dev/null | awk 'NR == 2 {print $4}')"
  [[ "$free" =~ ^[0-9]+$ ]] || stop "The free disk space could not be read."
  [ "$free" -ge 2929688 ] || stop "Only $((free * 1024 / 1000000)) MB are free on this disk. It needs 3 GB."
  ok "$((free * 1024 / 1000000000)) GB free"

  read_base || stop "OrbStack is not installed. The sandbox computer runs inside it: https://orbstack.dev"
  box ping || stop "OrbStack does not answer. Start it (open -a OrbStack) and run this again. Hermes never starts it."
  ok "OrbStack answers"

  BUILDX=""
  local b
  for b in "$(dirname "${BASE[0]}")/docker-buildx" /Applications/OrbStack.app/Contents/MacOS/xbin/docker-buildx; do
    if [ -x "$b" ]; then BUILDX="$b"; break; fi
  done
  [ -n "$BUILDX" ] || stop "OrbStack's build program (docker-buildx) was not found."

  ids="$(box containers)" || stop "Docker did not answer in time. Restart OrbStack and run this again."
  [ -z "$ids" ] || stop "A sandbox computer is running, or one was left over. Stop it on the Agent page, or wait 22 minutes, and run this again."
  ok "no sandbox computer is running"
}

# Whatever ends the script between the build and the record: the new image has
# no record, so nobody could find it later. It goes at once.
tidy() {
  local rc=$?
  trap - EXIT INT TERM HUP
  if [ -n "$NEW" ] && [ "$NEW" != "$OLD" ]; then
    drop_image "$NEW" || say "The new image $NEW is still in OrbStack." >&2
  fi
  [ -z "$TMP" ] || rm -rf "$TMP"
  exit "$rc"
}

setup() {
  local recipe out size start_s dst
  person
  find_python
  checks
  show_downloads
  said_yes "Type yes to download and build:" || { say "Nothing was downloaded or changed."; exit 1; }

  SBX="$HOME/.hermes/dashboard/sandbox"
  NEW="" TMP=""
  OLD="$(box setup-image)" || OLD=""
  trap tidy EXIT
  trap 'exit 130' INT TERM HUP

  mkdir -p "$SBX/docker-config/cli-plugins" && chmod 700 "$SBX" "$SBX/docker-config" \
    && ln -sfn "$BUILDX" "$SBX/docker-config/cli-plugins/docker-buildx" \
    && TMP="$(mktemp -d "$SBX/build-XXXXXX")" || stop "The folder $SBX could not be made. Nothing was downloaded."

  step "Building (some minutes)"
  recipe="$(box recipe "$RECIPE")" || stop "The recipe in tools/sandbox could not be read. Nothing was downloaded."
  docker buildx build --builder default --progress plain --platform linux/arm64 \
      --provenance=false --sbom=false --build-arg SOURCE_DATE_EPOCH=1797897600 \
      --label hermes.sandbox.image=1 --label hermes.sandbox.proto=1 --label "hermes.sandbox.recipe=$recipe" \
      --iidfile "$TMP/image" -t hermes-sandbox:1 "$RECIPE" \
    || stop "The build did not finish; the lines above say why. Nothing was switched on."
  out="$(cat "$TMP/image" 2>/dev/null)"
  is_image "$out" || stop "The build gave no image. Nothing was switched on."
  NEW="$out"
  [ "$(box recipe "$RECIPE")" = "$recipe" ] || stop "The recipe changed during the build. Nothing was switched on; run this again."
  size="$(docker image inspect --format '{{json .}}' "$NEW" \
          | "$PY" -c 'import json,sys; print(int(json.load(sys.stdin)["Size"]))' 2>/dev/null)" \
    || stop "The new image could not be read. Nothing was switched on."
  ok "built, $((size / 1000000)) MB on disk"

  step "Self-test (visits no website)"
  if ! box selftest "$NEW" | tee "$TMP/selftest" | sed '/^{/d; s/^/  /'; then
    # What failed here can be the engine, not only the new image. So an earlier
    # setup is switched off as well: a test that failed never leaves one behind.
    rm -f "$SBX/setup.json"
    if [ -n "$OLD" ] && [ "$OLD" != "$NEW" ]; then drop_image "$OLD"; fi
    OLD=""
    stop "The self-test failed, so the sandbox computer stays off."
  fi
  start_s="$(tail -n 1 "$TMP/selftest" | "$PY" -c 'import json,sys; print(float(json.loads(sys.stdin.read())["start_s"]))' 2>/dev/null)" \
    || stop "The self-test gave no result. Nothing was switched on."

  box write-setup "$NEW" "$recipe" "$size" "$start_s" || stop "The setup could not be written down. Nothing was switched on."
  if [ -n "$OLD" ] && [ "$OLD" != "$NEW" ]; then
    if [ "$(whose "$OLD")" = "other" ]; then
      warn "the earlier record named an image that is not from this script, so it stays: $OLD"
    else
      drop_image "$OLD" && ok "the image it replaces is gone" || warn "the image it replaces could not be removed: $OLD"
    fi
  fi
  NEW=""
  ok "it starts in $start_s s"

  step "The agent's tool"
  dst="$HOME/.hermes/plugins/sandbox-computer"
  mkdir -p "$HOME/.hermes/plugins"
  # never delete something the owner may have made or edited by hand
  moved="$("$PY" -B "$ENABLE" sandbox-computer --aside 2>&1)" || true
  [ -z "$moved" ] || warn "$moved"
  if ln -sfn "$PLUGIN_SRC" "$dst" && out="$("$PY" -B "$ENABLE" sandbox-computer 2>&1)"; then
    ok "linked and switched on"
    say ""
    say "You can use it on the Agent page now. For the agent to be able to ask for it,"
    say "Hermes has to restart. That ends a chat that is running:"
    say "  launchctl kickstart -k gui/\$(id -u)/com.hermes.serve"
    # only on a Mac that has the Telegram gateway; without it the line is an error
    [ ! -e "$HOME/Library/LaunchAgents/ai.hermes.gateway.plist" ] \
      || say "  launchctl kickstart -k gui/\$(id -u)/ai.hermes.gateway"
  else
    warn "it could not be switched on, so only you can start the sandbox computer: ${out:-no link}"
  fi

  step "The sandbox computer is ready. It is on the Agent page, under Screen."
  exit 0
}

# ---------------------------------------------------------------- status
status() {
  local img="" ids
  find_python
  "$PY" -B - "$ROOT" <<'PYTHON' || stop "dashboard/sandbox_box.py could not be read."
import os, sys, time
sys.path.insert(0, os.path.join(sys.argv[1], "dashboard"))
import sandbox_box as b
s = b.read_setup()
if s is None:
    print("Not set up. tools/sandbox.sh setup shows what it downloads, then asks."
          if not os.path.exists(b.SETUP_FILE) else
          "Its setup record cannot be read, so it stays off. tools/sandbox.sh setup makes a new one.")
else:
    days = max(0, int((time.time() - s["built_at"]) // 86400))
    print("Set up %s, %d MB on disk, starts in %.1f s." % (
        "today" if not days else "%d day%s ago" % (days, "" if days == 1 else "s"), s["bytes"] // 1000000, s["start_s"]))
    print("Image: " + s["image"])
    if s["proto"] != b.PROTO:
        print("It does not fit this version of Hermes. Run tools/sandbox.sh setup.")
    elif b.recipe_hash(os.path.join(sys.argv[1], "tools", "sandbox")) != s["recipe"]:
        print("This copy of Hermes has a newer recipe. tools/sandbox.sh setup builds it.")
    if days > b.IMAGE_OLD_DAYS:
        print("Its browser gets no updates. tools/sandbox.sh setup builds it anew.")
PYTHON
  img="$(box setup-image)" || img=""
  if ! read_base; then
    say "OrbStack: not installed."
  elif ! box ping; then
    say "OrbStack: not running. Hermes never starts it."
  else
    say "OrbStack: running."
    if [ -n "$img" ]; then
      docker image inspect --format '{{.Id}}' "$img" >/dev/null 2>&1 \
        || say "Its image is gone. Run tools/sandbox.sh setup."
      if ids="$(box containers)"; then
        if [ -n "$ids" ]; then say "A sandbox computer is running."; else say "None is running."; fi
      else
        say "Docker did not answer in time."
      fi
    fi
  fi
  if [ ! -L "$HOME/.hermes/plugins/sandbox-computer" ]; then
    say "The agent's tool: off."
  elif "$PY" -B "$ENABLE" sandbox-computer --check >/dev/null 2>&1; then
    say "The agent's tool: on."
  else
    say "The agent's tool: linked, but not switched on in Hermes' list."
  fi
  exit 0
}

# ---------------------------------------------------------------- remove
remove() {
  local img dst ids="" up=0 other=""
  person
  find_python
  SBX="$HOME/.hermes/dashboard/sandbox"
  dst="$HOME/.hermes/plugins/sandbox-computer"
  img="$(box setup-image)" || img=""
  if read_base; then
    if box ping; then
      up=1
      ids="$(box containers)" || stop "Docker did not answer in time. Nothing was changed. Restart OrbStack and run this again."
      if [ -n "$img" ] && [ "$(whose "$img")" = "other" ]; then other="$img" img=""; fi
    elif [ -n "$img" ]; then
      stop "OrbStack does not answer, so its image cannot be removed. Start it (open -a OrbStack) and run this again. To switch the sandbox computer off now: Settings, Permissions & Trust, Sandbox computer, Never."
    fi
  fi
  if [ -z "$img$other" ] && [ ! -e "$SBX" ] && [ ! -L "$dst" ]; then
    say "There is nothing to remove."
    exit 0
  fi

  say "This will be removed:"
  [ -z "$ids" ] || say "  - a sandbox computer that is running now, with all that is in it"
  [ -z "$img" ] || say "  - its image in OrbStack, $img"
  say "  - the folder $SBX"
  [ ! -L "$dst" ] || say "  - the link $dst"
  [ -z "$other" ] || say "Its record names an image that is not from this script, so that one stays: $other"
  said_yes "Type yes to remove it:" || { say "Nothing was changed."; exit 1; }

  if [ "$up" = 1 ]; then
    box remove-containers || stop "Docker did not remove the running sandbox computer. Nothing else was changed. Restart OrbStack and run this again."
    if [ -n "$img" ] && ! drop_image "$img" \
       && docker image inspect --format '{{.Id}}' "$img" >/dev/null 2>&1; then
      stop "The image could not be removed; something else uses it: $img. Nothing else was changed."
    fi
  fi
  rm -rf "$SBX" || stop "The folder $SBX could not be removed."
  if [ -L "$dst" ]; then
    rm -f "$dst"
  elif [ -e "$dst" ]; then
    warn "$dst is not our link, so it stays"
  fi

  say ""
  say "The sandbox computer is gone. Two things stay:"
  say "  - Docker's build cache, up to about 1 GB. It cannot be removed for this image alone."
  say "  - the name sandbox-computer in Hermes' list of plugins. It does nothing."
  exit 0
}

# Read to its end before anything runs: an update may replace this file meanwhile.
case "${1:-}" in
  setup)  [ $# -eq 1 ] || { usage; exit 2; }; setup ;;
  status) [ $# -eq 1 ] || { usage; exit 2; }; status ;;
  remove) [ $# -eq 1 ] || { usage; exit 2; }; remove ;;
  "" | help | -h | --help) usage; exit 0 ;;
  *) usage >&2; exit 2 ;;
esac
