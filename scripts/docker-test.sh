#!/usr/bin/env bash
# Run the Vitest unit tests in a Node container.
#
#   ./scripts/docker-test.sh                             all tests
#   ./scripts/docker-test.sh tests/CloseFocus.test.ts    one file
#   ./scripts/docker-test.sh tests/CloseFocus.test.ts -t "ATG-04-T1"
#   ./scripts/docker-test.sh --coverage                  with a coverage report
#
# The tests run on Node, not on Bun: Bun's own test runner does not apply
# vi.mock, so the imported modules are not stubbed and tests fail for reasons
# unrelated to the code. Docker keeps Node off the host.
#
# End-to-end tests are not run here: they need Playwright and a display.

set -euo pipefail

source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/_docker.sh"

case "${1:-}" in
  -h | --help)
    awk 'NR > 1 && /^#/ { sub(/^# ?/, ""); print; next } NR > 1 { exit }' "$0"
    exit 0
    ;;
esac

run_node 'node node_modules/vitest/vitest.mjs run "$@"' "$@"
