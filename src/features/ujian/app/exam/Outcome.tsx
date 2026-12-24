/** @jsxImportSource react */
import type { Result } from '../../contract'
import { ReviewList, number } from '../question/Review'
import { Panel } from './frame'

/** A released result (SPEC 11): the score, the ranking when the exam shows one, and the answers when it shows those. */
export function Outcome({ result: { score, waiting, passed, best, ranking, review } }: { result: Result }) {
  return <>
    <Panel className="space-y-1 text-center"><h2 className="text-sm text-muted-foreground">Nilai kamu</h2>
      {waiting ? <p className="text-lg font-semibold">Menunggu koreksi</p> : <p className="text-5xl font-semibold tabular-nums">{number(score!)}</p>}
      {passed !== null && <p className={passed ? 'font-medium text-success' : 'font-medium'}>{passed ? 'Lulus' : 'Belum lulus'}</p>}
      {waiting && <p className="text-sm text-muted-foreground">Nilai muncul setelah semua jawaban uraian dikoreksi.</p>}
      {best !== null && best !== score && <p className="text-sm text-muted-foreground">Yang dipakai nilai terbaikmu: {number(best)}.</p>}</Panel>
    {ranking && ranking.of > 1 && <Panel className="space-y-3"><div className="flex items-baseline justify-between gap-3"><h2 className="font-semibold">Peringkat</h2>{ranking.place !== null && <p><b className="text-lg">{ranking.place}</b> dari {ranking.of}</p>}</div>
      <ol className="space-y-1.5 text-sm">{ranking.top.map((row, i) => <li key={i} className="flex gap-3"><span className="w-6 shrink-0 text-right text-muted-foreground tabular-nums">{row.place}</span><span className="min-w-0 break-words">{row.name}</span></li>)}</ol>
      {!ranking.final && <p className="text-xs text-muted-foreground">Masih bisa berubah sampai semua selesai dan dikoreksi.</p>}</Panel>}
    {review && <section className="space-y-3"><h2 className="font-semibold">Jawaban dan pembahasan</h2><ReviewList review={review} mode="mine" /></section>}
  </>
}
