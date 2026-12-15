#!/usr/bin/env bash
# Install the dependencies needed for development.
#
#   ./scripts/docker-install.sh            install exactly what bun.lock pins
#   ./scripts/docker-install.sh --update   re-resolve and rewrite bun.lock,
#                                          needed after editing package.json
#
# Nothing is installed on the host: the install runs in a Bun container and
# writes into ./node_modules.

set -euo pipefail

source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/_docker.sh"

case "${1:-}" in
  -h | --help)
    awk 'NR > 1 && /^#/ { sub(/^# ?/, ""); print; next } NR > 1 { exit }' "$0"
    exit 0
    ;;
  --update)
    run_bun "bun install"
    echo "Dependencies installed; bun.lock rewritten."
    ;;
  "")
    run_bun "bun install --frozen-lockfile"
    echo "Dependencies installed from bun.lock."
    ;;
  *)
    echo "Unknown option: $1" >&2
    echo "Usage: $0 [--update]" >&2
    exit 2
    ;;
esac
