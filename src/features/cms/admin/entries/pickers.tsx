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
import { Combobox, type ComboboxOption } from '@/ui/Combobox'
import { request } from '@/ui/shared'
import { Button } from '@/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/ui/components/dialog'

const optionOf = (entry: Pick<EntrySummary, 'id' | 'title' | 'slug'>): ComboboxOption => ({ value: String(entry.id), label: entry.title || entry.slug, hint: `#${entry.id}` })

/** Picks an entry of `typeId`, searched on the server. `exclude` hides one entry (an entry cannot be its own parent). */
export function EntryPicker({ id, typeId, value, onChange, exclude, invalid, disabled }: {
  id: string; typeId: string; value: number | null; onChange: (value: number | null) => void; exclude?: number; invalid?: boolean; disabled?: boolean
}) {
  const [selected, setSelected] = useState<ComboboxOption | null>(null)
  const { data: type } = useQuery<ContentType>({ queryKey: [`/api/admin/types/${typeId}`] })
  const { data: current } = useQuery<Entry>({ queryKey: [`/api/admin/entries/${value}`], enabled: value !== null && selected?.value !== String(value) })
  useEffect(() => {
    if (value === null) setSelected(null)
    else if (current && type && current.id === value) {
      const title = current.draft.data[type.definition.titleField]
      setSelected(optionOf({ id: current.id, title: typeof title === 'string' ? title : null, slug: current.draft.slug }))
    }
  }, [value, current, type])

  async function search(query: string) {
    const params = new URLSearchParams({ size: '20', sort: 'title', ...(query ? { q: query } : {}) })
    const page = await request<ListPage<EntrySummary>>(`/api/admin/types/${typeId}/entries?${params}`)
    return page.items.filter(entry => entry.id !== exclude).map(optionOf)
  }

  return <Combobox id={id} value={value === null ? null : selected ?? { value: String(value), label: `#${value}` }} clearable invalid={invalid} disabled={disabled}
    placeholder={`Pilih ${type?.definition.label.toLowerCase() ?? 'konten'}…`} search={search}
    onChange={option => { setSelected(option); onChange(option ? Number(option.value) : null) }} />
}

/** Shows the chosen image and opens the media library to choose or upload another. */
export function ImagePicker({ id, value, onChange, invalid, disabled }: {
  id: string; value: number | null; onChange: (value: number | null) => void; invalid?: boolean; disabled?: boolean
}) {
  const [open, setOpen] = useState(false)
  return <div className={`flex items-center gap-3 rounded-md border p-2 ${invalid ? 'border-destructive' : ''}`}>
    <div className="flex size-20 shrink-0 items-center justify-center overflow-hidden rounded bg-muted">
      {value !== null ? <img src={mediaUrl(value)} alt="" className="size-full object-cover" /> : <ImageIcon className="size-6 text-muted-foreground" />}
    </div>
    <div className="flex flex-wrap gap-2">
      <Button id={id} type="button" variant="outline" size="sm" disabled={disabled} onClick={() => setOpen(true)}>{value === null ? 'Pilih gambar' : 'Ganti gambar'}</Button>
      {value !== null && <Button type="button" variant="ghost" size="sm" disabled={disabled} onClick={() => onChange(null)}><X />Kosongkan</Button>}
      {value !== null && <span className="self-center text-xs text-muted-foreground">Media #{value}</span>}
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
