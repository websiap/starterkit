/** @jsxImportSource react */
// "Buat soal dari materi" (SPEC 13): the questions land in the import box, where the teacher checks them before saving.
import { useState, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Loader2, Sparkles } from 'lucide-react'
import { Button } from '@/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Textarea } from '@/ui/components/textarea'
import { request } from '@/ui/shared'
import { AI_TYPES, LIMITS, TYPE_LABELS } from '../../contract'

/** Whether an admin set AI help up; without it no button shows. */
export const useAi = () => useQuery<{ on: boolean }>({ queryKey: ['/api/ujian/ai'], staleTime: 60_000 }).data?.on ?? false

export function Write({ bank, onDone, onClose }: { bank: number; onDone: (text: string) => void; onClose: () => void }) {
  const [material, setMaterial] = useState(''), [count, setCount] = useState('10'), [types, setTypes] = useState<string[]>(['single']), [busy, setBusy] = useState(false), [error, setError] = useState('')
  async function submit(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError('')
    try { onDone((await request<{ text: string }>(`/api/ujian/banks/${bank}/ai`, 'POST', { material, count: Number(count), types })).text); onClose() }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'AI tidak menjawab. Coba lagi, atau isi sendiri.'); setBusy(false) }
  }
  return <Dialog open onOpenChange={open => { if (!open && !busy) onClose() }}><DialogContent className="max-h-[95svh] overflow-y-auto sm:max-w-xl"><DialogHeader><DialogTitle>Buat soal dari materi</DialogTitle><DialogDescription>Materi dikirim ke penyedia AI. Hasilnya masuk ke kotak teks untuk kamu periksa, belum disimpan.</DialogDescription></DialogHeader>
    <form noValidate className="space-y-4" onSubmit={event => void submit(event)}>
      <div className="space-y-2"><Label htmlFor="ai-material">Materi</Label><Textarea id="ai-material" autoFocus className="max-h-72 min-h-40" maxLength={LIMITS.aiMaterial} disabled={busy} placeholder="Tempel ringkasan pelajaran atau bacaan" value={material} onChange={event => setMaterial(event.target.value)} /><p className="text-right text-xs text-muted-foreground tabular-nums">{material.length.toLocaleString('id-ID')} dari {LIMITS.aiMaterial.toLocaleString('id-ID')} karakter</p></div>
      <fieldset className="space-y-2" disabled={busy}><legend className="text-sm font-medium">Tipe soal</legend><div className="grid gap-2 sm:grid-cols-2">{AI_TYPES.map(type => <label key={type} className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-5 accent-primary" checked={types.includes(type)} onChange={event => setTypes(event.target.checked ? [...types, type] : types.filter(other => other !== type))} />{TYPE_LABELS[type]}</label>)}</div></fieldset>
      <div className="space-y-2"><Label htmlFor="ai-count">Jumlah soal</Label><Input id="ai-count" className="w-24" inputMode="numeric" maxLength={2} disabled={busy} value={count} onChange={event => setCount(event.target.value.replace(/\D/g, ''))} /></div>
      {error && <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>}
      <DialogFooter><Button type="button" variant="outline" disabled={busy} onClick={onClose}>Batal</Button><Button type="submit" disabled={busy}>{busy ? <><Loader2 className="animate-spin" />Menulis soal, bisa satu menit…</> : <><Sparkles />Buat soal</>}</Button></DialogFooter>
    </form></DialogContent></Dialog>
}
