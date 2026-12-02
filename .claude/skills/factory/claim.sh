#!/usr/bin/env bash
# The software factory's claims: which run is working on which issue or PR.
#
#   claim.sh acquire <key>   # exit 0: claimed; 3: another run has it
#   claim.sh release <key>   # exit 0: released (or nothing to release)
#   claim.sh list            # the claims held now
#
# <key> is `issue-<n>` or `pr-<n>`. Run it from the repo's checkout.
#
# Claims live on one branch, `claude/factory-claims`: a file per claimed
# item, holding the run's id and when it claimed. Every change is a new
# commit whose parent is the head this run just read, pushed with a plain
# `git push`. GitHub refuses a push that isn't a fast-forward, so when runs
# race, exactly one wins, and the others read the branch again and retry.
# Nothing is ever force-pushed or deleted (runs can't delete branches).
#
# If someone deletes the branch, the next claim creates it again. Claims
# held at that moment are lost, which can mean duplicate work, never harm:
# the `factory:working` label is the skill's second guard.
set -euo pipefail

BRANCH=${FACTORY_CLAIMS_BRANCH:-claude/factory-claims}  # override only to test
REF=refs/heads/$BRANCH
STALE_SECONDS=$((2 * 60 * 60))
RUN_ID=${FACTORY_RUN_ID:-${CLAUDE_CODE_SESSION_ID:-}}
REMOTE=${FACTORY_REMOTE:-origin}

die() { echo "claim.sh: $*" >&2; exit 2; }

[ -n "$RUN_ID" ] || die "no run id: set FACTORY_RUN_ID"
cmd=${1:-}; key=${2:-}
case "$cmd" in
  acquire|release)
    [[ "$key" =~ ^(issue|pr)-[0-9]+$ ]] || die "key must be issue-<n> or pr-<n>, got '$key'" ;;
  list) ;;
  *) die "usage: claim.sh acquire|release <key> | list" ;;
esac

export GIT_AUTHOR_NAME="Software factory" GIT_AUTHOR_EMAIL="factory@users.noreply.github.com"
export GIT_COMMITTER_NAME="$GIT_AUTHOR_NAME" GIT_COMMITTER_EMAIL="$GIT_AUTHOR_EMAIL"
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
export GIT_INDEX_FILE="$tmp/index"   # never touches the working tree or its index

# The branch's head now, fetched; empty if the branch doesn't exist.
read_head() {
  local out
  out=$(git ls-remote "$REMOTE" "$REF") || die "can't read $REMOTE"
  head=${out%%$'\t'*}
  if [ -n "$head" ]; then
    git fetch -q "$REMOTE" "$REF" || die "can't fetch $BRANCH"
  fi
}

# The claim file for $key at $head, or nothing.
claim_at_head() {
  [ -n "$head" ] && git cat-file -p "$head:$key" 2>/dev/null || true
}

# Commit the index on top of $head, and push it. 0: pushed; 1: lost a race.
commit_and_push() {
  local tree commit err
  tree=$(git write-tree)
  commit=$(git commit-tree "$tree" ${head:+-p "$head"} -m "$1")
  if err=$(git push -q "$REMOTE" "$commit:$REF" 2>&1); then return 0; fi
  if grep -Eq 'non-fast-forward|fetch first|rejected|stale info' <<<"$err"; then return 1; fi
  echo "$err" >&2
  die "pushing $BRANCH was refused, and not because another run moved it first. Is a branch rule blocking pushes to $BRANCH? Stop, and tell the owner."
}

load_index() {
  if [ -n "$head" ]; then git read-tree "$head"; else git read-tree --empty; fi
}

now=$(date +%s)

if [ "$cmd" = list ]; then
  read_head
  [ -n "$head" ] || exit 0
  for f in $(git ls-tree --name-only "$head"); do
    echo "$f: $(git cat-file -p "$head:$f" | tr '\n' ' ')"
  done
  exit 0
fi

for attempt in 1 2 3 4 5 6; do
  read_head
  current=$(claim_at_head)
  held_by=$(sed -n 's/^run=//p' <<<"$current")
  held_at=$(sed -n 's/^at=//p' <<<"$current")

  if [ "$cmd" = acquire ]; then
    if [ -n "$current" ] && [ "$held_by" != "$RUN_ID" ] \
       && [ $((now - ${held_at:-0})) -lt $STALE_SECONDS ]; then
      echo "claim.sh: $key is claimed by another run since $(date -u -d "@$held_at" +%FT%TZ)"
      exit 3
    fi
    load_index
    blob=$(printf 'run=%s\nat=%s\n' "$RUN_ID" "$now" | git hash-object -w --stdin)
    git update-index --add --cacheinfo "100644,$blob,$key"
    msg="claim $key"; [ -n "$current" ] && [ "$held_by" != "$RUN_ID" ] && msg="claim $key (stale claim taken over)"
  else
    if [ -z "$current" ] || [ "$held_by" != "$RUN_ID" ]; then
      echo "claim.sh: $key isn't claimed by this run: nothing to release"
      exit 0
    fi
    load_index
    git update-index --force-remove "$key"
    msg="release $key"
  fi

  if commit_and_push "$msg"; then
    echo "claim.sh: ${cmd}d $key"
    exit 0
  fi
  sleep $((RANDOM % 3 + attempt))
done
die "gave up after 6 tries: $BRANCH keeps moving. Stop, and say so."
