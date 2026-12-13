/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { LINK_LIMITS, type Link } from '@/features/pintaslink/contract'
import { FormSheet } from '@/ui/FormSheet'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { request } from '@/ui/shared'
import { API, useBase, withoutScheme } from './shared'

type Form = { destination: string; code: string; title: string; tags: string }
const fields = (link?: Link): Form => ({ destination: link?.destination ?? '', code: link?.code ?? '', title: link?.title ?? '', tags: link?.tags.join(', ') ?? '' })

/** Creates a link, or edits `link`. Mount it with a `key` per link: the form reads its values once. */
export function LinkSheet({ open, onOpenChange, link, onSaved }: {
  open: boolean
  onOpenChange: (open: boolean) => void
  link?: Link
  onSaved: (link: Link) => void
}) {
  const [initial] = useState(() => fields(link))
  const [form, setForm] = useState(initial)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const base = useBase()
  const { data: known = [] } = useQuery<string[]>({ queryKey: [`${API}/tags`], enabled: open })
  const set = (patch: Partial<Form>) => setForm((current) => ({ ...current, ...patch }))
  const chosen = form.tags.split(',').map((tag) => tag.trim()).filter(Boolean)
  const suggestions = known.filter((tag) => !chosen.some((other) => other.toLowerCase() === tag.toLowerCase())).slice(0, 8)

  async function save() {
    setBusy(true); setError('')
    const body = { destination: form.destination, title: form.title, tags: chosen }
    try {
      onSaved(link ? await request<Link>(`${API}/links/${link.id}`, 'PATCH', body) : await request<Link>(`${API}/links`, 'POST', { ...body, code: form.code }))
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Gagal menyimpan link.') }
    finally { setBusy(false) }
  }

  return <FormSheet open={open} onOpenChange={onOpenChange} busy={busy} dirty={JSON.stringify(form) !== JSON.stringify(initial)} onSubmit={() => void save()}
    title={link ? 'Edit link' : 'Link baru'} submitLabel={busy ? 'Menyimpan…' : link ? 'Simpan' : 'Buat link'}
    description={link ? 'Link pendek dan QR-nya tetap sama; hanya tujuannya yang berubah.' : undefined}>
    {error && <Alert variant="destructive" role="alert"><AlertDescription>{error}</AlertDescription></Alert>}
    <div className="space-y-2">
      <Label htmlFor="link-destination">Alamat tujuan</Label>
      <Input id="link-destination" autoFocus required inputMode="url" autoCapitalize="none" autoComplete="off" maxLength={LINK_LIMITS.destination} placeholder="https://contoh.id/halaman-yang-panjang" value={form.destination} onChange={(event) => set({ destination: event.target.value })} />
    </div>
    <div className="space-y-2">
      <Label htmlFor="link-code">Kode{link ? '' : ' (opsional)'}</Label>
      <div className="flex items-center gap-2">
        <span className="max-w-[50%] shrink-0 truncate text-sm text-muted-foreground">{withoutScheme(base)}/</span>
        <Input id="link-code" disabled={!!link} autoCapitalize="none" autoComplete="off" spellCheck={false} maxLength={LINK_LIMITS.codeMax} placeholder="otomatis" value={form.code} onChange={(event) => set({ code: event.target.value })} aria-describedby="link-code-help" />
      </div>
      <p id="link-code-help" className="text-xs text-muted-foreground">{link ? 'Kode tidak bisa diubah, karena mungkin sudah dibagikan atau dicetak.' : 'Huruf besar dan kecil dianggap sama. Kode tidak bisa diubah setelah dibuat.'}</p>
    </div>
    <div className="space-y-2">
      <Label htmlFor="link-title">Judul (opsional)</Label>
      <Input id="link-title" maxLength={LINK_LIMITS.title} placeholder="Diisi nama situs tujuan bila kosong" value={form.title} onChange={(event) => set({ title: event.target.value })} />
    </div>
    <div className="space-y-2">
      <Label htmlFor="link-tags">Tag (opsional)</Label>
      <Input id="link-tags" autoComplete="off" placeholder="promo, instagram" value={form.tags} onChange={(event) => set({ tags: event.target.value })} aria-describedby="link-tags-help" />
      <p id="link-tags-help" className="text-xs text-muted-foreground">Pisahkan dengan koma, maksimal {LINK_LIMITS.tags}.</p>
      {suggestions.length > 0 && <div className="flex flex-wrap gap-1.5" aria-label="Tag yang pernah dipakai">
        {suggestions.map((tag) => <button key={tag} type="button" className="rounded-full border px-2.5 py-1 text-xs hover:bg-muted" onClick={() => set({ tags: [...chosen, tag].join(', ') })}>+ {tag}</button>)}
      </div>}
    </div>
  </FormSheet>
}
