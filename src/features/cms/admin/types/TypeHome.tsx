/** @jsxImportSource react */
// “Jenis konten” (SPEC §7.6): the owner's types and the built-in ones, and making a new one from an example.
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import type { ContentTypeSummary } from '@/features/cms/content-types/contract'
import { BUILTIN_IDS, EXAMPLES } from '@/features/cms/content-types/form'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardContent } from '@/ui/components/card'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/ui/components/dialog'

export default function TypeHome() {
  const { data: types, error } = useQuery<ContentTypeSummary[]>({ queryKey: ['/api/admin/types'] })
  const [creating, setCreating] = useState(false)
  const own = types?.filter(type => !BUILTIN_IDS.includes(type.id)) ?? []
  const builtin = types?.filter(type => BUILTIN_IDS.includes(type.id)) ?? []
  const taken = new Set(types?.map(type => type.label.toLowerCase()))

  const list = (items: ContentTypeSummary[]) => <Card className="py-0"><CardContent className="divide-y px-0">
    {items.map(type => <div key={type.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
      <div className="min-w-40 flex-1">
        <p className="font-medium break-words">{type.label}{BUILTIN_IDS.includes(type.id) && <Badge variant="secondary" className="ml-2">Bawaan</Badge>}</p>
        <p className="text-sm text-muted-foreground">{type.fieldCount} isian</p>
      </div>
      <Button variant="ghost" size="sm" asChild><Link to={`/admin/types/${type.id}`} aria-label={`Lihat isi ${type.label}`}>Lihat isi</Link></Button>
      <Button variant="outline" size="sm" asChild><Link to={`/admin/content-types/${type.id}`} aria-label={`Atur isian ${type.label}`}>Atur isian</Link></Button>
    </div>)}
  </CardContent></Card>

  return <div className="max-w-3xl space-y-6">
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="min-w-56 flex-1 space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Jenis konten</h1>
        <p className="text-sm text-muted-foreground">Setiap jenis punya daftar isi dan formulir sendiri di menu samping.</p>
      </div>
      <Button onClick={() => setCreating(true)}><Plus />Buat jenis konten</Button>
    </div>
    {error && <Alert variant="destructive"><AlertDescription>{error.message}</AlertDescription></Alert>}
    {!types && !error && <p role="status" className="text-sm text-muted-foreground">Memuat…</p>}
    {types && <section aria-labelledby="own-types" className="space-y-2">
      <h2 id="own-types" className="text-lg font-semibold">Buatan Anda</h2>
      {own.length ? list(own) : <p className="text-sm text-muted-foreground">Belum ada. Buat yang pertama, misalnya Produk atau Layanan.</p>}
    </section>}
    {builtin.length > 0 && <section aria-labelledby="builtin-types" className="space-y-2">
      <h2 id="builtin-types" className="text-lg font-semibold">Bawaan</h2>
      <p className="text-sm text-muted-foreground">Sudah ada sejak situs dibuat. Bisa ditambah isiannya, tidak bisa dihapus.</p>
      {list(builtin)}
    </section>}

    <Dialog open={creating} onOpenChange={setCreating}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader><DialogTitle>Buat jenis konten</DialogTitle><DialogDescription>Mulai dari contoh, lalu ubah sesukanya. Belum ada yang tersimpan sampai Anda menekan Simpan.</DialogDescription></DialogHeader>
        <ul className="grid gap-2 sm:grid-cols-2">
          {[{ key: '', label: 'Mulai dari kosong', about: 'Hanya judul. Tambah isian sendiri.' }, ...EXAMPLES].map(example => <li key={example.key}>
            <Link className="block h-full rounded-lg border p-3 outline-none hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50" to={`/admin/content-types/new${example.key ? `?contoh=${example.key}` : ''}`}>
              <span className="font-medium">{example.label}</span>
              {example.key && taken.has(example.label.toLowerCase()) && <Badge variant="secondary" className="ml-2">Sudah ada</Badge>}
              <span className="block text-sm text-muted-foreground">{example.about}</span>
            </Link>
          </li>)}
        </ul>
      </DialogContent>
    </Dialog>
  </div>
}
