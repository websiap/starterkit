/** @jsxImportSource react */
// The first run (SPEC 4): the school, its first term, and whether to begin empty or with the sample.
import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Input } from '@/ui/components/input'
import { Field, SELECT } from './bits'
import { post } from './school'

/** The term of a date: July to December is the first half of a school year. */
export const termOf = (now: Date) => { const year = now.getFullYear() - (now.getMonth() < 6 ? 1 : 0); return `${year}/${year + 1} ${now.getMonth() < 6 ? 'Genap' : 'Ganjil'}` }

export function FirstRun() {
  const queries = useQueryClient(), [form, setForm] = useState({ school: '', city: '', firstDay: 1, term: termOf(new Date()) }), [busy, setBusy] = useState(false)
  const set = (more: Partial<typeof form>) => setForm(now => ({ ...now, ...more }))
  async function start(sample: boolean) {
    if (!form.school.trim()) return toast.error('Tulis nama sekolah.')
    setBusy(true)
    try { await post('start', null, { ...form, sample }); await queries.invalidateQueries() } catch (error) { toast.error((error as Error).message); setBusy(false) }
  }
  return <div className="mx-auto max-w-xl py-4"><Card><CardHeader><CardTitle><h1 className="text-2xl tracking-tight">Siapkan sekolah</h1></CardTitle><CardDescription>Sekali saja. Semuanya bisa diubah lagi nanti.</CardDescription></CardHeader><CardContent>
    <form className="space-y-4" onSubmit={event => { event.preventDefault(); void start(false) }}>
      <Field label="Nama sekolah">{id => <Input id={id} maxLength={100} autoFocus value={form.school} onChange={event => set({ school: event.target.value })} />}</Field>
      <Field label="Kota">{id => <Input id={id} maxLength={100} value={form.city} onChange={event => set({ city: event.target.value })} />}</Field>
      <Field label="Hari pertama sekolah" hint="Hari yang tampil paling awal di jadwal.">{id => <select id={id} className={`${SELECT} w-full`} value={form.firstDay} onChange={event => set({ firstDay: Number(event.target.value) })}><option value={1}>Senin</option><option value={6}>Sabtu</option><option value={7}>Ahad</option></select>}</Field>
      <Field label="Semester">{id => <Input id={id} maxLength={60} value={form.term} onChange={event => set({ term: event.target.value })} />}</Field>
      <div className="flex flex-col gap-2 border-t pt-4 sm:flex-row"><Button disabled={busy} className="flex-1">Mulai isi data</Button><Button type="button" variant="outline" disabled={busy} className="flex-1" onClick={() => void start(true)}>Coba dengan sekolah contoh</Button></div>
      <p className="text-xs text-muted-foreground">Sekolah contoh punya 6 kelas dan 14 guru dengan nama karangan. Datanya bisa dihapus sekaligus.</p></form></CardContent></Card></div>
}
