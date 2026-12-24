/** @jsxImportSource react */
// Four groups, each closed with its present values in one line. Every change is saved at once.
import { useState, type ReactNode } from 'react'
import { Award, ChevronDown, Clock, ListChecks, Shield, type LucideIcon } from 'lucide-react'
import { Input } from '@/ui/components/input'
import { Switch } from '@/ui/components/switch'
import { request } from '@/ui/shared'
import type { Exam } from '../../contract'
import type { ExamSettings } from '../../kinds'
import { failed } from '../bank/Ask'
import { NATIVE_SELECT } from '../bank/Fields'

const RELEASE = { hand: 'Diumumkan olehmu', submit: 'Langsung setelah mengumpulkan', closed: 'Setelah semua sesi ditutup' }, SHOWS = { score: 'Nilai saja', answers: 'Nilai, jawaban, dan pembahasan' }
type Bool = 'mixQuestions' | 'mixOptions' | 'all' | 'partial' | 'ranking' | 'watch' | 'full'
type Num = 'minutes' | 'least' | 'tries' | 'pass' | 'lock'

export function Settings({ exam }: { exam: Exam }) {
  const s = exam.settings, fixed = exam.status !== 'draft'
  const set = (change: Partial<ExamSettings>) => request(`/api/ujian/exams/${exam.id}`, 'PUT', { settings: change }).catch(error => { failed(error); return null })
  const flag = (key: Bool, label: string, hint = '') => <Row label={label} hint={hint}><Switch checked={s[key]} aria-label={label} onCheckedChange={on => void set({ [key]: on })} /></Row>
  const num = (key: Num, label: string, min: number, max: number, unit = '', hint = '') => <Row label={label} hint={hint}><NumberField key={String(s[key])} label={label} value={s[key]} min={min} max={max} unit={unit} empty={key === 'pass'} onSave={value => set({ [key]: value })} /></Row>
  const pick = (key: 'release' | 'shows', label: string, options: Record<string, string>, hint = '') => <Row label={label} hint={hint}><select className={`${NATIVE_SELECT} w-40 sm:w-64`} aria-label={label} value={s[key]} onChange={event => void set({ [key]: event.target.value })}>{Object.entries(options).map(([value, text]) => <option key={value} value={value}>{text}</option>)}</select></Row>
  const mixed = s.mixQuestions && s.mixOptions ? 'Soal dan pilihan diacak' : s.mixQuestions ? 'Soal diacak' : s.mixOptions ? 'Pilihan diacak' : 'Tidak diacak'
  return <>{fixed && <p className="text-sm text-muted-foreground">Ujian sudah terbit, jadi hanya bagian Hasil yang masih bisa diubah.</p>}
    <div className="divide-y rounded-xl border bg-card">
      <Group icon={Clock} title="Waktu" fixed={fixed} now={[`${s.minutes} menit`, s.tries > 1 ? `boleh ${s.tries} kali` : 'satu kali mengerjakan', s.least > 0 && `paling singkat ${s.least} menit`]}>
        {num('minutes', 'Durasi', 5, 480, 'menit')}{num('tries', 'Kesempatan', 1, 10, 'kali', 'Yang dipakai nilai terbaik.')}{num('least', 'Boleh dikumpulkan setelah', 0, 480, 'menit', '0 berarti kapan saja.')}</Group>
      <Group icon={ListChecks} title="Soal dan penilaian" fixed={fixed} now={[mixed, s.partial && 'jawaban sebagian dinilai', s.all && 'semua wajib dijawab']}>
        {flag('mixQuestions', 'Acak urutan soal', 'Soal dengan bacaan atau audio yang sama tetap berdekatan.')}{flag('mixOptions', 'Acak pilihan jawaban')}{flag('partial', 'Nilai jawaban yang benar sebagian', 'Misalnya 2 dari 3 pasangan benar.')}{flag('all', 'Semua soal wajib dijawab')}</Group>
      <Group icon={Award} title="Hasil" fixed={false} now={[RELEASE[s.release], s.shows === 'score' ? 'nilai saja' : 'nilai dan pembahasan', s.pass !== null && `lulus mulai ${s.pass.toLocaleString('id-ID')}`, s.ranking && 'dengan peringkat']}>
        {pick('release', 'Kapan hasil terlihat', RELEASE)}{pick('shows', 'Yang terlihat', SHOWS, s.shows === 'answers' && s.release === 'submit' ? `Untuk latihan, bukan ujian sungguhan: yang selesai lebih dulu melihat kunci saat yang lain di sesinya masih mengerjakan${s.tries > 1 ? ', dan bisa memakainya di percobaan berikutnya' : ''}.` : '')}{num('pass', 'Nilai minimal lulus', 0, 100, '', 'KKM. Boleh kosong.')}{flag('ranking', 'Tampilkan peringkat')}</Group>
      <Group icon={Shield} title="Pengawasan" fixed={fixed} now={s.watch ? [s.lock ? `Terkunci setelah ${s.lock} pelanggaran` : 'Pelanggaran hanya dicatat', s.full && 'layar penuh'] : ['Tidak diawasi']}>
        {flag('watch', 'Catat kalau keluar dari halaman ujian', 'Tidak bisa mencegah HP kedua.')}{s.watch && <>{flag('full', 'Minta layar penuh', 'Tidak berlaku di iPhone.')}{num('lock', 'Kunci setelah', 0, 50, 'pelanggaran', '0 berarti tidak pernah dikunci.')}</>}</Group>
    </div></>
}
function Group({ icon: Icon, title, now, fixed, children }: { icon: LucideIcon; title: string; now: (string | false)[]; fixed: boolean; children: ReactNode }) {
  return <details name="exam-settings" className="group"><summary className="flex cursor-pointer list-none items-center gap-3 rounded-xl p-4 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 [&::-webkit-details-marker]:hidden"><Icon className="size-5 shrink-0 text-muted-foreground" /><span className="min-w-0 flex-1"><span className="block font-medium">{title}</span><span className="block text-sm text-muted-foreground">{now.filter(Boolean).join(', ')}</span></span><ChevronDown className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" /></summary>
    <fieldset disabled={fixed} className="min-w-0 divide-y px-4 pb-3 disabled:opacity-60 sm:pl-12">{children}</fieldset></details>
}
const Row = ({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) => <div className="flex items-center justify-between gap-4 py-2.5"><div className="min-w-0"><div className="text-sm font-medium">{label}</div>{hint && <div className="text-xs text-muted-foreground">{hint}</div>}</div>{children}</div>

function NumberField({ label, value, min, max, unit, empty, onSave }: { label: string; value: number | null; min: number; max: number; unit: string; empty: boolean; onSave: (value: number | null) => Promise<unknown> }) {
  const [text, setText] = useState(String(value ?? ''))
  const save = () => { const next = text.trim() === '' ? null : Number(text); if (next === value) return; if (next === null && !empty) return setText(String(value ?? '')); void onSave(next).then(done => { if (!done) setText(String(value ?? '')) }) }
  return <span className="flex shrink-0 items-center gap-2 text-sm"><Input type="number" className="w-20 bg-card" aria-label={label} min={min} max={max} value={text} onChange={event => setText(event.target.value)} onBlur={save} onKeyDown={event => { if (event.key === 'Enter') save() }} />{unit}</span>
}
