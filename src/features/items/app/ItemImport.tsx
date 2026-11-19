/** @jsxImportSource react */
import { PasteImport, type ImportField, type ImportIssue, type ImportRecord } from '@/ui/paste/PasteImport'
import { request } from '@/ui/shared'
import { IMPORT_MAX_ROWS } from '@/features/ledger/contract'

const FIELDS: ImportField[] = [
  { id: 'code', label: 'Kode', aliases: ['kode barang', 'sku'] },
  { id: 'name', label: 'Nama', required: true, aliases: ['nama barang', 'nama jasa', 'item', 'barang'] },
  { id: 'kind', label: 'Jenis', required: true, aliases: ['tipe', 'type'], hint: 'Jasa atau Non-persediaan.' },
  { id: 'category', label: 'Kategori', aliases: ['category'], hint: 'Kategori baru dibuat otomatis.' },
  { id: 'unit', label: 'Satuan', aliases: ['unit', 'uom'], hint: 'Harus sudah ada di halaman Satuan.' },
  { id: 'sellPrice', label: 'Harga jual', aliases: ['harga', 'price', 'harga jual satuan'], hint: 'Kosong berarti tidak dijual (jika ada harga beli).' },
  { id: 'sellAccount', label: 'Akun penjualan', aliases: ['akun pendapatan', 'kode akun penjualan'], hint: 'Kode atau nama akun; kosong memakai akun pendapatan utama.' },
  { id: 'costPrice', label: 'Harga beli', aliases: ['harga pokok', 'cost', 'harga modal'] },
  { id: 'costAccount', label: 'Akun pembelian', aliases: ['akun beban', 'kode akun pembelian'], hint: 'Kode atau nama akun; kosong memakai akun harga pokok penjualan.' },
  { id: 'tax', label: 'Pajak', aliases: ['ppn', 'tarif pajak'], hint: 'Nama atau kode tarif, mis. PPN 11%.' },
]

const EXAMPLE = [
  ['Kode', 'Nama', 'Jenis', 'Kategori', 'Satuan', 'Harga jual', 'Akun penjualan', 'Harga beli', 'Akun pembelian', 'Pajak'],
  ['JS-01', 'Konsultasi', 'Jasa', 'Layanan', 'jam', '150.000', '', '', '', 'PPN 11%'],
  ['BR-01', 'Kabel HDMI', 'Non-persediaan', 'Aksesori', 'pcs', '45.000', '', '30.000', '', ''],
]

/** Adds items pasted from a sheet: preview with problems per cell, then all rows or none. */
export function ItemImport({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  return <PasteImport open={open} onOpenChange={onOpenChange} title="Impor barang dan jasa"
    description="Tempel baris dari Excel atau Google Sheets. Hanya menambah barang baru; nama atau kode yang sudah ada ditandai."
    fields={FIELDS} example={EXAMPLE} maxRows={IMPORT_MAX_ROWS}
    preview={async (records: ImportRecord[]) => (await request<{ issues: ImportIssue[] }>('/api/items/import/preview', 'POST', { records })).issues}
    commit={async (records: ImportRecord[]) => `${(await request<{ created: number }>('/api/items/import/commit', 'POST', { records })).created} barang ditambahkan.`} />
}
