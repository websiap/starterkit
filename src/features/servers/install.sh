#!/bin/sh
# Installs or updates websiap-agent for the app at __ORIGIN__.
#   Install / reinstall: curl -fsSL __ORIGIN__/install.sh | sudo sh -s <token>
#   Update in place:     curl -fsSL __ORIGIN__/install.sh | sudo sh -s update
set -eu

origin='__ORIGIN__'
if [ "${1:-}" = "--" ]; then shift; fi
arg="${1:-}"
bin='/usr/local/bin/websiap-agent'
config='/etc/websiap-agent/config.json'
unit='/etc/systemd/system/websiap-agent.service'
state='/etc/websiap-agent/update.json'
backup="$bin.prev"

fail() { echo "Gagal: $*" >&2; exit 1; }

# Detects whether this shell runs inside websiap-agent (directly, via sudo/pam_systemd, or via tmux/screen).
in_agent() {
  if [ -r /proc/self/cgroup ] && grep -q 'websiap-agent\.service' /proc/self/cgroup; then
    return 0
  fi
  pid=$$
  steps=0
  while [ "$steps" -lt 64 ]; do
    [ -r "/proc/$pid/status" ] || break
    ppid=$(sed -n 's/^PPid:[[:space:]]*//p' "/proc/$pid/status" 2>/dev/null | head -n 1 || true)
    case "$ppid" in ''|0|1) break ;; esac
    comm=$(cat "/proc/$ppid/comm" 2>/dev/null || true)
    if [ "$comm" = websiap-agent ]; then
      return 0
    fi
    if command -v readlink >/dev/null 2>&1; then
      exe=$(readlink "/proc/$ppid/exe" 2>/dev/null || true)
      case "$exe" in */websiap-agent|*/websiap-agent\ \(deleted\)) return 0 ;; esac
    fi
    pid="$ppid"
    steps=$((steps + 1))
  done
  return 1
}

check_common() {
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
}

download_agent() {
  file="websiap-agent-linux-$arch"
  echo "Mengunduh websiap-agent ($arch)..."
  curl -fsSL "$origin/agent/$file" -o "$tmp/$file" || fail "gagal mengunduh agent dari $origin."
  curl -fsSL "$origin/agent/SHA256SUMS" -o "$tmp/SHA256SUMS" || fail "gagal mengunduh SHA256SUMS dari $origin."
  (cd "$tmp" && grep " $file\$" SHA256SUMS | sha256sum -c - >/dev/null) || fail "checksum tidak cocok; unduhan rusak."
  chmod 0755 "$tmp/$file"
}

run_update() {
  check_common
  [ -f "$config" ] || fail "konfigurasi agent ($config) tidak ditemukan. Perintah update hanya untuk server yang sudah terpasang."
  cfg_url=$(sed -n 's/.*"url"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$config" | head -n 1)
  [ -n "$cfg_url" ] || fail "konfigurasi agent ($config) tidak terbaca atau tidak lengkap. Gunakan perintah \"Pasang ulang agent\" lewat SSH atau konsol provider VPS."
  grep -q '"credential"[[:space:]]*:[[:space:]]*"[^"][^"]*"' "$config" || fail "kredensial di $config tidak ditemukan atau kosong. Gunakan perintah \"Pasang ulang agent\" lewat SSH atau konsol provider VPS."
  [ "${cfg_url%/}" = "${origin%/}" ] || fail "konfigurasi agent di server ini terhubung ke $cfg_url, bukan $origin. Jika $cfg_url juga alamat aplikasi ini, buka aplikasi lewat $cfg_url lalu salin perintah pembaruan dari sana. Agent tidak diubah."
  [ -f "$unit" ] || fail "layanan systemd websiap-agent ($unit) tidak ditemukan. Gunakan perintah \"Pasang ulang agent\" lewat SSH atau konsol provider VPS."

  bin_dir=$(dirname "$bin")
  tmp=$(mktemp -d "$bin_dir/.websiap-agent-upd.XXXXXX") || fail "folder $bin_dir tidak bisa ditulis."
  trap 'rm -rf "$tmp"' EXIT

  download_agent
  new_ver=$("$tmp/$file" version 2>/dev/null || true)
  [ -n "$new_ver" ] || fail "berkas agent baru tidak bisa dijalankan. Agent lama tetap berjalan tanpa perubahan."

  old_ver=''
  if [ -x "$bin" ]; then
    old_ver=$("$bin" version 2>/dev/null || true)
  fi
  if [ "$old_ver" = "$new_ver" ]; then
    if systemctl is-active --quiet websiap-agent; then
      echo "Agent sudah versi terbaru ($new_ver). Tidak ada yang perlu diubah."
      exit 0
    fi
    rm -rf "$tmp"
    trap - EXIT
    echo "Agent sudah versi terbaru ($new_ver). Memulai layanan websiap-agent..."
    systemctl --no-block restart websiap-agent
    exit 0
  fi

  # Reuse agent 0.3.0+ startup rollback (update.json + .prev) when both versions are strict x.y.z.
  wrote_state=0
  if [ -x "$bin" ] && printf '%s\n' "$old_ver" | grep -Eq '^[0-9]+\.[0-9]+\.[0-9]+$' && printf '%s\n' "$new_ver" | grep -Eq '^[0-9]+\.[0-9]+\.[0-9]+$'; then
    rm -f "$backup.tmp" "$backup"
    if ! ln -f "$bin" "$backup" 2>/dev/null; then
      cp -p "$bin" "$backup.tmp" || fail "gagal menyimpan cadangan agent lama."
      mv -f "$backup.tmp" "$backup" || fail "gagal menyimpan cadangan agent lama."
    fi
    started_at=$(date +%s)
    (
      umask 077
      printf '{\n  "from": "%s",\n  "to": "%s",\n  "backup": "%s",\n  "started_at": %s,\n  "attempts": 0,\n  "phase": "verifying"\n}\n' \
        "$old_ver" "$new_ver" "$backup" "$started_at" > "$state.tmp"
    ) || fail "gagal menyimpan status pembaruan."
    mv -f "$state.tmp" "$state" || fail "gagal menyimpan status pembaruan."
    wrote_state=1
  fi

  if ! mv -f "$tmp/$file" "$bin"; then
    [ "$wrote_state" = 1 ] && rm -f "$state"
    fail "gagal mengganti berkas agent. Agent lama tetap berjalan tanpa perubahan."
  fi
  rm -rf "$tmp"
  trap - EXIT

  if [ -n "$old_ver" ]; then
    echo "Agent diperbarui dari $old_ver ke $new_ver."
  else
    echo "Agent diperbarui ke $new_ver."
  fi
  echo "Memulai ulang websiap-agent. Jika Anda menjalankan perintah ini dari terminal aplikasi, terminal ini akan tertutup sekarang. Server akan kembali online dalam beberapa detik."
  systemctl --no-block restart websiap-agent
}

run_install() {
  token="$arg"
  [ -n "$token" ] || fail "token tidak ada. Salin perintah pemasangan dari aplikasi (atau jalankan dengan 'update' untuk memperbarui agent yang sudah terpasang)."
  if in_agent; then
    cat >&2 <<EOF
Gagal: perintah pemasangan ulang dengan token tidak boleh dijalankan dari terminal aplikasi ini.
Jika dijalankan di sini, koneksi agent bisa terputus di tengah proses.

- Untuk memperbarui agent (data dan akses tetap aman), jalankan:
  curl -fsSL $origin/install.sh | sudo sh -s update
- Untuk memasang ulang agent (dengan token), jalankan lewat SSH atau konsol provider VPS.

Token Anda belum dipakai dan agent yang sedang berjalan tidak diubah.
EOF
    exit 1
  fi

  check_common
  bin_dir=$(dirname "$bin")
  tmp=$(mktemp -d "$bin_dir/.websiap-agent-inst.XXXXXX") || fail "folder $bin_dir tidak bisa ditulis."
  trap 'rm -rf "$tmp"' EXIT

  download_agent
  "$tmp/$file" version >/dev/null 2>&1 || fail "berkas agent baru tidak bisa dijalankan."

  echo "Mendaftarkan server..."
  "$tmp/$file" enroll "$origin" "$token"

  rm -f "$state" "$state.tmp" "$backup" "$backup.tmp"
  mv -f "$tmp/$file" "$bin"
  rm -rf "$tmp"
  trap - EXIT

  cat > "$unit" <<'UNIT'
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
}

if [ "$arg" = update ]; then
  run_update
else
  run_install
fi
