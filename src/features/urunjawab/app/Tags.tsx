/** @jsxImportSource react */
import { useQuery } from '@tanstack/react-query'
import { Tag as TagIcon } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { Combobox, type ComboboxOption } from '@/ui/Combobox'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Textarea } from '@/ui/components/textarea'
import { EmptyState, PageHeader } from '@/ui/page'
import { request } from '@/ui/shared'
import { LIMITS, type Tag } from '../contract'
import { nf } from '../format'
import { ACTION, CARD_LIST, TAG } from './styles'

type Open = { kind: 'edit' | 'merge' | 'delete'; tag: Tag }
const url = (tag: Tag) => `/api/urunjawab/mod/tags/${tag.id}`

export default function Tags() {
  const { data, error } = useQuery<{ items: Tag[] }>({ queryKey: ['/api/urunjawab/tags'] })
  const [open, setOpen] = useState<Open | null>(null)
  const [query, setQuery] = useState('')
  const tags = data?.items ?? [], shown = tags.filter(tag => tag.name.toLowerCase().includes(query.trim().toLowerCase()))
  const close = () => setOpen(null)
  return <div className="space-y-6">
    <PageHeader title="Tag" description="Rapikan nama, keterangan, dan tag yang maksudnya sama." />
    {error && <p role="alert" className="text-sm text-destructive">{error.message}</p>}
    {data && !tags.length && <EmptyState className="max-w-3xl" icon={TagIcon} title="Belum ada tag" description="Tulis tag saat mengajukan atau menyunting pertanyaan. Selama belum ada tag, pertanyaan anggota dikirim tanpa tag." action={<Button asChild><a href="/tanya">Ajukan pertanyaan bertag</a></Button>} />}
    {tags.length > 0 && <>
      <Input type="search" className="max-w-xs" aria-label="Cari tag" placeholder="Cari tag" value={query} onChange={event => setQuery(event.target.value)} />
      {shown.length ? <ul className={CARD_LIST}>{shown.map(tag => <li key={tag.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 text-sm">
        <span className={TAG}>{tag.name}</span><span className="min-w-0 flex-1 basis-40 break-words text-muted-foreground">{tag.description || 'Belum ada keterangan.'}</span><span className="text-xs text-muted-foreground">{nf(tag.question_count)} pertanyaan</span>
        <span className="flex">{([['edit', 'Ubah'], ['merge', 'Gabungkan'], ['delete', 'Hapus']] as const).map(([kind, label]) => <button key={kind} type="button" className={ACTION} aria-label={`${label} tag ${tag.name}`} onClick={() => setOpen({ kind, tag })}>{label}</button>)}</span>
      </li>)}</ul> : <p className="text-sm text-muted-foreground">Tidak ada tag yang cocok.</p>}
    </>}
    {open?.kind === 'edit' && <EditTag tag={open.tag} onClose={close} />}
    {open?.kind === 'merge' && <MergeTag tag={open.tag} tags={tags} onClose={close} />}
    {open?.kind === 'delete' && <ConfirmDialog open onOpenChange={close} title={`Hapus tag ${open.tag.name}?`} description="Hanya tag yang tidak dipakai pertanyaan mana pun yang bisa dihapus." confirmLabel="Hapus" destructive
      onConfirm={async () => { await request(url(open.tag), 'DELETE'); toast.success('Tag dihapus.') }} />}
  </div>
}
function EditTag({ tag, onClose }: { tag: Tag; onClose: () => void }) {
  const [name, setName] = useState(tag.name)
  const [description, setDescription] = useState(tag.description)
  return <ConfirmDialog open onOpenChange={onClose} title="Ubah tag" description="Alamat halaman tag ikut berubah bersama namanya." confirmLabel="Simpan" onConfirm={async () => { await request(url(tag), 'PUT', { name, description }); toast.success('Tag disimpan.') }}>
    <div className="space-y-2"><Label htmlFor="nama">Nama</Label><Input id="nama" value={name} maxLength={LIMITS.tagName[1]} onChange={event => setName(event.target.value)} /></div>
    <div className="space-y-2"><Label htmlFor="keterangan">Keterangan</Label><Textarea id="keterangan" value={description} maxLength={LIMITS.tagDescription} onChange={event => setDescription(event.target.value)} /></div>
  </ConfirmDialog>
}
function MergeTag({ tag, tags, onClose }: { tag: Tag; tags: Tag[]; onClose: () => void }) {
  const [into, setInto] = useState<ComboboxOption | null>(null)
  const search = async (query: string) => tags.filter(other => other.id !== tag.id && other.name.toLowerCase().includes(query.toLowerCase())).slice(0, 50).map(other => ({ value: String(other.id), label: other.name, hint: nf(other.question_count) }))
  return <ConfirmDialog open onOpenChange={onClose} title="Gabungkan tag" description={<>Semua pertanyaan <b>{tag.name}</b> pindah ke tag tujuan, lalu tag ini dihapus. Tidak bisa dibatalkan.</>} confirmLabel="Gabungkan" destructive
    onConfirm={async () => { await request(`${url(tag)}/merge`, 'POST', { into: into?.value ?? null }); toast.success('Tag digabungkan.') }}>
    <div className="space-y-2"><Label htmlFor="tujuan">Tag tujuan</Label><Combobox id="tujuan" value={into} onChange={setInto} search={search} placeholder="Pilih tag" /></div>
  </ConfirmDialog>
}
