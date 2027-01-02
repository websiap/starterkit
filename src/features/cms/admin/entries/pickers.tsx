/** @jsxImportSource react */
// Pickers of the generated form: an entry of a type (relations and parents) and an image from the media library.
import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ImageIcon, X } from 'lucide-react'
import type { ContentType } from '@/features/cms/content-types/contract'
import type { Entry, EntrySummary } from '@/features/cms/entries/contract'
import type { ListPage } from '@/features/list/contract'
import type { MediaItem } from '@/features/cms/media/contract'
import { MediaGrid } from '@/features/cms/admin/media/MediaLibrary'
import { mediaUrl } from '@/features/cms/admin/media/upload'
import { entryOption, unloadedOption } from '@/features/cms/admin/labels'
import { useAdvanced } from '@/features/cms/admin/NavSync'
import { Combobox, type ComboboxOption } from '@/ui/Combobox'
import { request } from '@/ui/shared'
import { AddButton } from './Rows'
import { Input } from '@/ui/components/input'
import { Button } from '@/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'

/** Picks an entry of `typeId`, searched on the server. `exclude` hides one entry (an entry cannot be its own parent). */
export function EntryPicker({ id, typeId, value, onChange, exclude, invalid, disabled, liveOnly, onPick }: {
  id: string; typeId: string; value: number | null; onChange: (value: number | null) => void; exclude?: number; invalid?: boolean; disabled?: boolean
  /** Offer published entries only. */
  liveOnly?: boolean
  /** The chosen entry's title and whether visitors can see it, for a caller that names it. */
  onPick?: (title: string, live: boolean) => void
}) {
  const [selected, setSelected] = useState<ComboboxOption | null>(null)
  const advanced = useAdvanced()
  const { data: type } = useQuery<ContentType>({ queryKey: [`/api/admin/types/${typeId}`] })
  const { data: current, isError } = useQuery<Entry>({ queryKey: [`/api/admin/entries/${value}`], enabled: value !== null && selected?.value !== String(value) })
  useEffect(() => {
    if (value === null) setSelected(null)
    else if (current && type && current.id === value) {
      const title = current.draft.data[type.definition.titleField]
      setSelected(entryOption({ id: current.id, title: typeof title === 'string' ? title : null, slug: current.draft.slug }, advanced))
    }
  }, [value, current, type, advanced])

  async function search(query: string) {
    const params = new URLSearchParams({ size: '20', sort: 'title', ...(query ? { q: query } : {}) })
    const page = await request<ListPage<EntrySummary>>(`/api/admin/types/${typeId}/entries?${params}`)
    return page.items.filter(entry => entry.id !== exclude && !(liveOnly && entry.status === 'draft'))
      .map(entry => ({ ...entryOption(entry, advanced), ...(entry.status === 'draft' ? { description: 'Belum terbit' } : {}) }))
  }

  return <Combobox id={id} value={value === null ? null : selected ?? unloadedOption(value, isError, advanced)} clearable invalid={invalid} disabled={disabled}
    placeholder={`Pilih ${type?.definition.label.toLowerCase() ?? 'konten'}…`} search={search}
    onChange={option => { setSelected(option); onChange(option ? Number(option.value) : null); if (option) onPick?.(option.label, option.description === undefined) }} />
}

/** Shows the chosen image and opens the media library to choose or upload another. */
export function ImagePicker({ id, value, onChange, invalid, disabled }: {
  id: string; value: number | null; onChange: (value: number | null) => void; invalid?: boolean; disabled?: boolean
}) {
  const [open, setOpen] = useState(false)
  const advanced = useAdvanced()
  return <div className={`flex items-center gap-3 rounded-md border p-2 ${invalid ? 'border-destructive' : ''}`}>
    <div className="flex size-20 shrink-0 items-center justify-center overflow-hidden rounded bg-muted">
      {value !== null ? <img src={mediaUrl(value)} alt="" className="size-full object-cover" /> : <ImageIcon className="size-6 text-muted-foreground" />}
    </div>
    <div className="flex flex-wrap gap-2">
      <Button id={id} type="button" variant="outline" size="sm" disabled={disabled} onClick={() => setOpen(true)}>{value === null ? 'Pilih gambar' : 'Ganti gambar'}</Button>
      {value !== null && <Button type="button" variant="ghost" size="sm" disabled={disabled} onClick={() => onChange(null)}><X />Kosongkan</Button>}
      {value !== null && advanced && <span className="self-center text-xs text-muted-foreground">Media #{value}</span>}
    </div>
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Pilih gambar</DialogTitle>
          <DialogDescription>Pilih dari pustaka media atau unggah gambar baru.</DialogDescription>
        </DialogHeader>
        <MediaGrid selected={value} onPick={(item: MediaItem) => { onChange(item.id); setOpen(false) }} />
      </DialogContent>
    </Dialog>
  </div>
}

/** Adds pictures to a gallery: several at once, from the library or uploaded there. */
export function GalleryAdder({ onAdd, ...props }: { onAdd: (ids: number[]) => void } & Omit<React.ComponentProps<typeof AddButton>, 'label'>) {
  const [open, setOpen] = useState(false)
  const [chosen, setChosen] = useState<number[]>([])
  const close = () => { setOpen(false); setChosen([]) }
  return <>
    <AddButton label="Tambah gambar" {...props} onClick={() => setOpen(true)} />
    <Dialog open={open} onOpenChange={value => { if (!value) close() }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Pilih gambar</DialogTitle>
          <DialogDescription>Pilih semua yang mau ditambahkan, atau unggah beberapa sekaligus.</DialogDescription>
        </DialogHeader>
        <MediaGrid chosen={chosen} onPick={(item: MediaItem, uploaded?: boolean) => setChosen(current =>
          current.includes(item.id) ? (uploaded ? current : current.filter(id => id !== item.id)) : [...current, item.id])} />
        <DialogFooter className="sticky -bottom-6 bg-background py-3">
          <Button type="button" variant="outline" onClick={close}>Batal</Button>
          <Button type="button" disabled={!chosen.length} onClick={() => { onAdd(chosen); close() }}>{chosen.length ? `Tambahkan ${chosen.length} gambar` : 'Tambahkan'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </>
}

/** One chosen entry, by its title. */
export function EntryName({ typeId, id }: { typeId: string; id: number }) {
  const { data: type } = useQuery<ContentType>({ queryKey: [`/api/admin/types/${typeId}`] })
  const { data: entry, isError } = useQuery<Entry>({ queryKey: [`/api/admin/entries/${id}`] })
  const title = entry && type ? entry.draft.data[type.definition.titleField] : null
  return <span className="block text-sm break-words">
    {typeof title === 'string' && title ? title : isError ? 'Pilihan yang sudah tidak ada' : entry?.draft.slug ?? 'Memuat…'}
    {entry?.status === 'draft' && <span className="ml-2 text-xs text-muted-foreground">Belum terbit</span>}
  </span>
}

/** Adds entries to a list of relations: several at once, searched on the server. */
export function EntriesAdder({ typeId, chosen, onAdd, ...props }: { typeId: string; chosen: number[]; onAdd: (ids: number[]) => void } & Omit<React.ComponentProps<typeof AddButton>, 'label'>) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [picked, setPicked] = useState<number[]>([])
  const advanced = useAdvanced()
  const params = new URLSearchParams({ size: '50', sort: 'title', ...(query.trim() ? { q: query.trim() } : {}) })
  const { data } = useQuery<ListPage<EntrySummary>>({ queryKey: [`/api/admin/types/${typeId}/entries?${params}`], enabled: open })
  const offered = data?.items.filter(entry => !chosen.includes(entry.id)) ?? []
  const close = () => { setOpen(false); setPicked([]); setQuery('') }
  return <>
    <AddButton label="Tambah pilihan" {...props} onClick={() => setOpen(true)} />
    <Dialog open={open} onOpenChange={value => { if (!value) close() }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Pilih isi</DialogTitle>
          <DialogDescription>Centang semua yang mau ditambahkan.</DialogDescription>
        </DialogHeader>
        <Input aria-label="Cari" placeholder="Cari…" value={query} onChange={event => setQuery(event.target.value)} />
        <ul className="space-y-1">
          {offered.map(entry => {
            const option = entryOption(entry, advanced)
            return <li key={entry.id}><label className="flex cursor-pointer items-center gap-3 rounded-md p-2 text-sm hover:bg-accent">
              <input type="checkbox" className="size-4 shrink-0" checked={picked.includes(entry.id)}
                onChange={event => setPicked(current => event.target.checked ? [...current, entry.id] : current.filter(id => id !== entry.id))} />
              <span className="min-w-0 break-words">{option.label}{entry.status === 'draft' && <span className="ml-2 text-xs text-muted-foreground">Belum terbit</span>}</span>
            </label></li>
          })}
        </ul>
        {data && !offered.length && <p className="text-sm text-muted-foreground">{query.trim() ? 'Tidak ada yang cocok.' : 'Belum ada lagi yang bisa dipilih.'}</p>}
        {data && data.total > data.items.length && <p className="text-xs text-muted-foreground">Tampil {data.items.length} dari {data.total.toLocaleString('id-ID')}. Cari untuk menemukan yang lain.</p>}
        <DialogFooter className="sticky -bottom-6 bg-background py-3">
          <Button type="button" variant="outline" onClick={close}>Batal</Button>
          <Button type="button" disabled={!picked.length} onClick={() => { onAdd(picked); close() }}>{picked.length ? `Tambahkan ${picked.length}` : 'Tambahkan'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </>
}
