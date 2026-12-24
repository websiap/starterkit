/** @jsxImportSource react */
// One question in a sheet over the list, with what participants will see beside it (SPEC 6).
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ChevronDown, ChevronUp, Loader2, Pencil, Plus, SquarePen, Upload, X } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/ui/components/sheet'
import { Switch } from '@/ui/components/switch'
import { Textarea } from '@/ui/components/textarea'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { request, useUnsaved } from '@/ui/shared'
import { cn } from '@/ui/utils'
import { LIMITS, TYPE_LABELS, type BankPage, type BankPassage, type Clip, type ExamQuestion } from '../../contract'
import { showQuestion } from '../../paper'
import { blankMarks, cleanTag, renumberBlanks } from '../../question'
import { ClipPlayer } from '../question/ClipPlayer'
import { Clips, ClipsContext } from '../question/clips'
import { QuestionView } from '../question/QuestionView'
import { FileUrl, RichText } from '../question/RichText'
import { failed } from './Ask'
import { Fields } from './Fields'
import { PassageForm } from './Passages'
import { NoFiles, TextArea, useFiles } from './TextArea'
import { newDraft, type Draft } from './types'
import { megabytes, uploadFile } from './upload'

const EXTRAS = { tags: 'Tag', passage: 'Bacaan', audio: 'Audio', explanation: 'Pembahasan' } as const
type Extra = keyof typeof EXTRAS
const filled = (draft: Draft): Extra[] => [...(draft.tags.length ? ['tags' as const] : []), ...(draft.passage_id ? ['passage' as const] : []), ...(draft.audio_id ? ['audio' as const] : []), ...(draft.explanation ? ['explanation' as const] : [])]

type Props = { page: BankPage; start: Draft; number: number | null; onClose: () => void
  /** Opens the question beside this one, or null at the end of the list. */
  step: (by: 1 | -1) => (() => void) | null; onNew: (draft: Draft) => void
  /** For a question that is not in the bank yet (import): takes it instead of saving it. */
  keep?: (draft: Draft) => void }
export function Editor({ page, start, number, onClose, step, onNew, keep }: Props) {
  const { bank } = page, mine = bank.mine
  const [draft, setDraft] = useState(start), [shown, setShown] = useState<Extra[]>(() => filled(start)), [tab, setTab] = useState<'edit' | 'view'>(mine ? 'edit' : 'view'), [leaving, setLeaving] = useState<(() => void) | null>(null)
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), dirty = useMemo(() => JSON.stringify(draft) !== JSON.stringify(start), [draft, start])
  const change = (patch: Partial<Draft>) => { setDraft(now => ({ ...now, ...patch })); setError('') }
  const fileUrl = useMemo(() => (id: string) => `/api/ujian/banks/${bank.id}/files/${id}`, [bank.id]), clips = useMemo(() => new Clips(fileUrl), [fileUrl])
  useEffect(() => { clips.open(); return clips.close }, [clips])
  useUnsaved(dirty, busy)
  const guard = (action: () => void) => { if (busy) return; if (dirty) setLeaving(() => action); else action() }
  /** The body, with its blanks numbered in reading order and a row for each. */
  const write = (body: string, tidy: boolean) => {
    if (draft.type !== 'blank') return change({ body })
    if (tidy) { const next = renumberBlanks(body, draft.content.blanks); return change({ body: next.body, content: { blanks: next.blanks } }) }
    const count = Math.min(10, Math.max(0, ...blankMarks(body)))
    change({ body, content: { blanks: Array.from({ length: Math.max(count, 0) }, (_, i) => draft.content.blanks[i] ?? []) } })
  }
  async function save(more = false) {
    setBusy(true); setError('')
    const { id, ...body } = draft.type === 'blank' ? { ...draft, ...renumberFor(draft) } : draft
    if (keep) return keep(body as Draft)
    try {
      await request(`/api/ujian/banks/${bank.id}/questions${id ? `/${id}` : ''}`, id ? 'PUT' : 'POST', body)
      toast.success('Soal disimpan.')
      if (more) onNew({ ...newDraft(draft.type), passage_id: draft.passage_id, tags: draft.tags }); else onClose()
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Gagal menyimpan.'); setTab('edit'); setBusy(false) }
  }
  const nav = (by: 1 | -1, icon: ReactNode, label: string) => { const go = step(by); return <Button type="button" variant="ghost" size="icon" aria-label={label} disabled={!go} onClick={() => go && guard(go)}>{icon}</Button> }
  const passage = page.passages.find(item => item.id === draft.passage_id)
  return <FileUrl value={fileUrl}><ClipsContext value={clips}>
    <Sheet open onOpenChange={open => { if (!open) guard(onClose) }}><SheetContent showCloseButton={false} className="w-full gap-0 p-0 sm:max-w-none lg:max-w-5xl">
      <header className="flex items-center gap-1 border-b p-4"><div className="min-w-0 flex-1"><SheetTitle>{number ? `Soal ${number}` : 'Soal baru'}</SheetTitle><SheetDescription>{TYPE_LABELS[draft.type]}</SheetDescription></div>
        {draft.id !== null && <>{nav(-1, <ChevronUp />, 'Soal sebelumnya')}{nav(1, <ChevronDown />, 'Soal berikutnya')}</>}<Button type="button" variant="ghost" size="icon" aria-label="Tutup" onClick={() => guard(onClose)}><X /></Button></header>
      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain p-4 lg:p-6">
        <div role="tablist" className="grid grid-cols-2 rounded-lg bg-muted p-1 lg:hidden">{([['edit', mine ? 'Tulis' : 'Isi dan kunci'], ['view', 'Lihat hasil']] as const).map(([key, label]) => <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => setTab(key)} className={cn('h-9 rounded-md text-sm font-medium', tab === key ? 'bg-background shadow-xs' : 'text-muted-foreground')}>{label}</button>)}</div>
        <div className="grid gap-6 lg:grid-cols-2 lg:items-start">
          <fieldset disabled={!mine || busy} className={cn('min-w-0 space-y-5 lg:block', tab === 'view' && 'hidden')}>
            <div className="space-y-2"><Label htmlFor="question-body">Pertanyaan</Label>
              <TextArea id="question-body" maxLength={LIMITS.body} value={draft.body} onChange={body => write(body, false)} onBlur={() => { if (mine && draft.type === 'blank') write(draft.body, true) }}
                extra={insert => draft.type === 'blank' && <Button type="button" variant="ghost" size="sm" onClick={() => insert(`[[${Math.max(0, ...blankMarks(draft.body)) + 1}]]`)}><SquarePen />Bagian kosong</Button>} /></div>
            <Fields draft={draft} set={content => change({ content })} />
            <div className="space-y-4 border-t pt-4">
              <div className="flex flex-wrap items-center gap-2"><Label htmlFor="question-points">Poin</Label><Input id="question-points" type="number" min={1} max={100} className="mr-2 w-20 bg-card" value={Number.isNaN(draft.points) ? '' : draft.points} onChange={event => change({ points: event.target.valueAsNumber })} />
                {mine && (Object.keys(EXTRAS) as Extra[]).filter(key => !shown.includes(key) && !(keep && (key === 'passage' || key === 'audio'))).map(key => <Button key={key} type="button" variant="ghost" size="sm" className="text-muted-foreground" onClick={() => setShown([...shown, key])}><Plus />{EXTRAS[key]}</Button>)}</div>
              {shown.includes('tags') && <Part name="tags" onRemove={() => { setShown(shown.filter(key => key !== 'tags')); change({ tags: [] }) }}><Tags tags={draft.tags} onChange={tags => change({ tags })} /></Part>}
              {shown.includes('passage') && <Part name="passage" onRemove={() => { setShown(shown.filter(key => key !== 'passage')); change({ passage_id: null }) }}><PassagePick page={page} id={draft.passage_id} onChange={passage_id => change({ passage_id })} /></Part>}
              {shown.includes('audio') && <Part name="audio" onRemove={() => { setShown(shown.filter(key => key !== 'audio')); change({ audio_id: null, audio_plays: 0 }) }}><AudioPick clips={page.clips} id={draft.audio_id} plays={draft.audio_plays} onChange={change} /></Part>}
              {shown.includes('explanation') && <Part name="explanation" onRemove={() => { setShown(shown.filter(key => key !== 'explanation')); change({ explanation: '' }) }}><Textarea id="question-explanation" className="bg-card" maxLength={LIMITS.explanation} value={draft.explanation} onChange={event => change({ explanation: event.target.value })} /><p className="text-xs text-muted-foreground">Tampil bersama kunci saat hasil diumumkan.</p></Part>}
              <NoFiles />
            </div>
          </fieldset>
          <section aria-label="Yang dilihat peserta" className={cn('min-w-0 space-y-2 lg:sticky lg:top-0 lg:block', tab === 'edit' && 'hidden')}><h3 className="text-sm font-medium text-muted-foreground">Yang dilihat peserta</h3>
            <div className="rounded-xl border bg-background p-4">{passage && <div className="mb-4 max-h-56 overflow-y-auto rounded-lg border bg-card p-3 text-sm leading-relaxed"><RichText text={passage.body} /></div>}<Preview draft={draft} /></div>
            <p className="text-xs text-muted-foreground">Boleh dicoba dijawab. Tidak ada yang disimpan.</p></section>
        </div>
      </div>
      <footer className="space-y-3 border-t p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">{error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <div className="flex flex-wrap items-center gap-2">{mine ? <>{keep && <span className="mr-auto" />}<label hidden={!!keep} className="mr-auto flex items-center gap-2 text-sm"><Switch checked={draft.active} onCheckedChange={active => change({ active })} />Aktif</label>
          {draft.id === null && !keep ? <Button type="button" variant="outline" disabled={busy} onClick={() => void save(true)}>Simpan, tambah lagi</Button> : <Button type="button" variant="outline" disabled={busy} onClick={() => guard(onClose)}>Batal</Button>}<Button type="button" disabled={busy} onClick={() => void save()}>{busy ? 'Menyimpan…' : 'Simpan'}</Button></>
          : <Button type="button" variant="outline" className="ml-auto" onClick={onClose}>Tutup</Button>}</div></footer>
    </SheetContent></Sheet>
    <ConfirmDialog open={leaving !== null} onOpenChange={open => { if (!open) setLeaving(null) }} title="Buang perubahan?" description="Perubahan pada soal ini belum disimpan." confirmLabel="Buang" cancelLabel="Lanjut mengubah" destructive onConfirm={() => leaving?.()} />
  </ClipsContext></FileUrl>
}
const renumberFor = (draft: Draft) => { const { body, blanks } = renumberBlanks(draft.body, draft.content.blanks); return { body, content: { blanks } } }

function Part({ name, onRemove, children }: { name: Extra; onRemove: () => void; children: ReactNode }) {
  return <div className="space-y-2"><div className="flex items-center justify-between"><Label htmlFor={`question-${name}`}>{EXTRAS[name]}</Label><Button type="button" variant="ghost" size="icon" className="size-7" aria-label={`Hapus ${EXTRAS[name].toLowerCase()}`} onClick={onRemove}><X /></Button></div>{children}</div>
}

/** The question as the exam draws it, before it is saved. */
function Preview({ draft }: { draft: Draft }) {
  const [answer, setAnswer] = useState<unknown>(undefined), [played, setPlayed] = useState(0)
  const shape = `${draft.type}/${Object.values(draft.content).map(part => Array.isArray(part) ? part.length : '').join()}`
  useEffect(() => setAnswer(undefined), [shape])
  useEffect(() => setPlayed(0), [draft.audio_id, draft.audio_plays])
  const question = showQuestion({ ...draft, id: draft.id ?? 0, position: 0 } as unknown as ExamQuestion, 'lihat', false)
  return <>{draft.audio_id && <ClipPlayer key={draft.audio_id} id={draft.audio_id} limit={draft.audio_plays} played={played} onPlay={() => setPlayed(played + 1)} />}
    {draft.body.trim() ? <QuestionView question={question} answer={answer} onChange={setAnswer} /> : <p className="py-6 text-center text-sm text-muted-foreground">Tulis pertanyaannya dulu.</p>}</>
}

export function Tags({ tags, onChange }: { tags: string[]; onChange: (tags: string[]) => void }) {
  const [text, setText] = useState(''), { data } = useQuery<{ tags: string[] }>({ queryKey: ['/api/ujian/tags'], staleTime: 60_000 })
  const add = (typed: string) => {
    const fresh = typed.split(',').map(cleanTag).filter(tag => tag && !tags.includes(tag))
    if (fresh.some(tag => tag.length > 30)) return failed(new Error('Tag paling panjang 30 karakter.'))
    if (new Set([...tags, ...fresh]).size > 5) return failed(new Error('Paling banyak 5 tag untuk satu soal.'))
    if (fresh.length) onChange([...new Set([...tags, ...fresh])])
    setText('')
  }
  return <div className="space-y-2">{tags.length > 0 && <div className="flex flex-wrap gap-1.5">{tags.map(tag => <Badge key={tag} variant="secondary" className="h-7 gap-1 pr-1 font-normal">{tag}<button type="button" className="rounded p-0.5 hover:bg-foreground/10" aria-label={`Lepas tag ${tag}`} onClick={() => onChange(tags.filter(other => other !== tag))}><X className="size-3.5" /></button></Badge>)}</div>}
    {tags.length < 5 && <Input id="question-tags" className="bg-card" list="known-tags" placeholder="Misalnya aljabar, mudah" autoComplete="off" value={text}
      onChange={event => { const { value } = event.target; if (value.endsWith(',') || (data?.tags.includes(value) && !('inputType' in event.nativeEvent && String((event.nativeEvent as InputEvent).inputType).startsWith('insertText')))) add(value); else setText(value) }}
      onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); add(text) } }} onBlur={() => { if (text.trim()) add(text) }} />}
    <datalist id="known-tags">{data?.tags.filter(tag => !tags.includes(tag)).map(tag => <option key={tag} value={tag} />)}</datalist></div>
}

const select = 'h-9 w-full min-w-0 rounded-md border border-input bg-card px-3 text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50'
function PassagePick({ page, id, onChange }: { page: BankPage; id: number | null; onChange: (id: number | null) => void }) {
  const [form, setForm] = useState<BankPassage | 'new' | null>(null), [made, setMade] = useState<BankPassage[]>([])
  const list = [...page.passages, ...made.filter(passage => !page.passages.some(other => other.id === passage.id))], now = list.find(passage => passage.id === id)
  return <div className="flex flex-wrap gap-2"><select id="question-passage" className={`${select} flex-1`} value={id ?? ''} onChange={event => onChange(event.target.value ? Number(event.target.value) : null)}><option value="">Pilih bacaan…</option>{list.map(passage => <option key={passage.id} value={passage.id}>{passage.title}</option>)}</select>
    {now && <Button type="button" variant="outline" onClick={() => setForm(now)}><Pencil />Ubah</Button>}<Button type="button" variant="outline" onClick={() => setForm('new')}><Plus />Baru</Button>
    {form && <PassageForm bank={page.bank.id} passage={form === 'new' ? null : form} onClose={() => setForm(null)} onSaved={passage => { setMade([...made.filter(other => other.id !== passage.id), passage]); onChange(passage.id) }} />}</div>
}

function AudioPick({ clips, id, plays, onChange }: { clips: Clip[]; id: string | null; plays: number; onChange: (patch: Partial<Draft>) => void }) {
  const [made, setMade] = useState<Clip[]>([]), [busy, setBusy] = useState(false), picker = useRef<HTMLInputElement>(null), on = useFiles()
  const list = [...clips, ...made], now = list.find(clip => clip.id === id)
  async function add(file: File) { setBusy(true); try { const clip = await uploadFile('audio', file); setMade(now => [...now, clip]); onChange({ audio_id: clip.id }) } catch (error) { failed(error) } finally { setBusy(false) } }
  return <div className="space-y-2">
    <div className="flex flex-wrap gap-2">{(list.length > 0 || id) && <select id="question-audio" className={`${select} flex-1`} value={id ?? ''} onChange={event => onChange({ audio_id: event.target.value || null })}><option value="">Pilih audio di bank ini…</option>{id && !now && <option value={id}>Audio soal ini</option>}{list.map(clip => <option key={clip.id} value={clip.id}>{clip.name || 'Audio'} ({megabytes(clip.size)})</option>)}</select>}
      {on && <Button type="button" variant="outline" disabled={busy} onClick={() => picker.current?.click()}>{busy ? <Loader2 className="animate-spin" /> : <Upload />}{busy ? 'Mengunggah…' : 'Unggah MP3 atau M4A'}</Button>}
      <input ref={picker} type="file" accept="audio/mpeg,audio/mp4,audio/x-m4a,.mp3,.m4a" hidden onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; if (file) void add(file) }} /></div>
    {now && now.size > 3 * 1024 * 1024 && <p className="text-xs text-muted-foreground">Audio ini {megabytes(now.size)} dan diunduh setiap peserta. Di Wi-Fi yang ramai, berkas di bawah 3 MB lebih lancar.</p>}
    <label className="flex items-center gap-2 text-sm"><span className="shrink-0">Batas putar</span><select className={`${select} w-auto`} value={plays} onChange={event => onChange({ audio_plays: Number(event.target.value) })}><option value={0}>Tanpa batas</option>{[1, 2, 3, 4, 5].map(n => <option key={n} value={n}>{n} kali</option>)}</select></label>
  </div>
}
