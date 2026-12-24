#!/usr/bin/env bash
# mlx-server.sh — start the local OpenAI-compatible LLM server for Hermes.
# Run this FIRST (in its own terminal / as a service), then start Hermes.
set -euo pipefail

# --- On-demand gate (2026-09-01, tightened 2026-09-10 audit A09) -----------
# Before this fix, this script refused an unsolicited start ONLY when
# ~/.hermes/dashboard/model-autostart-off already existed — but no installer
# ever created that file, so a FRESH install (no marker, no state at all) fell
# through to the old always-on behavior: `app/main.swift`'s blind
# `launchctl kickstart` of com.hermes.mlx-server at every app launch loaded
# the ~18GB model with no chat request behind it. On-demand is now the
# default REGARDLESS of whether the marker exists: any launch without a FRESH
# (<=180s) start token — minted only by the dashboard's own
# wake/resume/switch/restart path (server.py's `_mlx_start`, called when the
# user actually asked for the model) — is refused. `install.sh` and
# `install-services.sh` still create the marker file on a fresh install (and
# it is still read below, for logging only) so existing tooling that reports
# on its presence (`doctor.py`) keeps meaning the same thing; it is simply no
# longer what DECIDES the gate. `HERMES_MODEL_ALWAYS_ON=1` is the one
# deliberate opt-out — baked into this plist's EnvironmentVariables by
# `install-services.sh` when the owner asks for it at install time, or
# exported by hand before running this script from a terminal — and skips the
# gate entirely, restoring pre-2026-09-01 always-on behavior. Existing
# machines are unaffected either way: the gate's pass/fail outcome for a
# marker that is already present, or a token that is already fresh, is
# byte-identical to before.
GATE_FILE="$HOME/.hermes/dashboard/model-autostart-off"
START_TOKEN="$HOME/.hermes/dashboard/model-start-ok"
# E102 (2026-11-09 audit): the owner's Pause wins over EVERY start, always-on
# included. launchd forgets a bootout at logout/reboot and install-services.sh
# re-bootstraps the job, so on an always-on install the app's blind kickstart
# at launch used to load the model while agent-paused was on disk (and the
# dashboard's memory guard and idle loop both stand down while paused). Only
# the dashboard's Resume removes the marker — before it mints a start token.
PAUSE_FILE="$HOME/.hermes/dashboard/agent-paused"
if [ -e "$PAUSE_FILE" ]; then
  echo "[mlx-server] the agent is paused ($PAUSE_FILE) — not loading the model; Resume in the dashboard starts it"
  exit 0
fi
if [ "${HERMES_MODEL_ALWAYS_ON:-0}" = "1" ]; then
  echo "[mlx-server] HERMES_MODEL_ALWAYS_ON=1 — skipping the on-demand gate"
else
  fresh=0
  if [ -f "$START_TOKEN" ]; then
    now="$(date +%s)"
    mt="$(stat -f %m "$START_TOKEN" 2>/dev/null || echo 0)"
    if [ $(( now - mt )) -le 180 ]; then fresh=1; fi
  fi
  if [ "$fresh" = 1 ]; then
    rm -f "$START_TOKEN"
  else
    if [ -f "$GATE_FILE" ]; then
      echo "[mlx-server] on-demand mode: no fresh start token — not loading the model"
    else
      echo "[mlx-server] on-demand mode (default — no model-autostart-off marker, but none is required anymore): no fresh start token — not loading the model"
    fi
    exit 0
  fi
fi

# --- Model choice -----------------------------------------------------------
# Primary: fast, reliable orchestration model. ~18-20GB in 4-bit, leaves the
# M5's memory free for everything else. This is the right default for an
# assistant whose job is tool-calling, not heavy reasoning.
DEFAULT_MODEL="mlx-community/Qwen3.8-27B-4bit"
# (Corrected: there is no "Qwen 4.1 / 32B-A3B". The real MoE is Qwen3-30B-A3B,
#  ~3.3B active. The 2507 Instruct refresh natively supports 262k context, so
#  the 65536 ctx below works WITHOUT YaRN rope-scaling hacks.)
# The dashboard's model toggle writes the chosen repo id here; fall back to the
# default when it's absent so the server always has a model to load.
ACTIVE_FILE="$HOME/.hermes/dashboard/active-model"
MODEL="$(cat "$ACTIVE_FILE" 2>/dev/null || echo "$DEFAULT_MODEL")"
[ -z "$MODEL" ] && MODEL="$DEFAULT_MODEL"

# Upgrade option if you find it fumbling multi-step tool chains (needs ~55-60GB,
# tight but fits 64GB headless). Uncomment to use instead:
# MODEL="mlx-community/GLM-4.5-Air-4bit"   # GLM-4.5-Air is 106B-A12B; repo is just "-4bit"

PORT=8080
CTX=65536          # must be >= 64k for Hermes; raise if you have KV headroom

# --- Per-model chat-template kwargs -----------------------------------------
# The dashboard writes ~/.hermes/dashboard/chat-template-args (JSON) on every
# model switch / thinking toggle from the roster entry's "template_args"
# (e.g. Qwen3.8-27B: {"enable_thinking": false} — its template thinks at
# reasoning_effort=xhigh by default, ~22k tokens on trivial prompts, useless
# in a tool loop). Absent/empty file → "{}" (template defaults).
TEMPLATE_ARGS_FILE="$HOME/.hermes/dashboard/chat-template-args"
TEMPLATE_ARGS="$(cat "$TEMPLATE_ARGS_FILE" 2>/dev/null || echo "{}")"
[ -z "$TEMPLATE_ARGS" ] && TEMPLATE_ARGS="{}"

# --- Install once -----------------------------------------------------------
# pip install --upgrade mlx-lm

# --- Backend selection ------------------------------------------------------
# The dashboard writes ~/.hermes/dashboard/server-backend (JSON) on every switch:
#   {"backend":"mlx_vlm","draft_model":...,"draft_kind":"mtp","draft_block_size":3,
#    "enable_thinking":false,"reasoning_effort":"low"}
# backend "mlx_vlm" = the isolated venv (~/.hermes/mlx-vlm-venv, mlx>=0.32 +
# transformers 5 — NEVER install that into the framework Python: it breaks
# mlx-lm) via mlx-vlm-launch.py, which adds native MTP speculative decoding
# (~2x decode on Qwen3.8-27B) and APC exact prefix caching. Anything else (or a
# missing venv) = mlx-lm.
# When that venv is there, it is also used although the file does not say so:
#   * the file is missing or names no backend (no model was ever switched to: a
#     new Mac whose model came from the model menu) and the roster does not say
#     mlx-lm;
#   * the roster (models.json) says mlx_vlm for this model: the file was written
#     while the venv was missing;
#   * this Mac has no mlx-lm, so the model could start nowhere else.
# Everything else the start needs then comes from the roster too, as the
# dashboard would have written it. A venv that a broken-off install left without
# mlx-vlm in it does not count.
BACKEND_FILE="$HOME/.hermes/dashboard/server-backend"
VLM_PY="$HOME/.hermes/mlx-vlm-venv/bin/python"
ROSTER_FILE="$HOME/.hermes/dashboard/models.json"; FROM_ROSTER=0
BACKEND="mlx_lm"; DRAFT_MODEL=""; DRAFT_KIND="mtp"; DRAFT_BLOCK="3"
VLM_THINK="0"; VLM_EFFORT=""; HF_OFFLINE="0"; TRUST_REMOTE="0"
MODEL_SUBFOLDER=""; SAMPLING_JSON=""; BACKEND_MODEL=""
# Round 3: the roster is the ONLY source of these two — never an inherited env.
unset MLX_VLM_MODEL_SUBFOLDER MLX_VLM_SAMPLING_DEFAULTS
VENV_READY=0
if [ -x "$VLM_PY" ] && ls -d "$HOME"/.hermes/mlx-vlm-venv/lib/python*/site-packages/mlx_vlm-*.dist-info >/dev/null 2>&1; then
  VENV_READY=1
fi
eval "$(python3 - "$BACKEND_FILE" "$ROSTER_FILE" "$MODEL" "$VENV_READY" <<'PYEOF'
import importlib.util, json, shlex, sys
def load(path):
    try:
        got = json.load(open(path))
    except Exception:
        got = {}
    return got if isinstance(got, dict) else {}
c = load(sys.argv[1])
if c.get("backend") != "mlx_vlm" and sys.argv[4] == "1":
    rows = load(sys.argv[2]).get("models")
    row = next((m for m in (rows if isinstance(rows, list) else [])
                if isinstance(m, dict) and m.get("id") == sys.argv[3]), {})
    if (row.get("backend") == "mlx_vlm" or not (row or c.get("backend"))
            or importlib.util.find_spec("mlx_lm") is None):
        trust = c.get("trust_remote_code")
        c = {k: row[k] for k in ("hf_offline", "model_subfolder", "sampling", "draft_kind",
                                 "draft_block_size") if k in row}
        if row.get("draft_model") and not row.get("draft_subfolder"):
            c["draft_model"] = row["draft_model"]
        ta = row.get("template_args")
        ta = ta if isinstance(ta, dict) else {}
        c.update(backend="mlx_vlm", model=sys.argv[3], trust_remote_code=trust,
                 enable_thinking=bool(row and ta.get("enable_thinking", True)),
                 reasoning_effort=ta.get("reasoning_effort"))
        print("FROM_ROSTER=1")
        print("echo '[mlx-server] server-backend does not name the model environment; it is there, so it is used'")
print("BACKEND=" + shlex.quote(str(c.get("backend") or "mlx_lm")))
print("DRAFT_MODEL=" + shlex.quote(str(c.get("draft_model") or "")))
print("DRAFT_KIND=" + shlex.quote(str(c.get("draft_kind") or "mtp")))
print("DRAFT_BLOCK=" + shlex.quote(str(c.get("draft_block_size") or 3)))
print("VLM_THINK=" + ("1" if c.get("enable_thinking") else "0"))
print("VLM_EFFORT=" + shlex.quote(str(c.get("reasoning_effort") or "")))
print("HF_OFFLINE=" + ("1" if c.get("hf_offline") else "0"))
print("TRUST_REMOTE=" + ("1" if c.get("trust_remote_code") is True else "0"))
# round 3 — forwarded as-is; mlx-vlm-launch.py validates both strictly
sub = c.get("model_subfolder")
print("MODEL_SUBFOLDER=" + shlex.quote(sub if isinstance(sub, str) else ""))
smp = c.get("sampling")
print("SAMPLING_JSON=" + shlex.quote(json.dumps(smp) if isinstance(smp, dict) and smp else ""))
bm = c.get("model")
print("BACKEND_MODEL=" + shlex.quote(bm if isinstance(bm, str) else ""))
PYEOF
)"
# the file did not say that the drafter of this model was downloaded too:
# start without it rather than fetch it now
if [ "$FROM_ROSTER" = 1 ] && [ -n "$DRAFT_MODEL" ] && \
   ! python3 "$(dirname "$0")/mlx-vlm-launch.py" --local-ready "$DRAFT_MODEL" 2>/dev/null; then
  DRAFT_MODEL=""
fi
# Round 3: server-backend names the model it describes. A file written for a
# DIFFERENT model than active-model (a hand edit, a half-applied switch) must
# not send this model's load into that one's subfolder or sampling.
if [ -n "$BACKEND_MODEL" ] && [ "$BACKEND_MODEL" != "$MODEL" ] && \
   { [ -n "$MODEL_SUBFOLDER" ] || [ -n "$SAMPLING_JSON" ]; }; then
  echo "[mlx-server] server-backend describes $BACKEND_MODEL, not $MODEL — ignoring its model_subfolder/sampling" >&2
  MODEL_SUBFOLDER=""; SAMPLING_JSON=""
fi
# Read for BOTH backends (trust_remote_code applies to mlx-lm too); a venv
# that disappeared after the switch still means mlx-lm.
[ -x "$VLM_PY" ] || BACKEND="mlx_lm"

# --- Remote code (2026-10-08 audit B03 / F01) ------------------------------
# Both servers used to start with --trust-remote-code unconditionally, so a
# repo whose tokenizer_config/config carries an `auto_map` ran its own Python
# in this process. Off unless the roster entry has a literal
# `trust_remote_code: true` (copied into server-backend by the dashboard on
# switch). None of the shipped Qwen entries needs it: no snapshot has an
# auto_map or a *.py file.
[ "$TRUST_REMOTE" = "1" ] && echo "[mlx-server] roster trust_remote_code=true — this model's own Python will run"

# Roster `hf_offline` (via server-backend): the model is fully cached but its
# repo carries variants we deliberately did NOT download (orcarouter's
# Qwen3.8-27B-Uncensored: 2/6/8-bit subfolders, 62GB). Offline mode makes
# mlx_vlm / mlx-lm resolve the local snapshot instead of snapshot_download()ing
# the rest at every start. The dashboard owns downloads, not this script.
# MLX_VLM_LOCAL_ONLY makes mlx-vlm-launch.py resolve repo ids to the cached
# snapshot itself: huggingface_hub >=1.x raises IncompleteSnapshotError for a
# partial mirror even offline, so HF_HUB_OFFLINE alone is not enough (verified
# 2026-09-03). The mlx-lm fallback now goes through the same launcher, which
# applies the same resolution to mlx_lm.utils._download (C49).
#
# Offline whenever the weights are complete (2026-10-21 audit C49): every
# other start used to call snapshot_download() for the model AND the drafter,
# i.e. revalidate the repo at huggingface.co on each wake and silently pull
# whatever upstream had pushed since. `--local-ready` (stdlib, no mlx import)
# checks config.json + every shard of the model and the drafter. Updates then
# come only from the dashboard's download action (disk check included). An
# incomplete snapshot — a download still in flight, or a model never fetched —
# keeps the old online path.
#
# Roster `model_subfolder` (round 3): the weights live in a repo SUBFOLDER
# (PocketAiHub's 4bit/ beside 2bit/6bit/8bit/bf16 in one 134 GB repo). The
# launcher resolves the launch id to <snapshot>/<subfolder> for the loader,
# --local-ready and the C130 pin; a subfolder model is ALWAYS offline (online,
# get_model_path would snapshot_download every variant of the repo).
OFFLINE_WHY="roster hf_offline"
if [ -n "$MODEL_SUBFOLDER" ]; then
  export MLX_VLM_MODEL_SUBFOLDER="$MODEL_SUBFOLDER"
  if [ "$HF_OFFLINE" != 1 ]; then HF_OFFLINE=1; OFFLINE_WHY="roster model_subfolder"; fi
  echo "[mlx-server] model_subfolder=$MODEL_SUBFOLDER — loading <snapshot>/$MODEL_SUBFOLDER"
fi
# Roster `sampling` (round 3): request defaults the launcher applies to every
# request that does not set the field itself (mlx_vlm and mlx-lm alike).
if [ -n "$SAMPLING_JSON" ]; then
  export MLX_VLM_SAMPLING_DEFAULTS="$SAMPLING_JSON"
  echo "[mlx-server] roster sampling defaults: $SAMPLING_JSON"
fi
READY_ARGS=("$MODEL")
[ "$BACKEND" = "mlx_vlm" ] && [ -n "$DRAFT_MODEL" ] && READY_ARGS+=("$DRAFT_MODEL")
if [ "$HF_OFFLINE" != 1 ] && python3 "$(dirname "$0")/mlx-vlm-launch.py" --local-ready "${READY_ARGS[@]}" 2>/dev/null; then
  HF_OFFLINE=1; OFFLINE_WHY="weights complete on disk"
fi
if [ "$HF_OFFLINE" = 1 ]; then
  export HF_HUB_OFFLINE=1 MLX_VLM_LOCAL_ONLY=1
  echo "[mlx-server] HF_HUB_OFFLINE=1 + MLX_VLM_LOCAL_ONLY=1 ($OFFLINE_WHY) — local cache only"
fi

# --- RAM-aware prompt-cache sizing (1.0.3) -----------------------------------
# The prefix cache is the single biggest tunable memory consumer after the
# weights: ~64KB/token of KV means one ~18k-token Hermes agent prefix is ~1.2GB,
# and the entry count is a straight multiplier on that. Until 1.0.3 the defaults
# (6 entries / 8GB) were hardcoded for the 64GB Mac this was built on — on a
# 16GB Air the same numbers reserve half the machine for cache alone.
#
# So: read physical RAM once and pick a tier. GB here is GiB (bytes >> 30),
# which is exactly the capacity Apple prints on the box for every real config.
# The >=64 row reproduces the pre-1.0.3 constants byte-for-byte; nothing about
# THIS machine changes. Env still wins (APC_EXACT_CACHE_ENTRIES=… before the
# service starts), so a measurement run can override any of it.
#
# The `case` is the fallback guard: sysctl missing, or printing something that
# is not a plain integer, must not make the arithmetic below fail under `set -e`
# — it falls back to 64GB, the configuration every number in docs/plans was
# measured on.
RAM_BYTES="$(/usr/sbin/sysctl -n hw.memsize 2>/dev/null || true)"
# Say so when the guard fires. A silent fallback sizes the cache for a 64GB Mac
# on a machine that might have 16, and the only symptom is swap — the one line
# in ~/.hermes/logs/ is what turns that into a five-second diagnosis.
case "$RAM_BYTES" in ''|*[!0-9]*)
  echo "[mlx-server] hw.memsize unreadable — assuming 64 GB for cache sizing" >&2
  RAM_BYTES=68719476736 ;;
esac
RAM_GB=$(( RAM_BYTES / 1073741824 ))
if   [ "$RAM_GB" -ge 64 ]; then APC_ENTRIES_DEFAULT=6; PROMPT_CACHE_BYTES=8000000000
elif [ "$RAM_GB" -ge 48 ]; then APC_ENTRIES_DEFAULT=4; PROMPT_CACHE_BYTES=5000000000
elif [ "$RAM_GB" -ge 36 ]; then APC_ENTRIES_DEFAULT=3; PROMPT_CACHE_BYTES=3500000000
else                            APC_ENTRIES_DEFAULT=2; PROMPT_CACHE_BYTES=2000000000
fi

if [ "$BACKEND" = "mlx_vlm" ]; then
  echo "Starting MLX-VLM server: $MODEL on :$PORT draft=$DRAFT_MODEL ($DRAFT_KIND, block $DRAFT_BLOCK) thinking=$VLM_THINK effort=$VLM_EFFORT"
  VLM_ARGS=(--model "$MODEL" --host 127.0.0.1 --port "$PORT" --max-tokens 4096)
  [ "$TRUST_REMOTE" = "1" ] && VLM_ARGS+=(--trust-remote-code)
  [ -n "$DRAFT_MODEL" ] && VLM_ARGS+=(--draft-model "$DRAFT_MODEL" --draft-kind "$DRAFT_KIND" --draft-block-size "$DRAFT_BLOCK")
  # thinking on → --enable-thinking (+ effort default via the launcher shim; the
  # template's own default is xhigh) and a hard token budget as a safety net —
  # not beside a drafter: mlx_vlm then refuses every request that has a budget.
  [ "$VLM_THINK" = "1" ] && VLM_ARGS+=(--enable-thinking)
  [ "$VLM_THINK" = "1" ] && [ -z "$DRAFT_MODEL" ] && VLM_ARGS+=(--thinking-budget 8192)
  # APC = exact prefix cache. Hybrid SSM/attention models run in "exact" mode
  # (whole-prefix snapshots, not K/V blocks); APC_EXACT_CACHE_ENTRIES bounds
  # how many distinct prefixes stay resident (upstream default 2 → thrashes with
  # hub chats + Telegram + briefing all inserting). ~64KB/token of KV for this
  # model → an 18k-token agent prefix ≈ 1.2GB, so 6 entries ≈ the 8GB we give
  # mlx-lm — which is why the two tiers above move together.
  export APC_ENABLED=1
  export APC_EXACT_CACHE_ENTRIES="${APC_EXACT_CACHE_ENTRIES:-$APC_ENTRIES_DEFAULT}"
  echo "[mlx-server] ${RAM_GB}GB Mac → APC_EXACT_CACHE_ENTRIES=$APC_EXACT_CACHE_ENTRIES"
  [ -n "$VLM_EFFORT" ] && export MLX_VLM_DEFAULT_REASONING_EFFORT="$VLM_EFFORT"
  exec "$VLM_PY" "$(dirname "$0")/mlx-vlm-launch.py" "${VLM_ARGS[@]}"
fi

echo "Starting MLX server: $MODEL on :$PORT (ctx=$CTX) template-args=$TEMPLATE_ARGS"
# NOTE: `mlx-vlm-launch.py --mlx-lm` runs exactly what `python3 -m mlx_lm
# server` did (the `mlx_lm.server` script is NOT on PATH after a user-site pip
# install), plus the C130 pin + request guard: upstream mlx_lm loads whatever
# model/draft_model/adapters a request names. mlx_lm.server has no --ctx flag;
# context is taken from the model config (Qwen3-2507 = 262k native).
LM_ARGS=(--model "$MODEL" --host 127.0.0.1 --port "$PORT" --max-tokens 4096
  --prompt-cache-size "$APC_ENTRIES_DEFAULT" --prompt-cache-bytes "$PROMPT_CACHE_BYTES"
  --chat-template-args "$TEMPLATE_ARGS")
[ "$TRUST_REMOTE" = "1" ] && LM_ARGS+=(--trust-remote-code)
exec python3 "$(dirname "$0")/mlx-vlm-launch.py" --mlx-lm "${LM_ARGS[@]}"
# --prompt-cache-* CAPS the in-memory KV/prompt cache so it can't grow
# unbounded and thrash RAM (root cause of the 49GB blowup; the dashboard's
# memory_guard is now just a backstop). Measured (P3.B3) on the 64GB machine,
# i.e. the 8GB/6-entry tier above: each ~20k-token agent sequence costs ~2GB of
# KV, so 6GB held only ~3 sequences while >=4 producers (hub chats, menubar,
# briefing -z regens, watchtower/intel) insert them — LRU churn kept re-paying
# the ~8s cold prefill. 8GB holds 4; steady footprint ~26GB stays under the
# memory_guard restart line. Smaller Macs take the lower tiers and simply hold
# fewer sequences — LRU churn is the correct trade when the alternative is swap.
# Drop a tier by hand if switching to GLM-4.5-Air (106B leaves no headroom).
# "Resume later" is Hermes's own message-history restore (state.db) —
# KV-cache-to-disk isn't worth it here.
# The server exposes http://127.0.0.1:8080/v1 (OpenAI-compatible), which is
# exactly what config.yaml -> model.base_url points at.
