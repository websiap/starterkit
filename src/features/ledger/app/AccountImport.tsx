/** @jsxImportSource react */
import { PasteImport, type ImportField, type ImportIssue, type ImportRecord } from '@/ui/paste/PasteImport'
import { request } from '@/ui/shared'
import { IMPORT_MAX_ROWS } from '../contract'

const FIELDS: ImportField[] = [
  { id: 'code', label: 'Kode', required: true, aliases: ['kode akun', 'no akun', 'nomor akun', 'account code'] },
  { id: 'name', label: 'Nama', required: true, aliases: ['nama akun', 'account name', 'akun'] },
  { id: 'type', label: 'Tipe', required: true, aliases: ['tipe akun', 'jenis', 'jenis akun', 'account type'], hint: 'Kas, Bank, Piutang Usaha, Beban, … atau kuncinya (cash, expense).' },
  { id: 'parent', label: 'Kode induk', aliases: ['induk', 'akun induk', 'parent', 'parent code'], hint: 'Kosongkan untuk akun utama.' },
  { id: 'description', label: 'Keterangan', aliases: ['deskripsi', 'description', 'catatan'] },
]

const EXAMPLE = [
  ['Kode', 'Nama', 'Tipe', 'Kode induk', 'Keterangan'],
  ['6-50000', 'Beban Kendaraan', 'Beban', '', ''],
  ['6-50001', 'Bensin dan Parkir', 'Beban', '6-50000', 'Motor operasional'],
]

/** Adds accounts pasted from a sheet: preview with problems per cell, then all rows or none. */
export function AccountImport({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  return <PasteImport open={open} onOpenChange={onOpenChange} title="Impor akun"
    description="Tempel baris dari Excel atau Google Sheets. Hanya menambah akun baru; kode yang sudah ada ditandai."
    fields={FIELDS} example={EXAMPLE} maxRows={IMPORT_MAX_ROWS}
    preview={async (records: ImportRecord[]) => (await request<{ issues: ImportIssue[] }>('/api/ledger/account-import/preview', 'POST', { records })).issues}
    commit={async (records: ImportRecord[]) => `${(await request<{ created: number }>('/api/ledger/account-import/commit', 'POST', { records })).created} akun ditambahkan.`} />
}
