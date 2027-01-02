/** @jsxImportSource react */
// "Di mesin pencari" (SPEC §7.3): the description and share image of one entry, and keeping it out of search engines.
// Closed until opened; like the rest of the draft, visitors get it after "Terbitkan".
import { useState } from 'react'
import { SEO_DESCRIPTION_MAX, SEO_IMAGE_LABEL } from '@/features/cms/entries/contract'
import { Card, CardContent } from '@/ui/components/card'
import { Label } from '@/ui/components/label'
import { Textarea } from '@/ui/components/textarea'
import { useSiteName } from '../NavSync'
import { ImagePicker } from './pickers'

export type SearchForm = { description: string; image: number | null; hidden: boolean }

/** An idea of the text a search engine takes from the entry itself; the server decides what it sends. */
export const roughText = (markdown: string) => markdown
  .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[#>*_`|~-]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, SEO_DESCRIPTION_MAX)

export function SearchCard({ value, title, address, fallback, error, disabled, onChange }: {
  value: SearchForm; title: string; address: string; fallback: string; error?: string; disabled: boolean; onChange: (value: SearchForm) => void
}) {
  const [open, setOpen] = useState(false)
  const site = useSiteName()
  return <Card><CardContent>
    <details open={open || !!error} onToggle={event => setOpen(event.currentTarget.open)}>
      <summary className="cursor-pointer font-semibold">Di mesin pencari</summary>
      <div className="mt-4 space-y-4">
        <div className="text-sm wrap-anywhere">
          {value.hidden ? <p className="text-muted-foreground">Tidak muncul di mesin pencari.</p> : <>
            <p className="text-base text-primary">{title || 'Judul'} · {site}</p>
            <p className="text-xs text-muted-foreground">{address}</p>
            <p>{value.description || fallback}</p>
          </>}
        </div>
        <div className="space-y-2">
          <Label htmlFor="seo-description">Keterangan singkat</Label>
          <Textarea id="seo-description" rows={3} maxLength={SEO_DESCRIPTION_MAX} value={value.description} disabled={disabled}
            aria-invalid={!!error} aria-describedby="seo-description-note" onChange={event => onChange({ ...value, description: event.target.value })} />
          <p id="seo-description-note" className="text-sm text-muted-foreground">Boleh kosong: diambil dari awal tulisan. {value.description.length}/{SEO_DESCRIPTION_MAX}</p>
        </div>
        <div className="space-y-2">
          <Label htmlFor="seo-image">{SEO_IMAGE_LABEL}</Label>
          <ImagePicker id="seo-image" value={value.image} disabled={disabled} onChange={image => onChange({ ...value, image })} />
        </div>
        <label className="flex cursor-pointer items-center gap-2 text-sm">
          <input type="checkbox" className="size-4 accent-primary" checked={value.hidden} disabled={disabled} onChange={event => onChange({ ...value, hidden: event.target.checked })} />
          Sembunyikan dari mesin pencari
        </label>
        {error && <p className="text-sm text-destructive">{error}</p>}
      </div>
    </details>
  </CardContent></Card>
}
