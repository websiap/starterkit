/** @jsxImportSource react */
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { BookOpen, ClipboardPaste, Package, Pencil, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { PageHeader, EmptyState } from '@/ui/page'
import { Button } from '@/ui/components/button'
import { Badge } from '@/ui/components/badge'
import { CopyTsv } from '@/ui/CopyTsv'
import { FormSheet } from '@/ui/FormSheet'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { request } from '@/ui/shared'
import type { CatalogItem } from '../contract'
import { CatalogImport } from './CatalogImport'

function formatPrice(price: number, currency: string) {
  try {
    return new Intl.NumberFormat('id-ID', { style: 'currency', currency, maximumFractionDigits: 0 }).format(price)
  } catch {
    return `${currency} ${price.toLocaleString('id-ID')}`
  }
}

export default function CatalogPage() {
  const { data, isLoading } = useQuery({
    queryKey: ['sapabot', 'catalog'],
    queryFn: () => request<{ items: CatalogItem[] }>('/api/sapabot/catalog'),
  })

  const [sheetOpen, setSheetOpen] = useState(false)
  const [importOpen, setImportOpen] = useState(false)
  const [editing, setEditing] = useState<CatalogItem | null>(null)
  const [name, setName] = useState('')
  const [sku, setSku] = useState('')
  const [price, setPrice] = useState('0')
  const [description, setDescription] = useState('')
  const [active, setActive] = useState(true)
  const [saving, setSaving] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<CatalogItem | null>(null)

  const dirty = editing
    ? name !== editing.name ||
      sku !== (editing.sku ?? '') ||
      Number(price) !== editing.price ||
      description !== editing.description ||
      active !== editing.active
    : Boolean(name.trim() || sku.trim() || description.trim() || Number(price) > 0)

  function openNew() {
    setEditing(null)
    setName('')
    setSku('')
    setPrice('0')
    setDescription('')
    setActive(true)
    setSheetOpen(true)
  }

  function openEdit(item: CatalogItem) {
    setEditing(item)
    setName(item.name)
    setSku(item.sku ?? '')
    setPrice(String(item.price))
    setDescription(item.description)
    setActive(item.active)
    setSheetOpen(true)
  }

  async function saveItem() {
    if (!name.trim()) {
      toast.error('Nama produk wajib diisi.')
      return
    }
    const numPrice = Number(price)
    if (!Number.isFinite(numPrice) || numPrice < 0) {
      toast.error('Harga harus berupa angka valid.')
      return
    }
    setSaving(true)
    try {
      const payload = { name: name.trim(), sku: sku.trim() || null, price: numPrice, description, active, currency: 'IDR' }
      if (editing) {
        await request(`/api/sapabot/catalog/${editing.id}`, 'PUT', payload)
        toast.success('Produk diperbarui.')
      } else {
        await request('/api/sapabot/catalog', 'POST', payload)
        toast.success('Produk ditambahkan.')
      }
      setSheetOpen(false)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menyimpan produk.')
    } finally {
      setSaving(false)
    }
  }

  const items = data?.items ?? []

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-1 border-b pb-2">
        <Button asChild size="sm" variant="ghost">
          <Link to="/app/kb">
            <BookOpen className="mr-1.5 h-4 w-4" />
            Basis Pengetahuan
          </Link>
        </Button>
        <Button asChild size="sm" variant="secondary">
          <Link to="/app/catalog">
            <Package className="mr-1.5 h-4 w-4" />
            Katalog Produk
          </Link>
        </Button>
      </div>

      <PageHeader
        title="Katalog Produk & Layanan"
        description="Daftar produk/jasa dan harga yang dapat dicari otomatis oleh SapaBot lewat tool katalog."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {items.length > 0 && (
              <CopyTsv
                label="Salin ke Sheet"
                rows={[
                  ['SKU', 'Nama produk', 'Harga', 'Deskripsi', 'Aktif'],
                  ...items.map(i => [i.sku ?? '', i.name, i.price, i.description, i.active ? 'Ya' : 'Tidak']),
                ]}
              />
            )}
            <Button size="sm" variant="outline" onClick={() => setImportOpen(true)}>
              <ClipboardPaste className="mr-1.5 h-4 w-4" />
              Impor dari Sheet
            </Button>
            <Button size="sm" onClick={openNew}>
              <Plus className="mr-1.5 h-4 w-4" />
              Tambah Produk
            </Button>
          </div>
        }
      />

      {isLoading ? (
        <div className="rounded-lg border bg-card p-8 text-center text-sm text-muted-foreground">Memuat katalog…</div>
      ) : items.length === 0 ? (
        <EmptyState
          icon={Package}
          title="Katalog masih kosong"
          description="Tambahkan produk atau paket layanan Anda agar bot bisa menyebutkan harga dan detail dengan akurat."
          action={
            <div className="flex flex-wrap items-center justify-center gap-2">
              <Button size="sm" variant="outline" onClick={() => setImportOpen(true)}>
                <ClipboardPaste className="mr-1.5 h-4 w-4" />
                Impor dari Sheet
              </Button>
              <Button size="sm" onClick={openNew}>
                <Plus className="mr-1.5 h-4 w-4" />
                Tambah Produk Pertama
              </Button>
            </div>
          }
        />
      ) : (
        <div className="divide-y rounded-lg border bg-card">
          {items.map(item => (
            <div key={item.id} className="flex items-start justify-between gap-4 p-4">
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => openEdit(item)}
                    className="text-left font-medium hover:underline"
                  >
                    {item.name}
                  </button>
                  {item.sku && <Badge variant="secondary">{item.sku}</Badge>}
                  <Badge variant={item.active ? 'success' : 'secondary'}>
                    {item.active ? 'Aktif' : 'Nonaktif'}
                  </Badge>
                </div>
                <p className="text-sm font-semibold">{formatPrice(item.price, item.currency)}</p>
                {item.description && <p className="text-sm text-muted-foreground">{item.description}</p>}
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <Button variant="ghost" size="icon" onClick={() => openEdit(item)} aria-label="Edit produk">
                  <Pencil className="h-4 w-4" />
                </Button>
                <Button variant="ghost" size="icon" onClick={() => setDeleteTarget(item)} aria-label="Hapus produk">
                  <Trash2 className="h-4 w-4 text-destructive" />
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}

      <FormSheet
        open={sheetOpen}
        onOpenChange={setSheetOpen}
        title={editing ? 'Edit Produk' : 'Tambah Produk'}
        dirty={dirty}
        busy={saving}
        onSubmit={saveItem}
      >
        <div className="space-y-4">
          <div className="space-y-1.5">
            <label className="text-sm font-medium" htmlFor="cat-name">Nama produk / layanan</label>
            <input
              id="cat-name"
              type="text"
              value={name}
              onChange={e => setName(e.target.value)}
              placeholder="Contoh: Kopi Arabika Gayo 250g"
              className="w-full rounded-md border bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="text-sm font-medium" htmlFor="cat-sku">SKU (opsional)</label>
              <input
                id="cat-sku"
                type="text"
                value={sku}
                onChange={e => setSku(e.target.value)}
                placeholder="KOP-001"
                className="w-full rounded-md border bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium" htmlFor="cat-price">Harga (IDR)</label>
              <input
                id="cat-price"
                type="number"
                min={0}
                value={price}
                onChange={e => setPrice(e.target.value)}
                className="w-full rounded-md border bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring"
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <label className="text-sm font-medium" htmlFor="cat-desc">Deskripsi</label>
            <textarea
              id="cat-desc"
              rows={5}
              value={description}
              onChange={e => setDescription(e.target.value)}
              placeholder="Detail varian, keunggulan, atau ketentuan produk…"
              className="w-full rounded-md border bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring"
            />
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={active} onChange={e => setActive(e.target.checked)} />
            Tampilkan ke asisten AI (aktif)
          </label>
        </div>
      </FormSheet>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={open => { if (!open) setDeleteTarget(null) }}
        title="Hapus produk ini?"
        description={deleteTarget ? `Produk "${deleteTarget.name}" akan dihapus permanen dari katalog.` : ''}
        confirmLabel="Hapus"
        destructive
        onConfirm={async () => {
          if (!deleteTarget) return
          await request(`/api/sapabot/catalog/${deleteTarget.id}`, 'DELETE')
          toast.success('Produk dihapus.')
          setDeleteTarget(null)
        }}
      />

      <CatalogImport open={importOpen} onOpenChange={setImportOpen} />
    </div>
  )
}
