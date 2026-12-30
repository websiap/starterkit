/** @jsxImportSource react */
// Review queue, open reports, and deleted posts (docs/urunjawab/SPEC.md, section 9).
import { useQuery } from '@tanstack/react-query'
import { Check, ShieldCheck, Trash2, Undo2, X } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { Button } from '@/ui/components/button'
import { Label } from '@/ui/components/label'
import { Tabs, TabsList, TabsTrigger } from '@/ui/components/tabs'
import { Textarea } from '@/ui/components/textarea'
import { EmptyState, PageHeader } from '@/ui/page'
import { request } from '@/ui/shared'
import { toast } from 'sonner'
import { LIMITS, REPORT_REASONS, RESTORED, postPath, type DeletedItem, type DeletedPage, type ReportItem, type ReviewItem } from '../contract'
import { nf } from '../format'
import { Ago, Author, Post, run } from './parts'
import { useCounts } from './session'
import { LINK } from './styles'

const TABS = { antrean: { label: 'Antrean', url: 'queue', empty: 'Tidak ada tulisan yang menunggu' }, laporan: { label: 'Laporan', url: 'reports', empty: 'Tidak ada laporan terbuka' }, dihapus: { label: 'Dihapus', url: 'deleted', empty: 'Belum ada tulisan atau komentar yang dihapus' } } as const
type Tab = keyof typeof TABS
const MOD = '/api/urunjawab/mod'

export default function Moderation() {
  const waiting = useCounts()?.moderation
  const counts: Partial<Record<string, number>> = { antrean: waiting?.waiting, laporan: waiting?.reports }
  const [params, setParams] = useSearchParams()
  const wanted = params.get('tab') ?? 'antrean'
  const tab: Tab = Object.hasOwn(TABS, wanted) ? wanted as Tab : 'antrean'
  const { data, error } = useQuery<{ items: (ReviewItem | ReportItem)[] }>({ queryKey: [`${MOD}/${TABS[tab].url}`], enabled: tab !== 'dihapus' })
  return <div className="space-y-6">
    <PageHeader title="Antrean & laporan" description="Tinjau tulisan akun baru dan laporan anggota. Yang paling lama menunggu di atas." />
    <Tabs value={tab} onValueChange={value => setParams(value === 'antrean' ? {} : { tab: value }, { replace: true })}><TabsList>{Object.entries(TABS).map(([id, { label }]) => <TabsTrigger key={id} value={id}>{label}{counts[id] !== undefined && <span className="text-muted-foreground tabular-nums">{counts[id]}</span>}</TabsTrigger>)}</TabsList></Tabs>
    {error && <p role="alert" className="text-sm text-destructive">{error.message}</p>}
    {tab === 'dihapus' ? <DeletedList page={Math.max(1, Number(params.get('halaman')) || 1)} onPage={page => setParams({ tab, ...(page > 1 ? { halaman: String(page) } : {}) })} /> : data && (data.items.length ? <div className="max-w-3xl space-y-4">{data.items.map(item => tab === 'laporan' ? <Report key={item.id} report={item as ReportItem} /> : <Waiting key={item.id} post={item as ReviewItem} />)}
      {data.items.length === 50 && <p className="text-sm text-muted-foreground">Menampilkan 50 pertama.</p>}</div>
      : <EmptyState className="max-w-3xl" icon={ShieldCheck} title={TABS[tab].empty} />)}
  </div>
}
const Card = ({ children }: { children: ReactNode }) => <article className="space-y-4 rounded-xl border bg-card p-4 sm:p-5">{children}</article>
/** One write at a time per card: `send` answers whether it went through. */
function useSend() {
  const [busy, setBusy] = useState(false)
  const send = async <T,>(path: string, method: string, message: string | ((result: T) => string), body?: unknown) => { setBusy(true); await run(`${MOD}/${path}`, method, message, body); setBusy(false) }
  return { busy, send }
}

function Waiting({ post }: { post: ReviewItem }) {
  const { busy, send } = useSend()
  const [rejecting, setRejecting] = useState(false)
  const [reason, setReason] = useState('')
  return <Card><Post post={post} />
    <div className="flex flex-wrap gap-2 border-t pt-4"><Button disabled={busy} onClick={() => send(`posts/${post.id}/approve`, 'POST', 'Tulisan tayang dan akunnya disetujui.', {})}><Check />Setujui</Button>
      <Button variant="outline" disabled={busy} onClick={() => setRejecting(true)}><X />Tolak</Button></div>
    <ConfirmDialog open={rejecting} onOpenChange={setRejecting} title="Tolak tulisan" description="Penulis membaca alasan ini dan bisa menyunting lalu mengirimnya lagi." confirmLabel="Tolak" destructive
      onConfirm={async () => { await request(`${MOD}/posts/${post.id}/reject`, 'POST', { reason }); toast.success('Tulisan ditolak.') }}>
      <div className="space-y-2"><Label htmlFor={`alasan-${post.id}`}>Alasan</Label><Textarea id={`alasan-${post.id}`} rows={3} maxLength={LIMITS.reason[1]} value={reason} onChange={event => setReason(event.target.value)} /></div>
    </ConfirmDialog>
  </Card>
}
function Report({ report: { id, reason, note, reporter, created_at, post, comment } }: { report: ReportItem }) {
  const { busy, send } = useSend()
  return <Card>
    <div className="space-y-1 text-sm"><p><b className="font-semibold">{REPORT_REASONS[reason]}</b> · dilaporkan <Author person={reporter} />, <Ago at={created_at} /></p>{note && <p className="break-words text-muted-foreground">"{note}"</p>}</div>
    <div className="space-y-3 rounded-lg bg-muted/60 p-4">{comment
      ? <><p className="text-xs text-muted-foreground">Komentar oleh <Author person={comment.author} /> pada <a className={LINK} href={postPath(post)}>{post.question.title}</a></p><p className="text-sm break-words whitespace-pre-line">{comment.body}</p></>
      : <><Post post={post} /><a className={`text-sm ${LINK}`} href={postPath(post)}>Buka di situs</a></>}</div>
    <div className="flex flex-wrap gap-2"><Button variant="destructive" disabled={busy} onClick={() => send(`reports/${id}`, 'DELETE', 'Dihapus, laporan selesai.')}><Trash2 />Hapus {comment ? 'komentar' : 'tulisan'}</Button>
      <Button variant="outline" disabled={busy} onClick={() => send(`reports/${id}`, 'POST', 'Laporan diabaikan.', {})}>Abaikan laporan</Button></div>
  </Card>
}
function DeletedList({ page, onPage }: { page: number; onPage: (page: number) => void }) {
  const { data, error } = useQuery<DeletedPage>({ queryKey: [`${MOD}/deleted?halaman=${page}`] })
  if (error) return <p role="alert" className="text-sm text-destructive">{error.message}</p>
  if (!data) return null
  if (!data.items.length && page === 1) return <EmptyState className="max-w-3xl" icon={ShieldCheck} title={TABS.dihapus.empty} />
  return <div className="max-w-3xl space-y-4">
    {data.items.map(item => <Deleted key={`${item.comment ? 'komentar' : 'tulisan'}-${item.id}`} item={item} />)}
    {(page > 1 || data.next) && <div className="flex items-center gap-2 text-sm">{page > 1 && <Button variant="outline" onClick={() => onPage(page - 1)}>Sebelumnya</Button>}
      <span className="text-muted-foreground">Halaman {page}</span>{data.next && <Button variant="outline" onClick={() => onPage(page + 1)}>Berikutnya</Button>}</div>}
  </div>
}
function Deleted({ item: { id, post, comment, deleted_at, erased, comments, answers } }: { item: DeletedItem }) {
  const { busy, send } = useSend()
  const [erasing, setErasing] = useState(false)
  const question = !comment && post.kind === 'question'
  const what = comment ? 'Komentar' : question ? 'Pertanyaan' : 'Jawaban'
  if (erased) return <Card><p className="text-sm text-muted-foreground"><b className="font-medium text-foreground">{what}</b> dihapus permanen oleh <Author person={erased.by} />, <Ago at={erased.at} />.
    {question && answers > 0 && <> <a className={LINK} href={postPath(post)}>Lihat {nf(answers)} jawaban yang masih tersimpan</a></>}</p></Card>
  // What is lost, and what is not, before it cannot be undone.
  const lost = comment ? ['Isi komentar dan keterangan laporannya hilang dari database.'] : [
    question ? 'Judul, isi, semua versi lama, keterangan laporan, dan tag yang hanya dipakai pertanyaan ini hilang dari database.' : 'Isi, semua versi lama, dan keterangan laporannya hilang dari database.',
    ...(comments ? [`${nf(comments)} komentar di bawahnya ikut hilang, termasuk komentar orang lain.`] : []),
    ...(question && answers ? [`${nf(answers)} jawaban di bawahnya tidak ikut dihapus. Jawaban itu tetap tersimpan, tetapi tidak tayang lagi. Hanya moderator yang bisa membukanya.`] : []),
  ]
  return <Card>
    {comment ? <div className="space-y-3"><p className="text-sm text-muted-foreground">Komentar oleh <Author person={comment.author} /> pada <a className={LINK} href={postPath(post)}>{post.question.title}</a></p><p className="text-sm break-words whitespace-pre-line">{comment.body}</p></div>
      : <Post post={post} />}
    <div className="flex flex-wrap items-center gap-2 border-t pt-4">
      {!comment && <Button variant="outline" disabled={busy} onClick={() => send(`posts/${id}/restore`, 'POST', ({ status }: { status: keyof typeof RESTORED }) => RESTORED[status], {})}><Undo2 />Pulihkan</Button>}
      <Button variant="ghost" className="text-destructive hover:text-destructive" disabled={busy} onClick={() => setErasing(true)}><Trash2 />Hapus permanen</Button>
      <span className="ml-auto text-xs text-muted-foreground">Dihapus <Ago at={deleted_at} /></span></div>
    <ConfirmDialog open={erasing} onOpenChange={setErasing} title={`Hapus ${what.toLowerCase()} ini selamanya?`} description="Ini tidak bisa dibatalkan atau dipulihkan." confirmLabel="Hapus permanen" destructive
      onConfirm={async () => { await request(`${MOD}/${comment ? 'comments' : 'posts'}/${id}`, 'DELETE'); toast.success(`${what} dihapus permanen.`) }}>
      <ul className="list-disc space-y-1.5 pl-5 text-sm text-muted-foreground">{[...lost, 'Siapa yang menghapus dan kapan tetap tercatat.', 'File backup yang sudah ada masih memuat teksnya.'].map(line => <li key={line}>{line}</li>)}</ul>
    </ConfirmDialog>
  </Card>
}
