/** @jsxImportSource react */
import { PasteImport, type ImportIssue, type ImportRecord } from '@/ui/paste/PasteImport'
import { request } from '@/ui/shared'
import { STATEMENT_FIELDS } from '../statement-paste'

const EXAMPLE = [
  ['Tanggal', 'Keterangan', 'Referensi', 'Debit', 'Kredit', 'Saldo'],
  ['02/01/2026', 'SETORAN TUNAI', '', '', '5.000.000', '5.000.000'],
  ['03/01/2026', 'BIAYA ADM', '', '6.500', '', '4.993.500'],
]

/** "Tempel mutasi": rows copied from the bank's statement (internet banking, Excel, PDF converted to a sheet) into one cash or bank account. */
export function StatementPaste({ accountId, accountName, open, onOpenChange }: { accountId: number; accountName: string; open: boolean; onOpenChange: (open: boolean) => void }) {
  return <PasteImport open={open} onOpenChange={onOpenChange} fields={STATEMENT_FIELDS} example={EXAMPLE}
    title={`Tempel mutasi ${accountName}`}
    description="Salin baris mutasi dari internet banking atau spreadsheet, termasuk baris judul kolomnya, lalu tempel di sini. Kolom dikenali dari judulnya; periksa di langkah berikutnya. Baris yang sudah pernah ditempel ditandai dan perlu dilewati."
    preview={async (records: ImportRecord[]) => (await request<{ issues: ImportIssue[] }>(`/api/bank-statements/preview?account=${accountId}`, 'POST', { records })).issues}
    commit={async (records: ImportRecord[]) => {
      const { added, categorized, skipped } = await request<{ added: number; categorized: number; skipped: number }>(`/api/bank-statements/commit?account=${accountId}`, 'POST', { records })
      return `${added} baris mutasi ditambahkan${categorized ? `, ${categorized} dikategorikan otomatis oleh aturan` : ''}${skipped ? `, ${skipped} cocok dengan aturan tetapi tidak bisa dicatat (tetap Baru)` : ''}.`
    }} />
}
