/** @jsxImportSource react */
import { PasteImport, type ImportField, type ImportIssue, type ImportRecord } from '@/ui/paste/PasteImport'
import { request } from '@/ui/shared'
import { CATALOG_IMPORT_MAX_ROWS } from '../catalog'

const FIELDS: ImportField[] = [
  { id: 'sku', label: 'SKU / Kode', aliases: ['kode', 'kode produk', 'code', 'sku'] },
  { id: 'name', label: 'Nama produk', required: true, aliases: ['nama', 'produk', 'layanan', 'item', 'barang', 'menu'] },
  {
    id: 'price',
    label: 'Harga (IDR)',
    aliases: ['harga', 'harga jual', 'tarif', 'price', 'biaya'],
    hint: 'Boleh format Rp 85.000 atau 85000.',
  },
  { id: 'description', label: 'Deskripsi', aliases: ['keterangan', 'detail', 'catatan', 'notes'] },
  {
    id: 'active',
    label: 'Status aktif',
    aliases: ['aktif', 'status', 'tersedia'],
    hint: 'Kosong/Ya/Aktif = aktif; Tidak/Nonaktif/0 = nonaktif.',
  },
]

const EXAMPLE = [
  ['SKU', 'Nama produk', 'Harga', 'Deskripsi', 'Aktif'],
  ['KOP-001', 'Kopi Arabika Gayo 250g', '85.000', 'Single origin Aceh, medium roast', 'Ya'],
  ['KOP-002', 'Matcha Latte Botol 500ml', '45.000', 'Uji Kyoto grade, siap minum', 'Ya'],
]

export function CatalogImport({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <PasteImport
      open={open}
      onOpenChange={onOpenChange}
      title="Impor Katalog dari Sheet"
      description="Salin tabel dari Excel atau Google Sheets lalu tempel di sini. Produk dengan SKU yang sama akan diperbarui otomatis."
      fields={FIELDS}
      example={EXAMPLE}
      maxRows={CATALOG_IMPORT_MAX_ROWS}
      preview={async (records: ImportRecord[]) =>
        (await request<{ issues: ImportIssue[] }>('/api/sapabot/catalog/import/preview', 'POST', { records })).issues
      }
      commit={async (records: ImportRecord[]) => {
        const res = await request<{ created: number; updated: number }>(
          '/api/sapabot/catalog/import/commit',
          'POST',
          { records },
        )
        const parts: string[] = []
        if (res.created > 0) parts.push(`${res.created} produk ditambahkan`)
        if (res.updated > 0) parts.push(`${res.updated} produk diperbarui`)
        return parts.length ? `${parts.join(', ')}.` : 'Tidak ada perubahan.'
      }}
    />
  )
}
