#!/usr/bin/env bash
# Build the extension in a Bun container.
#
#   ./scripts/docker-build.sh            Chrome and Firefox
#   ./scripts/docker-build.sh chrome     Chrome only
#   ./scripts/docker-build.sh firefox    Firefox only
#
# Output: .output/chrome-mv3/ and .output/firefox-mv3/. The Chrome build is
# loaded unpacked as is; the Firefox build has to be signed first, see
# ./scripts/sign-unlisted.sh.

set -euo pipefail

source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/_docker.sh"

case "${1:-all}" in
  -h | --help)
    awk 'NR > 1 && /^#/ { sub(/^# ?/, ""); print; next } NR > 1 { exit }' "$0"
    exit 0
    ;;
  all)
    run_bun "bun run build:chrome && bun run build:firefox"
    echo "Built: .output/chrome-mv3/ and .output/firefox-mv3/"
    ;;
  chrome)
    run_bun "bun run build:chrome"
    echo "Built: .output/chrome-mv3/"
    ;;
  firefox)
    run_bun "bun run build:firefox"
    echo "Built: .output/firefox-mv3/"
    ;;
  *)
    echo "Unknown target: $1" >&2
    echo "Usage: $0 [all|chrome|firefox]" >&2
    exit 2
    ;;
esac
