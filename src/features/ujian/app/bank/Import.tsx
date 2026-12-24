/** @jsxImportSource react */
// `/app/soal/<id>/impor`: questions from Word, Excel, or pasted text (SPEC 6). Files are read here, never uploaded; nothing is
// saved before the teacher has seen it.
import { useEffect, useMemo, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { AlertCircle, Download, FileUp, Library, Loader2, Pencil, Sparkles, X } from 'lucide-react'
import { useNavigate, useParams } from 'react-router-dom'
import { toast } from 'sonner'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Label } from '@/ui/components/label'
import { Skeleton } from '@/ui/components/skeleton'
import { Textarea } from '@/ui/components/textarea'
import { EmptyState, PageHeader } from '@/ui/page'
import { request, useUnsaved } from '@/ui/shared'
import { LIMITS, NO_FILES, TYPE_LABELS, type BankPage, type ReviewItem } from '../../contract'
import { TEMPLATE_HEAD, TEMPLATE_ROWS, parseSheet } from '../../import-sheet'
import { parseQuestions, problemOf, type Found, type FoundQuestion } from '../../import-text'
import { fileIds, textsOf } from '../../question'
import { QuestionKey } from '../question/Review'
import { FileUrl, RichText } from '../question/RichText'
import { failed } from './Ask'
import { Editor } from './Editor'
import { useFiles } from './TextArea'
import type { Draft } from './types'
import { uploadFile } from './upload'
import { Write, useAi } from './Write'

const SAMPLE = `Bacaan untuk soal 1-2:
Kopi luwak berasal dari biji kopi yang dimakan luwak.
Harganya mahal karena jumlahnya sedikit.

1. Mengapa harga kopi luwak mahal?
A. Rasanya pahit
B. Jumlahnya sedikit
C. Bijinya besar
D. Warnanya gelap
Kunci: B
Tag: ekonomi, mudah
Pembahasan: Lihat kalimat kedua.

2. Hewan apa yang disebut dalam bacaan?
Kunci: luwak

3. Manakah yang termasuk energi terbarukan?
A. Matahari
B. Batu bara
C. Angin
D. Minyak bumi
Kunci: A, C
Poin: 2

4. Ibu kota Jepang adalah [[Tokyo/Tokio]].

5. Jelaskan mengapa hutan bakau penting bagi desa di pesisir.
Poin: 5`

export default function ImportPage() {
  const { bank } = useParams(), { data, error } = useQuery<BankPage>({ queryKey: [`/api/ujian/banks/${bank}`] })
  if (error || (data && !data.bank.mine)) return <EmptyState icon={Library} title={error?.message ?? 'Bank ini milik pengajar lain.'} description="Soal hanya bisa diimpor ke bank milikmu." />
  return data ? <Reader key={data.bank.id} page={data} /> : <Skeleton className="h-64" />
}

function Reader({ page }: { page: BankPage }) {
  const { bank } = page, navigate = useNavigate(), files = useFiles(), picker = useRef<HTMLInputElement>(null)
  // From text the list follows the text; from a sheet it is kept here, and each question can be corrected in the editor.
  const [text, setText] = useState(''), [sheet, setSheet] = useState<Found | null>(null), [pictures, setPictures] = useState<Map<string, Blob>>(new Map()), [busy, setBusy] = useState(''), [error, setError] = useState(''), [editing, setEditing] = useState<number | null>(null), ai = useAi(), [writing, setWriting] = useState(false), [written, setWritten] = useState(false)
  const parsed = useMemo(() => parseQuestions(text), [text]), found = sheet ?? parsed, { questions, passages } = found
  const bypass = useUnsaved(questions.length > 0, busy !== '')
  const urls = useMemo(() => new Map([...pictures].map(([name, blob]) => [name, URL.createObjectURL(blob)])), [pictures])
  useEffect(() => () => urls.forEach(url => URL.revokeObjectURL(url)), [urls])
  /** Pictures from the Word file, which are not uploaded yet; one added in the editor is. */
  const pictured = (question: FoundQuestion) => fileIds(...textsOf(question as Parameters<typeof textsOf>[0]), question.passage === null ? '' : passages[question.passage]?.body ?? '').filter(name => /^gambar-\d+$/.test(name))
  /** A picture needs R2, and a mark somebody typed has no picture behind it. */
  const problem = (question: FoundQuestion) => question.problem ?? (pictured(question).some(name => !pictures.has(name)) ? 'Ada gambar yang tidak ditemukan. Hapus tandanya dari teks.' : !files && pictured(question).length ? 'Gambar belum bisa disimpan. Hapus tandanya, atau aktifkan penyimpanan file dulu.' : null)
  const good = questions.filter(question => !problem(question)), bad = questions.length - good.length, many = questions.length > LIMITS.importRows

  async function read(file: File) {
    setBusy('Membaca berkas…'); setError('')
    try {
      if (/\.xlsx$/i.test(file.name)) { const { readFirstSheet } = await import('../people/xlsx-read'); setSheet(parseSheet(await readFirstSheet(file))); setPictures(new Map()); setText('') }
      else if (/\.docx$/i.test(file.name)) {
        if (file.size > 30 * 1024 * 1024) throw new Error('Berkas terlalu besar. Paling besar 30 MB.')
        const { readWord } = await import('../../docx-read'), word = readWord(new Uint8Array(await file.arrayBuffer()))
        setSheet(null); setPictures(word.pictures); setText(word.text)
        if (!parseQuestions(word.text).questions.length) setError('Belum ada soal yang dikenali. Beri nomor setiap soal, seperti 1. atau 2., di teks di bawah.')
      } else throw new Error('Pilih berkas Word (.docx) atau Excel (.xlsx). Berkas .doc lama perlu disimpan ulang sebagai .docx.')
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Berkas tidak bisa dibaca.') } finally { setBusy('') }
  }
  async function template() {
    const { xlsxFile } = await import('../results/xlsx-write'), file = new Blob([xlsxFile([{ name: 'Soal', widths: [22, 40, ...Array(12).fill(20), 20, 8, 30, 20], rows: [TEMPLATE_HEAD, ...TEMPLATE_ROWS] }])], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
    const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(file), download: 'Contoh soal.xlsx' })
    link.click(); setTimeout(() => URL.revokeObjectURL(link.href), 10_000)
  }
  async function save() {
    setError('')
    try {
      const names = [...new Set(good.flatMap(pictured))], ids = new Map<string, string>()
      for (const [i, name] of names.entries()) { setBusy(`Mengunggah gambar ${i + 1} dari ${names.length}…`); ids.set(name, (await uploadFile('image', new File([pictures.get(name)!], name))).id) }
      setBusy('Menyimpan…')
      const body = JSON.parse(JSON.stringify({ questions: good.map(({ problem: _, n: __, ...question }) => question), passages }).replace(/\(file:(gambar-\d+)\)/g, (all, name: string) => ids.has(name) ? `(file:${ids.get(name)})` : all)) as Found
      if (JSON.stringify(body).length > 450_000) throw new Error('Terlalu banyak untuk sekali simpan. Bagi menjadi dua impor.')
      const saved = await request<{ questions: number }>(`/api/ujian/banks/${bank.id}/import`, 'POST', body)
      bypass.current = true
      toast.success(`${saved.questions} soal disimpan.`, { description: bad ? `${bad} soal yang bermasalah tidak ikut.` : undefined }); navigate(`/app/soal/${bank.id}`)
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Gagal menyimpan.'); setBusy('') }
  }
  const change = (at: number, question: FoundQuestion | null) => setSheet({ passages, questions: question ? questions.map((old, i) => i === at ? question : old) : questions.filter((_, i) => i !== at) })
  const edited = editing === null ? undefined : questions[editing]
  return <div className="space-y-5">
    <PageHeader back={{ to: `/app/soal/${bank.id}`, label: bank.name }} title="Impor soal" description="Berkas dibaca di perangkatmu. Kamu memeriksa hasilnya sebelum ada yang disimpan." />
    {error && <p role="alert" className="flex items-start gap-2 rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive"><AlertCircle className="mt-0.5 size-4 shrink-0" />{error}</p>}
    <div className="grid gap-6 lg:grid-cols-2 lg:items-start">
      <section className="space-y-4 lg:sticky lg:top-4" aria-label="Sumber soal">
        <button type="button" disabled={!!busy} className="flex w-full flex-col items-center gap-2 rounded-xl border border-dashed border-primary/50 bg-card p-6 text-center outline-none hover:bg-accent/50 focus-visible:ring-[3px] focus-visible:ring-ring/50" onClick={() => picker.current?.click()} onDragOver={event => event.preventDefault()} onDrop={event => { event.preventDefault(); const file = event.dataTransfer.files[0]; if (file) void read(file) }}>
          {busy ? <Loader2 className="size-7 animate-spin text-primary" /> : <FileUp className="size-7 text-primary" />}<b className="font-medium">{busy || 'Pilih berkas Word atau Excel'}</b><span className="text-sm text-muted-foreground">.docx atau .xlsx, paling banyak {LIMITS.importRows} soal</span></button>
        <input ref={picker} type="file" accept=".docx,.xlsx" hidden onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; if (file) void read(file) }} />
        <Button variant="ghost" size="sm" onClick={() => void template().catch(failed)}><Download />Unduh contoh Excel</Button>
        {sheet ? <div className="flex flex-wrap items-center gap-2 rounded-lg bg-muted px-3 py-2 text-sm"><span className="flex-1">Soal dibaca dari Excel. Perbaiki di sini lewat tombol Ubah, atau perbaiki berkasnya lalu pilih lagi.</span><Button variant="outline" size="sm" onClick={() => setSheet(null)}>Ganti sumber</Button></div>
          : <div className="space-y-2"><div className="flex items-end justify-between gap-2"><Label htmlFor="import-text">Atau tempel teks</Label><span className="flex flex-wrap justify-end gap-1">{!text && <Button variant="ghost" size="sm" onClick={() => setText(SAMPLE)}>Pakai contoh</Button>}{ai && <Button variant="outline" size="sm" disabled={!!busy} onClick={() => setWriting(true)}><Sparkles />Buat soal dari materi</Button>}</span></div>
            {written && text && <p role="note" className="rounded-md bg-warning/10 px-3 py-2 text-sm">Soal ini ditulis AI, yang bisa keliru. Periksa setiap soal dan kuncinya sebelum menyimpan.</p>}
            <Textarea id="import-text" className="max-h-[60svh] min-h-72 bg-card font-mono md:text-xs" spellCheck={false} disabled={!!busy} placeholder={'1. Pertanyaan\nA. Pilihan\nB. Pilihan\nKunci: B'} value={text} onChange={event => { setText(event.target.value); setError('') }} />
            {pictures.size > 0 && <p className="text-xs text-muted-foreground">Gambar dari Word tertulis sebagai ![](file:gambar-001). Biarkan tandanya, supaya gambarnya ikut.</p>}</div>}
        {!files && <p role="note" className="rounded-md bg-muted px-3 py-2 text-sm">{NO_FILES} Soal tanpa gambar tetap bisa diimpor.</p>}
        <details className="rounded-lg border bg-card text-sm"><summary className="cursor-pointer p-3 font-medium">Cara menulis soal</summary><ul className="list-disc space-y-1 border-t py-3 pr-3 pl-7 text-muted-foreground [&_code]:text-foreground">
          <li>Beberapa jawaban benar: <code>Kunci: A, C</code></li><li>Isian singkat: tanpa pilihan, <code>Kunci: teks</code></li><li>Bagian kosong: <code>[[Tokyo/Tokio]]</code></li><li>Uraian: tanpa pilihan dan tanpa kunci</li><li>Rumus: <code>$x^2$</code></li><li>Bacaan: <code>Bacaan untuk soal 3-5:</code></li><li>Boleh ditambah <code>Poin: 2</code>, <code>Tag: aljabar, mudah</code>, dan <code>Pembahasan: …</code></li><li>Tipe lain: pakai contoh Excel</li></ul></details>
      </section>
      <section className="space-y-3" aria-label="Hasil bacaan">{!questions.length ? <div className="rounded-xl border border-dashed p-10 text-center text-sm text-muted-foreground">Hasil bacaan muncul di sini.</div> : <>
        <div className="flex flex-wrap items-center gap-2"><h2 className="font-semibold" role="status">{questions.length} soal terbaca</h2>{bad > 0 && <Button variant="destructive" size="sm" onClick={() => document.querySelector('[data-wrong]')?.scrollIntoView({ block: 'center' })}>{bad} perlu diperbaiki</Button>}<Button className="ml-auto" disabled={!good.length || !!busy || many} onClick={() => void save()}>{busy || `Simpan ${good.length} soal`}</Button></div>
        {many && <p className="text-sm text-destructive">Paling banyak {LIMITS.importRows} soal sekali impor. Bagi menjadi beberapa bagian.</p>}
        {bad > 0 && <p className="text-sm text-muted-foreground">Soal yang bermasalah tidak ikut disimpan. {sheet ? 'Tekan Ubah untuk memperbaikinya.' : 'Perbaiki teksnya, hasilnya langsung berubah.'}</p>}
        <FileUrl value={name => urls.get(name) ?? `/api/ujian/banks/${bank.id}/files/${name}`}><List found={found} problem={problem} edit={sheet ? setEditing : null} drop={at => change(at, null)} /></FileUrl></>}</section>
    </div>
    {writing && <Write bank={bank.id} onClose={() => setWriting(false)} onDone={made => { setText(old => old.trim() ? `${old.trimEnd()}\n\n${made}` : made); setWritten(true); setError('') }} />}
    {edited && <Editor key={editing} page={page} start={{ ...edited, id: null, passage_id: null, audio_id: null, audio_plays: 0, active: true } as Draft} number={edited.n} onClose={() => setEditing(null)} step={() => null} onNew={() => {}}
      keep={draft => { const question = { type: draft.type, body: draft.body, content: draft.content as FoundQuestion['content'], explanation: draft.explanation, points: draft.points, tags: draft.tags, passage: edited.passage }; change(editing!, { ...question, n: edited.n, problem: problemOf(question) }); setEditing(null) }} />}
  </div>
}

/** What was read, with its key. `edit` is null when the text beside it is what gets corrected. */
function List({ found: { questions, passages }, problem, edit, drop }: { found: Found; problem: (question: FoundQuestion) => string | null; edit: ((at: number) => void) | null; drop: (at: number) => void }) {
  return <ol className="divide-y rounded-xl border bg-card">{questions.map((question, i) => { const wrong = problem(question), passage = question.passage !== null && questions[i - 1]?.passage !== question.passage ? passages[question.passage] : undefined
    return <li key={i} data-wrong={wrong ? '' : undefined} className={`space-y-3 p-4 text-sm ${wrong ? 'bg-destructive/5' : ''}`}>
      {passage && <details className="rounded-lg border bg-background p-3"><summary className="cursor-pointer font-medium break-words">Bacaan: {passage.title}</summary><div className="mt-2"><RichText text={passage.body} /></div></details>}
      <div className="flex flex-wrap items-center gap-1.5"><b>{question.n}.</b><Badge variant="secondary">{TYPE_LABELS[question.type]}</Badge><Badge variant="outline">{Number.isFinite(question.points) ? question.points : '?'} poin</Badge>{question.tags.length > 0 && <span className="text-muted-foreground">{question.tags.join(', ')}</span>}
        {edit && <span className="ml-auto flex"><Button variant="ghost" size="sm" onClick={() => edit(i)}><Pencil />Ubah</Button><Button variant="ghost" size="icon" className="size-8" aria-label={`Keluarkan soal ${question.n}`} onClick={() => drop(i)}><X /></Button></span>}</div>
      {wrong && <p className="flex items-start gap-1.5 font-medium text-destructive"><AlertCircle className="mt-0.5 size-4 shrink-0" />{wrong}</p>}
      <QuestionKey item={{ ...question, id: i, passage_id: null, audio_id: null, audio_plays: 0, answer: null, got: null } as ReviewItem} /></li> })}</ol>
}
