#!/usr/bin/env bash
# Commit only my files when another session edits the same tree (see .claude/rules/parallel-sessions.md).
#
#   scripts/commit-snapshot.sh -m "feat(x): ..." [--as <path>=<file>]... [--check "<cmd>"] <path>...
#
# - Builds a private index from HEAD, so the shared index and other sessions' staged files are untouched.
# - Each <path> is taken from the working tree; `--as path=file` takes it from <file> instead
#   (a shared file as HEAD plus only my change).
# - `--check` runs the command in a checkout of that snapshot (node_modules linked), from the
#   procurement-web folder, before committing; the commit is made only if it passes.
# - Refuses to commit when HEAD moved since the snapshot was built (it would revert that commit).
# - Afterwards resets those paths in the shared index, so a bare commit by another session cannot
#   revert them.
set -euo pipefail

msg=""; check=""; paths=(); declare -A from=()
while [ $# -gt 0 ]; do
  case "$1" in
    -m) msg="$2"; shift 2 ;;
    --as) from["${2%%=*}"]="${2#*=}"; paths+=("${2%%=*}"); shift 2 ;;
    --check) check="$2"; shift 2 ;;
    # A folder stands for its files (tracked or new, not ignored): the index takes only files.
    # A folder no longer on disk stands for the files HEAD has under it, so they are deleted.
    *) if [ -d "$1" ]; then mapfile -t found < <(git ls-files -co --exclude-standard -- "$1"); paths+=("${found[@]}")
       elif [ ! -e "$1" ] && [ -n "$(git ls-tree -r --name-only HEAD -- "$1/" 2>/dev/null)" ]; then
         mapfile -t found < <(git ls-tree -r --name-only HEAD -- "$1/"); paths+=("${found[@]}")
       else paths+=("$1"); fi; shift ;;
  esac
done
[ -n "$msg" ] && [ ${#paths[@]} -gt 0 ] || { echo "usage: $0 -m <message> [--as path=file] [--check cmd] <path>..."; exit 2; }

root=$(git rev-parse --show-toplevel)
cd "$root"
work=$(mktemp -d)
link="$work/tree/services/frontend/procurement-web/node_modules"
# Remove the node_modules link itself first: rm -rf through a Windows junction empties the real folder.
cleanup() {
  if [ -e "$link" ] || [ -L "$link" ]; then
    if command -v cygpath >/dev/null; then
      powershell -NoProfile -Command "(Get-Item -LiteralPath '$(cygpath -w "$link")').Delete()"
    else
      rm "$link"
    fi
  fi
  rm -rf "$work"
}
trap cleanup EXIT
export GIT_INDEX_FILE="$work/index"
start=$(git rev-parse HEAD)
git read-tree "$start"

for p in "${paths[@]}"; do
  src="${from[$p]:-$p}"
  if [ -e "$src" ]; then
    mode=$(git ls-tree HEAD -- "$p" | cut -d' ' -f1)   # keep an executable bit; new files 100644, scripts 100755
    [ -n "$mode" ] || [ "$(head -c 2 "$src")" != '#!' ] || mode=100755
    git update-index --add --cacheinfo "${mode:-100644},$(git hash-object -w "$src"),$p"
  else
    git update-index --force-remove "$p"   # deleted in the working tree
  fi
done
echo "Snapshot differs from HEAD in:"
git diff --cached --stat HEAD

if [ -n "$check" ]; then
  git checkout-index -a --prefix="$work/tree/"
  app="$work/tree/services/frontend/procurement-web"
  real_nm="$root/services/frontend/procurement-web/node_modules"
  if command -v cygpath >/dev/null; then
    powershell -NoProfile -Command "New-Item -ItemType Junction -Path '$(cygpath -w "$link")' -Target '$(cygpath -w "$real_nm")' | Out-Null"
  else
    ln -s "$real_nm" "$link"
  fi
  echo "Running check in the snapshot: $check"
  # The snapshot folder is no git repository: point git at the real one, with the snapshot as its
  # work tree and the private index, so checks that compare with HEAD (clean-code limits) see the
  # base version instead of taking every file for a new one.
  (cd "$app" && GIT_DIR="$root/.git" GIT_WORK_TREE="$work/tree" bash -c "$check") || { echo "Check failed: nothing committed."; exit 1; }
fi

# A snapshot built on an older HEAD would take back whatever was committed meanwhile.
if [ "$(git rev-parse HEAD)" != "$start" ]; then
  echo "HEAD moved during the check (another session committed): nothing committed; run again."
  exit 1
fi
[ -n "${DRY_RUN:-}" ] && { echo "DRY_RUN: not committed."; exit 0; }
git commit -q -m "$msg"
unset GIT_INDEX_FILE
git reset -q -- "${paths[@]}"
git log --oneline -1
