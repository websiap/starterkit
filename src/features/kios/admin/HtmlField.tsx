/** @jsxImportSource react */
import { useRef, useState } from 'react'
import { Bold, Heading, ImagePlus, Italic, Link2, List, Loader2 } from 'lucide-react'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Textarea } from '@/ui/components/textarea'
import { uploadImage } from '../app/image'

/** Formatted text as HTML (the text block and a product's description, SPEC 25): buttons put tags around the selection. */
export function HtmlField({ id, value, onChange, onError }: { id: string; value: string; onChange: (value: string) => void; onError: (message: string) => void }) {
  const area = useRef<HTMLTextAreaElement>(null), picker = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  /** The address being typed for "Link", with the selection it is for. */
  const [link, setLink] = useState<{ url: string; from: number; to: number } | null>(null)

  /** Replaces the text from `from` to `to`, and selects the result's inner part so another format can follow. */
  function put(before: string, after: string, from = area.current!.selectionStart, to = area.current!.selectionEnd, inner = area.current!.value.slice(from, to)) {
    const text = area.current!.value
    onChange(text.slice(0, from) + before + inner + after + text.slice(to))
    requestAnimationFrame(() => { area.current?.focus(); area.current?.setSelectionRange(from + before.length, from + before.length + inner.length) })
  }
  function list() {
    const { selectionStart: from, selectionEnd: to, value: text } = area.current!
    const items = text.slice(from, to).split('\n').map((l) => l.trim()).filter(Boolean)
    put('<ul>\n', '\n</ul>', from, to, (items.length ? items : ['']).map((i) => `<li>${i}</li>`).join('\n'))
  }
  function addLink() {
    if (!link) return
    const url = link.url.trim()
    if (!/^https?:\/\/\S+$/i.test(url)) { onError('Alamat link harus diawali http:// atau https://.'); return }
    const text = area.current!.value.slice(link.from, link.to) || url
    put(`<a href="${url.replace(/"/g, '%22')}">`, '</a>', link.from, link.to, text)
    setLink(null)
  }
  async function image(file: File | undefined) {
    if (!file) return
    const { selectionStart: at } = area.current!
    setBusy(true)
    try { put(`<img src="/media/${await uploadImage(file)}" alt="">`, '', at, at, '') } catch (e) { onError(e instanceof Error ? e.message : 'Gagal mengunggah gambar.') } finally {
      setBusy(false)
      if (picker.current) picker.current.value = ''
    }
  }

  const tools = [
    { label: 'Tebal', icon: Bold, run: () => put('<strong>', '</strong>') },
    { label: 'Miring', icon: Italic, run: () => put('<em>', '</em>') },
    { label: 'Judul', icon: Heading, run: () => put('<h3>', '</h3>') },
    { label: 'Daftar', icon: List, run: list },
    { label: 'Link', icon: Link2, run: () => setLink({ url: '', from: area.current!.selectionStart, to: area.current!.selectionEnd }) },
  ]
  return <div className="space-y-2">
    <div role="toolbar" aria-label="Format teks" className="flex flex-wrap gap-1">
      {tools.map(({ label, icon: Icon, run }) => <Button key={label} type="button" variant="outline" size="sm" onClick={run}><Icon />{label}</Button>)}
      <input ref={picker} id={`${id}-image`} type="file" aria-label="Gambar untuk teks" accept="image/jpeg,image/png,image/webp,image/gif" className="sr-only" onChange={(e) => void image(e.target.files?.[0])} />
      <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => picker.current?.click()}>{busy ? <Loader2 className="animate-spin" /> : <ImagePlus />}Sisipkan gambar</Button>
    </div>
    {link && <div className="flex gap-2">
      <Input autoFocus aria-label="Alamat link untuk teks" placeholder="https://" inputMode="url" value={link.url} onChange={(e) => setLink({ ...link, url: e.target.value })}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addLink() } if (e.key === 'Escape') { e.stopPropagation(); setLink(null) } }} />
      <Button type="button" variant="outline" onClick={addLink}>Pasang</Button>
      <Button type="button" variant="ghost" onClick={() => setLink(null)}>Batal</Button>
    </div>}
    <Textarea ref={area} id={id} className="min-h-48 font-mono text-xs" value={value} onChange={(e) => onChange(e.target.value)} />
  </div>
}
