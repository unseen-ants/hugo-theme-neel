#!/usr/bin/env bash
# Neel — release to production: what the "Release to production" button runs.
#
# usage: .github/release/release.sh <tree-dir> <tag> <notes-file>
#
#   <tree-dir>    the release's files, unpacked from the release candidate
#   <tag>         the release, vX.Y.Z
#   <notes-file>  its notes
#
# It commits the files to main and tags them (publish.sh), makes the GitHub Release, deploys the
# demo and waits for it. Each step looks first at whether it has been done, so a run that failed
# half way is finished by running it again, and nothing is published twice.
#
# Environment:
#   PUBLIC_REPO    the repository, owner/name
#   PUBLISH_TOKEN  the workflow's own token: contents and actions, write
#   PUBLIC_REMOTE  a bare repository on this machine, instead of GitHub, for a test
set -euo pipefail

die() {
  echo "::error::$*"
  exit 1
}

[ $# -eq 3 ] || {
  echo "usage: $0 <tree-dir> <tag> <notes-file>" >&2
  exit 2
}
here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
tree=$(cd "$1" && pwd)
tag=$2
notes=$3
: "${PUBLIC_REPO:?set PUBLIC_REPO (owner/name)}" "${PUBLISH_TOKEN:?set PUBLISH_TOKEN}"
export GH_TOKEN=$PUBLISH_TOKEN GH_REPO=$PUBLIC_REPO
remote=${PUBLIC_REMOTE:-https://github.com/$PUBLIC_REPO.git}

work=$(mktemp -d "${RUNNER_TEMP:-${TMPDIR:-/tmp}}/neel-release.XXXXXX")
trap 'rm -rf "$work"' EXIT

# ── The commit and the tag ───────────────────────────────────────────────────

tags=$(git ls-remote --tags "$remote" "refs/tags/$tag")
if [ -n "$tags" ]; then
  # An earlier run got this far. The tag must hold these same files, or this is another release.
  git -c advice.detachedHead=false clone --quiet --depth 1 --branch "$tag" "$remote" "$work/released"
  rm -rf "$work/released/.git"
  diff -r --no-dereference "$work/released" "$tree" >"$work/diff" ||
    die "$tag is already released, with other files than this release candidate's. A release is never rewritten: make a new version."
  echo "$tag is already on main, with these files: going on from there."
else
  # A workflow's own token may not change a workflow file, so GitHub would refuse the push.
  git clone --quiet --depth 1 --branch main "$remote" "$work/main"
  mkdir -p "$work/main/.github/workflows"
  if ! diff -ruN "$work/main/.github/workflows" "$tree/.github/workflows" >"$work/diff"; then
    sed -e "s|$work/main/|main: |g" -e "s|$tree/|release candidate: |g" "$work/diff"
    die "This release changes a file in .github/workflows, which GitHub lets only a person do. Nothing was published. Make those files on main the same as the release candidate's (the differences are above; a missing last line break counts), then press the button again."
  fi
  "$here/publish.sh" "$tree" "$tag" "$notes"
fi

# ── The GitHub Release ───────────────────────────────────────────────────────

if gh release view "$tag" >/dev/null 2>&1; then
  echo "The GitHub Release of $tag is there already."
else
  gh release create "$tag" --verify-tag --title "Neel $tag" --notes-file "$notes"
fi

# ── The demo ─────────────────────────────────────────────────────────────────

# A push by a workflow's token starts no other workflow, so the demo's and CI's are started here.
# A run of this same commit that passed, or is still going, is not started again.
commit=$(git ls-remote "$remote" refs/heads/main | cut -f 1)
good_run() {
  gh run list --workflow "$1" --commit "$commit" --limit 20 --json databaseId,status,conclusion \
    --jq '[.[] | select(.status != "completed" or .conclusion == "success")][0].databaseId // empty'
}
newest_deploy() {
  gh run list --workflow pages.yml --event workflow_dispatch --limit 1 --json databaseId --jq '.[0].databaseId // empty'
}

run=$(good_run pages.yml)
if [ -z "$run" ]; then
  before=$(newest_deploy)
  gh workflow run pages.yml --ref main
  for _ in $(seq 30); do
    run=$(newest_deploy)
    if [ -n "$run" ] && [ "$run" != "$before" ]; then break; fi
    run=
    sleep "${POLL_SECONDS:-4}"
  done
fi
if [ -z "$(good_run ci.yml)" ]; then gh workflow run ci.yml --ref main; fi
[ -n "$run" ] || die "$tag is released, but the demo's deployment did not start. Press the button again to retry it."
echo "Waiting for the demo to deploy (run $run)."
gh run watch "$run" --exit-status --interval 10 >/dev/null ||
  die "$tag is released, but the demo's deployment failed (run $run). Press the button again to retry it."

{
  echo "### $tag is live"
  echo
  echo "- The release: https://github.com/$PUBLIC_REPO/releases/tag/$tag"
  echo "- The demo: https://${PUBLIC_REPO%%/*}.github.io/${PUBLIC_REPO#*/}/"
} | tee -a "${GITHUB_STEP_SUMMARY:-/dev/null}"
