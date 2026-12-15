#!/usr/bin/env bash
# Shared Docker plumbing for the scripts in this directory.
#
# Everything runs in a container: Bun, Node and the project tools are never
# installed on the host. Sourced by the other scripts, not run directly.
#
#   BUN_IMAGE   image with Bun (default: oven/bun:1)
#   NODE_IMAGE  image with Node (default: node:22-bookworm-slim)

set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BUN_IMAGE="${BUN_IMAGE:-oven/bun:1}"
NODE_IMAGE="${NODE_IMAGE:-node:22-bookworm-slim}"

# Extra `docker run` arguments, for example secrets passed with -e.
DOCKER_EXTRA_ARGS=()

# run_in <image> "<command line>" [args...].
# The repository is mounted at /app and the command runs as the calling user,
# so files created in the checkout belong to the same person who started it.
# Extra arguments reach the command as "$@" inside the container.
run_in() {
  local image="$1"
  local command="$2"
  shift 2
  docker run --rm \
    --user "$(id -u):$(id -g)" \
    -e HOME=/tmp \
    "${DOCKER_EXTRA_ARGS[@]}" \
    -v "$ROOT_DIR":/app \
    -w /app \
    "$image" \
    sh -c "$command" -- "$@"
}

# run_bun "<command line>" [args...] — the same, in the Bun image.
run_bun() {
  local command="$1"
  shift
  run_in "$BUN_IMAGE" "$command" "$@"
}

# run_bun_detached "<command line>" <container name> — the same container,
# started in the background. The container is not removed on exit, so its logs
# stay readable until the caller runs `docker rm -f <container name>`.
# `-i` keeps stdin open on purpose: Vite treats the end of stdin as a shutdown
# signal and would stop the dev server on the first rebuild without it.
run_bun_detached() {
  local command="$1"
  local name="$2"
  docker run -d -i \
    --name "$name" \
    --user "$(id -u):$(id -g)" \
    -e HOME=/tmp \
    "${DOCKER_EXTRA_ARGS[@]}" \
    -v "$ROOT_DIR":/app \
    -w /app \
    "$BUN_IMAGE" \
    sh -c "$command"
}

# run_node "<command line>" [args...] — the same, in the Node image.
run_node() {
  local command="$1"
  shift
  run_in "$NODE_IMAGE" "$command" "$@"
}
