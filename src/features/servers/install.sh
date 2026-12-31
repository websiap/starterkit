#!/bin/sh
# Installs websiap-agent and connects this server to the app at __ORIGIN__.
# Served by the app at /install.sh, run as: curl -fsSL __ORIGIN__/install.sh | sudo sh -s <token>
# Running it again (with a new token from the app) reinstalls the agent and replaces its credential.
set -eu

origin='__ORIGIN__'
token="${1:-}"

fail() { echo "Gagal: $*" >&2; exit 1; }

[ -n "$token" ] || fail "token tidak ada. Salin perintah pemasangan dari aplikasi."
[ "$(id -u)" = 0 ] || fail "jalankan sebagai root (pakai sudo)."
[ "$(uname -s)" = Linux ] || fail "hanya untuk Linux."
command -v systemctl >/dev/null 2>&1 || fail "systemd tidak ditemukan."
command -v curl >/dev/null 2>&1 || fail "curl tidak ditemukan."
command -v sha256sum >/dev/null 2>&1 || fail "sha256sum tidak ditemukan."

case "$(uname -m)" in
  x86_64|amd64) arch=amd64 ;;
  aarch64|arm64) arch=arm64 ;;
  *) fail "arsitektur $(uname -m) belum didukung (hanya amd64 dan arm64)." ;;
esac

file="websiap-agent-linux-$arch"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

echo "Mengunduh websiap-agent ($arch)..."
curl -fsSL "$origin/agent/$file" -o "$tmp/$file"
curl -fsSL "$origin/agent/SHA256SUMS" -o "$tmp/SHA256SUMS"
(cd "$tmp" && grep " $file\$" SHA256SUMS | sha256sum -c - >/dev/null) || fail "checksum tidak cocok; unduhan rusak."
install -m 0755 "$tmp/$file" /usr/local/bin/websiap-agent

echo "Mendaftarkan server..."
rm -f /etc/websiap-agent/update.json /etc/websiap-agent/update.json.tmp /usr/local/bin/websiap-agent.prev /usr/local/bin/websiap-agent.prev.tmp
/usr/local/bin/websiap-agent enroll "$origin" "$token"

cat > /etc/systemd/system/websiap-agent.service <<'UNIT'
[Unit]
Description=websiap-agent (Server Manager)
After=network-online.target
Wants=network-online.target

[Service]
ExecStart=/usr/local/bin/websiap-agent run
Restart=on-failure
RestartSec=5

[Install]
WantedBy=multi-user.target
UNIT

systemctl daemon-reload
systemctl enable websiap-agent >/dev/null 2>&1
systemctl restart websiap-agent
echo "Selesai. Server akan tampil online di aplikasi dalam beberapa detik."
