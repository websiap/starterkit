/** @jsxImportSource react */
// Tampilan: template, palette, text scale, logo (settings section `tampilan`), and the running text rows.
import { useMemo, useState, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { request } from '@/ui/shared'
import { TICKER_LABEL_MAX, TICKER_TEXT_MAX, type TickerRow } from '../contract'
import { SHORTCODES } from '../lib/ticker'
import type { ScreenSlide } from '../lib/slides'
import SectionForm, { type CustomField } from './SectionForm'
import { PaletteField, TemplateField } from './LookFields'
import TvPreview from './TvPreview'

const TICKER = '/api/admin/mizwala/ticker'
const SHORTCODE_HELP: Record<string, string> = { imam: 'imam sholat yang berlangsung atau berikutnya', muadzin: 'muadzinnya', jumat: 'petugas Jumat terdekat', kas: 'saldo buku kas pertama', quote: 'kutipan, berganti tiap hari' }

function TickerCard() {
  const { data } = useQuery<{ rows: TickerRow[] }>({ queryKey: [TICKER] })
  const [label, setLabel] = useState('')
  const [text, setText] = useState('')
  const [editing, setEditing] = useState<TickerRow | null>(null)
  const [busy, setBusy] = useState(false)
  async function run(action: () => Promise<unknown>, done?: string) {
    setBusy(true)
    try { await action(); if (done) toast.success(done); return true } catch (failure) { toast.error(failure instanceof Error ? failure.message : 'Gagal menyimpan.'); return false } finally { setBusy(false) }
  }
  const add = async (event: FormEvent) => {
    event.preventDefault()
    if (await run(() => request(TICKER, 'POST', { label, text }), 'Baris ditambahkan.')) { setLabel(''); setText('') }
  }
  const save = async (event: FormEvent) => {
    event.preventDefault()
    if (editing && await run(() => request(`${TICKER}/${editing.id}`, 'PATCH', { label: editing.label, text: editing.text, enabled: editing.enabled }), 'Baris disimpan.')) setEditing(null)
  }
  const rows = data?.rows ?? []
  return <Card>
    <CardHeader><CardTitle>Teks berjalan</CardTitle>
      <CardDescription>Baris tampil bergantian di bagian bawah layar. Kode di dalam kurung kurawal diisi otomatis di TV: {SHORTCODES.map(code => <span key={code}><code>{`{${code}}`}</code> {SHORTCODE_HELP[code]}; </span>)}baris yang datanya belum ada tidak ditampilkan. Datanya diisi di <Link className="underline" to="/admin/mizwala/info">Info masjid</Link>.</CardDescription></CardHeader>
    <CardContent className="@container space-y-4">
      <form onSubmit={add}><fieldset disabled={busy} className="grid gap-3 @lg:grid-cols-[180px_1fr_auto] @lg:items-end">
        <div className="space-y-2"><Label htmlFor="ticker-label">Label (boleh kosong)</Label><Input id="ticker-label" maxLength={TICKER_LABEL_MAX} placeholder="Info" value={label} onChange={event => setLabel(event.target.value)} /></div>
        <div className="space-y-2"><Label htmlFor="ticker-text">Teks</Label><Input id="ticker-text" required maxLength={TICKER_TEXT_MAX} placeholder="Kajian rutin setiap Ahad ba'da Subuh" value={text} onChange={event => setText(event.target.value)} /></div>
        <Button type="submit">Tambah</Button>
      </fieldset></form>
      <ul className="divide-y rounded-md border">{rows.length ? rows.map((row, index) => <li key={row.id} className="flex flex-wrap items-center gap-3 px-3 py-2 text-sm">
        {editing?.id === row.id
          ? <form onSubmit={save} className="grid flex-1 gap-2 @lg:grid-cols-[160px_1fr_auto_auto] @lg:items-center">
              <Label htmlFor={`edit-label-${row.id}`} className="sr-only">Label</Label><Input id={`edit-label-${row.id}`} maxLength={TICKER_LABEL_MAX} value={editing.label} onChange={event => setEditing({ ...editing, label: event.target.value })} />
              <Label htmlFor={`edit-text-${row.id}`} className="sr-only">Teks</Label><Input id={`edit-text-${row.id}`} required maxLength={TICKER_TEXT_MAX} value={editing.text} onChange={event => setEditing({ ...editing, text: event.target.value })} />
              <Button type="submit" size="sm" disabled={busy}>Simpan</Button><Button type="button" size="sm" variant="ghost" onClick={() => setEditing(null)}>Batal</Button>
            </form>
          : <>
              <div className="min-w-0 flex-1">{row.label && <strong className="mr-2">{row.label}</strong>}<span className={row.enabled ? '' : 'text-muted-foreground line-through'}>{row.text}</span>{!row.enabled && <Badge variant="outline" className="ml-2">Disembunyikan</Badge>}</div>
              <div className="flex flex-wrap gap-1">
                <Button variant="ghost" size="sm" disabled={busy || index === 0} aria-label={`Naikkan baris ${index + 1}`} onClick={() => void run(() => request(`${TICKER}/${row.id}`, 'PATCH', { move: 'up' }))}>↑</Button>
                <Button variant="ghost" size="sm" disabled={busy || index === rows.length - 1} aria-label={`Turunkan baris ${index + 1}`} onClick={() => void run(() => request(`${TICKER}/${row.id}`, 'PATCH', { move: 'down' }))}>↓</Button>
                <Button variant="ghost" size="sm" disabled={busy} onClick={() => void run(() => request(`${TICKER}/${row.id}`, 'PATCH', { label: row.label, text: row.text, enabled: !row.enabled }), row.enabled ? 'Baris disembunyikan.' : 'Baris ditampilkan.')}>{row.enabled ? 'Sembunyikan' : 'Tampilkan'}</Button>
                <Button variant="ghost" size="sm" disabled={busy} onClick={() => setEditing(row)}>Ubah</Button>
                <Button variant="ghost" size="sm" disabled={busy} onClick={() => void run(() => request(`${TICKER}/${row.id}`, 'DELETE'), 'Baris dihapus.')}>Hapus</Button>
              </div>
            </>}
      </li>) : <li className="px-3 py-2 text-sm text-muted-foreground">Belum ada. Tanpa teks berjalan, TV menampilkan alamat masjid.</li>}</ul>
    </CardContent>
  </Card>
}

export default function DisplayPage() {
  const [values, setValues] = useState<Record<string, unknown> | null>(null)
  const rows = useQuery<{ rows: TickerRow[] }>({ queryKey: [TICKER] }).data?.rows
  const saved = useQuery<{ slides: (ScreenSlide & { enabled: boolean })[] }>({ queryKey: ['/api/admin/mizwala/slides'] }).data?.slides
  const slides = useMemo(() => (saved ?? []).filter(slide => slide.enabled), [saved])
  const ticker = useMemo(() => (rows ?? []).filter(row => row.enabled).map(({ label, text }) => ({ label, text })), [rows])
  const fields: Record<string, CustomField> = {
    'mizwala.template': field => <TemplateField {...field} settings={values} ticker={ticker} slides={slides} />,
    'mizwala.palette': field => <PaletteField {...field} />,
  }
  return <div className="space-y-6">
    <div><p className="mb-2 text-xs font-semibold tracking-widest text-muted-foreground">MIZWALA</p><h1 className="text-3xl font-semibold tracking-tight">Tampilan layar</h1>
      <p className="mt-2 max-w-2xl text-sm text-muted-foreground">Tampilan umum semua TV. Untuk membedakan satu TV, pilih template atau warnanya di <Link className="underline" to="/admin/mizwala/layar">Layar</Link>. Nama dan alamat masjid ada di <Link className="underline" to="/admin/settings">Pengaturan umum</Link>, logo di <Link className="underline" to="/admin/brand">Logo &amp; aplikasi</Link>.</p></div>
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(340px,42%)]">
      <div className="space-y-6"><SectionForm sectionId="tampilan" fields={fields} onValues={setValues} /><TickerCard /><SectionForm sectionId="tidur" /></div>
      <TvPreview settings={values} ticker={ticker} slides={slides} />
    </div>
  </div>
}
