#!/usr/bin/env bash
# Run the Firefox development server in a Bun container.
#
#   ./scripts/docker-dev-firefox.sh                  dev server only
#   ./scripts/docker-dev-firefox.sh --profile dev    dev server + Firefox
#   ./scripts/docker-dev-firefox.sh -P dev           the same, short form
#   PORT=4000 ./scripts/docker-dev-firefox.sh --profile dev
#
# PORT is the dev server port (default 3000), RDP_PORT the Firefox remote
# debugging port (default 6000, the next free one is used), and FIREFOX_BIN
# overrides the Firefox executable (default "firefox").
#
# Without --profile the browser stays on the host: the container watches the
# mounted sources, rebuilds into .output/firefox-mv2-dev/ and pushes changes to
# the extension over a WebSocket on the published port. Load the build once:
#
#   about:debugging#/runtime/this-firefox -> Load Temporary Add-on
#   -> .output/firefox-mv2-dev/manifest.json
#
# With --profile NAME the script also starts Firefox on the host with that
# profile, opens about:debugging#/runtime/this-firefox and installs the build as
# a temporary add-on over Firefox's remote debugging protocol. Close Firefox
# before starting if it already uses the profile.
#
# Temporary add-ons need remote debugging, so the script adds these prefs to
# the profile's user.js and keeps them: devtools.debugger.remote-enabled,
# devtools.debugger.prompt-connection and devtools.chrome.enabled. Prefer a
# separate development profile over your everyday one.
#
# Firefox is built as MV2 on purpose: WXT dev mode does not support Firefox MV3
# (https://github.com/wxt-dev/wxt/issues/230). After the dev server restarts,
# press Alt+R on any page to reconnect the extension to the new WebSocket.
#
# Bun, Node and the project tools stay in the container; Docker and Firefox are
# the host prerequisites. Ctrl+C stops the dev server and leaves Firefox open.

set -euo pipefail

source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/_docker.sh"

PORT="${PORT:-3000}"
RDP_PORT="${RDP_PORT:-6000}"
FIREFOX_BIN="${FIREFOX_BIN:-firefox}"
PROFILE_NAME=""
ADDON_DIR="$ROOT_DIR/.output/firefox-mv2-dev"

die() {
  echo "$*" >&2
  exit 1
}

# State for the cleanup trap. They are globals on purpose: an EXIT trap runs
# after the function that set them returns, where `local` values are gone.
DEV_CONTAINER_NAME=""
FIREFOX_PID=""
DEV_FAILED=0

cleanup() {
  if [ -n "$DEV_CONTAINER_NAME" ]; then
    docker rm -f "$DEV_CONTAINER_NAME" >/dev/null 2>&1 || true
  fi
  if [ "$DEV_FAILED" = 1 ] && [ -n "$FIREFOX_PID" ]; then
    kill "$FIREFOX_PID" 2>/dev/null || true
  fi
}

trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

while [ $# -gt 0 ]; do
  case "$1" in
    -h | --help)
      awk 'NR > 1 && /^#/ { sub(/^# ?/, ""); print; next } NR > 1 { exit }' "$0"
      exit 0
      ;;
    -P | --profile)
      [ $# -ge 2 ] || die "$1 needs a profile name"
      PROFILE_NAME="$2"
      shift 2
      ;;
    --profile=*)
      PROFILE_NAME="${1#*=}"
      shift
      ;;
    *)
      die "Unknown option: $1 (try --help)"
      ;;
  esac
done

case "$PORT" in
  '' | *[!0-9]*) die "PORT must be a number, got: $PORT" ;;
esac
case "$RDP_PORT" in
  '' | *[!0-9]*) die "RDP_PORT must be a number, got: $RDP_PORT" ;;
esac

if [ ! -d "$ROOT_DIR/node_modules" ]; then
  die "node_modules is missing, run ./scripts/docker-install.sh first."
fi

# True when something accepts TCP connections on the loopback port.
port_is_open() {
  timeout 1 bash -c "exec 3<>/dev/tcp/127.0.0.1/$1" 2>/dev/null
}

# Wait up to the given number of seconds for a listening port.
wait_for_port() {
  local port="$1"
  local seconds="$2"
  local waited=0
  while [ "$waited" -lt "$seconds" ]; do
    if port_is_open "$port"; then
      return 0
    fi
    sleep 1
    waited=$((waited + 1))
  done
  return 1
}

# Resolve a profile name through profiles.ini, including snap and flatpak
# locations. Prints the profile directory and returns 1 when it is unknown.
resolve_profile() {
  local want="$1"
  local base ini result
  for base in \
    "$HOME/.mozilla/firefox" \
    "$HOME/snap/firefox/common/.mozilla/firefox" \
    "$HOME/.var/app/org.mozilla.firefox/.mozilla/firefox"; do
    ini="$base/profiles.ini"
    [ -f "$ini" ] || continue
    result="$(awk -v want="$want" -v base="$base" '
      function flush() {
        if (!found && name == want && path != "") {
          print (relative == "0" ? path : base "/" path)
          found = 1
          exit
        }
      }
      /^\[/ { flush(); name = ""; path = ""; relative = "1"; next }
      /^Name=/ { name = substr($0, 6) }
      /^Path=/ { path = substr($0, 6) }
      /^IsRelative=/ { relative = substr($0, 12) }
      END { flush() }
    ' "$ini")"
    if [ -n "$result" ]; then
      printf '%s\n' "$result"
      return 0
    fi
  done
  return 1
}

profile_names() {
  local base ini names=""
  for base in \
    "$HOME/.mozilla/firefox" \
    "$HOME/snap/firefox/common/.mozilla/firefox" \
    "$HOME/.var/app/org.mozilla.firefox/.mozilla/firefox"; do
    ini="$base/profiles.ini"
    [ -f "$ini" ] || continue
    names="$names$(awk -F= '/^Name=/ { printf "%s, ", $2 }' "$ini")"
  done
  printf '%s' "${names%, }"
}

# Add the prefs that let the script install a temporary add-on over RDP. The
# block is idempotent; Firefox keeps the values in prefs.js once it has run.
enable_remote_debugging() {
  local user_js="$1/user.js"
  local marker="// smarty-tabs docker-dev: remote debugging for temporary add-ons"
  if grep -qF "$marker" "$user_js" 2>/dev/null; then
    return 0
  fi
  {
    printf '\n%s\n' "$marker"
    printf 'user_pref("devtools.debugger.remote-enabled", true);\n'
    printf 'user_pref("devtools.debugger.prompt-connection", false);\n'
    printf 'user_pref("devtools.chrome.enabled", true);\n'
  } >>"$user_js"
  echo "Remote debugging enabled in $user_js (needed for temporary add-ons)."
}

# Start the dev server and install the extension automatically.
run_with_profile() {
  [ "$(uname -s)" = "Linux" ] ||
    die "Automatic temporary add-on loading needs a Linux host: the RDP client runs in a container with --network host."

  command -v "$FIREFOX_BIN" >/dev/null 2>&1 ||
    die "Firefox not found: $FIREFOX_BIN (override with FIREFOX_BIN)."

  local profile_dir
  profile_dir="$(resolve_profile "$PROFILE_NAME")" ||
    die "Firefox profile \"$PROFILE_NAME\" not found. Available: $(profile_names)"
  [ -d "$profile_dir" ] ||
    die "Profile \"$PROFILE_NAME\" points to a missing directory: $profile_dir"

  if [ -L "$profile_dir/lock" ]; then
    local lock_target lock_pid
    lock_target="$(readlink "$profile_dir/lock")"
    lock_pid="${lock_target##*:+}"
    lock_pid="${lock_pid##*+}"
    if [ -n "$lock_pid" ] && kill -0 "$lock_pid" 2>/dev/null; then
      die "Firefox is already running with the \"$PROFILE_NAME\" profile (pid $lock_pid). Close it first."
    fi
  fi

  enable_remote_debugging "$profile_dir"

  DEV_CONTAINER_NAME="smarty-tabs-dev-$$"

  DOCKER_EXTRA_ARGS+=(
    -e WXT_DISABLE_BROWSER=1
    -e "WXT_DEV_ORIGIN=http://127.0.0.1:${PORT}"
    -p "127.0.0.1:${PORT}:${PORT}"
    --init
  )

  echo "Starting the dev server in Docker on port $PORT..."
  run_bun_detached \
    "bun run dev:firefox --host 0.0.0.0 --port $PORT" \
    "$DEV_CONTAINER_NAME" >/dev/null

  local waited=0
  while [ "$waited" -lt 90 ]; do
    if ! docker inspect -f '{{.State.Running}}' "$DEV_CONTAINER_NAME" 2>/dev/null | grep -q true; then
      echo "The dev server stopped before the build was ready:" >&2
      docker logs "$DEV_CONTAINER_NAME" 2>&1 | tail -n 30 >&2 || true
      DEV_FAILED=1
      exit 1
    fi
    if port_is_open "$PORT" &&
      docker logs "$DEV_CONTAINER_NAME" 2>&1 | grep -q "Built extension"; then
      break
    fi
    sleep 1
    waited=$((waited + 1))
  done
  if [ "$waited" -ge 90 ]; then
    echo "Timed out waiting for the dev server build:" >&2
    docker logs "$DEV_CONTAINER_NAME" 2>&1 | tail -n 30 >&2 || true
    DEV_FAILED=1
    exit 1
  fi

  local rdp_port="$RDP_PORT"
  while port_is_open "$rdp_port"; do
    rdp_port=$((rdp_port + 1))
    [ "$rdp_port" -le 65535 ] || die "No free port for Firefox remote debugging."
  done

  echo "Starting Firefox with profile \"$PROFILE_NAME\"..."
  "$FIREFOX_BIN" --new-instance --profile "$profile_dir" \
    --start-debugger-server "$rdp_port" \
    "about:debugging#/runtime/this-firefox" &
  FIREFOX_PID=$!

  if ! wait_for_port "$rdp_port" 30; then
    echo "Firefox did not open its remote debugging port." >&2
    echo "Close every Firefox window that uses the \"$PROFILE_NAME\" profile and try again." >&2
    DEV_FAILED=1
    exit 1
  fi

  local installed=0 attempt=0
  DOCKER_EXTRA_ARGS=(--network host)
  while [ "$attempt" -lt 3 ] && [ "$installed" = 0 ]; do
    if run_node 'node scripts/rdp-install-addon.mjs "$@"' "$rdp_port" "$ADDON_DIR"; then
      installed=1
    else
      attempt=$((attempt + 1))
      sleep 1
    fi
  done
  [ "$installed" = 1 ] || {
    DEV_FAILED=1
    exit 1
  }

  echo
  echo "Dev server: http://127.0.0.1:${PORT}"
  echo "Ctrl+C stops the dev server and leaves Firefox open."
  echo

  # `wait` (unlike a foreground `docker logs`) is interrupted by a trapped
  # signal, so Ctrl+C and SIGTERM reach the cleanup trap while logs stream.
  docker logs -f "$DEV_CONTAINER_NAME" &
  wait $!
}

if [ -n "$PROFILE_NAME" ]; then
  run_with_profile
  exit 0
fi

# Manual mode: the browser stays on the host and is loaded by hand.
DOCKER_EXTRA_ARGS+=(
  -e WXT_DISABLE_BROWSER=1
  -e "WXT_DEV_ORIGIN=http://127.0.0.1:${PORT}"
  -p "127.0.0.1:${PORT}:${PORT}"
  # Forwarded only when set on the host: on Linux inotify events cross the bind
  # mount, while Docker Desktop may need CHOKIDAR_USEPOLLING=1.
  -e CHOKIDAR_USEPOLLING
  --init
)

# `-i` keeps stdin open: Vite stops the dev server when stdin ends, which would
# kill it on the first rebuild. `-t` additionally gives colored output and makes
# Ctrl+C stop the server cleanly. Without a terminal there is nothing to hold
# stdin open, so CI mode tells Vite not to watch stdin at all.
DOCKER_EXTRA_ARGS+=(-i)
if [ -t 0 ] && [ -t 1 ]; then
  DOCKER_EXTRA_ARGS+=(-t)
else
  DOCKER_EXTRA_ARGS+=(-e CI=true)
fi

echo "Dev server: http://127.0.0.1:${PORT}"
echo "In Firefox: about:debugging#/runtime/this-firefox -> Load Temporary Add-on"
echo "            -> .output/firefox-mv2-dev/manifest.json"
echo

run_bun "bun run dev:firefox --host 0.0.0.0 --port $PORT"
