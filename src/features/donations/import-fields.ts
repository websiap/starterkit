// The columns of the two paste imports (PLAN phase 7), as the starter's PasteImport expects them: a field id, its
// label, and the legacy DonasiAja header names as aliases, so an old template pastes without remapping. Pure: the
// screen and its test read the same definitions.
import type { ImportField } from '@/ui/paste/PasteImport'

/** The 13 legacy donation columns, with DonasiAja's header names as aliases. */
export const DONATION_FIELDS: ImportField[] = [
  { id: 'invoice', label: 'Invoice', aliases: ['invoice_id', 'no invoice'], hint: 'Kunci duplikat. Kosong = dibuatkan.' },
  { id: 'user', label: 'ID pengguna lama', aliases: ['user_id'], hint: 'Belum dipakai: tautan akun lama menyusul.' },
  { id: 'name', label: 'Nama', required: true, aliases: ['nama donatur'] },
  { id: 'wa', label: 'WhatsApp', required: true, aliases: ['whatsapp', 'no wa', 'nomor whatsapp', 'hp'], hint: '08… atau 62…' },
  { id: 'email', label: 'Email' },
  { id: 'comment', label: 'Doa', aliases: ['komentar'] },
  { id: 'anon', label: 'Anonim', aliases: ['anonim'], hint: '1/0 atau ya/tidak.' },
  { id: 'amount', label: 'Nominal', required: true, aliases: ['nominal', 'jumlah'], hint: 'Bilangan bulat dalam mata uang kampanye.' },
  { id: 'status', label: 'Status', required: true, hint: 'success/lunas atau waiting/menunggu.' },
  { id: 'method', label: 'Metode', aliases: ['payment_code', 'bank'], hint: 'Misal bca, bsi, qris.' },
  { id: 'account', label: 'Nomor rekening/referensi', aliases: ['payment_number'] },
  { id: 'holder', label: 'Atas nama', aliases: ['payment_account'] },
  { id: 'date', label: 'Tanggal', aliases: ['waktu'], hint: 'YYYY-MM-DD HH:MM atau DD/MM/YYYY. Kosong = waktu impor.' },
]

/** The 3 legacy group columns. */
export const GROUP_FIELDS: ImportField[] = [
  { id: 'name', label: 'Nama', required: true, aliases: ['nama'] },
  { id: 'wa', label: 'WhatsApp', required: true, aliases: ['no wa', 'nomor whatsapp', 'hp'], hint: 'Kunci duplikat dalam grup.' },
  { id: 'sapaan', label: 'Sapaan', aliases: ['salutation'], hint: 'Misal Bapak / Ibu.' },
]

export const DONATION_EXAMPLE = [
  ['invoice_id', 'user_id', 'name', 'whatsapp', 'email', 'comment', 'anonim', 'nominal', 'status', 'payment_code', 'payment_number', 'payment_account', 'date'],
  ['INV-0301-001', '', 'Ahmad Fauzi', '081234504501', '', 'Semoga berkah', '0', '250000', 'success', 'bca', '', '', '2026-03-01 08:12'],
  ['INV-0302-004', '', 'Budi Santoso', '08134420442', '', '', '0', '500000', 'waiting', 'bca', '', '', '2026-03-02 08:21'],
]

export const GROUP_EXAMPLE = [
  ['name', 'whatsapp', 'sapaan'],
  ['Hasan Basri', '081233013301', 'Bapak'],
  ['Nur Aini', '085722902290', 'Ibu'],
]
