/** @jsxImportSource react */
// Choosing questions from the banks: tick them, or let "Ambil acak" tick some of those that match (SPEC 7).
import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Shuffle } from 'lucide-react'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from '@/ui/components/sheet'
import { Skeleton } from '@/ui/components/skeleton'
import { EmptyState } from '@/ui/page'
import { request } from '@/ui/shared'
import { TYPE_LABELS, type BankPage, type BankSummary, type Exam } from '../../contract'
import { failed } from '../bank/Ask'
import { QuestionMeta, TagChips } from '../bank/Bank'
import { NATIVE_SELECT } from '../bank/Fields'
import { BriefText } from '../question/RichText'

export function Picker({ exam, has, onClose }: { exam: Exam; has: Set<number>; onClose: () => void }) {
  const { data } = useQuery<{ banks: BankSummary[] }>({ queryKey: ['/api/ujian/banks'] }), banks = data?.banks.filter(bank => bank.active) ?? []
  const [chosen, setChosen] = useState<number | null>(null), [query, setQuery] = useState(''), [type, setType] = useState(''), [tag, setTag] = useState<string | null>(null), [ids, setIds] = useState<Set<number>>(new Set()), [count, setCount] = useState('5'), [busy, setBusy] = useState(false)
  const bank = chosen ?? (banks.find(bank => bank.subject && bank.subject === exam.subject) ?? banks[0])?.id
  const { data: page } = useQuery<BankPage>({ queryKey: [`/api/ujian/banks/${bank}`], enabled: bank !== undefined }), questions = useMemo(() => page?.questions.filter(question => question.active) ?? [], [page])
  const tags = useMemo(() => { const seen = new Map<string, number>(); for (const question of questions) for (const name of question.tags) seen.set(name, (seen.get(name) ?? 0) + 1); return [...seen].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])) }, [questions])
  const words = query.trim().toLowerCase(), types = [...new Set(questions.map(question => question.type))], seen = questions.filter(question => (!tag || question.tags.includes(tag)) && (!type || question.type === type) && (!words || `${question.body} ${question.tags.join(' ')}`.toLowerCase().includes(words)))
  const tick = (id: number, on: boolean) => { const next = new Set(ids); if (on) next.add(id); else next.delete(id); setIds(next) }
  function random() {
    const n = Number(count), free = seen.filter(question => !has.has(question.id) && !ids.has(question.id))
    if (!Number.isInteger(n) || n < 1) return toast.error('Isi jumlah soal.')
    if (free.length < n) return toast.error(`Hanya ada ${free.length} soal yang cocok.`)
    for (let i = 0; i < n; i++) { const at = i + Math.floor(Math.random() * (free.length - i)); [free[i], free[at]] = [free[at]!, free[i]!] }
    setIds(new Set([...ids, ...free.slice(0, n).map(question => question.id)]))
  }
  async function add() {
    setBusy(true)
    try { const { added } = await request<{ added: number }>(`/api/ujian/exams/${exam.id}/questions`, 'POST', { ids: [...ids] }); toast.success(`${added} soal ditambahkan.`); onClose() } catch (error) { failed(error); setBusy(false) }
  }
  return <Sheet open onOpenChange={open => { if (!open && !busy) onClose() }}><SheetContent className="w-full gap-0 p-0 sm:max-w-2xl"><SheetHeader className="border-b pr-14"><SheetTitle>Pilih soal</SheetTitle><SheetDescription className="sr-only">Pilih soal dari bank untuk {exam.title}</SheetDescription></SheetHeader>
    {data && !banks.length ? <div className="p-4"><EmptyState title="Belum ada bank soal yang aktif." description="Tulis soalnya di Bank soal dulu, lalu kembali ke sini." action={<Button asChild><Link to="/app/soal">Buka Bank soal</Link></Button>} /></div> : <>
      <div className="space-y-3 border-b p-4"><select className={`${NATIVE_SELECT} w-full`} aria-label="Bank soal" value={bank ?? ''} onChange={event => { setChosen(Number(event.target.value)); setTag(null); setType('') }}>{banks.map(bank => <option key={bank.id} value={bank.id}>{bank.name}{bank.own ? '' : ` (milik ${bank.owner || 'akun yang dihapus'})`}</option>)}</select>
        <div className="flex gap-2"><Input className="min-w-0 flex-1 bg-card" placeholder="Cari soal" aria-label="Cari soal" value={query} onChange={event => setQuery(event.target.value)} />{types.length > 1 && <select className={`${NATIVE_SELECT} w-36 sm:w-44`} aria-label="Tipe soal" value={type} onChange={event => setType(event.target.value)}><option value="">Semua tipe</option>{types.map(name => <option key={name} value={name}>{TYPE_LABELS[name]}</option>)}</select>}</div>
        <TagChips tags={tags} tag={tag} onChange={setTag} /></div>
      <form noValidate className="flex flex-wrap items-center gap-2 border-b bg-muted/50 px-4 py-2 text-sm" onSubmit={event => { event.preventDefault(); random() }}><span className="flex-1" role="status">{seen.length} soal cocok</span><label className="flex items-center gap-2">Ambil acak<Input type="number" min={1} max={200} className="h-8 w-16 bg-card" value={count} onChange={event => setCount(event.target.value)} /></label><Button type="submit" variant="outline" size="sm"><Shuffle />Ambil</Button></form>
      <div className="min-h-0 flex-1 overflow-y-auto">{!page ? <div className="space-y-3 p-4"><Skeleton className="h-12" /><Skeleton className="h-12" /></div> : !seen.length ? <p className="p-8 text-center text-sm text-muted-foreground">{questions.length ? 'Tidak ada soal yang cocok.' : 'Bank ini belum punya soal yang aktif.'}</p>
        : <ul className="divide-y">{seen.map(question => { const used = has.has(question.id); return <li key={question.id}><label className={`flex items-start gap-3 px-4 py-3 ${used ? 'opacity-55' : 'cursor-pointer hover:bg-muted/50'}`}><input type="checkbox" className="mt-1 size-5 shrink-0 accent-primary" checked={used || ids.has(question.id)} disabled={used} onChange={event => tick(question.id, event.target.checked)} /><span className="min-w-0 flex-1 space-y-1"><span className="line-clamp-2 break-words"><BriefText text={question.body} /></span><QuestionMeta question={question} />{used && <span className="block text-xs text-muted-foreground">Sudah ada di ujian ini</span>}</span></label></li> })}</ul>}</div></>}
    <SheetFooter className="flex-row items-center gap-2 border-t"><span className="mr-auto text-sm text-muted-foreground">{ids.size > 0 && `${ids.size} dipilih`}</span><Button variant="outline" disabled={busy} onClick={onClose}>Batal</Button><Button disabled={busy || !ids.size} onClick={() => void add()}>{ids.size ? `Tambahkan ${ids.size} soal` : 'Tambahkan'}</Button></SheetFooter>
  </SheetContent></Sheet>
}
