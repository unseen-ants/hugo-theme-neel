#!/usr/bin/env bash
# Neel — commit a release to the public repository and tag it.
#
# usage: .github/release/publish.sh <tree-dir> <tag> <notes-file>
#
#   <tree-dir>    the release's files, all of them and nothing else
#   <tag>         the release, vX.Y.Z, newer than every release the repository has
#   <notes-file>  the release notes: the text the commit and the tag carry under their
#                 first line; not empty
#
# Environment:
#   PUBLIC_REPO        the public repository, owner/name
#   PUBLISH_TOKEN      a token that may write to it, required for GitHub: the workflow's own.
#                      Git gets it from an askpass helper that reads it from the environment:
#                      it is never in a command line, a URL or the log.
#   PUBLIC_REMOTE      a bare repository on this machine, instead of GitHub. For a test, and
#                      it needs no token. A URL, ssh or host:path is refused: git would take
#                      it to the network with whatever keys the caller has.
#
# A release is one commit on the public main: every file of the previous release goes, the
# tree comes in, and the commit is by the theme's own account, with the tag on it. The
# first release finds the repository empty and starts its history. The script stops, and
# changes nothing, if the repository already has the tag or a release as new: a release is
# never rewritten, and versions only go up.
#
# Nothing of the machine it runs on gets into the commit or the tag: the time zone, git's own
# configuration (the system's, the user's, the environment's), its credentials and its identity
# are all set aside, so every release reads the same.
set -euo pipefail

author_name=unseen-ants
author_email=66856225+unseen-ants@users.noreply.github.com

# Git takes configuration from the environment as well, and it outranks every file:
# GIT_CONFIG_COUNT with GIT_CONFIG_KEY_<n> and GIT_CONFIG_VALUE_<n>, the older
# GIT_CONFIG_PARAMETERS, and a good many other GIT_* switches (a hook path, a credential helper,
# a signing key, an ssh command, a trace that would print the token). None of it is the
# caller's to give, so every GIT_* variable is dropped but the two that name the certificates
# git trusts; the ones this script needs are set after.
while IFS= read -r name; do
  case $name in
    GIT_SSL_CAINFO | GIT_SSL_CAPATH) ;;
    *) unset "$name" ;;
  esac
done < <(compgen -v GIT_)
unset EMAIL SSH_ASKPASS

export TZ=UTC GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null
export GIT_AUTHOR_NAME=$author_name GIT_AUTHOR_EMAIL=$author_email
export GIT_COMMITTER_NAME=$author_name GIT_COMMITTER_EMAIL=$author_email
# Never ask a person, and speak only the two protocols this script uses: https, and file for a
# repository on disk.
export GIT_TERMINAL_PROMPT=0 GIT_ALLOW_PROTOCOL=file:https

# A release is vX.Y.Z with no leading zeros: Go modules refuse v01.2.3.
release_re='^v(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$'

usage() {
  echo "usage: $0 <tree-dir> <tag> <notes-file>" >&2
  exit 2
}

die() {
  echo "error: $*" >&2
  exit 1
}

[ $# -eq 3 ] || usage
tree=$(cd "$1" 2>/dev/null && pwd) || die "$1 is not a directory"
tag=$2
[[ $tag =~ $release_re ]] || die "$tag is not a release tag (vX.Y.Z, no leading zeros)"
[ -f "$3" ] || die "$3 is not a file"
# Absolute, before this script goes anywhere else.
notes=$(cd "$(dirname "$3")" && pwd)/$(basename "$3")
[ ! -e "$tree/.git" ] || die "$tree has a .git of its own; it should hold the release's files alone"

# A substitution that fails must stop the script, so the text is read on its own line.
notes_text=$(cat "$notes")
# Leading blank lines go; the trailing ones went with the substitution.
notes_text=$(printf '%s\n' "$notes_text" | sed '/./,$!d')
[[ $notes_text =~ [^[:space:]] ]] || die "$3 is empty: the release notes are the commit's message"

if [ -n "${PUBLIC_REMOTE:-}" ]; then
  # A directory on this machine, made absolute so that git cannot read it as host:path.
  [ -d "$PUBLIC_REMOTE" ] || die "PUBLIC_REMOTE must be a repository on this machine, a directory; $PUBLIC_REMOTE is not one (a URL, ssh or host:path is refused)"
  remote=$(cd "$PUBLIC_REMOTE" && pwd)
else
  [ -n "${PUBLIC_REPO:-}" ] || die "set PUBLIC_REPO (owner/name)"
  [[ $PUBLIC_REPO =~ ^[A-Za-z0-9._-]+/[A-Za-z0-9._-]+$ ]] || die "PUBLIC_REPO is $PUBLIC_REPO, not owner/name"
  remote=https://github.com/$PUBLIC_REPO.git
  [ -n "${PUBLISH_TOKEN:-}" ] || die "a push to GitHub needs PUBLISH_TOKEN"
fi

work=$(mktemp -d "${RUNNER_TEMP:-${TMPDIR:-/tmp}}/neel-publish.XXXXXX")
trap 'rm -rf "$work"' EXIT
# A home of its own, empty: no ~/.netrc, ~/.git-credentials or ~/.config/git for git or curl to
# find, whatever GIT_CONFIG_GLOBAL does or an old git ignores.
mkdir -p "$work/home"
export HOME=$work/home XDG_CONFIG_HOME=$work/home/.config

if [ -n "${PUBLISH_TOKEN:-}" ]; then
  # Git asks for a user name and then a password; the helper answers from its environment.
  cat >"$work/askpass" <<'ASKPASS'
#!/bin/sh
case "$1" in
  Username*) printf '%s\n' x-access-token ;;
  *) printf '%s\n' "$PUBLISH_TOKEN" ;;
esac
ASKPASS
  chmod 700 "$work/askpass"
  export GIT_ASKPASS=$work/askpass
  export PUBLISH_TOKEN
fi

repo=$work/public
# No template (so no sample or inherited hooks), no hooks and no attributes from anywhere.
git init -q --template= -b main "$repo"
cd "$repo"
git config user.name "$author_name"
git config user.email "$author_email"
git config commit.gpgsign false
git config tag.gpgsign false
git config core.hooksPath /dev/null
git config core.attributesFile /dev/null
# An empty helper resets the list: none can answer for the askpass.
git config credential.helper ''
git remote add origin "$remote"

# An empty repository answers with no refs at all; a wrong token or a missing repository
# is an error, and stops the script here.
refs=$(git ls-remote origin)

has_ref() {
  printf '%s\n' "$refs" | awk -v ref="$1" '$2 == ref { found = 1 } END { exit !found }'
}

if has_ref "refs/tags/$tag"; then
  die "the public repository already has $tag. Nothing was changed. A release is not rewritten: if only its GitHub Release is missing, create that by hand; otherwise tag the next version."
fi

# The newest release the repository has: the vX.Y.Z tags (not the peeled ^{} lines), by version.
newest=$(printf '%s\n' "$refs" |
  awk '$2 ~ /^refs\/tags\/v(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/ { sub("refs/tags/", "", $2); print $2 }' |
  sort -V | tail -n 1)
if [ -n "$newest" ]; then
  top=$(printf '%s\n%s\n' "$newest" "$tag" | sort -V | tail -n 1)
  if [ "$top" != "$tag" ]; then
    die "$tag is older than $newest, the newest release the public repository has. Versions only go up."
  fi
fi

if has_ref refs/heads/main; then
  git fetch -q origin main
  git checkout -q -B main FETCH_HEAD
  echo "the public repository has main at $(git rev-parse --short HEAD): $tag goes on top of it"
elif [ -z "$refs" ]; then
  echo "the public repository is empty: $tag is its first release"
else
  die "the public repository has refs but no main branch"
fi

# Replace the tree: nothing of the last release stays unless the new tree has it.
find "$repo" -mindepth 1 -maxdepth 1 ! -name .git -exec rm -rf {} +
cp -a "$tree"/. "$repo"/
# -f: the tree is what ships, even where a .gitignore of its own would skip a file.
git add -A -f

# The commit must hold exactly the tree: no file dropped, none added. Names are compared
# NUL-separated and unquoted, so a name with a space or an accent is a name like any other.
(cd "$tree" && find . \( -type f -o -type l \) -print0) | LC_ALL=C sort -z >"$work/expected"
git -c core.quotePath=false ls-files -z |
  while IFS= read -r -d '' path; do printf './%s\0' "$path"; done |
  LC_ALL=C sort -z >"$work/committed"
if ! cmp -s "$work/expected" "$work/committed"; then
  diff <(tr '\0' '\n' <"$work/expected") <(tr '\0' '\n' <"$work/committed") >&2 || true
  die "the commit would not hold exactly the tree (the difference is above: < is the tree, > the commit)"
fi

# The commit message and the tag's are one text. verbatim: the notes are Markdown, and a
# heading, a run of blank lines or two spaces at a line's end must come out as written.
message=$work/message
{
  printf 'Neel %s\n\n' "$tag"
  printf '%s\n\n' "$notes_text"
  printf 'Co-Authored-By: Claude <noreply@anthropic.com>\n'
} >"$message"

# --allow-empty: a release whose tree matches the last one still gets its commit to tag.
git commit -q --allow-empty --cleanup=verbatim -F "$message"
git tag -a --cleanup=verbatim -F "$message" "$tag"
git push --atomic origin main "refs/tags/$tag"

echo "published $tag as $(git rev-parse --short HEAD) on $(git rev-list --count HEAD) commit(s) of main"
