/** @jsxImportSource react */
// `/app/soal/<id>`: one bank's questions, with search, tags, order, and several at once (SPEC 6).
import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ArrowDown, ArrowUp, BookOpen, Copy, Eye, EyeOff, FileUp, Library, Plus, Tag, Trash2 } from 'lucide-react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { toast } from 'sonner'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { Skeleton } from '@/ui/components/skeleton'
import { Switch } from '@/ui/components/switch'
import { EmptyState, PageHeader } from '@/ui/page'
import { RowActions } from '@/ui/RowActions'
import { request } from '@/ui/shared'
import { cn } from '@/ui/utils'
import { TYPES, TYPE_LABELS, type BankPage, type BankQuestion } from '../../contract'
import { BriefText } from '../question/RichText'
import { AskDelete, failed, type Asking } from './Ask'
import { Editor, Tags } from './Editor'
import { PassageList } from './Passages'
import { TYPE_ICONS, draftOf, join, newDraft, usedText, type Draft } from './types'

export default function Bank() {
  const { bank } = useParams(), { data, error } = useQuery<BankPage>({ queryKey: [`/api/ujian/banks/${bank}`] })
  if (error) return <EmptyState icon={Library} title={error.message} description="Bank ini mungkin sudah dihapus, atau tidak dibagikan kepadamu." />
  return data ? <Page key={data.bank.id} page={data} /> : <div className="space-y-3"><Skeleton className="h-10 w-64" /><Skeleton className="h-64" /></div>
}

function Page({ page }: { page: BankPage }) {
  const { bank, questions } = page, { mine } = bank, path = `/api/ujian/banks/${bank.id}`, navigate = useNavigate()
  const [query, setQuery] = useState(''), [tag, setTag] = useState<string | null>(null), [picked, setPicked] = useState<Set<number> | null>(null), [dialog, setDialog] = useState<'types' | 'tags' | 'passages' | null>(null)
  const [editing, setEditing] = useState<{ key: number; draft: Draft } | null>(null), [asking, setAsking] = useState<Asking | null>(null), [adding, setAdding] = useState<string[]>([]), [dragged, setDragged] = useState<number | null>(null)
  const tags = useMemo(() => { const count = new Map<string, number>(); for (const question of questions) for (const name of question.tags) count.set(name, (count.get(name) ?? 0) + 1); return [...count].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])) }, [questions])
  const words = query.trim().toLowerCase(), seen = questions.filter(question => (!tag || question.tags.includes(tag)) && (!words || `${question.body} ${question.tags.join(' ')} ${JSON.stringify(question.content)}`.toLowerCase().includes(words)))
  const free = mine && !picked && seen.length === questions.length
  const edit = (draft: Draft) => setEditing({ key: Date.now(), draft })
  const beside = (by: 1 | -1) => { const at = seen.findIndex(question => question.id === editing?.draft.id), next = at < 0 ? undefined : seen[at + by]; return next ? () => edit(draftOf(next)) : null }
  const move = (id: number, to: number) => void request(`${path}/questions/${id}`, 'PATCH', { to }).catch(failed)
  const switchTo = async (list: BankQuestion[], active: boolean) => {
    await request(`${path}/questions`, 'PATCH', { ids: list.map(question => question.id), active })
    const what = list.length === 1 ? 'Soal' : `${list.length} soal`
    toast.success(`${what} ${active ? 'diaktifkan' : 'dinonaktifkan'}.`, { description: active ? undefined : usedText(join(list.map(question => question.used)), 'Masih dipakai di ujian yang belum terbit') || undefined })
    setPicked(null)
  }
  const remove = (question: BankQuestion) => setAsking({
    title: 'Hapus soal ini?', text: `Ujian yang sudah terbit tidak berubah. ${usedText(question.used, 'Soalnya juga hilang dari ujian yang belum terbit')} Kalau hanya belum mau dipakai, nonaktifkan saja.`,
    off: question.active ? () => switchTo([question], false) : undefined, remove: async () => { await request(`${path}/questions/${question.id}`, 'DELETE'); toast.success('Soal dihapus.') },
  })
  const chosen = questions.filter(question => picked?.has(question.id)), add = <Button onClick={() => setDialog('types')}><Plus />Tambah soal</Button>
  return <div className="space-y-5">
    <PageHeader back={{ to: '/app/soal', label: 'Semua bank' }} title={bank.name} description={[`${questions.length} soal`, bank.subject].filter(Boolean).join(' · ')} actions={mine ? <>
      <Button variant="outline" onClick={() => setDialog('passages')}><BookOpen />Bacaan{page.passages.length > 0 && ` (${page.passages.length})`}</Button><Button asChild variant="outline"><Link to={`/app/soal/${bank.id}/impor`}><FileUp />Impor</Link></Button>{questions.length > 0 && add}</>
      : <Button variant="outline" onClick={() => void request<{ id: number }>(`${path}/copy`, 'POST', {}).then(({ id }) => { toast.success('Bank disalin.'); navigate(`/app/soal/${id}`) }, failed)}><Copy />Salin jadi milikku</Button>} />
    {!bank.active && <div className="flex flex-wrap items-center gap-2 rounded-lg bg-muted px-4 py-3 text-sm"><span className="flex-1">Bank ini nonaktif. Soalnya tidak ditawarkan untuk ujian baru.</span>{mine && <Button variant="outline" size="sm" onClick={() => void request(path, 'PUT', { active: true }).catch(failed)}>Aktifkan lagi</Button>}</div>}
    {!mine && <p className="rounded-lg bg-muted px-4 py-3 text-sm">Milik {bank.owner || 'akun yang dihapus'}. Kamu bisa melihat dan memakai soalnya. Untuk mengubahnya, salin dulu.</p>}
    {!questions.length ? <EmptyState icon={Library} title="Bank ini belum punya soal." description={mine ? 'Punya soal di Word atau Excel? Impor saja, lalu periksa hasilnya. Atau tulis satu per satu.' : undefined} action={mine && add} /> : <>
      <div className="space-y-3"><div className="flex gap-2"><Input className="max-w-sm bg-card" placeholder="Cari soal" aria-label="Cari soal" value={query} onChange={event => setQuery(event.target.value)} />{mine && <Button variant="outline" className="ml-auto" onClick={() => setPicked(picked ? null : new Set())}>{picked ? 'Batal memilih' : 'Pilih'}</Button>}</div>
        <TagChips tags={tags} tag={tag} onChange={setTag} /></div>
      {seen.length < questions.length && <p className="text-sm text-muted-foreground">{seen.length} dari {questions.length} soal</p>}
      {!seen.length ? <EmptyState title="Tidak ada soal yang cocok." action={<Button variant="outline" onClick={() => { setQuery(''); setTag(null) }}>Tampilkan semua</Button>} /> : <ol className="divide-y rounded-xl border bg-card">{seen.map(question => { const at = questions.indexOf(question), n = at + 1; return <li key={question.id} draggable={free} onDragStart={() => setDragged(question.id)} onDragEnd={() => setDragged(null)} onDragOver={event => { if (dragged !== null) event.preventDefault() }} onDrop={event => { event.preventDefault(); if (dragged !== null && dragged !== question.id) move(dragged, at); setDragged(null) }}
        className={cn('flex items-start gap-2 p-3 sm:gap-3 sm:p-4', dragged === question.id && 'opacity-50')}>
        {picked ? <input type="checkbox" className="mt-1 ml-1 size-5 shrink-0 accent-primary" aria-label={`Pilih soal ${n}`} checked={picked.has(question.id)} onChange={event => { const next = new Set(picked); if (event.target.checked) next.add(question.id); else next.delete(question.id); setPicked(next) }} /> : <span className="w-6 shrink-0 pt-0.5 text-right text-sm text-muted-foreground tabular-nums">{n}</span>}
        <button type="button" className={cn('min-w-0 flex-1 space-y-1.5 rounded text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50', !question.active && 'opacity-55')} onClick={() => edit(draftOf(question))}><span className="line-clamp-2 break-words"><BriefText text={question.body} /></span>
          <QuestionMeta question={question} /></button>
        {mine && !picked && <><span className="flex h-8 items-center"><Switch checked={question.active} aria-label={`Soal ${n} aktif`} onCheckedChange={active => void switchTo([question], active).catch(failed)} /></span>
          <RowActions label={`Pilihan soal ${n}`} actions={[{ label: 'Naikkan', icon: ArrowUp, hidden: !free || at === 0, onSelect: () => move(question.id, at - 1) }, { label: 'Turunkan', icon: ArrowDown, hidden: !free || n === questions.length, onSelect: () => move(question.id, at + 1) }]} danger={[{ label: 'Hapus', icon: Trash2, onSelect: () => remove(question) }]} /></>}
      </li> })}</ol>}
      {picked && <div className="sticky bottom-3 flex flex-wrap items-center gap-2 rounded-xl border bg-popover p-3 shadow-lg"><span className="mr-auto text-sm font-medium">{picked.size} soal dipilih</span><Button variant="ghost" size="sm" onClick={() => setPicked(new Set(seen.map(question => question.id)))}>Pilih semua</Button>
        <Button variant="outline" size="sm" disabled={!picked.size} onClick={() => { setAdding([]); setDialog('tags') }}><Tag />Beri tag</Button><Button variant="outline" size="sm" disabled={!picked.size} onClick={() => void switchTo(chosen, true).catch(failed)}><Eye />Aktifkan</Button><Button variant="outline" size="sm" disabled={!picked.size} onClick={() => void switchTo(chosen, false).catch(failed)}><EyeOff />Nonaktifkan</Button></div>}
    </>}
    <Dialog open={dialog === 'types'} onOpenChange={open => { if (!open) setDialog(null) }}><DialogContent><DialogHeader><DialogTitle>Pilih tipe soal</DialogTitle><DialogDescription>Gambar, audio, dan bacaan bisa ditambahkan ke semua tipe.</DialogDescription></DialogHeader>
      <div className="grid gap-2 sm:grid-cols-2">{TYPES.map(type => { const Icon = TYPE_ICONS[type]; return <Button key={type} variant="outline" className="h-11 justify-start" onClick={() => { setDialog(null); edit(newDraft(type)) }}><Icon />{TYPE_LABELS[type]}</Button> })}</div></DialogContent></Dialog>
    <Dialog open={dialog === 'tags'} onOpenChange={open => { if (!open) setDialog(null) }}><DialogContent><DialogHeader><DialogTitle>Beri tag</DialogTitle><DialogDescription>Ditambahkan ke {picked?.size ?? 0} soal. Tekan Enter atau koma setelah setiap tag.</DialogDescription></DialogHeader>
      <Tags tags={adding} onChange={setAdding} /><DialogFooter><Button variant="outline" onClick={() => setDialog(null)}>Batal</Button><Button disabled={!adding.length} onClick={() => void request<{ changed: number }>(`${path}/questions`, 'PATCH', { ids: [...picked!], tags: adding }).then(({ changed }) => { toast.success(`Tag ditambahkan ke ${changed} soal.`); setDialog(null); setPicked(null) }, failed)}>Beri tag</Button></DialogFooter></DialogContent></Dialog>
    <PassageList page={page} open={dialog === 'passages'} onClose={() => setDialog(null)} />
    <AskDelete asking={asking} onClose={() => setAsking(null)} />
    {editing && <Editor key={editing.key} page={page} start={editing.draft} number={editing.draft.id === null ? null : questions.findIndex(question => question.id === editing.draft.id) + 1} onClose={() => setEditing(null)} step={beside} onNew={edit} />}
  </div>
}

export function QuestionMeta({ question }: { question: Pick<BankQuestion, 'type' | 'points' | 'passage_id' | 'audio_id' | 'tags' | 'active'> }) {
  return <span className="flex flex-wrap items-center gap-x-2 gap-y-1.5 text-xs text-muted-foreground"><span>{[TYPE_LABELS[question.type], `${question.points} poin`, question.passage_id && 'bacaan', question.audio_id && 'audio'].filter(Boolean).join(' · ')}</span>{question.tags.map(name => <Badge key={name} variant="secondary" className="font-normal">{name}</Badge>)}{!question.active && <Badge variant="outline">Nonaktif</Badge>}</span>
}
/** The tags in use, as filters; the rest behind a button when there are many. */
export function TagChips({ tags, tag, onChange }: { tags: [string, number][]; tag: string | null; onChange: (tag: string | null) => void }) {
  const [all, setAll] = useState(false), shown = all ? tags : tags.filter(([name], i) => i < 10 || name === tag)
  if (!tags.length) return null
  return <div role="group" aria-label="Saring menurut tag" className="flex flex-wrap gap-1.5">{shown.map(([name, n]) => <Button key={name} type="button" variant={tag === name ? 'default' : 'outline'} size="sm" className="h-8 rounded-full px-3 font-normal" aria-pressed={tag === name} onClick={() => onChange(tag === name ? null : name)}>{name}<span className="tabular-nums opacity-60">{n}</span></Button>)}{shown.length < tags.length && <Button type="button" variant="ghost" size="sm" onClick={() => setAll(true)}>{tags.length - shown.length} lagi</Button>}</div>
}
