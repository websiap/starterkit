/** @jsxImportSource react */
// The shared texts of one bank (SPEC 6).
import { useState } from 'react'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/ui/components/sheet'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { FormSheet } from '@/ui/FormSheet'
import { request } from '@/ui/shared'
import type { BankPage, BankPassage } from '../../contract'
import { BriefText } from '../question/RichText'
import { TextArea } from './TextArea'

export function PassageList({ page, open, onClose }: { page: BankPage; open: boolean; onClose: () => void }) {
  const [form, setForm] = useState<BankPassage | 'new' | null>(null), [removing, setRemoving] = useState<BankPassage | null>(null), { mine } = page.bank
  return <>
    <Sheet open={open} onOpenChange={next => { if (!next) onClose() }}><SheetContent className="w-full gap-0 p-0 sm:max-w-xl">
      <SheetHeader className="border-b pr-14"><SheetTitle>Bacaan</SheetTitle><SheetDescription>Teks yang dipakai bersama oleh beberapa soal.</SheetDescription></SheetHeader>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
        {!page.passages.length && <p className="py-6 text-center text-sm text-muted-foreground">Belum ada bacaan.</p>}
        {page.passages.map(passage => { const n = page.questions.filter(question => question.passage_id === passage.id).length; return <article key={passage.id} className="space-y-2 rounded-lg border p-3">
          <h3 className="font-medium">{passage.title}</h3><p className="line-clamp-2 text-sm text-muted-foreground"><BriefText text={passage.body} /></p>
          <div className="flex items-center gap-1"><span className="flex-1 text-xs text-muted-foreground">{n ? `Dipakai ${n} soal` : 'Belum dipakai'}</span>
            {mine && <><Button variant="ghost" size="sm" onClick={() => setForm(passage)}><Pencil />Ubah</Button><Button variant="ghost" size="sm" onClick={() => n ? toast.error(`Bacaan ini masih dipakai ${n} soal.`) : setRemoving(passage)}><Trash2 />Hapus</Button></>}</div>
        </article> })}
      </div>
      {mine && <div className="border-t p-4"><Button className="w-full" onClick={() => setForm('new')}><Plus />Tambah bacaan</Button></div>}
    </SheetContent></Sheet>
    {form && <PassageForm bank={page.bank.id} passage={form === 'new' ? null : form} onClose={() => setForm(null)} />}
    <ConfirmDialog open={removing !== null} onOpenChange={next => { if (!next) setRemoving(null) }} destructive title={`Hapus bacaan ${removing?.title}?`} confirmLabel="Hapus" onConfirm={async () => { await request(`/api/ujian/banks/${page.bank.id}/passages/${removing!.id}`, 'DELETE'); toast.success('Bacaan dihapus.') }} />
  </>
}

export function PassageForm({ bank, passage, onClose, onSaved }: { bank: number; passage: BankPassage | null; onClose: () => void; onSaved?: (passage: BankPassage) => void }) {
  const first = { title: passage?.title ?? '', body: passage?.body ?? '' }, [value, setValue] = useState(first), [busy, setBusy] = useState(false), [error, setError] = useState('')
  async function save() {
    setBusy(true); setError('')
    try {
      const { id } = await request<{ id: number }>(`/api/ujian/banks/${bank}/passages${passage ? `/${passage.id}` : ''}`, passage ? 'PUT' : 'POST', value)
      toast.success('Bacaan disimpan.'); onSaved?.({ id, ...value }); onClose()
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Gagal menyimpan.'); setBusy(false) }
  }
  return <FormSheet open onOpenChange={open => { if (!open) onClose() }} title={passage ? 'Ubah bacaan' : 'Bacaan baru'} description="Diubah sekali, berlaku untuk semua soal yang memakainya." dirty={value.title !== first.title || value.body !== first.body} busy={busy} onSubmit={() => void save()} wide>
    <div className="space-y-2"><Label htmlFor="passage-title">Judul</Label><Input id="passage-title" autoFocus maxLength={100} value={value.title} onChange={event => setValue({ ...value, title: event.target.value })} /><p className="text-xs text-muted-foreground">Untuk kamu dan pengajar lain. Peserta tidak melihatnya.</p></div>
    <div className="space-y-2"><Label htmlFor="passage-body">Isi</Label><TextArea id="passage-body" className="min-h-72" maxLength={20_000} value={value.body} onChange={body => setValue(now => ({ ...now, body }))} /></div>
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
  </FormSheet>
}
