/** @jsxImportSource react */
import { PasteImport, type ImportField, type ImportIssue, type ImportRecord } from '@/ui/paste/PasteImport'
import { request } from '@/ui/shared'
import { IMPORT_MAX_ROWS } from '@/features/ledger/contract'
import { CONTACT_KINDS, type ContactKind } from '../contract'

const FIELDS: ImportField[] = [
  { id: 'name', label: 'Nama', required: true, aliases: ['nama tampilan', 'nama kontak', 'display name'] },
  { id: 'company', label: 'Perusahaan', aliases: ['nama perusahaan', 'company'] },
  { id: 'email', label: 'Email', aliases: ['surel', 'e-mail'] },
  { id: 'phone', label: 'Telepon', aliases: ['telp', 'no telepon', 'no hp', 'hp', 'phone'] },
  { id: 'npwp', label: 'NPWP', aliases: ['no npwp'] },
  { id: 'address', label: 'Alamat', aliases: ['alamat penagihan', 'address'] },
  { id: 'terms', label: 'Termin', aliases: ['termin pembayaran', 'hari', 'jatuh tempo', 'terms'], hint: 'Jumlah hari; kosong berarti tunai (0).' },
  { id: 'opening', label: 'Saldo awal', aliases: ['piutang awal', 'utang awal', 'hutang awal', 'saldo', 'opening balance'], hint: 'Piutang (pelanggan) atau utang (pemasok) per tanggal mulai pembukuan.' },
]

const EXAMPLE = [
  ['Nama', 'Perusahaan', 'Email', 'Telepon', 'NPWP', 'Alamat', 'Termin', 'Saldo awal'],
  ['Toko Maju', 'PT Maju Jaya', 'beli@maju.test', '0812-3456-7890', '01.234.567.8-901.000', 'Jl. Merdeka 1, Bandung', '30', '2.500.000'],
  ['Bu Sari', '', '', '0813-1111-2222', '', '', '', ''],
]

/** Adds contacts of one kind pasted from a sheet: preview with problems per cell, then all rows or none. */
export function ContactImport({ kind, open, onOpenChange }: { kind: ContactKind; open: boolean; onOpenChange: (open: boolean) => void }) {
  const label = CONTACT_KINDS[kind].label.toLowerCase()
  return <PasteImport open={open} onOpenChange={onOpenChange} title={`Impor ${label}`}
    description={`Tempel baris dari Excel atau Google Sheets. Hanya menambah ${label} baru; nama yang sudah ada ditandai.`}
    fields={FIELDS} example={EXAMPLE} maxRows={IMPORT_MAX_ROWS}
    preview={async (records: ImportRecord[]) => (await request<{ issues: ImportIssue[] }>('/api/contacts/import/preview', 'POST', { kind, records })).issues}
    commit={async (records: ImportRecord[]) => `${(await request<{ created: number }>('/api/contacts/import/commit', 'POST', { kind, records })).created} ${label} ditambahkan.`} />
}
