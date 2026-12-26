import { wibString } from "@/features/infaqlink/sql";

export const rupiah = (n: number | null | undefined) => (n == null ? "—" : `Rp${Math.round(n).toLocaleString("id-ID")}`);

export const num = (n: number | null | undefined) => (n == null ? "—" : n.toLocaleString("id-ID"));

/** 0.4555 → "45,5%". */
export const pct = (x: number | null | undefined, digits = 1) =>
  x == null ? "—" : `${(x * 100).toLocaleString("id-ID", { minimumFractionDigits: digits, maximumFractionDigits: digits })}%`;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
const MONTHS_LONG = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];

/** "2026-03" → "Mar 2026" (or "Maret 2026" with long). */
export function monthLabel(ym: string, long = false) {
  const [y, m] = ym.split("-").map(Number) as [number, number];
  return `${(long ? MONTHS_LONG : MONTHS)[m - 1]} ${y}`;
}

export const monthShort = (ym: string) => MONTHS[Number(ym.slice(5, 7)) - 1] ?? ym;

/** "15 Okt 2026 12:21" in WIB. */
export function dateTime(ms: number | null | undefined, withYear = true) {
  if (!ms) return "—";
  const s = wibString(ms);
  const d = Number(s.slice(8, 10));
  const m = MONTHS[Number(s.slice(5, 7)) - 1];
  return `${d} ${m}${withYear ? ` ${s.slice(0, 4)}` : ""} ${s.slice(11, 16)}`;
}

/** "15 Okt 2026" in WIB. */
export function dateOnly(ms: number | null | undefined) {
  if (!ms) return "—";
  const s = wibString(ms);
  return `${Number(s.slice(8, 10))} ${MONTHS[Number(s.slice(5, 7)) - 1]} ${s.slice(0, 4)}`;
}

/** "2026-10-15" → "15 Okt 2026". */
export function dayLabel(day: string) {
  return `${Number(day.slice(8, 10))} ${MONTHS[Number(day.slice(5, 7)) - 1]} ${day.slice(0, 4)}`;
}

export const STATUS_LABEL: Record<string, string> = {
  pending: "Menunggu",
  paid: "Berhasil",
  expired: "Kedaluwarsa",
  failed: "Gagal",
  cancelled: "Dibatalkan",
};

export const FLOW_LABEL: Record<string, string> = { qris: "QRIS", pop: "POP", voucher: "Voucher" };

export const SOURCE_LABEL: Record<string, string> = {
  create: "Dibuat",
  webhook: "Callback Duitku",
  expiry: "Kedaluwarsa otomatis",
  recheck: "Cek ulang ke Duitku",
  admin: "Admin",
  import: "Impor",
};

export const EVENT_LABEL: Record<string, string> = {
  setup: "Setup admin pertama",
  login: "Masuk",
  "login.failed": "Gagal masuk",
  "login.locked": "Akun terkunci",
  "confirm.failed": "Konfirmasi password gagal",
  "admin.create": "Tambah admin",
  "admin.activate": "Aktifkan admin",
  "admin.deactivate": "Nonaktifkan admin",
  "admin.password": "Ganti password admin",
  "admin.unlock": "Buka kunci admin",
  "transaction.cancel": "Batalkan transaksi",
  "transaction.recheck": "Cek ulang transaksi",
  "transaction.archive_expired": "Arsipkan transaksi kedaluwarsa",
  "link.create": "Tambah materi",
  "link.update": "Ubah materi",
  "voucher.create": "Buat voucher",
  "voucher.activate": "Aktifkan voucher",
  "voucher.deactivate": "Nonaktifkan voucher",
  "settings.gate": "Ubah pengaturan nominal",
  "settings.hosts": "Ubah situs yang diizinkan",
  "settings.duitku": "Ubah kredensial Duitku",
  "import.batch": "Impor data",
};
