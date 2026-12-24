/** @jsxImportSource react */
// Which questions work and which need a look (SPEC 12).
import { useQuery } from '@tanstack/react-query'
import { ChevronDown, KeyRound, SearchCheck, TriangleAlert } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Skeleton } from '@/ui/components/skeleton'
import { EmptyState } from '@/ui/page'
import { TYPE_LABELS, type Analysis as Data, type ItemFigures } from '../../contract'
import { ENOUGH, easeLabel, gapLabel } from '../../analysis'
import { LETTERS } from '../question/QuestionView'
import { BriefText } from '../question/RichText'
import { useWords } from '../words'

const two = (value: number) => value.toFixed(2).replace('.', ',')
const WHY = {
  gap: 'Yang nilainya tinggi justru lebih sering salah di soal ini. Kuncinya mungkin keliru.',
  hard: 'Hampir tidak ada yang mendapat poin penuh. Kuncinya mungkin keliru, atau soalnya terlalu sulit.',
}

export function Analysis({ path }: { path: string }) {
  const { data, error, refetch } = useQuery<Data>({ queryKey: [`${path}/analysis`] }), who = useWords().participant.toLowerCase()
  if (error && !data) return <EmptyState title="Analisis tidak bisa dimuat." description={error.message} action={<Button variant="outline" onClick={() => void refetch()}>Coba lagi</Button>} />
  if (!data) return <div className="space-y-3"><Skeleton className="h-16" /><Skeleton className="h-64" /></div>
  if (!data.count) return <EmptyState title="Belum ada yang bisa dianalisis." description="Analisis muncul begitu jawaban pertama dikumpulkan." />
  const wrong = data.items.filter(item => item.check)
  return <div className="space-y-6">
    <p className="max-w-prose text-sm text-muted-foreground">Dari {data.count} pengerjaan pertama.{data.count < ENOUGH && ` Daya beda dan pengecoh baru bisa dinilai mulai ${ENOUGH} ${who}.`} <b className="font-medium text-foreground">Kesukaran</b> adalah rata-rata bagian poin yang didapat: makin kecil, makin sulit. <b className="font-medium text-foreground">Daya beda</b> membandingkan {who} dengan nilai tertinggi dan terendah: makin besar, makin baik soalnya.</p>
    {wrong.length > 0 && <section className="space-y-2"><h2 className="flex items-center gap-2 font-semibold"><TriangleAlert className="size-4 text-warning" />Perlu diperiksa</h2>
      <ul className="divide-y rounded-xl border border-warning/50 bg-card">{wrong.map(item => <li key={item.id} className="flex flex-wrap items-center gap-3 p-3 sm:px-4"><div className="min-w-48 flex-1"><div className="line-clamp-2 break-words">{item.n}. <BriefText text={item.body} /></div><p className="text-sm text-muted-foreground">{item.type === 'essay' && item.check === 'hard' ? 'Nilai soal ini hampir selalu rendah. Mungkin terlalu sulit, atau pertanyaannya kurang jelas.' : WHY[item.check!]}</p></div>
        <Button asChild size="sm" variant="outline"><Link to={`?bagian=soal&soal=${item.id}${item.type === 'essay' ? '' : '&kunci=1'}`}>{item.type === 'essay' ? <><SearchCheck />Lihat soal</> : <><KeyRound />Koreksi kunci</>}</Link></Button></li>)}</ul></section>}
    <section className="space-y-2"><h2 className="font-semibold">Semua soal</h2><ol className="divide-y rounded-xl border bg-card">{data.items.map(item => <Item key={item.id} item={item} total={data.count} />)}</ol></section>
  </div>
}

function Item({ item, total }: { item: ItemFigures; total: number }) {
  const tone = item.gap === null ? '' : item.gap >= 0.3 ? 'text-success' : item.gap < 0 ? 'text-destructive' : ''
  return <li className="space-y-3 p-3 sm:px-4">
    <div className="flex flex-wrap items-start gap-x-6 gap-y-3">
      <div className="min-w-48 flex-1"><div className="line-clamp-2 break-words">{item.n}. <BriefText text={item.body} /></div><p className="text-sm text-muted-foreground">{TYPE_LABELS[item.type]}{item.empty > 0 && ` · ${item.empty} tidak menjawab`}</p></div>
      <dl className="grid w-full grid-cols-2 gap-4 text-sm sm:w-80"><div><dt className="text-muted-foreground">Kesukaran</dt><dd>{item.ease === null ? 'Menunggu koreksi' : <><b className="font-semibold tabular-nums">{two(item.ease)}</b> {easeLabel(item.ease)}</>}</dd></div>
        <div><dt className="text-muted-foreground">Daya beda</dt><dd className={tone}>{item.gap !== null ? <><b className="font-semibold tabular-nums">{two(item.gap)}</b> {gapLabel(item.gap)}</> : total >= ENOUGH ? 'Menunggu koreksi uraian' : `Belum cukup data (paling sedikit ${ENOUGH} peserta).`}</dd></div></dl>
    </div>
    {item.options && <details className="group"><summary className="inline-flex cursor-pointer list-none items-center gap-1 rounded text-sm font-medium text-primary outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">Pilihan jawaban{item.options.some(option => option.idle) && <span className="font-normal text-muted-foreground">({item.options.filter(option => option.idle).length} tidak berfungsi)</span>}<ChevronDown className="size-4 transition-transform group-open:rotate-180" /></summary>
      <ul className="mt-2 space-y-2">{item.options.map((option, at) => { const share = Math.round(option.chosen / total * 100); return <li key={at} className="grid grid-cols-[1.25rem_1fr_auto] items-center gap-x-2 text-sm"><b className="font-medium">{LETTERS[at]}</b><span className="min-w-0 break-words"><BriefText text={option.t} />{option.ok && <Badge variant="secondary" className="ml-2">Kunci</Badge>}{option.idle && <Badge variant="outline" className="ml-2">Tidak berfungsi</Badge>}</span><span className="text-right tabular-nums">{option.chosen} ({share}%)</span>
        <span aria-hidden="true" className="col-span-2 col-start-2 mt-1 h-1.5 overflow-hidden rounded-full bg-muted"><span className={`block h-full rounded-full ${option.ok ? 'bg-success' : 'bg-muted-foreground/50'}`} style={{ width: `${share}%` }} /></span></li> })}</ul></details>}
  </li>
}
