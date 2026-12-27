/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ArrowDown, ArrowUp, Copy, Lock, MessageSquareText, Pencil, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Checkbox } from '@/ui/components/checkbox'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Skeleton } from '@/ui/components/skeleton'
import { Switch } from '@/ui/components/switch'
import { Textarea } from '@/ui/components/textarea'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { FormSheet } from '@/ui/FormSheet'
import { RowActions } from '@/ui/RowActions'
import { request } from '@/ui/shared'
import { CHECKED, CHOICE_TYPES, CONDITION_TYPES, DEFAULT_BLOCKING_MESSAGE, QUESTION_TYPES, type AnswerValue, type Question, type QuestionType } from '../answers'
import type { QuestionInput, TicketCategory } from '../contract'
import { EventWorkspace, attempt, useEvent } from './EventWorkspace'
import { errorMessage, useCanManage } from './format'
import { QuestionField } from './QuestionField'
import { useUnsavedForm } from './Unsaved'

/** `/app/acara/:id/pertanyaan` (SPEC: "Pertanyaan pendaftaran"): what checkout asks, once per order or for each attendee. */
export default function QuestionsPage() {
  return <EventWorkspace><Questions /></EventWorkspace>
}

type Editing = { question: Question | null; applies_to: Question['applies_to'] }

function Questions() {
  const event = useEvent()
  const canManage = useCanManage()
  const { data, error } = useQuery<Question[]>({ queryKey: [`/api/acara/${event.id}/pertanyaan`] })
  const { data: categories } = useQuery<TicketCategory[]>({ queryKey: [`/api/acara/${event.id}/tiket`] })
  const [editing, setEditing] = useState<Editing | null>(null)
  const [removing, setRemoving] = useState<Question | null>(null)
  const tickets = categories?.flatMap((c) => c.tickets) ?? []
  const buyerOnly = event.settings.attendee_details === 'buyer'

  const move = (list: Question[], index: number, by: number) => {
    const ids = list.map((q) => q.id)
    const [id] = ids.splice(index, 1)
    ids.splice(index + by, 0, id!)
    void attempt(() => request(`/api/admin/acara/${event.id}/pertanyaan/urutan`, 'POST', { ids }), 'Urutan disimpan.')
  }

  const column = (applies: Question['applies_to'], title: string, hint: string, fixed: string) => {
    const list = (data ?? []).filter((q) => q.applies_to === applies)
    return <section className="space-y-3 rounded-xl border bg-card p-4" aria-label={title}>
      <div className="flex items-start justify-between gap-2">
        <div><h3 className="font-semibold">{title}</h3><p className="text-sm text-muted-foreground">{hint}</p></div>
        {canManage && <Button size="sm" variant="outline" onClick={() => setEditing({ question: null, applies_to: applies })}><Plus />Tambah</Button>}
      </div>
      <p className="flex items-center gap-2 rounded-lg bg-muted/50 px-3 py-2 text-sm text-muted-foreground"><Lock className="size-4 shrink-0" />{fixed}</p>
      {list.length === 0 ? <p className="py-4 text-center text-sm text-muted-foreground">Belum ada pertanyaan.</p>
        : <ul className="divide-y">{list.map((q, index) => <li key={q.id} className="flex items-start gap-2 py-3">
          <div className="min-w-0 flex-1 space-y-1">
            <p className="font-medium">{q.parent_id !== null && <span className="text-muted-foreground">↳ </span>}{q.title}</p>
            <div className="flex flex-wrap gap-1">
              <Badge variant="outline">{QUESTION_TYPES[q.type]}</Badge>
              {q.required && <Badge variant="secondary">Wajib</Badge>}
              {q.hidden_at_checkout && <Badge variant="secondary">Hanya panitia</Badge>}
              {q.blocking_values.length > 0 && <Badge variant="warning">Syarat ikut</Badge>}
              {q.ticket_type_ids && <Badge variant="outline">{q.ticket_type_ids.map((id) => tickets.find((t) => t.id === id)?.name ?? 'Tiket dihapus').join(', ')}</Badge>}
            </div>
            {q.parent_id !== null && <p className="text-xs text-muted-foreground">Muncul jika “{data?.find((p) => p.id === q.parent_id)?.title}” dijawab {q.show_when.join(' / ')}</p>}
          </div>
          {canManage && <div className="flex shrink-0 items-center">
            <Button variant="ghost" size="icon" className="size-8" aria-label={`Naikkan ${q.title}`} disabled={index === 0} onClick={() => move(list, index, -1)}><ArrowUp /></Button>
            <Button variant="ghost" size="icon" className="size-8" aria-label={`Turunkan ${q.title}`} disabled={index === list.length - 1} onClick={() => move(list, index, 1)}><ArrowDown /></Button>
            <RowActions label={`Aksi untuk ${q.title}`} actions={[
              { label: 'Ubah', icon: Pencil, onSelect: () => setEditing({ question: q, applies_to: q.applies_to }) },
              { label: 'Duplikat', icon: Copy, onSelect: () => void attempt(() => request(`/api/admin/acara/${event.id}/pertanyaan/${q.id}/duplikat`, 'POST'), 'Pertanyaan diduplikat.') },
            ]} danger={[{ label: 'Hapus', icon: Trash2, onSelect: () => setRemoving(q) }]} />
          </div>}
        </li>)}</ul>}
    </section>
  }

  return <div className="space-y-6">
    <div className="space-y-1"><h2 className="text-xl font-semibold">Pertanyaan pendaftaran</h2>
      <p className="text-sm text-muted-foreground">Data tambahan yang ditanyakan saat checkout. Jawabannya tampil di pesanan, peserta, dan ekspor CSV.</p></div>

    <label className="flex items-start justify-between gap-4 rounded-xl border bg-card p-4">
      <span><span className="block text-sm font-medium">Pakai data pemesan untuk semua peserta</span>
        <span className="block text-sm text-muted-foreground">Checkout lebih cepat: semua tiket atas nama pemesan. Pertanyaan untuk tiap peserta tetap ditanyakan.</span></span>
      <Switch checked={buyerOnly} disabled={!canManage} onCheckedChange={(v) => void attempt(() => request(`/api/admin/acara/${event.id}`, 'PATCH', { settings: { ...event.settings, attendee_details: v ? 'buyer' : 'per_ticket' } }),
        v ? 'Tiket memakai data pemesan.' : 'Data tiap peserta ditanyakan.')} />
    </label>

    {error && <Alert variant="destructive"><AlertDescription>{error.message}</AlertDescription></Alert>}
    {!data && !error && <Skeleton className="h-60 w-full rounded-xl" />}
    {data && <div className="grid gap-4 lg:grid-cols-2">
      {column('order', 'Ditanyakan sekali per pesanan', 'Dijawab pemesan.', 'Nama, email, dan WhatsApp pemesan selalu ditanyakan.')}
      {column('attendee', 'Ditanyakan untuk tiap peserta', 'Bisa berbeda per jenis tiket.', buyerOnly ? 'Nama peserta memakai nama pemesan.' : 'Nama peserta selalu ditanyakan; email dan WhatsApp opsional.')}
    </div>}
    {data?.length === 0 && <div className="flex items-center gap-3 rounded-lg border border-dashed p-4 text-sm text-muted-foreground"><MessageSquareText className="size-5 shrink-0" />Contoh: ukuran kaos, asal instansi, alergi makanan, atau persetujuan aturan acara.</div>}

    {editing && <QuestionSheet eventId={event.id} editing={editing} questions={data ?? []} tickets={tickets} onClose={() => setEditing(null)} />}
    <ConfirmDialog open={removing !== null} onOpenChange={(o) => { if (!o) setRemoving(null) }} destructive confirmLabel="Hapus"
      title={`Hapus “${removing?.title ?? ''}”?`} description="Pertanyaan lanjutannya dan semua jawaban yang sudah masuk ikut terhapus."
      onConfirm={async () => { if (removing) { await request(`/api/admin/acara/${event.id}/pertanyaan/${removing.id}`, 'DELETE'); toast.success('Pertanyaan dihapus.') } }} />
  </div>
}

const blank = (applies_to: Question['applies_to']): QuestionInput => ({
  applies_to, ticket_type_ids: null, type: 'text', title: '', description: '', options: [], required: false, hidden_at_checkout: false,
  parent_id: null, show_when: [], blocking_values: [], blocking_message: '',
})

function QuestionSheet({ eventId, editing, questions, tickets, onClose }: {
  eventId: number; editing: Editing; questions: Question[]; tickets: { id: number; name: string }[]; onClose: () => void
}) {
  const initial: QuestionInput = editing.question ? (({ id: _id, sort: _sort, ...rest }) => rest)(editing.question) : blank(editing.applies_to)
  const [form, setForm] = useState(initial)
  const [optionsText, setOptionsText] = useState(initial.options.join('\n'))
  const [preview, setPreview] = useState<AnswerValue | undefined>(undefined)
  const [busy, setBusy] = useState(false)
  const set = <K extends keyof QuestionInput>(key: K, value: QuestionInput[K]) => setForm((f) => ({ ...f, [key]: value }))
  const choice = CHOICE_TYPES.includes(form.type)
  const conditionValues = form.type === 'checkbox' ? [CHECKED] : form.options
  const parents = questions.filter((q) => q.applies_to === form.applies_to && q.id !== editing.question?.id && CONDITION_TYPES.includes(q.type))
  const parent = parents.find((q) => q.id === form.parent_id)
  const parentValues = parent ? (parent.type === 'checkbox' ? [CHECKED] : parent.options) : []
  const toggle = (list: string[], value: string, on: boolean) => on ? [...list, value] : list.filter((v) => v !== value)

  async function save() {
    setBusy(true)
    try {
      const body = { ...form, options: choice ? form.options : [], blocking_values: form.blocking_values.filter((v) => conditionValues.includes(v)) }
      const url = editing.question ? `/api/admin/acara/${eventId}/pertanyaan/${editing.question.id}` : `/api/admin/acara/${eventId}/pertanyaan`
      await request(url, editing.question ? 'PUT' : 'POST', body)
      toast.success('Pertanyaan disimpan.'); onClose()
    } catch (failure) { toast.error(errorMessage(failure)) } finally { setBusy(false) }
  }

  const dirty = JSON.stringify(form) !== JSON.stringify(initial)
  useUnsavedForm(dirty, busy)

  return <FormSheet open onOpenChange={(o) => { if (!o) onClose() }} wide dirty={dirty} busy={busy} onSubmit={() => void save()}
    title={editing.question ? 'Ubah pertanyaan' : 'Pertanyaan baru'} description={form.applies_to === 'order' ? 'Ditanyakan sekali per pesanan.' : 'Ditanyakan untuk tiap peserta.'} submitLabel="Simpan">
    <div className="space-y-2 rounded-xl border border-dashed p-4">
      <p className="text-xs font-medium text-muted-foreground">Pratinjau</p>
      {form.title ? <QuestionField question={{ ...form, id: 0, sort: 0 }} id="preview" value={preview} onChange={setPreview} /> : <p className="text-sm text-muted-foreground">Isi pertanyaan untuk melihat pratinjau.</p>}
    </div>

    <div className="space-y-2"><Label htmlFor="q-title">Pertanyaan</Label><Input id="q-title" required autoFocus maxLength={200} placeholder="Ukuran kaos" value={form.title} onChange={(e) => set('title', e.target.value)} /></div>
    <div className="space-y-2"><Label htmlFor="q-desc">Keterangan <span className="font-normal text-muted-foreground">(opsional)</span></Label><Input id="q-desc" maxLength={500} value={form.description} onChange={(e) => set('description', e.target.value)} /></div>
    <div className="space-y-2"><Label htmlFor="q-type">Jenis jawaban</Label>
      <Select value={form.type} onValueChange={(v) => set('type', v as QuestionType)}><SelectTrigger id="q-type" className="w-full sm:w-64"><SelectValue /></SelectTrigger>
        <SelectContent>{(Object.keys(QUESTION_TYPES) as QuestionType[]).map((t) => <SelectItem key={t} value={t}>{QUESTION_TYPES[t]}</SelectItem>)}</SelectContent></Select></div>
    {choice && <div className="space-y-2"><Label htmlFor="q-options">Pilihan</Label>
      <Textarea id="q-options" rows={4} placeholder={'S\nM\nL\nXL'} value={optionsText}
        onChange={(e) => { setOptionsText(e.target.value); set('options', [...new Set(e.target.value.split('\n').map((v) => v.trim()).filter(Boolean))]) }} />
      <p className="text-sm text-muted-foreground">Satu pilihan per baris. Bisa tempel daftar.</p></div>}

    <div className="space-y-3">
      <label className="flex items-center gap-2 text-sm"><Checkbox checked={form.required} onCheckedChange={(v) => set('required', v === true)} />Wajib dijawab</label>
      <label className="flex items-start gap-2 text-sm"><Checkbox checked={form.hidden_at_checkout} onCheckedChange={(v) => set('hidden_at_checkout', v === true)} className="mt-0.5" />
        <span>Sembunyikan di checkout<span className="block text-muted-foreground">Hanya panitia yang mengisi, dari lembar pesanan atau peserta.</span></span></label>
    </div>

    <fieldset className="space-y-2"><legend className="mb-2 text-sm font-medium">Tiket</legend>
      <label className="flex items-center gap-2 text-sm"><Checkbox checked={form.ticket_type_ids === null} onCheckedChange={(v) => set('ticket_type_ids', v === true ? null : [])} />Semua tiket</label>
      {form.ticket_type_ids !== null && <div className="space-y-2 border-l-2 pl-4">
        <p className="text-sm text-muted-foreground">{form.applies_to === 'order' ? 'Ditanyakan jika pesanan berisi salah satu tiket ini.' : 'Ditanyakan untuk peserta dengan tiket ini.'}</p>
        {tickets.map((t) => <label key={t.id} className="flex items-center gap-2 text-sm"><Checkbox checked={form.ticket_type_ids!.includes(t.id)}
          onCheckedChange={(v) => set('ticket_type_ids', v === true ? [...form.ticket_type_ids!, t.id] : form.ticket_type_ids!.filter((id) => id !== t.id))} />{t.name}</label>)}
      </div>}
    </fieldset>

    <fieldset className="space-y-2"><legend className="mb-2 text-sm font-medium">Pertanyaan lanjutan</legend>
      {parents.length === 0 ? <p className="text-sm text-muted-foreground">Butuh pertanyaan pilihan atau kotak centang lain di kolom ini.</p> : <>
        <Select value={form.parent_id === null ? 'none' : String(form.parent_id)} onValueChange={(v) => { set('parent_id', v === 'none' ? null : Number(v)); set('show_when', []) }}>
          <SelectTrigger className="w-full" aria-label="Pertanyaan induk"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="none">Selalu tampil</SelectItem>{parents.map((q) => <SelectItem key={q.id} value={String(q.id)}>Hanya jika “{q.title}” dijawab…</SelectItem>)}</SelectContent>
        </Select>
        {parent && <div className="space-y-1.5 border-l-2 pl-4">{parentValues.map((v) => <label key={v} className="flex items-center gap-2 text-sm">
          <Checkbox checked={form.show_when.includes(v)} onCheckedChange={(on) => set('show_when', toggle(form.show_when, v, on === true))} />{v}</label>)}</div>}
      </>}
    </fieldset>

    {CONDITION_TYPES.includes(form.type) && conditionValues.length > 0 && <fieldset className="space-y-2"><legend className="mb-2 text-sm font-medium">Syarat ikut</legend>
      <p className="text-sm text-muted-foreground">Jawaban yang menolak pendaftaran. Pembeli tidak bisa melanjutkan.</p>
      {conditionValues.map((v) => <label key={v} className="flex items-center gap-2 text-sm"><Checkbox checked={form.blocking_values.includes(v)}
        onCheckedChange={(on) => set('blocking_values', toggle(form.blocking_values, v, on === true))} />{form.type === 'checkbox' ? 'Dicentang' : v}</label>)}
      {form.blocking_values.length > 0 && <Input aria-label="Pesan penolakan" maxLength={300} placeholder={DEFAULT_BLOCKING_MESSAGE} value={form.blocking_message} onChange={(e) => set('blocking_message', e.target.value)} />}
    </fieldset>}
  </FormSheet>
}
