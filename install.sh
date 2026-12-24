#!/usr/bin/env bash
# install.sh — set up Hermes Assistant on a fresh Mac.
#
# What it does (and, deliberately, what it does not):
#   * preflight — macOS version, Apple Silicon, Xcode command line tools, a
#     usable Python. It NEVER installs system software for you; it prints the
#     exact command to run and stops.
#   * creates ~/.hermes/{dashboard,logs} and seeds ~/.hermes/.env and
#     ~/.hermes/config.yaml from the templates in this repo — only if they do
#     not already exist. Your existing config is never overwritten.
#   * checks the `hermes` CLI (NousResearch Hermes Agent): this release works
#     with 0.18. With another version it stops before it changes anything and
#     prints how to get 0.18; with none it prints the same steps and goes on.
#   * installs the isolated mlx-vlm venv (it asks first). The models need it.
#   * with --app, builds the native window (app/build-app.sh) and installs it.
#   * finally runs ./install-services.sh, which installs the launchd agents.
#   * exits 0 when it left nothing undone, 3 when it ran to the end but something
#     chat needs is missing (it then ends with "Not finished" and what is left to
#     do), and anything else when it stopped on the way. It says "Done." only when
#     a chat can work, as far as files can tell; on a new Mac you first pick a
#     model in the dashboard.
#
# Usage:
#   ./install.sh                 # everything except the .app
#   ./install.sh --app           # also build + install Hermes Assistant.app
#   ./install.sh --dry-run       # print the plan, change nothing
#   ./install.sh --no-services   # stop before installing launchd services
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
HERMES_DIR="$HOME/.hermes"
DRY=0
WITH_APP=0
WITH_SERVICES=1
WITH_VENV=""

while [ $# -gt 0 ]; do
  case "$1" in
    --app)         WITH_APP=1; shift ;;
    --dry-run)     DRY=1; shift ;;
    --no-services) WITH_SERVICES=0; shift ;;
    --mlx-venv)    WITH_VENV=1; shift ;;
    --no-mlx-venv) WITH_VENV=0; shift ;;
    -h|--help)
      awk 'NR>1 && /^#/ {sub(/^# ?/, ""); print; next} NR>1 {exit}' "${BASH_SOURCE[0]}"
      exit 0 ;;
    *) echo "install.sh: unknown option: $1" >&2; exit 2 ;;
  esac
done

B="$(printf '\033[1m')"; N="$(printf '\033[0m')"
DIM="$(printf '\033[2m')"
step()  { echo; echo "${B}==> $*${N}"; }
info()  { echo "    $*"; }
warn()  { echo "    ! $*"; }
plan()  { echo "    ${DIM}[dry-run]${N} would $*"; }
FAILED=0
fail()  { echo "    ✗ $*"; FAILED=1; }
oky()   { echo "    ✓ $*"; }

echo
echo "${B}Hermes Assistant — installer${N}"
echo "    install dir : $ROOT"
echo "    data dir    : $HERMES_DIR   (never overwritten by this script)"
[ "$DRY" = "1" ] && echo "    mode        : DRY RUN — nothing will be changed"

# ===========================================================================
# 1. preflight
# ===========================================================================
step "Preflight"

# --- macOS 14+
OSV="$(sw_vers -productVersion 2>/dev/null || echo 0)"
OSMAJ="${OSV%%.*}"
if [ "${OSMAJ:-0}" -ge 14 ] 2>/dev/null; then
  oky "macOS $OSV"
else
  fail "macOS $OSV — Hermes Assistant needs macOS 14 (Sonoma) or newer."
  info "  Fix: Apple menu › System Settings › General › Software Update."
fi

# --- Apple Silicon
ARCH="$(uname -m 2>/dev/null || echo unknown)"
if [ "$ARCH" = "arm64" ]; then
  oky "Apple Silicon ($ARCH)"
else
  fail "CPU is $ARCH — this build is Apple Silicon only (MLX runs on the Apple GPU/ANE)."
  info "  There is no Intel path: the local model server requires an M-series chip."
fi

# --- Xcode command line tools (swiftc, git)
if xcode-select -p >/dev/null 2>&1 && command -v swiftc >/dev/null 2>&1; then
  oky "Xcode command line tools ($(xcode-select -p))"
else
  fail "Xcode command line tools are missing (needed for swiftc and git)."
  info "  Fix: xcode-select --install     then re-run this script."
fi

# --- Python 3.12+
# PYTHON-LOOKUP: the same lines in install.sh and install-services.sh, change
# both or neither. `python3` first, so a Mac that is set up keeps the Python its
# services already use; Apple's own /usr/bin/python3 is too old.
PY=""
for c in python3 python3.14 python3.13 python3.12; do
  p="$(command -v "$c" 2>/dev/null || true)"
  [ -n "$p" ] || continue
  if "$p" -c 'import sys; raise SystemExit(0 if sys.version_info[:2] >= (3,12) else 1)' 2>/dev/null; then
    PY="$p"; break
  fi
done
# PYTHON-LOOKUP end
if [ -n "$PY" ]; then
  oky "Python $("$PY" -c 'import sys;print("%d.%d.%d"%sys.version_info[:3])')  ($PY)"
else
  fail "No Python 3.12 or newer on PATH (the dashboard is stdlib-only, but needs 3.12+)."
  info "  Fix: brew install python@3.12      (or download from python.org)"
  info "  Then re-run this script."
fi

# --- certifi (the framework pythons ship without wired-up root certs)
if [ -n "$PY" ] && ! "$PY" -c 'import certifi' >/dev/null 2>&1; then
  warn "certifi is not installed for $PY — HTTPS calls (weather, news, update"
  info "  checks) may fail with CERTIFICATE_VERIFY_FAILED."
  info "  Fix: $PY -m pip install --user certifi"
fi

# --- Hermes Agent: which version works is known in one place,
# dashboard/hermes_version.py. Before anything is changed: with another version
# this Mac would end up with a dashboard whose chats fail.
HERMES_STATE=ok
ELSEWHERE="is not where this app starts it"     # hermes_version.py says it of one that is only elsewhere on PATH
hv_rc=4; hv_out=""
model_lines() {    # the lines config.yaml needs, with the model that is served here
  awk -v id="$ACTIVE" '/^model:/ {print "      " $0; on=1; next} on && /^[^ #]/ {exit}
       on && /^  default:/ && id != "" {print "        default: " id; next}
       on && /^  (default|provider|base_url):/ {sub(/ +#.*/, ""); print "      " $0}' "$ROOT/config.yaml"
}
hermes_steps() {   # how to get the supported version, indented like info
  "$PY" "$ROOT/dashboard/hermes_version.py" steps "$@" | sed 's/^\(.\)/      \1/'
}
if [ -n "$PY" ]; then
  hv_rc=0
  hv_out="$("$PY" "$ROOT/dashboard/hermes_version.py" check 2>&1)" || hv_rc=$?
  case "$hv_rc" in
    0) case "$hv_out" in *", but "*) warn "$hv_out" ;; *) oky "$hv_out" ;; esac ;;
    3) fail "$hv_out"
       echo; hermes_steps --back; echo ;;
    5) HERMES_STATE=missing
       warn "$hv_out The steps are further down." ;;
    *) [ "$hv_rc" = "4" ] || hv_out="Could not check the Hermes Agent version (dashboard/hermes_version.py did not run)."
       # A Mac that is already set up goes on: its agent may work and only
       # print something odd. A new one does not start on a guess.
       if [ -e "$HERMES_DIR/dashboard/settings.json" ] \
          || [ -e "$HOME/Library/LaunchAgents/com.hermes.dashboard.plist" ]; then
         warn "$hv_out"
         info "  Going on, because Hermes Assistant is already set up here. If new chats"
         info "  fail, look at \`hermes --version\`: it has to say 0.18."
       else
         fail "$hv_out"
         [ "$hv_rc" != "4" ] || { echo; hermes_steps --back; echo; }
       fi ;;
  esac
fi

# --- optional but expected tools
command -v git   >/dev/null 2>&1 && oky "git"   || warn "git not found — updates will fall back to the tarball path"
command -v curl  >/dev/null 2>&1 && oky "curl"  || warn "curl not found — tarball updates will not work"
command -v rsync >/dev/null 2>&1 && oky "rsync" || warn "rsync not found — tarball updates will not work"

if [ "$FAILED" = "1" ]; then
  echo
  echo "${B}Preflight failed.${N} Fix the ✗ items above and run ./install.sh again."
  echo "Nothing has been changed."
  exit 1
fi

# ===========================================================================
# 2. data directory + config seeds
# ===========================================================================
step "Data directory"
for d in "$HERMES_DIR" "$HERMES_DIR/dashboard" "$HERMES_DIR/logs"; do
  if [ -d "$d" ]; then
    oky "$d (exists)"
  elif [ "$DRY" = "1" ]; then
    plan "create $d"
  else
    mkdir -p "$d" && oky "created $d"
  fi
done

# --- model on-demand default (2026-09-10 audit A09) -------------------------
# mlx-server.sh refuses an unsolicited start (no fresh dashboard-minted start
# token) unless HERMES_MODEL_ALWAYS_ON=1 — but until now no installer ever
# created the (now informational) model-autostart-off marker, so a fresh
# install had no record of that choice either way. "Fresh" here means no
# settings.json and no marker yet — i.e. this Mac has never been set up —
# so a --no-services install (which never reaches install-services.sh, the
# other place this same check runs) still gets the on-demand default.
DASH_DATA="$HERMES_DIR/dashboard"
AUTOSTART_MARKER="$DASH_DATA/model-autostart-off"
ALWAYS_ON_MARKER="$DASH_DATA/model-always-on"
SETTINGS_FILE_PATH="$DASH_DATA/settings.json"
if [ "${HERMES_MODEL_ALWAYS_ON:-0}" = "1" ] || [ -f "$ALWAYS_ON_MARKER" ]; then
  if [ "$DRY" = "1" ]; then
    plan "keep the model server always-on (HERMES_MODEL_ALWAYS_ON)"
  else
    mkdir -p "$DASH_DATA"
    : > "$ALWAYS_ON_MARKER"
    rm -f "$AUTOSTART_MARKER"
    oky "HERMES_MODEL_ALWAYS_ON=1 — model server will stay always-on"
  fi
elif [ ! -e "$SETTINGS_FILE_PATH" ] && [ ! -e "$AUTOSTART_MARKER" ]; then
  if [ "$DRY" = "1" ]; then
    plan "create $AUTOSTART_MARKER (fresh install: model server starts on-demand only)"
  else
    mkdir -p "$DASH_DATA"
    : > "$AUTOSTART_MARKER"
    oky "fresh install: model server set to on-demand by default"
    info "  (set HERMES_MODEL_ALWAYS_ON=1 before running this script to keep it always-on)"
  fi
else
  oky "model server autostart setting left as-is"
fi

seed() {   # seed <template> <dest> <mode>
  local src="$1" dst="$2" mode="$3"
  if [ -e "$dst" ]; then
    oky "$(basename "$dst") already exists — left untouched"
    return
  fi
  if [ ! -f "$src" ]; then
    warn "template missing: $src"
    return
  fi
  if [ "$DRY" = "1" ]; then
    plan "copy $(basename "$src") -> $dst (mode $mode)"
  else
    cp "$src" "$dst"
    chmod "$mode" "$dst"
    oky "seeded $dst (mode $mode) — EDIT IT before first use"
  fi
}
seed "$ROOT/env.example" "$HERMES_DIR/.env" 600
# a new config.yaml knows nothing of an earlier choice about page-reader
if [ "$DRY" != "1" ] && [ ! -e "$HERMES_DIR/config.yaml" ]; then
  rm -f "$HERMES_DIR/dashboard/page-reader-set"
fi
seed "$ROOT/config.yaml" "$HERMES_DIR/config.yaml" 644

# ===========================================================================
# 3. the Hermes agent CLI
# ===========================================================================
step "Hermes Agent CLI"
# A config.yaml that was already here is kept, whatever model it names: Hermes'
# own installer writes one that uses a model on the internet.
CONFIG_RC=0
if [ -n "$PY" ]; then
  cfg_out="$("$PY" "$ROOT/dashboard/hermes_version.py" config 2>&1)" || CONFIG_RC=$?
  case "$CONFIG_RC" in 0|3|4|5|6) ;;
    *) cfg_out="Could not read ~/.hermes/config.yaml (dashboard/hermes_version.py did not run)." ;; esac
fi
if [ "$HERMES_STATE" != "missing" ]; then
  oky "hermes found ($([ -x "$HOME/.local/bin/hermes" ] && echo "$HOME/.local/bin/hermes" || command -v hermes))"
else
  case "$hv_out" in
    *"$ELSEWHERE"*) warn "Hermes Agent is not where this app starts it." ;;
    *) warn "the \`hermes\` CLI is not installed." ;;
  esac
  info "  Hermes Assistant is a dashboard + services around NousResearch's Hermes"
  info "  Agent. The dashboard runs without it, but chat does not."
  echo
  hermes_steps
  echo
  if [ "$CONFIG_RC" = "0" ] || [ "$CONFIG_RC" = "5" ]; then
    info "  The agent then starts with ~/.hermes/config.yaml, which already points at"
    info "  the model on this Mac. Telegram: RUNBOOK.md § 4."
  fi
fi
case "$CONFIG_RC" in
  3) warn "Your own ~/.hermes/config.yaml is kept, but it does not use the model on"
     info "  this Mac. What it needs is at the end." ;;
  6) warn "$cfg_out" ;;
  0|5) ;;
  *) warn "$cfg_out" ;;
esac

# ===========================================================================
# 4. agent plugins
# ===========================================================================
step "Agent plugins"
# tool-budget caps how much of any single tool result reaches the model. It
# runs inside the agent (hook `transform_tool_result`), so it is a plugin, not
# dashboard code: linked into ~/.hermes/plugins and switched on in
# plugins.enabled. Both steps are idempotent — a re-run changes nothing. A real
# folder in the link's place, and copies earlier versions left beside it, go to
# ~/.hermes/plugins-old first (--aside): Hermes would load them as well.
TB_SRC="$ROOT/hermes-plugins/tool-budget"
TB_DST="$HERMES_DIR/plugins/tool-budget"
if [ ! -f "$TB_SRC/__init__.py" ]; then
  warn "hermes-plugins/tool-budget is missing from this checkout — skipped"
elif [ "$DRY" = "1" ]; then
  plan "link $TB_DST -> hermes-plugins/tool-budget"
  plan "add tool-budget to plugins.enabled in $HERMES_DIR/config.yaml (backed up first)"
else
  mkdir -p "$HERMES_DIR/plugins"
  tb_old="$("${PY:-python3}" "$ROOT/hermes-plugins/plugin_enable.py" tool-budget \
                 --aside --config "$HERMES_DIR/config.yaml" 2>&1)" || true
  [ -z "$tb_old" ] || warn "$tb_old"
  if [ -L "$TB_DST" ] && [ "$(readlink "$TB_DST")" = "$TB_SRC" ]; then
    oky "tool-budget already linked"
  else
    ln -sfn "$TB_SRC" "$TB_DST"
    oky "linked ~/.hermes/plugins/tool-budget -> hermes-plugins/tool-budget"
  fi
  if [ -f "$HERMES_DIR/config.yaml" ]; then
    if tb_out="$("${PY:-python3}" "$ROOT/hermes-plugins/plugin_enable.py" \
                 tool-budget --config "$HERMES_DIR/config.yaml" 2>&1)"; then
      oky "plugins.enabled: $tb_out"
    else
      warn "could not enable tool-budget: $tb_out"
    fi
  else
    warn "no config.yaml yet — run this script again to enable tool-budget"
  fi
  info "Tool results over ~24,000 chars (about 10% of a 65k context) are"
  info "trimmed to head+tail and the full output is written to"
  info "~/.hermes/dashboard/spill. Change it in Settings > Models >"
  info "Long tool results. Plugins load when the agent backend starts, which"
  info "the services step below does."
fi

# approval-gate puts computer_use desktop actions and writes to shell rc files,
# LaunchAgents, ~/.hermes and this install dir behind Hermes' own approval
# prompt (the dashboard card / Telegram), and blocks them in unattended runs
# (`hermes -z`, cron), which have no prompt at all. Same link + enable steps.
AG_SRC="$ROOT/hermes-plugins/approval-gate"
AG_DST="$HERMES_DIR/plugins/approval-gate"
if [ ! -f "$AG_SRC/__init__.py" ]; then
  warn "hermes-plugins/approval-gate is missing from this checkout — skipped"
elif [ "$DRY" = "1" ]; then
  plan "link $AG_DST -> hermes-plugins/approval-gate"
  plan "add approval-gate to plugins.enabled in $HERMES_DIR/config.yaml (backed up first)"
else
  mkdir -p "$HERMES_DIR/plugins"
  ag_old="$("${PY:-python3}" "$ROOT/hermes-plugins/plugin_enable.py" approval-gate \
                 --aside --config "$HERMES_DIR/config.yaml" 2>&1)" || true
  [ -z "$ag_old" ] || warn "$ag_old"
  if [ -L "$AG_DST" ] && [ "$(readlink "$AG_DST")" = "$AG_SRC" ]; then
    oky "approval-gate already linked"
  else
    ln -sfn "$AG_SRC" "$AG_DST"
    oky "linked ~/.hermes/plugins/approval-gate -> hermes-plugins/approval-gate"
  fi
  if [ -f "$HERMES_DIR/config.yaml" ]; then
    if ag_out="$("${PY:-python3}" "$ROOT/hermes-plugins/plugin_enable.py" \
                 approval-gate --config "$HERMES_DIR/config.yaml" 2>&1)"; then
      oky "plugins.enabled: $ag_out"
    else
      warn "could not enable approval-gate: $ag_out"
    fi
  else
    warn "no config.yaml yet — run this script again to enable approval-gate"
  fi
fi

# page-reader opens web pages for the assistant (web_extract). The free search
# backends only find pages, and without a reader every page fails to open. It
# is switched on once, and only when no other reader is set up; what you change
# afterwards stays (plugin_enable.py --extract-backend).
PR_SRC="$ROOT/hermes-plugins/page-reader"
PR_DST="$HERMES_DIR/plugins/page-reader"
if [ ! -f "$PR_SRC/__init__.py" ]; then
  warn "hermes-plugins/page-reader is missing from this checkout — skipped"
elif [ "$DRY" = "1" ]; then
  plan "link $PR_DST -> hermes-plugins/page-reader"
  plan "make page-reader web.extract_backend in $HERMES_DIR/config.yaml, unless another page reader is set (backed up first)"
else
  mkdir -p "$HERMES_DIR/plugins"
  pr_old="$("${PY:-python3}" "$ROOT/hermes-plugins/plugin_enable.py" page-reader \
                 --aside --config "$HERMES_DIR/config.yaml" 2>&1)" || true
  [ -z "$pr_old" ] || warn "$pr_old"
  if [ -L "$PR_DST" ] && [ "$(readlink "$PR_DST")" = "$PR_SRC" ]; then
    oky "page-reader already linked"
  else
    ln -sfn "$PR_SRC" "$PR_DST"
    oky "linked ~/.hermes/plugins/page-reader -> hermes-plugins/page-reader"
  fi
  if [ -f "$HERMES_DIR/config.yaml" ]; then
    if pr_out="$("${PY:-python3}" "$ROOT/hermes-plugins/plugin_enable.py" \
                 page-reader --extract-backend --config "$HERMES_DIR/config.yaml" 2>&1)"; then
      oky "web pages: $pr_out"
      info "It opens pages, it does not search. 'hermes tools' sets up a web search."
    else
      warn "could not enable page-reader: $pr_out"
    fi
  else
    warn "no config.yaml yet — run this script again to enable page-reader"
  fi
fi

# ===========================================================================
# 5. model server backend (the isolated venv the models run in)
# ===========================================================================
step "Model environment (needed)"
# finished = install-mlx-vlm-venv.sh got to its end and left its mark; the folder,
# or mlx-vlm in it, is also what a broken-off run leaves. An environment from
# before that mark is tried once.
venv_ready() {
  local v="$HOME/.hermes/mlx-vlm-venv"
  [ ! -e "$v/.hermes-ready" ] || return 0
  ls -d "$v"/lib/python*/site-packages/mlx_vlm-*.dist-info >/dev/null 2>&1 || return 1
  [ "$DRY" != "1" ] || return 0
  "$v/bin/python" -c 'import mlx.core, mlx_vlm, os; os._exit(0)' >/dev/null 2>&1 || return 1
  echo "checked by install.sh" > "$v/.hermes-ready"
}
NO_MODEL=0
OLD_MLX=0          # an mlx-lm the services' python3 can load: what models start in without the environment
if (cd / && PATH="$(dirname "$PY"):$PATH" python3 -c 'import importlib.util as u, sys
sys.exit(u.find_spec("mlx_lm") is None)') >/dev/null 2>&1; then OLD_MLX=1; fi
if venv_ready; then
  oky "mlx-vlm environment already installed"
else
  info "The models run in a Python environment of their own,"
  if [ "$OLD_MLX" = "1" ]; then
    info "~/.hermes/mlx-vlm-venv. Without it they start in the mlx-lm that is on this"
    info "Mac, which is slower and cannot load all of them."
  else
    info "~/.hermes/mlx-vlm-venv. Without it no model can run."
  fi
  info "Download: mlx-vlm 0.6.14, Apple's MLX and the packages they need, from"
  info "PyPI: a few hundred MB, about 700 MB once installed. The model itself is"
  info "not in it: you pick one in the dashboard afterwards (about 2 to 17 GB)."
  if [ "$DRY" = "1" ]; then
    if [ "$WITH_VENV" = "0" ]; then plan "skip it (--no-mlx-venv); ./install-mlx-vlm-venv.sh installs it later"
    else plan "ask, and on yes run ./install-mlx-vlm-venv.sh (without a terminal: only with --mlx-venv)"; fi
  else
    if [ -n "$WITH_VENV" ]; then
      ans="$WITH_VENV"
    elif [ -t 0 ]; then
      printf "    Install it now? [Y/n] "
      read -r reply || reply="n"
      case "$reply" in n|N|no|NO|No) ans=0 ;; *) ans=1 ;; esac
    else
      ans=0
      info "There is no terminal to ask in, so it is not installed now."
    fi
    if [ "$ans" = "1" ]; then
      bash "$ROOT/install-mlx-vlm-venv.sh" || { NO_MODEL=1; warn "that did not work — run ./install-mlx-vlm-venv.sh again"; }
    fi
    venv_ready || NO_MODEL=1
  fi
fi

# ===========================================================================
# 6. the app bundle (opt-in)
# ===========================================================================
step "Native app window"
if [ "$WITH_APP" != "1" ]; then
  info "Skipped (pass --app to build it). Without the app, open the dashboard in"
  info "a browser at http://127.0.0.1:7788 once the services are running."
elif [ "$DRY" = "1" ]; then
  plan "run app/build-app.sh and copy Hermes Assistant.app to /Applications"
else
  info "building (swiftc, ~30s)…"
  bash "$ROOT/app/build-app.sh"
  echo
  info "${B}First launch.${N} An app built on this Mac opens normally. Only one that was"
  info "downloaded is blocked the first time, because Apple has not notarised it: try"
  info "to open it once, then System Settings › Privacy & Security › Open Anyway."
  info ""
  info "${B}Full Disk Access.${N} The Message Center reads ~/Library/Messages/chat.db,"
  info "which macOS protects. Grant it in System Settings › Privacy & Security ›"
  info "Full Disk Access › + › Hermes Assistant.app, then relaunch the app. Note"
  info "that REBUILDING the app changes its ad-hoc signature, so macOS treats it as"
  info "a new app and you must remove and re-add it there after every rebuild."
fi

# ===========================================================================
# 6b. the dictation helper (its own bundle, always built when it can be)
# ===========================================================================
# A SEPARATE app from Hermes Assistant.app on purpose: it needs its own
# Microphone and Accessibility grants and will be rebuilt whenever dictation
# changes, and rebuilding the MAIN app would drop its Full Disk Access. This
# step only BUILDS it — launching is the user's job, because a GUI launch is
# what makes the helper the process macOS attributes the microphone prompt to.
step "Dictation helper"
if ! command -v swiftc >/dev/null 2>&1; then
  info "Skipped — swiftc is not installed (xcode-select --install), so voice"
  info "dictation is unavailable. Everything else works without it."
elif [ "$DRY" = "1" ]; then
  plan "run app/build-dictation.sh (builds app/build/Hermes Dictation.app; never launches it)"
else
  if bash "$ROOT/app/build-dictation.sh"; then
    info "Built. To use it: open \"$ROOT/app/build/Hermes Dictation.app\", grant"
    info "Microphone and Accessibility when asked, then hold Right Option and talk."
    info "Rebuilding the helper resets both grants (it is ad-hoc signed)."
  else
    warn "the dictation helper did not build — dictation stays off, nothing else changes"
  fi
fi

# ===========================================================================
# 7. services
# ===========================================================================
step "Background services"
if [ "$WITH_SERVICES" != "1" ]; then
  info "Skipped (--no-services). Run ./install-services.sh when you are ready."
elif [ "$DRY" = "1" ]; then
  plan "run ./install-services.sh — dashboard :7788 + agent backend :9119 always-on"
  info "  (the two model servers are installed ON-DEMAND and start on first use)"
else
  HERMES_VERSION_CHECKED=1 bash "$ROOT/install-services.sh"
fi

# ===========================================================================
# done
# ===========================================================================
echo
if [ "$DRY" = "1" ]; then
  echo "${B}Dry run complete — nothing was changed.${N}"
  exit 0
fi
# What a chat needs, as far as files can tell. The model id is the one the model
# server serves; it refuses a request for any other.
HV="$ROOT/dashboard/hermes_version.py"
ACTIVE="$("$PY" "$HV" model 2>/dev/null || true)"
ON_DISK=0          # is that model here, whole (mlx-server.sh asks the same)
if [ -n "$ACTIVE" ] && env -u HF_HOME -u HF_HUB_CACHE -u HERMES_MODELS_FILE -u MLX_VLM_MODEL_SUBFOLDER \
     "$PY" "$ROOT/mlx-vlm-launch.py" --local-ready "$ACTIVE" >/dev/null 2>&1; then ON_DISK=1; fi
# with an environment that is there and does not load, mlx-server.sh does not go
# back to mlx-lm
if [ -x "$HERMES_DIR/mlx-vlm-venv/bin/python" ] \
   && { ls -d "$HERMES_DIR"/mlx-vlm-venv/lib/python*/site-packages/mlx_vlm-*.dist-info >/dev/null 2>&1 \
        || grep -q '"backend": "mlx_vlm"' "$DASH_DATA/server-backend" 2>/dev/null; }; then OLD_MLX=0; fi
NO_SERVICES=0
for l in dashboard serve mlx-server; do
  [ -e "$HOME/Library/LaunchAgents/com.hermes.$l.plist" ] || NO_SERVICES=1
done
UNSURE=0
case "$hv_rc" in 0) case "$hv_out" in *", but "*) UNSURE=1 ;; esac ;; 5) ;; *) UNSURE=1 ;; esac
case "$CONFIG_RC" in 0|3|6) ;; *) UNSURE=1 ;; esac

HEAD="Done."
if [ -e "$DASH_DATA/agent-paused" ]; then
  HEAD="Installed. The agent is paused: chat works again after Resume agent in the model menu."; fi
if [ "$ON_DISK" = "0" ]; then HEAD="Installed. Before the first chat, pick a model (step 3)."; fi
if [ "$UNSURE" = "1" ]; then HEAD="Installed, but whether chat works could not be checked: see the end."; fi
UNFINISHED=0
if [ "$NO_MODEL" = "1" ] || [ "$NO_SERVICES" = "1" ] || [ "$HERMES_STATE" = "missing" ] \
   || [ "$CONFIG_RC" = "3" ] || [ "$CONFIG_RC" = "6" ]; then
  UNFINISHED=1
  HEAD="Installed, but not finished: what is missing is at the end."
fi

echo
echo "${B}$HEAD${N}"
echo
echo "  1. Edit your secrets:      \$EDITOR ~/.hermes/.env"
echo "     At minimum TELEGRAM_BOT_TOKEN + TELEGRAM_ALLOWED_USERS if you want the"
echo "     Telegram reach-in; everything else is optional. See RUNBOOK.md."
echo "  2. Open the dashboard:     http://127.0.0.1:7788"
if [ "$NO_SERVICES" = "1" ]; then echo "     (it answers once ./install-services.sh has run)"; fi
if [ "$ON_DISK" = "1" ]; then
  echo "  3. The model on this Mac: $ACTIVE."
  echo "     To change it, click the row at the foot of the sidebar."
else
  if [ -e "$DASH_DATA/onboarded" ]; then
    echo "  3. Pick a model there: Settings › Overview › Run setup again."
  else
    echo "  3. Pick a model in the setup that opens there."
  fi
  echo "     It is downloaded once (2 to 17 GB). Chat needs one."
fi
if [ -f "$ALWAYS_ON_MARKER" ]; then
  echo "     It is loaded all the time, because you chose HERMES_MODEL_ALWAYS_ON."
else
  echo "     It is loaded when you chat, not before: that saves the battery."
fi
echo "  4. Updates:                Settings › System & Data › Software update,"
echo "     or ./update.sh from this directory."
echo
echo "  Logs:      ~/.hermes/logs/{dashboard,serve,mlx-server}.log"
echo "  Troubles:  RUNBOOK.md  (and Settings › System & Data › Health)"
echo

# last, so it is what stays on the screen
if [ "$UNSURE" = "1" ]; then
  echo "${B}Look at this: it could not be checked.${N}"
  case "$hv_rc" in
    0) case "$hv_out" in *", but "*) echo "  $hv_out"
       echo "  Run that command yourself: a chat may fail for the same reason." ;; esac ;;
    5) ;;
    *) echo "  $hv_out"
       echo "  \`~/.local/bin/hermes --version\` has to say 0.18; on another version new chats fail." ;;
  esac
  case "$CONFIG_RC" in
    0|3|6) ;;
    *) echo "  $cfg_out"
       echo "  For the model on this Mac its \`model:\` block needs these lines:"
       echo
       model_lines
       echo ;;
  esac
  echo
fi
if [ "$NO_MODEL" = "1" ]; then
  echo "${B}Not finished: the environment the models run in is not ready.${N}"
  echo "  Run ./install-mlx-vlm-venv.sh in this folder (a few hundred MB)."
  if [ "$OLD_MLX" = "1" ]; then
    echo "  Until then models start in the mlx-lm that is on this Mac, which is slower and"
    echo "  cannot load all of them."
  else
    echo "  Until it has run, no model can run."
  fi
  echo
fi
if [ "$CONFIG_RC" = "3" ]; then
  echo "${B}Not finished: ~/.hermes/config.yaml does not use the model on this Mac.${N}"
  echo "  Chat would go to the model that file names. Its model block needs these lines:"
  echo
  model_lines
  echo
  echo "  Or move the file away: ./install.sh then puts the one from this folder there."
  echo "  Run ./install.sh again after either. If you chose that model server yourself,"
  echo "  leave it as it is."
  echo
fi
if [ "$CONFIG_RC" = "6" ]; then
  echo "${B}Not finished: the agent would ask for a model that is not the one served here.${N}"
  echo "  The model server on this Mac serves $ACTIVE"
  echo "  and refuses a request for any other, and ~/.hermes/config.yaml names another."
  if [ "$HERMES_STATE" = "missing" ]; then
    echo "  The steps above include the command that sets it."
  else
    echo "  Run this:"
    echo
    echo "      $("$PY" "$HV" set-model)"
  fi
  echo
fi
if [ "$NO_SERVICES" = "1" ]; then
  echo "${B}Not finished: the background services are not installed.${N}"
  echo "  Without them there is no dashboard and no chat. Run ./install-services.sh."
  echo
fi
if [ "$HERMES_STATE" = "missing" ]; then
  case "$hv_out" in
    *"$ELSEWHERE"*) echo "${B}Not finished: Hermes Agent is not where this app starts it, so chat does not work yet.${N}" ;;
    *) echo "${B}Not finished: Hermes Agent is not installed, so chat does not work yet.${N}" ;;
  esac
  echo "  The steps are above, under \"Hermes Agent CLI\"."
  echo
fi
[ "$UNFINISHED" = "0" ] || exit 3
