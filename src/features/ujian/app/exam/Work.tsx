/** @jsxImportSource react */
// `/kerjakan`: the exam itself (SPEC 8, 3–5).
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ALargeSmall, BookOpen, Check, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Flag, LayoutGrid, Lock, Maximize, Pause, Send, TimerOff } from 'lucide-react'
import { Button } from '@/ui/components/button'
import { cn } from '@/ui/utils'
import type { AttemptPage, Paper } from '../../contract'
import { fileIds } from '../../question'
import { ClipPlayer } from '../question/ClipPlayer'
import { Clips, ClipsContext } from '../question/clips'
import { QuestionView, isAnswered } from '../question/QuestionView'
import { FileUrl, RichText } from '../question/RichText'
import { countdown } from '../clock-text'
import { useClock } from '../words'
import { Refused, ask, messageOf } from './api'
import { Login, Resume, useNow } from './Enter'
import { Big, Dialog, ErrorLine, Loading, Page, Panel, fullScreen, go, hasFullScreen, leaveFullScreen } from './frame'
import { Outcome } from './Outcome'
import { useAttempt, type Snapshot } from './use-attempt'

const SIZES = [['Kecil', '0.9375rem'], ['Sedang', '1.0625rem'], ['Besar', '1.25rem']] as const
const remember = (key: string, fallback: number) => { try { return Number(sessionStorage.getItem(key) ?? fallback) || 0 } catch { return fallback } }
const note = (key: string, value: number) => { try { sessionStorage.setItem(key, String(value)) } catch { /* only convenience */ } }

export function Work({ id }: { id: number }) {
  const [attempt, snapshot] = useAttempt(id), { page, refused, finishing } = snapshot
  const fileUrl = useMemo(() => (file: string) => `/api/ujian/p/attempts/${id}/files/${file}`, [id])
  if (refused?.code === 'login') return <Page><Login title="Masuk lagi untuk melanjutkan" onDone={() => void ask(`attempts/${id}/resume`, 'POST', {}).catch(() => {}).then(attempt.load)} /></Page>
  if (refused?.code === 'resume') return <Page><Panel className="space-y-4"><h1 className="text-xl font-semibold">Perangkat direset</h1><p className="text-muted-foreground">Untuk melanjutkan di sini, tulis kode yang dibacakan pengawas.</p><Resume path={`attempts/${id}/resume`} onDone={() => void attempt.load()} /></Panel></Page>
  if (refused) return <Page><Panel className="space-y-3"><h1 className="text-xl font-semibold">{refused.code === 'device' ? 'Dibuka di perangkat lain' : refused.code === 'offline' ? 'Tidak terhubung' : 'Tidak bisa dibuka'}</h1><p className="text-muted-foreground">{refused.message}</p>
    <Big variant="outline" onClick={() => void attempt.load()}>Coba lagi</Big>{refused.code !== 'offline' && <Big variant="ghost" onClick={() => go('/')}>Ke halaman masuk</Big>}</Panel></Page>
  if (!page) return <Page><Loading /></Page>
  if (page.status === 'submitted') return <Done page={page} files={fileUrl} />
  return <FileUrl value={fileUrl}><Exam key={id} attempt={attempt} snapshot={snapshot} page={page} finishing={finishing} fileUrl={fileUrl} /></FileUrl>
}

/** Every text a participant sees of a question. */
const shownTexts = (paper: Paper) => [...paper.passages.map(passage => passage.body), ...paper.questions.flatMap(question => [question.body, ...('options' in question ? question.options : 'rows' in question ? question.rows : 'lefts' in question ? [...question.lefts, ...question.rights] : 'items' in question ? question.items : [])])]
/** Fetches the paper's images and clips one after another, so a connection lost later does not hide a question. */
async function fetchAhead(paper: Paper, fileUrl: (id: string) => string, clips: Clips, stopped: () => boolean) {
  for (const id of fileIds(...shownTexts(paper))) { if (stopped()) return; await fetch(fileUrl(id)).then(response => response.blob()).catch(() => null) }
  for (const id of new Set(paper.questions.flatMap(question => question.audio?.id ?? []))) { if (stopped()) return; await clips.load(id) }
}

function Stop({ icon, title, tone, children }: { icon: ReactNode; title: string; tone: string; children: ReactNode }) {
  return <main className="mx-auto flex max-w-md flex-col items-center gap-3 px-6 py-24 text-center"><span className={cn('flex size-16 items-center justify-center rounded-full [&_svg]:size-8', tone)}>{icon}</span><h1 className="text-xl font-semibold">{title}</h1><div className="space-y-3 text-muted-foreground">{children}</div></main>
}

function Exam({ attempt, snapshot, page, finishing, fileUrl }: { fileUrl: (id: string) => string; attempt: ReturnType<typeof useAttempt>[0]; snapshot: Snapshot; page: AttemptPage; finishing: boolean }) {
  const { work, saving, ends } = snapshot, questions = page.paper?.questions ?? [], total = questions.length
  const [at, setAt] = useState(() => remember(`ujian.at.${page.id}`, 0)), [size, setSize] = useState(() => Math.min(2, remember('ujian.size', 1))), [folded, setFolded] = useState(false)
  const [dialog, setDialog] = useState<'numbers' | 'text' | 'submit' | null>(null), [error, setError] = useState('')
  const now = useNow(500), left = page.paused ? page.left : ends - now
  const scrolls = useRef<Record<number, number>>({}), heading = useRef<HTMLParagraphElement>(null)
  const place = Math.min(at, Math.max(0, total - 1)), question = questions[place], passage = page.paper?.passages.find(item => item.id === question?.passage)
  const over = left <= 0 && !page.paused && page.status === 'active'
  useEffect(() => { if (over) void attempt.timeUp() }, [over, attempt])
  useEffect(() => { // SPEC 9: this discourages, it does not prevent
    const block = (event: Event) => { event.preventDefault() }
    for (const type of ['copy', 'cut', 'paste', 'contextmenu']) document.addEventListener(type, block)
    return () => { for (const type of ['copy', 'cut', 'paste', 'contextmenu']) document.removeEventListener(type, block) }
  }, [])

  const clips = useMemo(() => new Clips(fileUrl), [fileUrl]), hidden = page.paused || page.status !== 'active' || over || finishing, { paper } = page
  useEffect(() => { clips.open(); return clips.close }, [clips])
  useEffect(() => { if (hidden) clips.hold(); else clips.release() }, [hidden, clips])
  const mustFill = page.rules.watch && page.rules.full && hasFullScreen(), [filled, setFilled] = useState(() => !!document.fullscreenElement)
  useEffect(() => { const change = () => setFilled(!!document.fullscreenElement); document.addEventListener('fullscreenchange', change); return () => document.removeEventListener('fullscreenchange', change) }, [])
  const waiting = paper === null
  useEffect(() => { let stop = false; if (paper) void fetchAhead(paper, fileUrl, clips, () => stop); return () => { stop = true } }, [waiting, fileUrl, clips]) // the paper itself never changes

  const move = (to: number) => { setAt(to); note(`ujian.at.${page.id}`, to); setDialog(null); scrollTo(0, 0); heading.current?.focus({ preventScroll: true }) }
  const flag = (key: number) => { const { [key]: on, ...others } = work.flags; attempt.change({ flags: on ? others : { ...others, [key]: true } }) }
  const summary = () => { setError(''); setDialog('submit') }
  async function submit() { setError(''); try { await attempt.submit() } catch (reason) { setError(reason instanceof Refused ? reason.message : `${messageOf(reason)} Jawabanmu tetap tersimpan di perangkat ini.`) } }

  const status = { saved: 'Tersimpan', device: 'Tersimpan di perangkat', offline: 'Belum tersimpan. Menunggu koneksi…', refused: 'Belum tersimpan. Mencoba lagi…', nowhere: 'Belum tersimpan. Jangan tutup halaman ini.' }[saving]
  const header = <header className="sticky top-0 z-20 border-b bg-background/95 backdrop-blur"><div className="mx-auto flex h-14 max-w-6xl items-center gap-2 px-3">
    <span className={cn('text-lg font-semibold tabular-nums', left < 5 * 60_000 && 'text-destructive')} role="timer" aria-label="Sisa waktu">{countdown(left)}</span>
    <span className={cn('ml-1 min-w-0 flex-1 text-xs leading-tight', saving !== 'saved' && saving !== 'device' ? 'font-medium text-foreground' : 'text-muted-foreground')} aria-live="polite">{status}</span>
    {question && <><Button variant="ghost" className="size-11" aria-label="Ukuran teks" onClick={() => setDialog('text')}><ALargeSmall className="size-5" /></Button>
      <Button variant="outline" className="h-11" aria-label={`Daftar soal, sekarang nomor ${place + 1} dari ${total}`} onClick={() => setDialog('numbers')}><LayoutGrid /><span className="tabular-nums">{place + 1}/{total}</span></Button></>}
  </div></header>
  if (over || finishing) return <>{header}<Stop icon={<Send />} title={over ? 'Waktu habis' : 'Mengumpulkan jawaban…'} tone="bg-secondary text-secondary-foreground"><p>{over ? 'Jawabanmu sedang dikirim. Jangan tutup halaman ini.' : 'Tunggu sebentar.'}</p></Stop></>
  if (page.paused) return <>{header}<Stop icon={<Pause />} title="Ujian dijeda oleh pengawas." tone="bg-secondary text-secondary-foreground"><p>Waktumu berhenti dan akan dikembalikan utuh. Jawabanmu tetap tersimpan.</p><Button variant="outline" className="h-11" onClick={() => void attempt.load()}>Periksa lagi</Button></Stop><Notices attempt={attempt} snapshot={snapshot} /></>
  if (page.status === 'locked') return <>{header}<Stop icon={<Lock />} title="Ujian terkunci" tone="bg-destructive/12 text-destructive"><p>Ujian kamu dikunci karena {page.violations} kali meninggalkan halaman ujian. Hubungi pengawas.</p><p>Waktu tetap berjalan.</p><Button variant="outline" className="h-11" onClick={() => void attempt.load()}>Periksa lagi</Button></Stop><Notices attempt={attempt} snapshot={snapshot} /></>
  if (!question) return <>{header}<Loading /></>
  if (mustFill && !filled) return <>{header}<Stop icon={<Maximize />} title="Ujian ini memakai layar penuh" tone="bg-secondary text-secondary-foreground"><p>Soal ditampilkan lagi setelah layar penuh menyala. Waktu tetap berjalan.</p><Button className="h-11" onClick={fullScreen}>Nyalakan layar penuh</Button></Stop><Notices attempt={attempt} snapshot={snapshot} /></>

  const doubt = !!work.flags[question.id], last = place === total - 1
  const numbers = questions.map((item, i) => ({ item, n: i + 1, done: isAnswered(work.answers[item.id]), doubt: !!work.flags[item.id] }))
  return <ClipsContext value={clips}>
    {header}
    <main className={cn('mx-auto max-w-6xl gap-6 px-3 pt-4 pb-28 sm:px-5', passage && 'lg:grid lg:grid-cols-2 lg:items-start')} style={{ fontSize: SIZES[size]![1] }}>
      {passage && <section aria-label="Bacaan" className="mb-4 rounded-xl border bg-card lg:sticky lg:top-18 lg:mb-0">
        <button type="button" className="flex min-h-11 w-full items-center gap-2 px-4 py-2 text-left font-medium lg:pointer-events-none" aria-expanded={!folded} onClick={() => setFolded(!folded)}><BookOpen className="size-4 shrink-0" />Bacaan<span className="flex-1" /><span className="lg:hidden">{folded ? <ChevronDown className="size-4" /> : <ChevronUp className="size-4" />}</span></button>
        <div key={passage.id} ref={element => { if (element) element.scrollTop = scrolls.current[passage.id] ?? 0 }} onScroll={event => { scrolls.current[passage.id] = event.currentTarget.scrollTop }} tabIndex={0} className={cn('max-h-[38svh] overflow-y-auto border-t px-4 py-3 leading-relaxed lg:block lg:max-h-[calc(100svh-13rem)]', folded && 'hidden')}><RichText text={passage.body} /></div>
      </section>}
      <section aria-label={`Soal ${place + 1}`} className={passage ? '' : 'mx-auto max-w-2xl'}>
        <div className="mb-3 flex items-center justify-between text-sm text-muted-foreground"><p ref={heading} tabIndex={-1} className="outline-none">Soal {place + 1} dari {total}</p><span>{question.points} poin</span></div>
        {question.audio && <ClipPlayer key={question.audio.id} id={question.audio.id} limit={question.audio.plays} played={work.plays[question.audio.id] ?? 0} onPlay={() => { const { id } = question.audio!; attempt.change({ plays: { ...attempt.get().work.plays, [id]: (attempt.get().work.plays[id] ?? 0) + 1 } }) }} />}
        <QuestionView key={question.id} question={question} essayMax={page.paper?.essayMax} answer={work.answers[question.id]} onChange={answer => attempt.change({ answers: { ...work.answers, [question.id]: answer } })} />
      </section>
    </main>
    <nav className="fixed inset-x-0 bottom-0 z-20 border-t bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur" aria-label="Pindah soal"><div className="mx-auto flex max-w-2xl items-center gap-2 p-2">
      <Button variant="outline" className="h-12 flex-1 px-2" disabled={place === 0} aria-label="Soal sebelumnya" onClick={() => move(place - 1)}><ChevronLeft /><span className="hidden sm:inline">Sebelumnya</span></Button>
      <Button variant="outline" className={cn('h-12 flex-[1.4] px-2', doubt && 'border-warning bg-warning text-warning-foreground hover:bg-warning/90 hover:text-warning-foreground dark:bg-warning dark:hover:bg-warning/90')} aria-pressed={doubt} onClick={() => flag(question.id)}><Flag />Ragu-ragu</Button>
      {last ? <Button className="h-12 flex-[1.4] px-2" onClick={summary}><Send />Kumpulkan</Button> : <Button className="h-12 flex-[1.4] px-2" onClick={() => move(place + 1)}>Berikutnya<ChevronRight /></Button>}
    </div></nav>

    <Dialog title="Daftar soal" open={dialog === 'numbers'} onClose={() => setDialog(null)} actions={<><Big variant="outline" className="flex-1" onClick={() => setDialog(null)}>Tutup</Big><Big className="flex-1" onClick={summary}>Kumpulkan</Big></>}>
      <div className="grid grid-cols-6 gap-2">{numbers.map(({ item, n, done, doubt: unsure }) => <button key={item.id} type="button" onClick={() => move(n - 1)} aria-current={n - 1 === place ? 'true' : undefined} aria-label={`Soal ${n}, ${done ? 'dijawab' : 'kosong'}${unsure ? ', ragu-ragu' : ''}`}
        className={cn('relative flex h-11 items-center justify-center rounded-lg border text-sm font-medium tabular-nums outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50', done ? 'border-primary bg-primary text-primary-foreground' : 'bg-card', n - 1 === place && 'ring-2 ring-ring ring-offset-2 ring-offset-background')}>{n}{unsure && <span className="absolute -top-1 -right-1 size-3.5 rounded-full border-2 border-background bg-warning" />}</button>)}</div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground"><span className="flex items-center gap-1.5"><span className="size-3 rounded bg-primary" />Dijawab</span><span className="flex items-center gap-1.5"><span className="size-3 rounded-full bg-warning" />Ragu-ragu</span><span className="flex items-center gap-1.5"><span className="size-3 rounded border" />Kosong</span></div>
    </Dialog>
    <Dialog title="Ukuran teks" open={dialog === 'text'} onClose={() => setDialog(null)} actions={<Big onClick={() => setDialog(null)}>Selesai</Big>}>
      <div className="grid grid-cols-3 gap-2">{SIZES.map(([label, fontSize], i) => <Button key={label} variant="outline" aria-pressed={i === size} className={cn('h-14', i === size && 'border-primary ring-1 ring-primary')} style={{ fontSize }} onClick={() => { setSize(i); note('ujian.size', i) }}>{label}</Button>)}</div>
    </Dialog>
    <Dialog title="Kumpulkan jawaban?" open={dialog === 'submit'} onClose={() => setDialog(null)} actions={<><Big variant="outline" className="flex-1" onClick={() => setDialog(null)}>Kembali</Big><Big className="flex-1" onClick={() => void submit()}>Kumpulkan</Big></>}>
      <Numbers title="belum dijawab" list={numbers.filter(row => !row.done).map(row => row.n)} move={move} /><Numbers title="ditandai ragu-ragu" list={numbers.filter(row => row.doubt).map(row => row.n)} move={move} />
      {numbers.every(row => row.done && !row.doubt) && <p>Semua soal sudah dijawab.</p>}
      <p className="text-sm text-muted-foreground">Setelah dikumpulkan, jawaban tidak bisa diubah.</p><ErrorLine>{error}</ErrorLine>
    </Dialog>
    <Notices attempt={attempt} snapshot={snapshot} />
  </ClipsContext>
}
/** One at a time, over whatever is open, until it was read. */
function Notices({ attempt, snapshot: { notices } }: { attempt: ReturnType<typeof useAttempt>[0]; snapshot: Snapshot }) {
  const [first] = notices
  return <Dialog title={first?.from === 'app' ? 'Tetap di halaman ujian' : 'Pesan dari pengawas'} open={!!first} onClose={() => { if (attempt.get().notices[0] === first && first) attempt.read() }} actions={<Big onClick={attempt.read}>Mengerti</Big>}><p className="break-words">{first?.text}</p></Dialog>
}
function Numbers({ title, list, move }: { title: string; list: number[]; move: (to: number) => void }) {
  return list.length ? <div className="space-y-2"><p className="text-sm font-medium">{list.length} soal {title}</p><div className="flex flex-wrap gap-1.5">{list.map(n => <Button key={n} variant="outline" className="size-11 px-0" onClick={() => move(n - 1)}>{n}</Button>)}</div></div> : null
}

function Done({ page, files }: { page: AttemptPage; files: (id: string) => string }) {
  const { time } = useClock(), late = page.submitted_by === 'time'
  useEffect(leaveFullScreen, [])
  return <Page><Panel className="space-y-4 text-center">
    <span className={cn('mx-auto flex size-14 items-center justify-center rounded-full', late ? 'bg-secondary text-secondary-foreground' : 'bg-primary/12 text-primary')}>{late ? <TimerOff className="size-7" /> : <Check className="size-7" />}</span>
    <div className="space-y-1"><p className="text-sm text-muted-foreground">{page.title}</p><h1 className="text-xl font-semibold">{late ? 'Waktu habis' : 'Selesai'}</h1><p className="text-muted-foreground">{late ? 'Waktu habis. Jawaban terakhir yang tersimpan sudah dikumpulkan.' : page.submitted_by === 'proctor' ? 'Jawaban kamu dikumpulkan oleh pengawas.' : 'Jawaban kamu sudah terkirim.'}{!page.result && ' Nilai diumumkan oleh panitia.'}</p></div>
    {page.submitted_at && <p className="text-sm text-muted-foreground">Dikumpulkan pukul {time(page.submitted_at)}</p>}
    <Big variant="outline" onClick={() => go(page.entry === 'open' ? `/u/${page.code}` : '/')}>{page.entry === 'open' ? 'Tutup' : 'Kembali ke daftar ujian'}</Big>
  </Panel>{page.result && <FileUrl value={files}><Outcome result={page.result} /></FileUrl>}</Page>
}
