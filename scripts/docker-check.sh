#!/usr/bin/env bash
# Run the static checks (Biome lint, formatting and `tsc --noEmit`) in a Bun
# container.
#
#   ./scripts/docker-check.sh          same as `bun run code:check`
#   ./scripts/docker-check.sh --fix    same as `bun run code:fix`
#
# `code:check` is `biome check . && tsc --noEmit`, so this is the gate that
# catches a missing import, an unused export or a formatting drift before the
# build. Bun stays inside the container: nothing is installed on the host.

set -euo pipefail

# shellcheck disable=SC1091
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/_docker.sh"

case "${1:-}" in
  -h | --help)
    awk 'NR > 1 && /^#/ { sub(/^# ?/, ""); print; next } NR > 1 { exit }' "$0"
    exit 0
    ;;
  --fix)
    run_bun "bun run code:fix"
    ;;
  *)
    run_bun "bun run code:check"
    ;;
esac
