/** @jsxImportSource react */
// The dialogs of the question page and the profile: edit, delete, close, report, withdraw approval.
import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { Button } from '@/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Textarea } from '@/ui/components/textarea'
import { request } from '@/ui/shared'
import { CLOSE_REASONS, LIMITS, REPORT_REASONS, type EditablePost } from '../contract'
import type { Similar } from '../queries'
import { act } from './act'
import { EditSheet } from './forms'

type Open =
  | { kind: 'remove' | 'removeComment' | 'removeVersion' | 'withdraw'; id: number }
  | { kind: 'edit'; post: EditablePost; createTag: boolean }
  | { kind: 'close'; id: number; title: string }
  | { kind: 'report'; target: { post_id: number } | { comment_id: number } }
let show: (dialog: Open) => void = () => {}
let opener: Element | null = null
export const openDialog = (dialog: Open) => { opener = document.activeElement; show(dialog) }

const CONFIRM = {
  remove: { title: 'Hapus tulisan ini?', description: 'Tulisan tidak akan terlihat lagi. Moderator masih bisa memulihkannya.', label: 'Hapus', run: (id: number) => act(`posts/${id}`, 'DELETE', 'Tulisan dihapus.') },
  removeComment: { title: 'Hapus komentar ini?', description: 'Komentar tidak akan terlihat lagi dan tidak bisa dipulihkan. Moderator masih bisa membacanya, dan bisa menghapusnya permanen.', label: 'Hapus', run: (id: number) => act(`comments/${id}`, 'DELETE', 'Komentar dihapus.') },
  removeVersion: {
    title: 'Hapus versi ini selamanya?', label: 'Hapus selamanya',
    description: 'Judul, isi, dan tag versi ini hilang dari database dan tidak bisa dipulihkan. Versi lain tidak berubah. Siapa yang menghapus dan kapan tetap tercatat. File backup yang sudah ada masih memuatnya.',
    run: (id: number) => act(`mod/revisions/${id}`, 'DELETE', 'Versi dihapus selamanya.'),
  },
  withdraw: { title: 'Cabut persetujuan akun ini?', description: 'Tulisan yang sudah tayang tetap ada. Tulisan berikutnya ditinjau dulu, dan akun ini tidak bisa berkomentar atau memberi suara.', label: 'Cabut persetujuan', run: (id: number) => act(`mod/users/${id}/withdraw`, 'POST', 'Persetujuan dicabut.', {}) },
} as const

export function Dialogs({ onError }: { onError: (error: unknown) => void }) {
  const [open, setOpen] = useState<Open | null>(null)
  useEffect(() => { show = setOpen }, [])
  if (!open) return null
  // The dialogs have no trigger of their own, so the focus goes back by hand.
  const close = () => { setOpen(null); setTimeout(() => { if (opener instanceof HTMLElement) opener.focus({ preventScroll: true }) }) }
  if (open.kind === 'edit') return <EditSheet post={open.post} createTag={open.createTag} onClose={close} />
  if (open.kind === 'close') return <CloseDialog {...open} onClose={close} onError={onError} />
  if (open.kind === 'report') return <ReportDialog target={open.target} onClose={close} onError={onError} />
  const { title, description, label, run } = CONFIRM[open.kind]
  return <ConfirmDialog open onOpenChange={close} title={title} description={description} confirmLabel={label} destructive onConfirm={() => run(open.id)} />
}

function FormDialog({ title, description, submit, onSubmit, onClose, onError, children }: {
  title: string; description: string; submit: string; onSubmit: () => Promise<void>; onClose: () => void; onError: (error: unknown) => void; children: ReactNode
}) {
  const [busy, setBusy] = useState(false)
  async function send(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    try { await onSubmit() } catch (error) { onError(error); setBusy(false) }
  }
  return <Dialog open onOpenChange={next => { if (!next && !busy) onClose() }}><DialogContent>
    <form onSubmit={send} className="grid gap-4">
      <DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>{description}</DialogDescription></DialogHeader>
      {children}
      <DialogFooter><Button type="button" variant="outline" disabled={busy} onClick={onClose}>Batal</Button><Button disabled={busy}>{submit}</Button></DialogFooter>
    </form>
  </DialogContent></Dialog>
}
function ReasonField<K extends string>({ reasons, value, onChange }: { reasons: Record<K, string>; value: K | ''; onChange: (value: K) => void }) {
  return <div className="space-y-2"><Label htmlFor="alasan">Alasan</Label>
    <Select value={value} onValueChange={next => onChange(next as K)}><SelectTrigger id="alasan" className="w-full"><SelectValue placeholder="Pilih alasan" /></SelectTrigger>
      <SelectContent>{Object.entries<string>(reasons).map(([id, label]) => <SelectItem key={id} value={id}>{label}</SelectItem>)}</SelectContent></Select></div>
}

function ReportDialog({ target, onClose, onError }: { target: object; onClose: () => void; onError: (error: unknown) => void }) {
  const [reason, setReason] = useState<keyof typeof REPORT_REASONS | ''>('')
  const [note, setNote] = useState('')
  return <FormDialog title="Laporkan ke moderator" description="Moderator akan memeriksanya. Penulisnya tidak tahu siapa yang melaporkan." submit="Kirim laporan" onClose={onClose} onError={onError}
    onSubmit={() => act('reports', 'POST', 'Laporan terkirim. Terima kasih.', { ...target, reason, note })}>
    <ReasonField reasons={REPORT_REASONS} value={reason} onChange={setReason} />
    <div className="space-y-2"><Label htmlFor="catatan">Keterangan (opsional)</Label><Textarea id="catatan" value={note} maxLength={LIMITS.reportNote} onChange={event => setNote(event.target.value)} /></div>
  </FormDialog>
}

/** Looks for the question this one repeats: by its title's words, or by a pasted link. */
function CloseDialog({ id, title, onClose, onError }: { id: number; title: string; onClose: () => void; onError: (error: unknown) => void }) {
  const [reason, setReason] = useState<keyof typeof CLOSE_REASONS | ''>('')
  const [query, setQuery] = useState(title)
  const [found, setFound] = useState<Similar[]>([])
  const [same, setSame] = useState<number | null>(null)
  const linked = Number(/\/t\/(\d+)/.exec(query)?.[1]) || null
  useEffect(() => {
    if (reason !== 'duplicate' || linked) return
    const timer = setTimeout(() => {
      request<{ items: Similar[] }>(`/api/urunjawab/similar?q=${encodeURIComponent(query)}`).then(({ items }) => setFound(items.filter(item => item.id !== id)), onError)
    }, 300)
    return () => clearTimeout(timer)
  }, [reason, query, linked, id, onError])
  return <FormDialog title="Tutup pertanyaan" description="Pertanyaan tetap bisa dibaca, tetapi tidak menerima jawaban baru." submit="Tutup pertanyaan" onClose={onClose} onError={onError}
    onSubmit={() => act(`questions/${id}/close`, 'POST', 'Pertanyaan ditutup.', { reason, duplicate_of: linked ?? same })}>
    <ReasonField reasons={CLOSE_REASONS} value={reason} onChange={setReason} />
    {reason === 'duplicate' && <fieldset className="min-w-0 space-y-2">
      <Label htmlFor="sama">Pertanyaan yang sama</Label>
      <Input id="sama" value={query} onChange={event => { setQuery(event.target.value); setSame(null) }} placeholder="Cari judulnya atau tempel tautannya" />
      {!linked && (found.length ? <ul className="space-y-1">{found.map(item => <li key={item.id}><label className="flex cursor-pointer items-start gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-accent">
        <input type="radio" name="sama" className="mt-1 accent-primary" checked={same === item.id} onChange={() => setSame(item.id)} /><span className="min-w-0 break-words">{item.title}</span></label></li>)}</ul>
        : <p className="text-sm text-muted-foreground">Belum ada yang mirip. Coba kata lain dari judulnya.</p>)}
    </fieldset>}
  </FormDialog>
}
