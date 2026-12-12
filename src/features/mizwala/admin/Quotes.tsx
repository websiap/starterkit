/** @jsxImportSource react */
// Kutipan: verses, hadith, and sayings for "Kutipan" slides and {quote} (one a day in the running text).
import { useState, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Textarea } from '@/ui/components/textarea'
import { request } from '@/ui/shared'
import { QUOTE_SOURCE_MAX, QUOTE_TEXT_MAX, type QuoteInput } from '../contract'
import type { Quote } from '../lib/info'

const QUOTES = '/api/admin/mizwala/info/quotes'
const EMPTY: QuoteInput = { text: '', source: '', enabled: true }
const failed = (error: unknown) => toast.error(error instanceof Error ? error.message : 'Gagal menyimpan.')

export default function QuotesTab() {
  const list = useQuery<{ quotes: Quote[] }>({ queryKey: [QUOTES] }).data?.quotes
  const [form, setForm] = useState<QuoteInput>(EMPTY)
  const [editing, setEditing] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    try { await request(editing ? `${QUOTES}/${editing}` : QUOTES, editing ? 'PATCH' : 'POST', form); toast.success('Kutipan disimpan.'); setForm(EMPTY); setEditing(null) } catch (error) { failed(error) } finally { setBusy(false) }
  }

  return <div className="space-y-6">
    <Card><CardHeader><CardTitle>{editing ? 'Ubah kutipan' : 'Tambah kutipan'}</CardTitle>
      <CardDescription>Ayat, hadits, atau nasihat. Slide "Kutipan" menampilkan kutipan bergantian; kode <code>{'{quote}'}</code> berganti tiap hari.</CardDescription></CardHeader>
      <CardContent><form onSubmit={submit}><fieldset disabled={busy} className="space-y-3">
        <div className="space-y-1"><Label htmlFor="quote-text">Kutipan</Label><Textarea id="quote-text" required rows={3} maxLength={QUOTE_TEXT_MAX} value={form.text} onChange={e => setForm({ ...form, text: e.target.value })} placeholder="Sebaik-baik manusia adalah yang paling bermanfaat bagi manusia." /></div>
        <div className="space-y-1"><Label htmlFor="quote-source">Sumber</Label><Input id="quote-source" maxLength={QUOTE_SOURCE_MAX} value={form.source} onChange={e => setForm({ ...form, source: e.target.value })} placeholder="HR. Ahmad" /></div>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.enabled} onChange={e => setForm({ ...form, enabled: e.target.checked })} /> Tampilkan</label>
        <div className="flex gap-2"><Button type="submit">{editing ? 'Simpan kutipan' : 'Tambah kutipan'}</Button>{editing && <Button type="button" variant="ghost" onClick={() => { setForm(EMPTY); setEditing(null) }}>Batal</Button>}</div>
      </fieldset></form></CardContent></Card>
    <ul className="divide-y rounded-md border text-sm">{list?.length ? list.map(q => <li key={q.id} className="flex flex-wrap items-center gap-3 px-3 py-2">
      <span className="min-w-0 flex-1">“{q.text}”{q.source && <span className="text-muted-foreground"> · {q.source}</span>}</span>
      {!q.enabled && <Badge variant="outline">Disembunyikan</Badge>}
      <Button variant="ghost" size="sm" onClick={() => { const { id, ...input } = q; setForm(input); setEditing(id) }}>Ubah</Button>
      <Button variant="ghost" size="sm" onClick={() => { if (window.confirm('Hapus kutipan ini?')) void request(`${QUOTES}/${q.id}`, 'DELETE').catch(failed) }}>Hapus</Button>
    </li>) : <li className="px-3 py-3 text-muted-foreground">{list ? 'Belum ada kutipan.' : 'Memuat…'}</li>}</ul>
  </div>
}
