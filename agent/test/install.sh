#!/usr/bin/env bash
# `bun run agent:test-install`: runs the real install/update commands in a Debian container with systemd against a
# local app and checks:
#   - first install → online with shipped version
#   - (a) tokenless update inside a real web terminal from agent 0.2.0 → comes back online on new version, same credential
#   - (a2) running update again on newest version inside a web terminal → harmless, terminal stays open
#   - (b) token command inside a real web terminal → refused, server stays online, token remains usable
#   - (c) token command (the unused one from (b)) and update command over docker exec (like SSH) → both work; old credential 401
#   - (d) enroll that stops before restart leaves old agent online, also after systemctl restart websiap-agent
#   - (e) wrong checksum and non-runnable new binary leave old agent binary and service untouched
#   - (f) self-update from the app (0.3.0 -> shipped version, built from server-manager/v0.5.0)
#   - reinstall cleans stale update.json/.prev; CLI uninstall removes all files and server goes offline
#   - (g) remote uninstall from the app: read-only failure keeps files and server; success removes all files, stops service,
#         deletes server from app, and does NOT restart after restarting the container
#
# Uses the app at APP_URL (default http://localhost:5173) when it answers; otherwise starts `bun run dev` and stops
# it at the end. Signs in with the local dev account (AGENTS.md), creating it on a new local database.
# Needs docker (with --privileged), curl, jq, bun, and (for the 0.2.0 update test) git + go.
# Local only: never point it at a deployed app.
set -euo pipefail
cd "$(dirname "$0")/../.."

APP_URL=${APP_URL:-http://localhost:5173}
USERNAME=${APP_USERNAME:-admin}
PASSWORD=${APP_PASSWORD:-'Password123!@#'}
IMAGE=websiap-agent-test
CONTAINER=websiap-agent-test-$$
work=$(mktemp -d)
dev_pid=
mock_pid=
server_id=

cleanup() {
  [ -n "$mock_pid" ] && kill "$mock_pid" 2>/dev/null || true
  docker rm -f "$CONTAINER" >/dev/null 2>&1 || true
  [ -n "${server_id:-}" ] && api DELETE "/api/admin/servers/$server_id" >/dev/null 2>&1 || true
  [ -n "$dev_pid" ] && kill "$dev_pid" 2>/dev/null || true
  rm -rf "$work"
}
trap cleanup EXIT

fail() { echo "FAIL: $*" >&2; exit 1; }
pass() { echo "ok - $*"; }
for tool in docker curl jq bun; do command -v "$tool" >/dev/null || fail "$tool is required"; done
case "$APP_URL" in http://localhost:*|http://127.0.0.1:*) ;; *) fail "APP_URL must be a local app (http://localhost:<port>)" ;; esac

# The app's API with the session cookie; writes need Origin and a JSON content type.
api() {
  local method=$1 path=$2 body=${3:-}
  local args=(-sS -b "$work/jar" -c "$work/jar" -X "$method" "$APP_URL$path" -H "Origin: $APP_URL")
  if [ "$method" != GET ] && [ "$method" != DELETE ]; then args+=(-H 'Content-Type: application/json' --data-raw "${body:-{\}}"); fi
  curl "${args[@]}"
}

# Run a command inside a real web terminal WebSocket and save output + close code.
webterm_exec() {
  local sid=$1 cmd=$2 out_file=$3 wait_ms=${4:-5000}
  local cookie
  # curl prefixes HttpOnly cookies with "#HttpOnly_", so keep those lines.
  cookie=$(awk '($0 !~ /^#/ || $0 ~ /^#HttpOnly_/) && NF >= 7 {printf "%s%s=%s", (n++ ? "; " : ""), $6, $7}' "$work/jar")
  [ -n "$cookie" ] || fail "no session cookie found in jar"
  api POST /api/servers/reauth "$(jq -nc --arg p "$PASSWORD" '{password: $p}')" >/dev/null
  local term_sid
  term_sid=$(api POST "/api/servers/$sid/sessions" '{}' | jq -r '.id // empty')
  [ -n "$term_sid" ] || fail "cannot open web terminal session"
  bun -e '
    const [appUrl, sid, termSid, cookie, cmd, waitMs] = process.argv.slice(1)
    const wsUrl = appUrl.replace(/^http/, "ws") + `/api/servers/${sid}/terminal?session=${termSid}&cols=120&rows=30`
    const ws = new WebSocket(wsUrl, { headers: { Origin: appUrl, Cookie: cookie } })
    const chunks = []
    let closeInfo = null
    const closed = new Promise(r => ws.addEventListener("close", e => { closeInfo = { code: e.code, reason: e.reason }; r() }))
    await new Promise((res, rej) => { ws.addEventListener("open", res); ws.addEventListener("error", rej) })
    ws.addEventListener("message", e => {
      if (typeof e.data === "string") chunks.push(e.data)
      else if (e.data instanceof ArrayBuffer) chunks.push(new TextDecoder().decode(new Uint8Array(e.data)))
      else if (Buffer.isBuffer(e.data)) chunks.push(e.data.toString("utf8"))
    })
    const enc = new TextEncoder()
    await new Promise(r => setTimeout(r, 500))
    ws.send(enc.encode(cmd + "\n"))
    await Promise.race([closed, new Promise(r => setTimeout(r, Number(waitMs)))])
    if (!closeInfo) ws.close(1000)
    console.log(JSON.stringify({ close: closeInfo, output: chunks.join("") }))
  ' "$APP_URL" "$sid" "$term_sid" "$cookie" "$cmd" "$wait_ms" > "$out_file"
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
install_cmd() { in_server "$(jq -r .command <<<"$1" | sed 's/| sudo sh/| sh/')" >/dev/null; }
online() { api GET /api/servers | jq -r --argjson id "$server_id" '.[] | select(.id == $id) | .online'; }
wait_online() {
  for _ in $(seq 30); do [ "$(online)" = "$1" ] && return 0; sleep 0.5; done
  in_server 'journalctl -u websiap-agent --no-pager -n 20' || true
  fail "server online should be $1"
}
wait_version() {
  local want=$1
  for _ in $(seq 30); do
    local s
    s=$(api GET /api/servers | jq --argjson id "$server_id" '.[] | select(.id == $id)')
    if [ "$(jq -r .online <<<"$s")" = true ] && [ "$(jq -r .agent_version <<<"$s")" = "$want" ]; then return 0; fi
    sleep 0.5
  done
  in_server 'journalctl -u websiap-agent --no-pager -n 20' || true
  fail "server did not come online with version $want"
}

shipped_ver=$(tr -d '\r\n' < public/agent/VERSION)
arch=$(docker exec "$CONTAINER" uname -m | sed 's/x86_64/amd64/; s/aarch64/arm64/')

# 3. Install.
ticket=$(api POST /api/admin/servers '{"name":"Docker install test"}')
server_id=$(jq -r .server.id <<<"$ticket")
install_cmd "$ticket"
[ "$(in_server 'systemctl is-active websiap-agent')" = active ] || fail "service not active after install"
wait_version "$shipped_ver"
server=$(api GET /api/servers | jq --argjson id "$server_id" '.[] | select(.id == $id)')
[ "$(jq -r .arch <<<"$server")" = "$arch" ] || fail "arch not reported"
pass "install: service active, server online, version $shipped_ver"

# 4. (a) Update command INSIDE a real web terminal with agent 0.2.0 (built from server-manager/v0.3.2).
if command -v go >/dev/null && git rev-parse --verify -q server-manager/v0.3.2 >/dev/null; then
  mkdir -p "$work/v032"
  git archive server-manager/v0.3.2 agent | tar -x -C "$work/v032"
  (cd "$work/v032/agent" && CGO_ENABLED=0 GOOS=linux GOARCH="$arch" go build -trimpath -ldflags "-s -w -X main.version=0.2.0" -o "$work/websiap-agent-0.2.0" .)
  cred_before=$(in_server 'cat /etc/websiap-agent/config.json' | jq -r .credential)
  in_server 'systemctl stop websiap-agent'
  docker cp "$work/websiap-agent-0.2.0" "$CONTAINER:/usr/local/bin/websiap-agent"
  in_server 'chmod 0755 /usr/local/bin/websiap-agent && rm -f /etc/websiap-agent/update.json /usr/local/bin/websiap-agent.prev && systemctl start websiap-agent'
  wait_version 0.2.0

  webterm_exec "$server_id" "curl -fsSL $APP_URL/install.sh | sh -s update" "$work/term_update.json" 10000
  jq -r .output "$work/term_update.json" | grep -q 'terminal ini akan tertutup sekarang' || fail "update notice not printed before restart: $(cat "$work/term_update.json")"
  wait_version "$shipped_ver"
  cred_after=$(in_server 'cat /etc/websiap-agent/config.json' | jq -r .credential)
  [ "$cred_before" = "$cred_after" ] || fail "update command changed credential"
  # Wait briefly for agent 0.3.0 settleUpdate (2s) to clear update.json.
  for _ in $(seq 15); do
    in_server 'test ! -e /etc/websiap-agent/update.json' && break
    sleep 0.5
  done
  in_server 'test ! -e /etc/websiap-agent/update.json' || fail "update.json was not cleared after successful update"
  pass "(a) update inside web terminal from 0.2.0 -> $shipped_ver: same credential, back online, update.json cleared"
else
  echo "skip - (a) go or tag server-manager/v0.3.2 missing"
fi

# 5. (a2) Running update again on newest version inside web terminal is harmless and keeps terminal open.
webterm_exec "$server_id" "curl -fsSL $APP_URL/install.sh | sh -s update; echo STILL_OPEN_OK" "$work/term_update_noop.json" 4000
jq -r .output "$work/term_update_noop.json" | grep -q 'sudah versi terbaru' || fail "idempotent update message missing"
jq -r .output "$work/term_update_noop.json" | grep -q 'STILL_OPEN_OK' || fail "idempotent update closed the terminal"
[ "$(jq -r .close "$work/term_update_noop.json")" = null ] || fail "idempotent update unexpectedly closed web terminal"
pass "(a2) update twice on $shipped_ver inside web terminal: harmless, terminal stays open"

# 6. (b) Token command INSIDE a real web terminal is refused, server stays online, token remains usable.
reinstall_ticket=$(api POST "/api/admin/servers/$server_id/token" '{}')
reinstall_cmd=$(jq -r .command <<<"$reinstall_ticket" | sed 's/| sudo sh/| sh/')
webterm_exec "$server_id" "$reinstall_cmd; echo AFTER_REFUSAL" "$work/term_refuse.json" 4000
jq -r .output "$work/term_refuse.json" | grep -q 'tidak boleh dijalankan dari terminal aplikasi ini' || fail "token command was not refused in web terminal: $(cat "$work/term_refuse.json")"
jq -r .output "$work/term_refuse.json" | grep -q 'sh -s update' || fail "refusal did not mention update command"
jq -r .output "$work/term_refuse.json" | grep -q 'AFTER_REFUSAL' || fail "terminal died after refusal"
[ "$(online)" = true ] || fail "server went offline after refused token command"
pass "(b) token command inside web terminal refused, server stays online, terminal stays open"

# 7. (c) Both commands over docker exec (like SSH): token from (b) still works, update works, old credential returns 401.
old_credential=$(in_server 'cat /etc/websiap-agent/config.json' | jq -r .credential)
in_server 'echo "{\"from\":\"0.1.0\",\"to\":\"0.3.0\",\"backup\":\"/usr/local/bin/websiap-agent.prev\",\"started_at\":9999999999,\"attempts\":0,\"phase\":\"verifying\"}" > /etc/websiap-agent/update.json && cp /usr/local/bin/websiap-agent /usr/local/bin/websiap-agent.prev'
in_server "$reinstall_cmd" >/dev/null
in_server 'test ! -e /etc/websiap-agent/update.json && test ! -e /usr/local/bin/websiap-agent.prev' \
  || fail "stale update.json or .prev left after reinstall"
new_credential=$(in_server 'cat /etc/websiap-agent/config.json' | jq -r .credential)
[ "$old_credential" != "$new_credential" ] || fail "reinstall kept the old credential"
wait_version "$shipped_ver"
status=$(curl -s -o /dev/null -w '%{http_code}' "$APP_URL/api/agent/connect" -H 'Upgrade: websocket' -H "Authorization: Bearer $old_credential")
[ "$status" = 401 ] || fail "old credential answered $status, expected 401"
ssh_upd=$(in_server "curl -fsSL $APP_URL/install.sh | sh -s update")
grep -q 'sudah versi terbaru' <<<"$ssh_upd" || fail "update over docker exec failed: $ssh_upd"
if [ -f "$work/websiap-agent-0.2.0" ]; then
  ssh_cred=$(in_server 'cat /etc/websiap-agent/config.json' | jq -r .credential)
  in_server 'systemctl stop websiap-agent'
  docker cp "$work/websiap-agent-0.2.0" "$CONTAINER:/usr/local/bin/websiap-agent"
  in_server 'chmod 0755 /usr/local/bin/websiap-agent && rm -f /etc/websiap-agent/update.json /usr/local/bin/websiap-agent.prev && systemctl start websiap-agent'
  wait_version 0.2.0
  in_server "curl -fsSL $APP_URL/install.sh | sh -s update" >/dev/null
  wait_version "$shipped_ver"
  [ "$ssh_cred" = "$(in_server 'cat /etc/websiap-agent/config.json' | jq -r .credential)" ] || fail "ssh update changed credential"
fi
pass "(c) docker exec (SSH): unused token from (b) succeeded, stale update files removed, old credential 401, update works"

# 8. (d) Enroll that stops before restart leaves the old agent working (also after service restart); then writing
# the pending credential and restarting promotes it and rejects the old credential with 401.
before_half_cred=$(in_server 'cat /etc/websiap-agent/config.json' | jq -r .credential)
half_ticket=$(api POST "/api/admin/servers/$server_id/token" '{}')
half_token=$(jq -r .command <<<"$half_ticket" | awk '{print $NF}')
half_resp=$(api POST /api/agent/enroll "$(jq -nc --arg t "$half_token" '{token: $t}')")
half_cred=$(jq -r '.credential // empty' <<<"$half_resp")
[ -n "$half_cred" ] || fail "half-done enroll failed: $half_resp"
[ "$before_half_cred" != "$half_cred" ] || fail "half-done enroll returned the same credential"
[ "$(online)" = true ] || fail "old agent dropped after enroll before restart"
in_server 'systemctl restart websiap-agent'
wait_online false >/dev/null 2>&1 || true
wait_version "$shipped_ver"
# Now simulate the saved config.json finally being read on a later restart: new credential promotes, old gets 401.
in_server "sed 's|\"$before_half_cred\"|\"$half_cred\"|' /etc/websiap-agent/config.json > /etc/websiap-agent/config.json.tmp && mv /etc/websiap-agent/config.json.tmp /etc/websiap-agent/config.json && chmod 0600 /etc/websiap-agent/config.json && systemctl restart websiap-agent"
wait_online false >/dev/null 2>&1 || true
wait_version "$shipped_ver"
old_after_promo=$(curl -s -o /dev/null -w '%{http_code}' "$APP_URL/api/agent/connect" -H 'Upgrade: websocket' -H "Authorization: Bearer $before_half_cred")
[ "$old_after_promo" = 401 ] || fail "old credential answered $old_after_promo after promotion, expected 401"
pass "(d) enroll stopped before restart: old agent stayed online across restart; pending credential promoted later, old got 401"

# 9. (e) Wrong checksum and non-runnable binary leave old agent binary and service untouched.
# Also verify origin mismatch fails cleanly.
orig_hash=$(in_server 'sha256sum /usr/local/bin/websiap-agent' | awk '{print $1}')
mismatch_out=$(in_server "curl -fsSL $APP_URL/install.sh | sed \"s|origin='$APP_URL'|origin='http://localhost:1'|\" | sh -s update" 2>&1 || true)
grep -q "terhubung ke $APP_URL, bukan http://localhost:1" <<<"$mismatch_out" || fail "origin mismatch missing addresses: $mismatch_out"
grep -q "buka aplikasi lewat $APP_URL" <<<"$mismatch_out" || fail "origin mismatch missing helpful hint: $mismatch_out"
grep -q "Agent tidak diubah" <<<"$mismatch_out" || fail "origin mismatch missing unchanged notice: $mismatch_out"

bun -e '
  import { readFileSync } from "node:fs"
  const [portFile, appUrl, arch] = process.argv.slice(1)
  const file = `websiap-agent-linux-${arch}`
  let mode = "badsum"
  const badBin = Buffer.from("#!/bin/sh\nexit 1\n")
  const badBinSum = new Bun.CryptoHasher("sha256").update(badBin).digest("hex")
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    async fetch(req) {
      const url = new URL(req.url)
      if (url.pathname === "/__mode") { mode = url.searchParams.get("m") || "badsum"; return new Response("ok") }
      if (url.pathname === "/install.sh") {
        const text = (await (await fetch(appUrl + "/install.sh")).text()).replaceAll(appUrl, `http://127.0.0.1:${server.port}`)
        return new Response(text)
      }
      if (url.pathname === `/agent/${file}`) {
        if (mode === "badbin") return new Response(badBin)
        return new Response(readFileSync(`public/agent/${file}`))
      }
      if (url.pathname === "/agent/SHA256SUMS") {
        if (mode === "badsum") return new Response(`${"0".repeat(64)}  ${file}\n`)
        return new Response(`${badBinSum}  ${file}\n`)
      }
      return new Response("not found", { status: 404 })
    }
  })
  await Bun.write(portFile, String(server.port))
  await new Promise(() => {})
' "$work/mock.port" "$APP_URL" "$arch" &
mock_pid=$!
for _ in $(seq 30); do [ -s "$work/mock.port" ] && break; sleep 0.1; done
mock_url="http://127.0.0.1:$(cat "$work/mock.port")"

in_server "cp /etc/websiap-agent/config.json /etc/websiap-agent/config.json.bak && sed 's|$APP_URL|$mock_url|' /etc/websiap-agent/config.json.bak > /etc/websiap-agent/config.json"
badsum_out=$(in_server "curl -fsSL $mock_url/install.sh | sh -s update" 2>&1 || true)
curl -sf "$mock_url/__mode?m=badbin" >/dev/null
badbin_out=$(in_server "curl -fsSL $mock_url/install.sh | sh -s update" 2>&1 || true)
in_server 'mv /etc/websiap-agent/config.json.bak /etc/websiap-agent/config.json'
kill "$mock_pid" 2>/dev/null || true
mock_pid=

grep -q 'checksum tidak cocok' <<<"$badsum_out" || fail "wrong checksum not rejected: $badsum_out"
grep -q 'tidak bisa dijalankan' <<<"$badbin_out" || fail "non-runnable binary not rejected: $badbin_out"
[ "$orig_hash" = "$(in_server 'sha256sum /usr/local/bin/websiap-agent' | awk '{print $1}')" ] || fail "binary changed after failed update"
[ "$(in_server 'systemctl is-active websiap-agent')" = active ] || fail "service stopped after failed update"
[ "$(online)" = true ] || fail "server went offline after failed update"
pass "(e) wrong checksum, non-runnable binary, and origin mismatch leave old agent unchanged and online"

# 10. CLI uninstall also removes update.json and .prev.
in_server 'echo "{}" > /etc/websiap-agent/update.json && cp /usr/local/bin/websiap-agent /usr/local/bin/websiap-agent.prev'
in_server 'websiap-agent uninstall' >/dev/null
[ "$(in_server 'systemctl is-active websiap-agent' || true)" != active ] || fail "service still active"
in_server 'test ! -e /usr/local/bin/websiap-agent && test ! -e /usr/local/bin/websiap-agent.prev && test ! -e /etc/websiap-agent && test ! -e /etc/systemd/system/websiap-agent.service && test ! -e /etc/systemd/system/multi-user.target.wants/websiap-agent.service' \
  || fail "files left after CLI uninstall"
wait_online false
pass "uninstall (CLI): service stopped, files (incl. update.json/.prev) removed, server offline"

# 11. Reinstall, then (f) self-update from 0.3.0 -> shipped version via the app API.
ticket2=$(api POST "/api/admin/servers/$server_id/token" '{}')
install_cmd "$ticket2"
wait_version "$shipped_ver"
if command -v go >/dev/null && git rev-parse --verify -q server-manager/v0.5.0 >/dev/null; then
  mkdir -p "$work/v050"
  git archive server-manager/v0.5.0 agent | tar -x -C "$work/v050"
  (cd "$work/v050/agent" && CGO_ENABLED=0 GOOS=linux GOARCH="$arch" go build -trimpath -ldflags "-s -w -X main.version=0.3.0" -o "$work/websiap-agent-0.3.0" .)
  upd_cred_before=$(in_server 'cat /etc/websiap-agent/config.json' | jq -r .credential)
  in_server 'systemctl stop websiap-agent'
  docker cp "$work/websiap-agent-0.3.0" "$CONTAINER:/usr/local/bin/websiap-agent"
  in_server 'chmod 0755 /usr/local/bin/websiap-agent && rm -f /etc/websiap-agent/update.json /usr/local/bin/websiap-agent.prev && systemctl start websiap-agent'
  wait_version 0.3.0
  api POST /api/servers/reauth "$(jq -nc --arg p "$PASSWORD" '{password: $p}')" >/dev/null
  upd_resp=$(api POST "/api/admin/servers/$server_id/update-agent" '{}')
  [ "$(jq -r '.update.to_version // empty' <<<"$upd_resp")" = "$shipped_ver" ] || fail "self-update request failed: $upd_resp"
  wait_version "$shipped_ver"
  [ "$upd_cred_before" = "$(in_server 'cat /etc/websiap-agent/config.json' | jq -r .credential)" ] || fail "self-update changed credential"
  for _ in $(seq 15); do
    in_server 'test ! -e /etc/websiap-agent/update.json' && break
    sleep 0.5
  done
  in_server 'test ! -e /etc/websiap-agent/update.json' || fail "update.json was not cleared after self-update"
  pass "(f) self-update from app (0.3.0 -> $shipped_ver): same credential, back online, update.json cleared"
else
  echo "skip - (f) go or tag server-manager/v0.5.0 missing"
fi

# 12. (g) Remote uninstall from the app: failure keeps server and files; success removes everything and survives container restart.
in_server 'mount --bind /etc/websiap-agent /etc/websiap-agent && mount -o remount,bind,ro /etc/websiap-agent'
ro_status=$(curl -sS -o "$work/ro.json" -w '%{http_code}' -b "$work/jar" -X DELETE "$APP_URL/api/admin/servers/$server_id?uninstall=1" -H "Origin: $APP_URL")
in_server 'umount /etc/websiap-agent'
[ "$ro_status" = 409 ] || fail "read-only uninstall answered $ro_status: $(cat "$work/ro.json")"
[ "$(jq -r '.code // empty' "$work/ro.json")" = uninstall_failed ] || fail "expected uninstall_failed: $(cat "$work/ro.json")"
[ "$(online)" = true ] || fail "server should still be online after failed remote uninstall"
in_server 'test -e /usr/local/bin/websiap-agent && test -e /etc/websiap-agent/config.json && test -e /etc/systemd/system/websiap-agent.service' \
  || fail "files were removed despite read-only pre-check failure"

in_server 'echo "{}" > /etc/websiap-agent/update.json && cp /usr/local/bin/websiap-agent /usr/local/bin/websiap-agent.prev'
ok_status=$(curl -sS -o "$work/uninst.json" -w '%{http_code}' -b "$work/jar" -X DELETE "$APP_URL/api/admin/servers/$server_id?uninstall=1" -H "Origin: $APP_URL")
[ "$ok_status" = 200 ] || fail "remote uninstall answered $ok_status: $(cat "$work/uninst.json")"
[ "$(jq -r '.uninstalled // false' "$work/uninst.json")" = true ] || fail "expected uninstalled=true: $(cat "$work/uninst.json")"
[ -z "$(api GET /api/servers | jq -r --argjson id "$server_id" '.[] | select(.id == $id) | .id')" ] || fail "server still in list after remote uninstall"
server_id=
for _ in $(seq 20); do
  [ "$(in_server 'systemctl is-active websiap-agent' || true)" != active ] && break
  sleep 0.5
done
[ "$(in_server 'systemctl is-active websiap-agent' || true)" != active ] || fail "service still active after remote uninstall"
in_server 'test ! -e /usr/local/bin/websiap-agent && test ! -e /usr/local/bin/websiap-agent.prev && test ! -e /etc/websiap-agent && test ! -e /etc/systemd/system/websiap-agent.service && test ! -e /etc/systemd/system/multi-user.target.wants/websiap-agent.service' \
  || fail "files left after remote uninstall"

# Restart the container and verify systemd does not start websiap-agent again.
docker restart "$CONTAINER" >/dev/null
for _ in $(seq 30); do docker exec "$CONTAINER" systemctl is-system-running 2>/dev/null | grep -qE 'running|degraded' && break; sleep 1; done
[ "$(in_server 'systemctl is-active websiap-agent' || true)" != active ] || fail "service restarted after container restart"
in_server 'for c in /proc/[0-9]*/comm; do [ "$(cat "$c" 2>/dev/null || true)" = websiap-agent ] && exit 1; done; exit 0' \
  || fail "websiap-agent process running after container restart"
pass "(g) remote uninstall from app: failure kept files and server; success removed all files, deleted server, and stayed stopped after container restart"
echo "All install checks passed."
