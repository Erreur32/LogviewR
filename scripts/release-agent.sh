#!/bin/bash
# Makes the GitHub release of a tag, with the log agent signed: ./scripts/release-agent.sh X.Y.Z
# Run on the machine that holds the private key, once the "Build log agent" workflow of the tag has
# ended. The binaries must come from that workflow (attestation) before they are signed.
# openssl asks for the passphrase of the key, or reads it from the file named by
# AGENT_SIGNING_PASS_FILE when that variable is set.
set -euo pipefail

VERSION="${1:?usage: release-agent.sh X.Y.Z}"
KEY="${AGENT_SIGNING_KEY:-/root/.config/agent-signing/logviewr.key}"
pass=()
[ -z "${AGENT_SIGNING_PASS_FILE:-}" ] || pass=(-passin "file:$AGENT_SIGNING_PASS_FILE")
REPO="Erreur32/LogviewR"
TAG="v$VERSION"
cd "$(dirname "$0")/.."
root=$PWD

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
mkdir "$work/assets"

commit=$(git rev-parse "$TAG^{commit}")
run=$(gh run list -R "$REPO" --workflow agent.yml --commit "$commit" --event push --status success --json databaseId --jq '.[0].databaseId // empty')
[ -n "$run" ] || { echo "No successful agent build for $TAG ($commit)" >&2; exit 1; }
gh run download "$run" -R "$REPO" --dir "$work/assets" --pattern 'agent-*'
find "$work/assets" -mindepth 2 -type f -exec mv -t "$work/assets" {} +
find "$work/assets" -mindepth 1 -type d -delete
git show "$TAG:server/agent/install-agent.sh" >"$work/assets/install-agent.sh"

cd "$work/assets"
for arch in amd64 arm64; do
  node "$root/scripts/verify-attestation.mjs" "logviewr-agent-linux-$arch" "$TAG"
done
sha256sum logviewr-agent-linux-amd64 logviewr-agent-linux-arm64 install-agent.sh >SHA256SUMS
/usr/bin/openssl pkeyutl -sign -rawin -inkey "$KEY" "${pass[@]}" -in SHA256SUMS -out SHA256SUMS.sig
# The installer only trusts the key written in it: check with that one
sed -n '/BEGIN PUBLIC KEY/,/END PUBLIC KEY/p' install-agent.sh | sed 's/^RELEASE_KEY="//; s/"$//' >"$work/key.pem"
/usr/bin/openssl pkeyutl -verify -rawin -pubin -inkey "$work/key.pem" -in SHA256SUMS -sigfile SHA256SUMS.sig

cd - >/dev/null
git show "$TAG:CHANGELOG.md" | awk -v v="$VERSION" 'index($0, "## [" v "]") == 1 { f = 1; next } /^## \[/ { f = 0 } f' >"$work/notes.md"
grep -q '[^[:space:]]' "$work/notes.md" || { echo "No CHANGELOG section for $VERSION" >&2; exit 1; }
gh release create "$TAG" -R "$REPO" --title "$TAG" --notes-file "$work/notes.md" --latest --verify-tag "$work"/assets/*
