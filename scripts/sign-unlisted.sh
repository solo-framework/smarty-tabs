#!/usr/bin/env bash
# Sign the Firefox build through addons.mozilla.org on the "unlisted" channel.
#
# Unlisted means the add-on never appears in the public catalog: AMO only
# returns a signed .xpi, and only the owner of the add-on identifier can get
# one. Signing is therefore not publishing, and no store listing is created.
#
# Credentials are read from the environment or from .env:
#   AMO_JWT_ISSUER   key from https://addons.mozilla.org/developers/addon/api/key/
#   AMO_JWT_SECRET
#
# Result: .output/smarty-tabs-<version>.xpi, ready to install from a file.
#
# AMO rejects a version it has already signed, so bump the version in
# package.json before every new signature.

set -euo pipefail

source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/_docker.sh"

ENV_FILE="${ENV_FILE:-$ROOT_DIR/.env}"
if [[ -f "$ENV_FILE" ]]; then
  set -a
  # shellcheck disable=SC1090
  source "$ENV_FILE"
  set +a
fi

missing=()
[[ -n "${AMO_JWT_ISSUER:-}" ]] || missing+=("AMO_JWT_ISSUER")
[[ -n "${AMO_JWT_SECRET:-}" ]] || missing+=("AMO_JWT_SECRET")
if ((${#missing[@]} > 0)); then
  echo "Missing credentials: ${missing[*]}" >&2
  echo "Put them into $ENV_FILE (see .env.example) or export them first." >&2
  exit 2
fi

echo "Building the Firefox bundle..."
run_bun "bun run build:firefox"

VERSION="$(grep -o '"version":"[^"]*"' "$ROOT_DIR/.output/firefox-mv3/manifest.json" |
  head -n 1 | cut -d'"' -f4)"
echo "Signing version $VERSION as an unlisted add-on..."

# web-ext is a Node tool; the Bun image has no Node, so signing runs in the
# Node image against the same node_modules.
ARTIFACTS_DIR="$ROOT_DIR/.output/signed"
mkdir -p "$ARTIFACTS_DIR"
DOCKER_EXTRA_ARGS=(-e AMO_JWT_ISSUER -e AMO_JWT_SECRET)
run_node 'node node_modules/web-ext/bin/web-ext.js sign \
  --source-dir .output/firefox-mv3 \
  --channel unlisted \
  --api-key "$AMO_JWT_ISSUER" \
  --api-secret "$AMO_JWT_SECRET" \
  --artifacts-dir .output/signed'

SIGNED="$(find "$ARTIFACTS_DIR" -maxdepth 1 -name '*.xpi' -printf '%T@ %p\n' |
  sort -nr | head -n 1 | cut -d' ' -f2-)"
if [[ -z "$SIGNED" ]]; then
  echo "AMO returned no .xpi file; see the errors above." >&2
  exit 1
fi

RESULT="$ROOT_DIR/.output/smarty-tabs-$VERSION.xpi"
cp "$SIGNED" "$RESULT"

echo
echo "Signed add-on: $RESULT"
echo "Install it from a file: docs/INSTALL-FROM-FILE.md"
