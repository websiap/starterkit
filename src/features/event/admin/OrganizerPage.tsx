/** @jsxImportSource react */
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ExternalLink } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/ui/components/button'
import { Skeleton } from '@/ui/components/skeleton'
import { Switch } from '@/ui/components/switch'
import { PageHeader } from '@/ui/page'
import { request, useUnsaved } from '@/ui/shared'
import type { OrganizerDesign } from '../contract'
import { AccentPicker, ImageBox } from '../app/DesignPage'
import { errorMessage } from '../app/format'
import { uploadImage } from '../app/image'

/** `/admin/penyelenggara` (SPEC: "Pengaturan penyelenggara"): the organizer page's logo, cover, accent, and past events. */
export default function OrganizerPage() {
  const { data } = useQuery<OrganizerDesign>({ queryKey: ['/api/admin/penyelenggara'] })
  return <div className="space-y-6">
    <PageHeader title="Halaman penyelenggara" description="Tampilan halaman depan situs: logo, sampul, dan warna. Logo juga tampil di atas setiap halaman acara."
      actions={<Button variant="outline" asChild><a href="/" target="_blank" rel="noreferrer"><ExternalLink />Lihat halaman</a></Button>} />
    {data ? <Form key={`${data.accent}-${data.show_past}`} design={data} /> : <Skeleton className="h-96 w-full rounded-xl" />}
    <p className="text-sm text-muted-foreground">Nama, tentang, kontak, situs web, dan Instagram diatur di <Link to="/admin/settings" className="underline underline-offset-4">Pengaturan › Penyelenggara</Link>.</p>
  </div>
}

function Form({ design }: { design: OrganizerDesign }) {
  const [accent, setAccent] = useState(design.accent)
  const [showPast, setShowPast] = useState(design.show_past)
  const [busy, setBusy] = useState(false)
  const dirty = accent !== design.accent || showPast !== design.show_past
  useUnsaved(dirty, busy)
  const run = async (work: () => Promise<unknown>, done: string) => { try { await work(); toast.success(done) } catch (f) { toast.error(errorMessage(f)) } }

  return <div className="grid gap-6 lg:grid-cols-2">
    <section className="space-y-3 rounded-xl border bg-card p-4">
      <div><h2 className="font-semibold">Logo</h2><p className="text-sm text-muted-foreground">Persegi, latar transparan bila ada.</p></div>
      <ImageBox imageKey={design.logo_key} contain className="aspect-square max-w-40" label="logo"
        onUpload={(file) => run(() => uploadImage('/api/admin/penyelenggara/logo', file, 512), 'Logo diperbarui.')}
        onRemove={design.logo_key ? () => run(() => request(`/api/admin/penyelenggara/media/${design.logo_key}`, 'DELETE'), 'Logo dihapus.') : undefined} />
    </section>
    <section className="space-y-3 rounded-xl border bg-card p-4">
      <div><h2 className="font-semibold">Sampul</h2><p className="text-sm text-muted-foreground">Gambar lebar di atas halaman depan; juga gambar saat tautan situs dibagikan.</p></div>
      <ImageBox imageKey={design.cover_key} className="aspect-[3/1]" label="sampul"
        onUpload={(file) => run(() => uploadImage('/api/admin/penyelenggara/sampul', file), 'Sampul diperbarui.')}
        onRemove={design.cover_key ? () => run(() => request(`/api/admin/penyelenggara/media/${design.cover_key}`, 'DELETE'), 'Sampul dihapus.') : undefined} />
    </section>
    <section className="space-y-4 rounded-xl border bg-card p-4 lg:col-span-2">
      <div><h2 className="font-semibold">Warna dan isi</h2><p className="text-sm text-muted-foreground">Warna dipakai di semua halaman publik, kecuali acara yang punya warnanya sendiri.</p></div>
      <AccentPicker value={accent} onChange={setAccent} />
      <label className="flex items-start justify-between gap-4">
        <span><span className="block text-sm font-medium">Tampilkan acara yang sudah berlalu</span><span className="block text-sm text-muted-foreground">Daftar singkat di bawah acara mendatang.</span></span>
        <Switch checked={showPast} onCheckedChange={setShowPast} />
      </label>
      <div className="flex justify-end">
        <Button disabled={!dirty || busy} onClick={() => { setBusy(true); void run(() => request('/api/admin/penyelenggara', 'PUT', { accent, show_past: showPast }), 'Disimpan.').finally(() => setBusy(false)) }}>Simpan</Button>
      </div>
    </section>
  </div>
}
