#!/usr/bin/env bash
# tools/release.sh — cut a release from a clean, verified tree, in two steps.
#
#   git add <exactly what ships>          # nothing is staged for you
#   tools/release.sh [--dry-run] <version> "<commit title>" <<'MSG'
#   ...commit body...
#   MSG
#   # wait until CI is green on the public commit, then:
#   tools/release.sh --tag <version>
#
# Once, to replace the public history (below): tools/release.sh --fresh-history
# <version> "<title>" in place of the first call.
#
# origin (private) has the whole history. public gets ONE new commit per
# release: its tree is the release commit's tree without the paths in
# tools/public-exclude.txt, its only parent is the old public/main, and its
# author and committer are a GitHub noreply address. No other commit of this
# repository is ever sent there. The title and the body are published as they
# are, on both.
#
# EVERY check runs before ANYTHING is committed or pushed (B30). Step 1:
#   1. The candidate is the INDEX: what you staged, and nothing else. Unstaged
#      edits and untracked files are listed and do not ship. HEAD does not move.
#   2. VERSION equals <version> and is a semver, CHANGELOG.md has a
#      "## [<version>]" section, tag v<version> exists nowhere, origin/main is an
#      ancestor of the candidate, and public/main is a commit this checkout knows
#      as a release (or --public-head <id> names it: you have looked at it).
#      Both are asked for main once more right before the commit.
#   3. The public commit is made, and exactly it is scanned: every file, every
#      file name and the message, for personal home paths (CI's regex),
#      never-publish paths (.env, keys, databases, logs, build output), e-mail
#      addresses that are not an example, a noreply or a vendor's, and your
#      private words (below).
#   4. Preflight on a checkout: CI's static checks on the candidate and on the
#      public tree, then the unit tier in strict mode on the public tree.
#   5. What will be published is shown, with the pictures and other binary files
#      no scan can read, and you type the version at the terminal. Without one:
#      RELEASE_CONFIRM=<version>:<public tree id>, which the refusal and
#      --dry-run print.
#   6. Commit (re-checked against what passed), push main to origin, push the
#      public commit to public's main by its id. No tag. Stop.
# Step 2, --tag: the public commit must be public/main and CI must have passed
# on it. The private commit gets tag v<version> on origin, the public commit gets
# it on public, which starts the Release workflow; that is watched to the end.
# Run it again when one of the two pushes failed: it does what is left.
# Step 1 can be run again too, with nothing staged, while its commit is still HEAD
# and public did not get it: public's commit is made anew, no other one is.
# NEVER push a tag to public by hand: tag v<version> in this checkout names the
# PRIVATE commit, and a push of it sends the whole private history with it.
#
# Both steps first look at every address of origin and public (and again right
# before they push): public must be PUBLIC_REPO, origin must not be, in whatever
# form the address is written. A path on this Mac is accepted (the tests), but
# public must not read from a path and push to GitHub, or the other way round.
#
# --fresh-history is step 1 with a public commit that has NO parent. It replaces
# public/main with a forced push that GitHub takes only while main is still the
# old commit that was shown (an exact lease). It asks for a sentence of its own
# (without a terminal: RELEASE_CONFIRM=fresh-history:<version>:<tree>:<old head>).
# origin is pushed as always. Tags, branches, pull requests and releases of the
# old history are NOT deleted: it lists them. The next release goes on top of the
# new commit.
#
# --dry-run does all of step 1 except the question, the commit and the pushes
# (git push --dry-run asks both remotes whether they would take them); with
# --tag it says what would be tagged.
#
# The public author, once per checkout:
#   git config release.publicEmail <id>+<login>@users.noreply.github.com
#   git config release.publicName  <name>        # default: user.name
# or --email / --name for one run. Any other kind of address is refused.
#
# Private words (names, places, employers, anything that must not go out): one
# per line in ~/.config/hermes-release/private-words.txt or $HERMES_RELEASE_WORDS,
# outside the repository. '#' starts a comment line. Case does not matter; a word
# of up to four characters counts only as a whole word. The words are never
# printed: a hit names the place and the line of your list.
#
# Never force-pushes but for --fresh-history, never pushes "all tags". Never
# touches ~/.hermes.
set -uo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT" || exit 1
PUBLIC_REPO="${HERMES_PUBLIC_REPO:-Emran05/hermes-assistant-local}"
EXCLUDE=tools/public-exclude.txt

# The CI hygiene regex (.github/workflows/ci.yml, "No personal home paths") —
# tools/tests/unit/t_b30_release.py fails if the two ever drift apart.
HOME_RE='/Users/[A-Za-z0-9._-]+'
HOME_OK='/Users/(YOU|you|USER|username|me|<[^>]+>|\$[A-Za-z_{])'
# paths that must never reach a public remote, whatever .gitignore says today
NEVER_RE='(^|/)(\.env[^/]*|[^/]*\.env|[^/]*\.(p12|pem|key|mobileprovision|db|sqlite|sqlite3|log)|id_(rsa|dsa|ecdsa|ed25519)[^/]*|serve-token|messages-token|settings\.local\.json)$|^(\.scratch|graphify-out|dist|app/build)/'
# addresses that may be published: noreply ones, reserved and made-up domains
# (evil.com, a.com and the two whole addresses are test fixtures), and the vendors
# whose licence or address the tree has to carry. icon@2x.png is a file name.
# Not .local or .internal: git makes up <login>@<this Mac>.local by itself.
EMAIL_OK='^([^@]*@users\.noreply\.github\.com|(no-?reply|do-?not-?reply)@.*|.*@([^@]*\.)?(example\.(com|org|net)|example|test|invalid|localhost)|user@proxy\.local|hunter2pw@db\.internal|[^@]*@(github\.com|greensock\.com|evil\.com|a\.com)|[^@]*@[0-9]x\.(png|jpe?g|webp|gif))$'
NOREPLY_RE='^([0-9]+\+)?[A-Za-z0-9][A-Za-z0-9_-]*@users\.noreply\.github\.com$'

die() { echo "release: $*" >&2; exit 1; }
usage() {
  { echo "usage: git add <paths>; tools/release.sh [--dry-run] [--fresh-history] [--email <noreply address>] [--name <name>] [--public-head <id>] <version> \"<title>\" <<'MSG' ... MSG"
    echo "       tools/release.sh --tag [--dry-run] [--ci-seen] <version>"; } >&2
  exit 64
}
DRY=0; TAG=0; FRESH=0; CI_SEEN=0; EMAIL=""; NAME=""; SEEN_HEAD=""
while [ $# -gt 0 ]; do
  case "$1" in
    --dry-run) DRY=1 ;;
    --tag) TAG=1 ;;
    --fresh-history) FRESH=1 ;;
    --ci-seen) CI_SEEN=1 ;;
    --email|--name|--public-head)
      [ $# -ge 2 ] && [ -n "$2" ] || usage
      case "$1" in --email) EMAIL="$2" ;; --name) NAME="$2" ;; *) SEEN_HEAD="$2" ;; esac
      shift ;;
    --) shift; break ;;
    -*) usage ;;
    *) break ;;
  esac
  shift
done
V="${1:-}"; TITLE="${2:-}"
[ -n "$V" ] || usage
[ $TAG$FRESH != 11 ] || usage
if [ $TAG = 1 ]; then [ $# -eq 1 ] || usage; else [ $# -eq 2 ] && [ -n "$TITLE" ] || usage; fi
printf '%s\n' "$V" | grep -Eq '^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z-]+(\.[0-9A-Za-z-]+)*)?$' || die "VERSION $V is not a semver"
git check-ref-format "refs/tags/v$V" || die "git cannot make a tag named v$V — choose another version"
MINE="refs/hermes-release/v$V"      # this checkout's own note of the two commits; never pushed

TMPD="$(mktemp -d "${TMPDIR:-/tmp}/hermes-release.XXXXXX")" || die "mktemp failed"
WT="$TMPD/tree"
cleanup() {
  if [ -d "$WT" ]; then git worktree remove --force "$WT" >/dev/null 2>&1; fi
  forget_seen
  rm -rf "$TMPD"; git worktree prune >/dev/null 2>&1
}
SEEN=refs/hermes-release-seen       # what public has, for old_history; never kept
forget_seen() { git for-each-ref --format='delete %(refname)' "$SEEN" | git update-ref --stdin >/dev/null 2>&1; }
trap cleanup EXIT
push() {   # one push, its real exit status, the last lines of its output
  local out rc
  # only what is named: never the tags push.followTags would add
  out="$(git push --no-follow-tags "$@" 2>&1)"; rc=$?
  printf '%s\n' "$out" | tail -3
  return $rc
}
fetch_main() { git fetch -q --no-tags "$1" "+refs/heads/main:refs/remotes/$1/main" || die "cannot fetch $1/main"; }
still_at() {   # <remote> <id>: is its main still that commit?
  local now
  now="$(git ls-remote "$1" refs/heads/main)" || die "cannot reach $1 to look at main again. Nothing was committed or pushed"
  [ "$(printf '%s' "$now" | cut -f1)" = "$2" ]
}
version_in() { git show "$1:VERSION" 2>/dev/null | tr -d ' \t\n\r'; }

exclusions() {   # <commit>: the paths its public-exclude.txt names, one per line
  git show "$1:$EXCLUDE" 2>/dev/null | sed -e 's/[[:space:]]*$//' -e '/^#/d' -e '/^$/d'
}
public_tree() {  # <commit>: prints the id of its tree without those paths
  local idx="$TMPD/index" p got
  rm -f "$idx"
  GIT_INDEX_FILE="$idx" git read-tree "$1^{tree}" || return 1
  exclusions "$1" >"$TMPD/exclude"
  while IFS= read -r p; do
    case "/$p/" in
      *[!A-Za-z0-9._/\ -]*|//*|*/../*|*/./*) echo "$EXCLUDE: \"$p\" is not a plain path" >&2; return 1 ;;
    esac
    GIT_INDEX_FILE="$idx" git ls-files -z -- ":(top,literal)${p%/}" >"$TMPD/gone" || return 1
    [ -s "$TMPD/gone" ] || { echo "$EXCLUDE: \"$p\" is not in the release — was it renamed? Change the line, or take it out if the file is gone" >&2; return 1; }
    got="$(tr '\0' '\n' <"$TMPD/gone" | head -1)"
    case "$p" in
      */) [ "$got" != "${p%/}" ] || { echo "$EXCLUDE: \"$p\" is a file; write it without the /" >&2; return 1; } ;;
      *)  [ "$got" = "$p" ] || { echo "$EXCLUDE: \"$p\" is a folder; write it with a / at the end" >&2; return 1; } ;;
    esac
    GIT_INDEX_FILE="$idx" git update-index -z --force-remove --stdin <"$TMPD/gone" || return 1
  done <"$TMPD/exclude"
  GIT_INDEX_FILE="$idx" git write-tree
}

known_public_head() {   # is public/main a release made from this repository?
  local head prev
  head="$(git rev-parse refs/remotes/public/main)" || return 1
  [ "$SEEN_HEAD" != "$head" ] || return 0
  git for-each-ref --format='%(refname) %(objectname)' refs/hermes-release | grep -E "/public $head\$" >/dev/null && return 0
  prev="$(version_in "$head")"
  [ -n "$prev" ] && git rev-parse -q --verify "refs/tags/v$prev^{commit}" >/dev/null || return 1
  [ "$(public_tree "refs/tags/v$prev" 2>/dev/null)" = "$(git rev-parse "$head^{tree}")" ]
}

lower() { tr '[:upper:]' '[:lower:]'; }
repo_of() {   # <address>: "<host> <owner>/<name>" in lower case, or "path <folder>"
  local u="$1" host p
  case "$u" in
    file://*) p="${u#file://}"; echo "path /${p#*/}"; return ;;
    *::*) return 1 ;;                                    # a transport of its own
    *://*/*) p="${u#*://}"; host="${p%%/*}"; p="${p#*/}" ;;
    *://*) return 1 ;;
    *)  # git's rule: a colon before the first slash is ssh, anything else a path
      case "${u%%/*}" in *:*) host="${u%%:*}"; p="${u#*:}" ;; *) echo "path $u"; return ;; esac ;;
  esac
  host="$(printf '%s' "${host##*@}" | lower)"; host="${host%%:*}"
  p="$(printf '%s' "$p" | lower | tr -s / | sed -e 's,^/,,' -e 's,/$,,' -e 's,\.git$,,')"
  printf '%s\n' "$p" | grep -Eq '^([a-z0-9._-]+/)+[a-z0-9._-]+$' || return 1
  case "/$p/" in */./*|*/../*) return 1 ;; esac
  printf '%s %s/%s\n' "$host" "$(basename "$(dirname "$p")")" "$(basename "$p")"
}
# Private history pushed to a wrong repository cannot be taken back. No address
# is ever printed: it can hold a token.
check_remotes() {
  local r a id want o kinds
  want="$(printf '%s' "$PUBLIC_REPO" | lower)"
  for r in origin public; do
    { git remote get-url --all "$r" && git remote get-url --push --all "$r"; } >"$TMPD/url" 2>/dev/null \
      || die "there is no remote named $r"
    : >"$TMPD/repo-$r"
    while IFS= read -r a; do
      id="$(repo_of "$a")" || die "cannot tell which repository an address of $r names — write it as https://github.com/<owner>/<name>.git"
      printf '%s\n' "$id" >>"$TMPD/repo-$r"
    done <"$TMPD/url"
  done
  while read -r a id; do
    case "$a" in path) continue ;; esac
    [ "$id" != "$want" ] || die "origin is the public repository ($PUBLIC_REPO) — origin must be the private one; nothing was pushed"
  done <"$TMPD/repo-origin"
  while read -r a id; do
    case "$a" in
      path)
        while read -r o r; do
          [ "$o" != path ] || { [ "$r" != "$id" ] && ! [ "$r" -ef "$id" ]; } \
            || die "origin and public are the same repository; nothing was pushed"
        done <"$TMPD/repo-origin" ;;
      github.com|www.github.com|ssh.github.com)
        while read -r o r; do
          [ "$r" != "$id" ] || die "origin and public are the same repository; nothing was pushed"
        done <"$TMPD/repo-origin"
        [ "$id" = "$want" ] || die "public is not $PUBLIC_REPO — correct its address (git remote set-url); nothing was pushed" ;;
      *) die "public is not at github.com — write its address as https://github.com/$PUBLIC_REPO.git; nothing was pushed" ;;
    esac
  done <"$TMPD/repo-public"
  # what is read from public decides what the public commit stands on: a folder
  # with private history in it must not decide that for GitHub
  kinds="$(sed -e '/^path /!s/.*/github/' -e 's/^path .*/path/' "$TMPD/repo-public" | sort -u | wc -l | tr -d ' ')"
  [ "$kinds" = 1 ] || die "public has a folder on this Mac and GitHub among its addresses — give it one place to read from and push to; nothing was pushed"
}
warn_tag() {
  echo "WARNING: never push tag v$V to public by hand (git push public v$V, git push --tags public)."
  echo "         In this checkout it names the PRIVATE commit: that push would publish the whole private"
  echo "         history, and it cannot be taken back. tools/release.sh --tag gives public its own tag."
}
[ $TAG = 0 ] || warn_tag          # before any check: a refusal is when somebody tries it by hand
check_remotes

finish_public() {   # the one command that finishes a public push which failed
  local was
  if was="$(git rev-parse -q --verify "$MINE/replaced")"; then
    echo "git push --force-with-lease=refs/heads/main:$was public $PUB:refs/heads/main"
  else
    echo "git push public $PUB:refs/heads/main"
  fi
}

# ---------------------------------------------------------------------------
# step 2: the tags
# ---------------------------------------------------------------------------
if [ $TAG = 1 ]; then
  PRIV="$(git rev-parse -q --verify "$MINE/private^{commit}")" && PUB="$(git rev-parse -q --verify "$MINE/public^{commit}")" \
    || die "this checkout has not made release $V — run tools/release.sh $V \"<title>\" first"
  fetch_main origin; fetch_main public
  if ! git merge-base --is-ancestor "$PRIV" refs/remotes/origin/main; then
    ! git merge-base --is-ancestor "$PRIV" refs/heads/main \
      || die "origin/main does not have the release commit $PRIV — push main to origin first"
    die "the release commit $PRIV is in neither origin/main nor your main: a rebase or an amend made another one of it. Bring it back with a merge: git fetch origin && git merge origin/main && git merge $PRIV && git push origin main, then run this again"
  fi
  [ "$(git rev-parse refs/remotes/public/main)" = "$PUB" ] \
    || die "public/main is not $PUB — push that commit ($(finish_public)), or make the release again"
  [ "$(version_in "$PUB")" = "$V" ] && [ "$(public_tree "$PRIV")" = "$(git rev-parse "$PUB^{tree}")" ] \
    || die "the public commit is not the release commit without $EXCLUDE — make the release again"

  if local_tag="$(git rev-parse -q --verify "refs/tags/v$V^{commit}")"; then
    [ "$local_tag" = "$PRIV" ] || die "tag v$V already exists locally on another commit — bump VERSION"
  fi
  need_origin=1; need_public=1
  for r in origin public; do
    git ls-remote "$r" "refs/tags/v$V" "refs/tags/v$V^{}" >"$TMPD/remote-tag" || die "cannot reach $r to check the tag"
    [ -s "$TMPD/remote-tag" ] || continue
    if [ "$r" = origin ]; then want="$PRIV"; need_origin=0; else want="$PUB"; need_public=0; fi
    [ "$(tail -1 "$TMPD/remote-tag" | cut -f1)" = "$want" ] || die "tag v$V already exists on $r, on another commit — bump VERSION; nothing was pushed"
    echo "$r already has tag v$V"
  done

  if [ $CI_SEEN = 0 ] && [ $need_public = 1 ]; then
    state="$(gh run list -R "$PUBLIC_REPO" --workflow CI --commit "$PUB" --limit 1 --json status,conclusion \
             --jq '.[0] // {} | (.status // "none") + " " + (.conclusion // "")' 2>/dev/null)" || state=""
    case "$state" in
      "completed success") echo "CI passed on $PUB" ;;
      "completed "*) die "CI did not pass on $PUB (${state#completed }) — fix it, stage the fix and make the release again; nothing was tagged" ;;
      ""|none*) die "could not see a CI run for $PUB on $PUBLIC_REPO — look there yourself, then add --ci-seen; nothing was tagged" ;;
      *) die "CI is still running on $PUB (${state% }) — wait for it; nothing was tagged" ;;
    esac
  fi
  if [ $DRY = 1 ]; then
    echo "dry run: v$V would be $PRIV on origin and $PUB on public. Nothing was tagged or pushed."
    exit 0
  fi
  check_remotes
  if [ -z "$local_tag" ]; then
    git tag -a "v$V" -m "Hermes Assistant $V — see CHANGELOG.md" "$PRIV" || die "could not create tag v$V"
  fi
  if [ $need_origin = 1 ]; then
    push origin "refs/tags/v$V:refs/tags/v$V" || die "origin tag push rejected — run this again when it is fixed"
  fi
  # a plain ref, not a tag object: a tag object would carry this Mac's own address
  if [ $need_public = 1 ]; then
    push public "$PUB:refs/tags/v$V" || die "PUBLIC tag push rejected — run this again when it is fixed"
  fi
  sleep 20
  id="$(gh run list -R "$PUBLIC_REPO" --workflow Release --limit 1 --json databaseId,headBranch \
        --jq ".[0] | select(.headBranch==\"v$V\") | .databaseId" 2>/dev/null || true)"
  echo "release run: ${id:-not found yet}"
  if [ -n "$id" ]; then
    gh run watch "$id" -R "$PUBLIC_REPO" --exit-status 2>&1 | tail -3 || true
  fi
  gh release view "v$V" -R "$PUBLIC_REPO" --json assets --jq '.assets[].name' 2>/dev/null || echo "(release not visible yet — check gh run list)"
  exit 0
fi

# ---------------------------------------------------------------------------
# step 1: the two commits
# ---------------------------------------------------------------------------
BODY=""; [ -t 0 ] || BODY="$(cat)"
EMAIL="${EMAIL:-$(git config --get release.publicEmail || true)}"
NAME="${NAME:-$(git config --get release.publicName || git config --get user.name || true)}"
[ -n "$EMAIL" ] || die "whose release is it in public? Set your GitHub noreply address (GitHub › Settings › Emails): git config release.publicEmail <id>+<login>@users.noreply.github.com"
printf '%s\n' "$EMAIL" | grep -Eq "$NOREPLY_RE" || die "the public author must be a users.noreply.github.com address — this one is not"
[ -n "$NAME" ] || die "no public author name: git config release.publicName <name>"
case "$NAME" in *@*|*"<"*|*">"*) die "the public author name must be a name, not an address" ;; esac

WORDS="${HERMES_RELEASE_WORDS:-$HOME/.config/hermes-release/private-words.txt}"
if [ -e "$WORDS" ]; then
  [ -f "$WORDS" ] && [ -r "$WORDS" ] || die "cannot read your list of private words ($WORDS)"
  case "$(cd "$(dirname "$WORDS")" && pwd -P)/" in "$(pwd -P)"/*) die "your list of private words is inside the repository — move it out ($WORDS)" ;; esac
else
  [ -z "${HERMES_RELEASE_WORDS:-}" ] || die "HERMES_RELEASE_WORDS names a file that is not there"
  echo "no list of private words ($WORDS) — names and places are not checked"
  WORDS=""
fi

# 1. the candidate: exactly the index
[ "$(git symbolic-ref -q --short HEAD)" = main ] || die "not on main — releases are cut from main"
AGAIN=0      # 1: HEAD already is this release's commit, only public's is missing
if git diff --cached --quiet; then
  [ "$(git rev-parse -q --verify "$MINE/private")" = "$(git rev-parse HEAD)" ] \
    || die "nothing is staged — stage exactly what ships (git add <paths>); nothing is added for you"
  AGAIN=1
fi
TREE="$(git write-tree)" || die "git write-tree failed (unmerged paths?)"
PARENT="$(git rev-parse --verify -q HEAD)" || die "no HEAD"
if [ $AGAIN = 1 ]; then
  CAND="$PARENT"
  git log -1 --format=%B "$CAND" | git stripspace >"$TMPD/message"
  echo "candidate: nothing is staged and HEAD is the release commit of $V, so only public gets a new commit, with HEAD's title and body"
else
  printf '%s\n\n%s\n' "$TITLE" "$BODY" | git stripspace >"$TMPD/message"
  CAND="$(git commit-tree "$TREE" -p "$PARENT" <"$TMPD/message")" || die "git commit-tree failed"
  echo "candidate: $(git diff --cached --name-only | wc -l | tr -d ' ') staged file(s)"
fi
left="$(git status --porcelain --untracked-files=all | grep -vE '^[MADRC] ' || true)"
[ -z "$left" ] || { echo "not shipping (unstaged or untracked):"; printf '%s\n' "$left" | head -20 | sed 's/^/  /'; }

# 2. the version, the tag and the remotes, before the long checks
[ "$(version_in "$CAND")" = "$V" ] || die "VERSION is $(version_in "$CAND"), not $V"
git show "$CAND:CHANGELOG.md" 2>/dev/null | awk -v h="## [$V]" 'index($0, h) == 1 {f = 1} END {exit !f}' || die "CHANGELOG.md has no ## [$V] section"
git rev-parse -q --verify "refs/tags/v$V" >/dev/null && die "tag v$V already exists locally — bump VERSION"
for r in origin public; do
  t="$(git ls-remote --tags "$r" "refs/tags/v$V")" || die "cannot reach $r to check the tag"
  [ -z "$t" ] || die "tag v$V already exists on $r — bump VERSION; nothing was pushed"
  fetch_main "$r"
done
git merge-base --is-ancestor refs/remotes/origin/main "$CAND" \
  || die "origin/main is not an ancestor of this release — integrate it first (this never force-pushes)"
ORIGIN_WAS="$(git rev-parse refs/remotes/origin/main)"
PUBLIC_WAS="$(git rev-parse refs/remotes/public/main)"
[ $AGAIN = 0 ] || [ "$(git rev-parse -q --verify "$MINE/public")" != "$PUBLIC_WAS" ] \
  || die "public already has release $V, and nothing is staged — the next step is tools/release.sh --tag $V"
known_public_head \
  || die "public/main ($PUBLIC_WAS) is not a release this checkout knows. This release would undo whatever was added there: bring it into main first, then add --public-head $PUBLIC_WAS"

# 3. the public commit, and the scan of exactly it
git cat-file -e "$CAND:$EXCLUDE" 2>/dev/null || die "$EXCLUDE is not in the release"
PUBTREE="$(public_tree "$CAND")" || die "could not build the public tree; nothing was pushed"
now="$(date +%s) +0000"        # no local time zone in public
PARENTS=(-p "$PUBLIC_WAS"); LEASE=()
if [ $FRESH = 1 ]; then
  PARENTS=()
  LEASE=("--force-with-lease=refs/heads/main:$PUBLIC_WAS")   # the only force here, and only over the commit shown
fi
PUB="$(GIT_AUTHOR_NAME="$NAME" GIT_AUTHOR_EMAIL="$EMAIL" GIT_AUTHOR_DATE="$now" \
       GIT_COMMITTER_NAME="$NAME" GIT_COMMITTER_EMAIL="$EMAIL" GIT_COMMITTER_DATE="$now" \
       git commit-tree "$PUBTREE" ${PARENTS[@]+"${PARENTS[@]}"} <"$TMPD/message")" || die "git commit-tree failed"
if [ $FRESH = 1 ]; then
  [ "$(git rev-list "$PUB")" = "$PUB" ] && [ "$(git log -1 --format='%P %ae %ce' "$PUB")" = " $EMAIL $EMAIL" ] \
    || die "the public commit is not one commit without a parent; nothing was pushed"
else
  [ "$(git rev-list "$PUB" --not "$PUBLIC_WAS")" = "$PUB" ] \
    && [ "$(git log -1 --format='%P %ae %ce' "$PUB")" = "$PUBLIC_WAS $EMAIL $EMAIL" ] \
    || die "the public commit is not one commit on top of public/main; nothing was pushed"
fi
[ $FRESH = 1 ] || [ "$PUBTREE" != "$(git rev-parse "$PUBLIC_WAS^{tree}")" ] || die "public already has exactly this tree"

scan() {   # <commit> <word list or ""> <old public head> <file>: reads the commit,
           # prints what is wrong, writes the binary files that are new or changed to <file>
  HOME_RE="$HOME_RE" HOME_OK="$HOME_OK" NEVER_RE="$NEVER_RE" EMAIL_OK="$EMAIL_OK" python3 -I - "$@" <<'PY'
import os, re, subprocess, sys, unicodedata
commit, words_file, old_head, binary_list = sys.argv[1:5]
# files whose content this scan cannot judge, whatever their bytes look like
OPAQUE = re.compile(r"\.(png|jpe?g|gif|webp|avif|heic|bmp|tiff?|ico|icns|pdf|zip|t?gz|bz2|xz|7z|dmg|pkg|jar|whl"
                    r"|mp[34]|m4[av]|mov|webm|wav|aiff?|ttf|otf|woff2?|docx|xlsx|pptx|wasm|car|nib|node|dylib|so)$", re.I)
HOME, HOME_OK, NEVER, EMAIL_OK = (re.compile(os.environ[k], f) for k, f in (
    ("HOME_RE", 0), ("HOME_OK", 0), ("NEVER_RE", re.I), ("EMAIL_OK", re.I)))
# a dot inside the name part never stands beside another dot or the @
EMAIL = re.compile(r"[A-Za-z0-9_%+-]+(?:\.[A-Za-z0-9_%+-]+)*@(?:[A-Za-z0-9-]+\.)+[A-Za-z][A-Za-z0-9]+")


def fold(s):
    return unicodedata.normalize("NFKC", s).casefold()


words = []                                      # (line of the list, pattern)
if words_file:
    with open(words_file, encoding="utf-8-sig", errors="replace") as f:
        for n, line in enumerate(f, 1):
            w = fold(line.strip())
            if w and not w.startswith("#"):
                p = r"\s+".join(re.escape(x) for x in w.split())
                words.append((n, re.compile(r"(?<![^\W_])%s(?![^\W_])" % p if len(w) <= 4 else p)))
hits = {"home": [], "never": [], "email": [], "word": [], "odd": []}


def noise(text):
    """compressed data and the like: more than one character in twenty is none"""
    return 20 * sum(c == "\ufffd" or c < " " and c not in "\t\n\f\r" for c in text) > len(text)


def look(where, text, stripped_of=None):
    """`where(offset)` names a place without quoting it. `stripped_of`: the text
    before its NUL bytes were taken out."""
    for m in HOME.finditer(text):
        ok = HOME_OK.match(text, m.start())
        if not (ok and not re.match(r"[A-Za-z0-9_-]", text[ok.end():ok.end() + 1])):
            hits["home"].append("%s: %s" % (where(m.start()), m.group(0)))
    # taking a NUL out can glue the next field to an address that may be published
    fine = [m.group(0) for m in EMAIL.finditer(stripped_of or "") if EMAIL_OK.match(m.group(0))]
    for m in EMAIL.finditer(text):
        a = m.group(0)
        if EMAIL_OK.match(a) or any(x in a for x in fine):
            continue
        # a few bytes of a picture's data can look like a very short address by chance
        if len(a) >= 10 or not noise(text):
            hits["email"].append("%s: %s" % (where(m.start()), a))
    if words:
        low = fold(text)                        # folding never touches a line end
        for n, p in words:
            for m in p.finditer(low):
                hits["word"].append("%s: the word on line %d of your list" % (where(m.start(), low), n))


def git(*a):
    return subprocess.run(("git",) + a, stdout=subprocess.PIPE, check=True).stdout


def has_word(s):
    return any(p.search(fold(s)) for _, p in words)


def tree(c):
    out = []
    for rec in git("ls-tree", "-r", "-z", "--full-tree", c).split(b"\0"):
        if rec:
            meta, path = rec.split(b"\t", 1)
            mode, kind, oid = meta.decode().split()
            out.append((mode, kind, oid, path.decode("utf-8", "replace")))
    return out


entries = tree(commit)
before = {path: oid for _m, _k, oid, path in tree(old_head)}
opaque = []                                     # (what happened, path, bytes)
cat = subprocess.Popen(("git", "cat-file", "--batch"), stdin=subprocess.PIPE, stdout=subprocess.PIPE)
for mode, kind, oid, path in entries:
    # a path that holds a private word is named by its id
    shown = "the file with id %s" % oid[:12] if has_word(path) else path
    if NEVER.search(path):
        hits["never"].append(shown)
    look(lambda *_: "the name of %s" % shown, path)
    if kind != "blob":
        hits["odd"].append("%s (%s)" % (shown, kind))
        continue
    cat.stdin.write(oid.encode() + b"\n")
    cat.stdin.flush()
    size = int(cat.stdout.readline().split()[2])
    data = cat.stdout.read(size)
    cat.stdout.read(1)
    binary = b"\0" in data
    text = data.decode("utf-8", "replace")
    if binary or "\ufffd" in text or OPAQUE.search(path):
        opaque.append(("same" if before.get(path) == oid else "changed" if path in before else "new", path, size))

    def where(pos, t=text, s=shown):
        return "%s:%d" % (s, t.count("\n", 0, pos) + 1)
    look(where, text)
    if binary:                                  # UTF-16 text and the like
        look(lambda *_: shown, data.replace(b"\0", b"").decode("utf-8", "replace"), text)
cat.stdin.close()
cat.wait()
message = git("log", "-1", "--format=%an%n%cn%n%B", commit).decode("utf-8", "replace")
look(lambda *_: "the commit message or the author's name", message)

SAY = (("home", "a personal home path would be published"),
       ("never", "a never-publish path would be published"),
       ("email", "an e-mail address would be published (EMAIL_OK in tools/release.sh has the ones that may)"),
       ("word", "a private word would be published"),
       ("odd", "a submodule would be published"))
for key, what in SAY:
    if hits[key]:
        found = list(dict.fromkeys(hits[key]))
        print("%s:" % what)
        for h in found[:10]:
            # a hit of one kind can hold a word of another
            print("  " + ("(not shown: it holds a private word)" if key != "word" and has_word(h) else h))
        if len(found) > 10:
            print("  ... and %d more" % (len(found) - 10))
if any(hits.values()):
    sys.exit(3)
with open(binary_list, "w", encoding="utf-8") as f:
    for what, path, size in opaque:
        if what != "same":
            f.write("  %-7s %s (%s bytes)\n" % (what, ascii(path)[1:-1], format(size, ",")))
    f.write("  %d other binary file(s) are as public already has them\n" % sum(o[0] == "same" for o in opaque))
print("scan ok: %d files, their names and the message; %s" % (
    len(entries), "%d private words" % len(words) if words else "no private words to look for"))
PY
}
scan "$PUB" "$WORDS" "$PUBLIC_WAS" "$TMPD/binary" || die "the scan refused what would be published; nothing was committed or pushed"

# 4. preflight, on a checkout of exactly the candidate and of the public tree
static_checks() {   # the CI static checks, over the checkout's own tracked files
  local rc=0 f hits out
  git ls-files -z '*.py' | xargs -0 python3 -m py_compile || { echo "py_compile failed"; rc=1; }
  while IFS= read -r f; do bash -n "$f" || { echo "bash -n failed: $f"; rc=1; }; done < <(git ls-files '*.sh')
  while IFS= read -r f; do
    node --check "$f" >/dev/null 2>&1 || { echo "node --check failed: $f"; rc=1; }
  done < <(git ls-files 'dashboard/*.js')
  out="$(HERMES_REPO="$PWD" python3 tools/tests/lib/check_inline_scripts.py 2>&1)" \
    || { printf '%s\n' "$out" | grep -v '^ok'; echo "an inline <script> does not parse"; rc=1; }
  hits="$(git grep -InE "$HOME_RE" -- . ':!.github/workflows/ci.yml' | grep -vE "$HOME_OK" || true)"
  [ -z "$hits" ] || { printf '%s\n' "$hits" | head -5; echo "personal home path in tracked files (CI would fail)"; rc=1; }
  return $rc
}
unit_tier() {
  if ! HERMES_REPO="$PWD" HERMES_TESTS_STRICT=1 tools/tests/run.sh unit >"$TMPD/tests.log" 2>&1; then
    grep -E '^FAILED:|TOTAL' "$TMPD/tests.log" | tail -3; tail -15 "$TMPD/tests.log"; return 1
  fi
  grep -E '^[[:space:]]+TOTAL' "$TMPD/tests.log" | tail -1
}
git worktree add -q --detach "$WT" "$CAND" >/dev/null 2>&1 || die "could not check out the candidate"
( cd "$WT" && static_checks ) || die "preflight failed — nothing was committed or pushed"
( cd "$WT" && git checkout -q --detach "$PUB" && static_checks ) \
  || die "preflight failed on the public tree — nothing was committed or pushed"
echo "static checks ok — running the unit tier on the public tree"
( cd "$WT" && unit_tier ) \
  || die "preflight failed on the public tree (does a test need a path in $EXCLUDE?) — nothing was committed or pushed"
echo "preflight ok"

old_history() {   # <now|then>: what public holds with a root other than $PUB
  local ref name kind id
  forget_seen
  git fetch -q --no-tags --no-recurse-submodules public "+refs/*:$SEEN/*" 2>/dev/null || return 1
  : >"$TMPD/old"; : >"$TMPD/old-tags"; : >"$TMPD/all-tags"
  while IFS= read -r ref; do
    name="${ref#"$SEEN"/}"
    case "$name" in tags/*) printf '%s\n' "${name#tags/}" >>"$TMPD/all-tags" ;; esac
    [ "$1/$name" != then/heads/main ] || continue          # main is what gets replaced
    if id="$(git rev-parse -q --verify "$ref^{commit}")"; then
      [ "$(git rev-list --max-parents=0 "$id")" != "$PUB" ] || continue
    else
      id="$(git rev-parse "$ref") (not a commit)"
    fi
    case "$name" in
      tags/*) kind=tag; name="${name#tags/}"; printf '%s\n' "$name" >>"$TMPD/old-tags" ;;
      heads/*) kind=branch; name="${name#heads/}" ;;
      pull/*/*) kind="pull request"; name="${name#pull/}"; name="#${name%%/*}"; id="" ;;
      *) kind=ref; name="refs/$name" ;;
    esac
    printf '  %-13s %s%s\n' "$kind" "$name" "${id:+  $id}" >>"$TMPD/old"
  done < <(git for-each-ref --format='%(refname)' "$SEEN")
  forget_seen
  # a release holds its tag's source; a draft may have no tag at all
  if gh api "repos/$PUBLIC_REPO/releases" --paginate --jq '.[].tag_name' >"$TMPD/releases" 2>/dev/null; then
    while IFS= read -r name; do
      [ -n "$name" ] || continue
      if grep -qxF -e "$name" "$TMPD/old-tags"; then printf '  %-13s %s\n' release "$name"
      elif ! grep -qxF -e "$name" "$TMPD/all-tags"; then printf '  %-13s %s  (public has no such tag: a draft?)\n' release "$name"; fi
    done <"$TMPD/releases" >>"$TMPD/old"
  else
    echo "  releases      could not ask GitHub: look at https://github.com/$PUBLIC_REPO/releases" >>"$TMPD/old"
  fi
  [ -s "$TMPD/old" ] || echo "  nothing" >"$TMPD/old"
  uniq "$TMPD/old" >"$TMPD/old-history"
}

INSTALLS="An install that is a git clone on the main channel cannot update across this: it must be cloned again, or switched to the stable channel (./update.sh --channel stable)."

# 5. what the public push would publish
echo
if [ $FRESH = 1 ]; then
  old_history "then" || die "could not read what public has; nothing was committed or pushed"
  echo "FRESH HISTORY: main of public ($PUBLIC_REPO) would be REPLACED by ONE commit without a parent."
  echo "  it is now $PUBLIC_WAS, $(git rev-list --count "$PUBLIC_WAS") commit(s); they would leave main, and this script cannot bring them back"
  echo "  these would still hold the old history (nothing here deletes them):"
  sed 's/^/  /' "$TMPD/old-history"
  echo "  $INSTALLS"
  echo "the files, against what public has now:"
else
  echo "public ($PUBLIC_REPO) would receive ONE commit on top of $(git rev-parse --short "$PUBLIC_WAS"):"
fi
git diff --no-renames --name-status "$PUBLIC_WAS" "$PUB" | sort >"$TMPD/changes"
head -60 "$TMPD/changes" | sed 's/^/  /'
more=$(( $(wc -l <"$TMPD/changes") - 60 ))
[ "$more" -le 0 ] || echo "  ... and $more more: git diff --stat $PUBLIC_WAS $PUB"
git diff --shortstat "$PUBLIC_WAS" "$PUB" | sed 's/^/ /'
git ls-tree -r -l "$PUB" | awk '{n++; s+=$4} END {printf "  the whole tree: %d files, %.1f MB\n", n, s/1000000}'
git rev-list --objects "$PUB" --not "$PUBLIC_WAS" | cut -d' ' -f1 | git cat-file --batch-check='%(objectsize)' \
  | awk '{s+=$1} END {printf "  new in this push: %.1f MB before compression\n", s/1000000}'
echo "  binary files that are new or changed. No scan can read what a picture shows: LOOK AT THESE YOURSELF"
sed 's/^/  /' "$TMPD/binary"
echo "  left out: $(exclusions "$CAND" | tr '\n' ' ')"
echo "  author: $NAME <$EMAIL>"
echo "  message:"
sed 's/^/    | /' "$TMPD/message"
echo "origin (private) would receive $(git rev-list --count "refs/remotes/origin/main..$CAND") commit(s) on main."
echo

TOKEN="$V:$(git rev-parse --short=12 "$PUBTREE")"; SAY="$V"; ASK="Type the version to publish exactly this: "
if [ $FRESH = 1 ]; then
  TOKEN="fresh-history:$TOKEN:$(git rev-parse --short=12 "$PUBLIC_WAS")"; SAY="replace the public history with $V"
  ASK="Type \"$SAY\" to do exactly this: "
fi
if [ $DRY = 1 ]; then
  push --dry-run origin "$CAND:refs/heads/main" || die "origin would refuse this"
  push --dry-run ${LEASE[@]+"${LEASE[@]}"} public "$PUB:refs/heads/main" || die "public would refuse this"
  echo "dry run: nothing was committed, pushed or tagged. Without a terminal, confirm this tree with RELEASE_CONFIRM=$TOKEN"
  exit 0
fi
if [ -n "${RELEASE_CONFIRM:-}" ]; then
  [ "$RELEASE_CONFIRM" = "$TOKEN" ] || die "RELEASE_CONFIRM is not $TOKEN — look at what would be published; nothing was pushed"
elif { exec 3</dev/tty; } 2>/dev/null; then
  printf '%s' "$ASK" >&2
  ans=""; read -r ans <&3; exec 3<&-
  [ "$ans" = "$SAY" ] || die "not confirmed — nothing was pushed"
else
  die "no terminal to confirm this — look at the list above, then run it again with RELEASE_CONFIRM=$TOKEN"
fi

# 6. commit what passed, then push: main to origin, the public commit to public
[ "$(git rev-parse HEAD)" = "$PARENT" ] || die "HEAD moved while the checks ran — re-run"
[ "$(git write-tree)" = "$TREE" ] || die "the staged content changed while the checks ran — re-run"
check_remotes
still_at origin "$ORIGIN_WAS" \
  || die "origin/main is no longer $ORIGIN_WAS — somebody pushed there while the checks ran; bring it into main (git stash; git fetch origin; git merge origin/main; git stash pop --index) and re-run. Nothing was committed or pushed"
still_at public "$PUBLIC_WAS" \
  || die "public/main is no longer $PUBLIC_WAS — somebody pushed there while the checks ran; look at it and re-run. Nothing was committed or pushed"
if [ $AGAIN = 0 ]; then
  args=(-q -m "$TITLE"); [ -n "$BODY" ] && args+=(-m "$BODY")
  git commit "${args[@]}" || die "commit failed"
  [ "$(git rev-parse 'HEAD^{tree}')" = "$TREE" ] && [ "$(git rev-parse HEAD^)" = "$PARENT" ] \
    || die "the commit is not what passed the checks (a hook changed it?) — inspect HEAD; nothing was pushed"
fi
HEAD_NOW="$(git rev-parse HEAD)"
git update-ref "$MINE/private" "$HEAD_NOW" && git update-ref "$MINE/public" "$PUB" || die "could not note the two commits; nothing was pushed. To undo the commit and keep it staged: git reset --soft $PARENT"
if [ $FRESH = 1 ]; then git update-ref "$MINE/replaced" "$PUBLIC_WAS" || die "could not note the old public head; nothing was pushed"
else git update-ref -d "$MINE/replaced"; fi
echo "commit: $(git log -1 --format='%h %s' HEAD)"
push origin "$HEAD_NOW:refs/heads/main" \
  || die "origin push rejected — public got nothing. If origin/main moved: git fetch origin && git merge origin/main (merge, do NOT rebase: a rebase makes another commit of this release, and v$V cannot be tagged on that). When it is fixed: git push origin main && $(finish_public)"
push ${LEASE[@]+"${LEASE[@]}"} public "$PUB:refs/heads/main" || { {
  echo "release: PUBLIC push rejected — main is on origin only and nothing is tagged."
  echo "  The network, or a rule on GitHub that you have changed since: $(finish_public)"
  echo "  The content was refused (push protection): stage the fix and run this again."
  echo "  public/main moved ($([ $FRESH = 1 ] && echo "stale info" || echo "fetch first, non-fast-forward")): git fetch public main, look at the new commit, bring into main what you need"
  echo "  of it and stage that, or stage nothing. Then run this again with --public-head <its id>."
} >&2; exit 1; }
echo
echo "public/main is $PUB. Nothing is tagged yet."
if [ $FRESH = 1 ]; then
  echo "Its history starts here. The old main was $PUBLIC_WAS."
  old_history now || echo "(could not read public again: this is the list from before the push)"
  echo "STILL HOLDING THE OLD HISTORY, for you to deal with by hand on GitHub:"
  cat "$TMPD/old-history"
  echo "Forks keep it too, and GitHub shows an old commit to anybody who has its id until it cleans up."
  echo "$INSTALLS"
fi
echo "Wait for CI: gh run list -R $PUBLIC_REPO --commit $PUB"
echo "Then: tools/release.sh --tag $V"
warn_tag
