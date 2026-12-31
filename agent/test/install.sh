#!/usr/bin/env bash
# `bun run agent:test-install`: runs the real install command in a Debian container with systemd and checks the
# whole life of an agent against a local app: install → online, reinstall with a new token → the old credential is
# refused and the new agent is online, uninstall → files gone and offline.
#
# Uses the app at APP_URL (default http://localhost:5173) when it answers; otherwise starts `bun run dev` and stops
# it at the end. Signs in with the local dev account (AGENTS.md), creating it on a new local database.
# Serves the binaries in public/agent/: run `bun run agent:build` first after changing the agent.
# Needs docker (with --privileged), curl, and jq. Local only: never point it at a deployed app.
set -euo pipefail
cd "$(dirname "$0")/../.."

APP_URL=${APP_URL:-http://localhost:5173}
USERNAME=${APP_USERNAME:-admin}
PASSWORD=${APP_PASSWORD:-'Password123!@#'}
IMAGE=websiap-agent-test
CONTAINER=websiap-agent-test-$$
work=$(mktemp -d)
dev_pid=

cleanup() {
  docker rm -f "$CONTAINER" >/dev/null 2>&1 || true
  [ -n "${server_id:-}" ] && api DELETE "/api/admin/servers/$server_id" >/dev/null 2>&1 || true
  [ -n "$dev_pid" ] && kill "$dev_pid" 2>/dev/null || true
  rm -rf "$work"
}
trap cleanup EXIT

fail() { echo "FAIL: $*" >&2; exit 1; }
pass() { echo "ok - $*"; }
for tool in docker curl jq; do command -v "$tool" >/dev/null || fail "$tool is required"; done
case "$APP_URL" in http://localhost:*|http://127.0.0.1:*) ;; *) fail "APP_URL must be a local app (http://localhost:<port>)" ;; esac

# The app's API with the session cookie; writes need Origin and a JSON content type.
api() {
  local method=$1 path=$2 body=${3:-}
  local args=(-sS -b "$work/jar" -c "$work/jar" -X "$method" "$APP_URL$path" -H "Origin: $APP_URL")
  if [ "$method" != GET ] && [ "$method" != DELETE ]; then args+=(-H 'Content-Type: application/json' --data-raw "$body"); fi
  curl "${args[@]}"
}

# 1. The app.
if ! curl -s -o /dev/null "$APP_URL/"; then
  echo "Starting bun run dev..."
  bun run dev >"$work/dev.log" 2>&1 &
  dev_pid=$!
  for _ in $(seq 60); do curl -s -o /dev/null "$APP_URL/" && break; sleep 1; done
  curl -s -o /dev/null "$APP_URL/" || { cat "$work/dev.log"; fail "the dev server did not answer at $APP_URL"; }
fi
credentials=$(jq -nc --arg u "$USERNAME" --arg p "$PASSWORD" '{username: $u, password: $p}')
if [ "$(api GET /api/auth/me | jq -r '.setup // false')" = true ]; then api POST /api/auth/register "$credentials" >/dev/null; fi
[ "$(api POST /api/auth/login "$credentials" | jq -r '.user.role // empty')" = admin ] || fail "cannot sign in as $USERNAME"

# 2. A server with systemd.
docker build -q -t "$IMAGE" agent/test >/dev/null
docker run -d --name "$CONTAINER" --privileged --cgroupns=host -v /sys/fs/cgroup:/sys/fs/cgroup:rw --network host "$IMAGE" >/dev/null
for _ in $(seq 30); do docker exec "$CONTAINER" systemctl is-system-running 2>/dev/null | grep -qE 'running|degraded' && break; sleep 1; done

in_server() { docker exec "$CONTAINER" sh -c "$1"; }
# The install command as the app shows it, without sudo (the container runs as root and has none).
install() { in_server "$(jq -r .command <<<"$1" | sed 's/| sudo sh/| sh/')" >/dev/null; }
online() { api GET /api/servers | jq -r --argjson id "$server_id" '.[] | select(.id == $id) | .online'; }
wait_online() {
  for _ in $(seq 20); do [ "$(online)" = "$1" ] && return 0; sleep 0.5; done
  in_server 'journalctl -u websiap-agent --no-pager -n 20' || true
  fail "server online should be $1"
}

# 3. Install.
ticket=$(api POST /api/admin/servers '{"name":"Docker install test"}')
server_id=$(jq -r .server.id <<<"$ticket")
install "$ticket"
[ "$(in_server 'systemctl is-active websiap-agent')" = active ] || fail "service not active after install"
wait_online true
server=$(api GET /api/servers | jq --argjson id "$server_id" '.[] | select(.id == $id)')
[ "$(jq -r .arch <<<"$server")" = "$(docker exec "$CONTAINER" uname -m | sed 's/x86_64/amd64/; s/aarch64/arm64/')" ] || fail "arch not reported"
[ "$(jq -r .agent_version <<<"$server")" = "$(cat public/agent/VERSION)" ] || fail "agent version is not public/agent/VERSION"
pass "install: service active, server online, version $(jq -r .agent_version <<<"$server")"

# 4. Reinstall with a new token while stale update.json and .prev exist: both are cleaned up and old credential stops working.
old_credential=$(in_server 'cat /etc/websiap-agent/config.json' | jq -r .credential)
in_server 'echo "{\"from\":\"0.1.0\",\"to\":\"0.3.0\",\"backup\":\"/usr/local/bin/websiap-agent.prev\",\"started_at\":9999999999,\"attempts\":0,\"phase\":\"verifying\"}" > /etc/websiap-agent/update.json && cp /usr/local/bin/websiap-agent /usr/local/bin/websiap-agent.prev'
install "$(api POST "/api/admin/servers/$server_id/token")"
in_server 'test ! -e /etc/websiap-agent/update.json && test ! -e /usr/local/bin/websiap-agent.prev' \
  || fail "stale update.json or .prev left after reinstall"
new_credential=$(in_server 'cat /etc/websiap-agent/config.json' | jq -r .credential)
[ "$old_credential" != "$new_credential" ] || fail "reinstall kept the old credential"
status=$(curl -s -o /dev/null -w '%{http_code}' "$APP_URL/api/agent/connect" -H 'Upgrade: websocket' -H "Authorization: Bearer $old_credential")
[ "$status" = 401 ] || fail "old credential answered $status, expected 401"
wait_online true
pass "reinstall: stale update files removed, new credential, old one refused, server online"

# 5. Uninstall also removes update.json and .prev.
in_server 'echo "{}" > /etc/websiap-agent/update.json && cp /usr/local/bin/websiap-agent /usr/local/bin/websiap-agent.prev'
in_server 'websiap-agent uninstall' >/dev/null
[ "$(in_server 'systemctl is-active websiap-agent' || true)" != active ] || fail "service still active"
in_server 'test ! -e /usr/local/bin/websiap-agent && test ! -e /usr/local/bin/websiap-agent.prev && test ! -e /etc/websiap-agent && test ! -e /etc/systemd/system/websiap-agent.service' \
  || fail "files left after uninstall"
wait_online false
pass "uninstall: service stopped, files (incl. update.json/.prev) removed, server offline"
echo "All install checks passed."
