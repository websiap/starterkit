/** @jsxImportSource react */
import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Bot, CheckCircle2, CircleDollarSign, Coins, Hand, Settings, TriangleAlert, Trash2, XCircle } from 'lucide-react'
import { toast } from 'sonner'
import { AI_STATE_LABELS, AI_USAGE_PERIODS, aiState, type AdminProduct, type AiPrice, type AiUsagePeriod, type AiUsageReport, type SemanticStatus, SEMANTIC_DIMENSIONS, usageCost } from '@/features/feedback/contract'
import { BarChart } from '@/ui/BarChart'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Input } from '@/ui/components/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Switch } from '@/ui/components/switch'
import { PageHeader } from '@/ui/page'
import { RequestError, queryClient, request } from '@/ui/shared'
import { StatCard, change } from '@/ui/StatCard'
import { LimitBar, type AiResponse } from './AiSettings'
import { formatCompact, formatDay, formatNumber, formatShare, formatUsd, periodDays, periods, totals, usageKey, VECTORIZE_FREE_DIMENSIONS, VECTORIZE_PAID_DIMENSIONS } from './usage'

type Metric = 'turns' | 'tokens' | 'cost'
const METRICS: Record<Metric, string> = { turns: 'Jawaban AI', tokens: 'Token', cost: 'Perkiraan biaya' }

/**
 * `/admin/feedback/ai`: the shared AI provider (edited in Pengaturan, section "Asisten AI") with a connection test, and
 * the AI's usage: totals against the previous period, a daily chart, each product's use and daily limit, and the model
 * prices the estimated cost uses.
 */
export default function AiPage() {
  const [days, setDays] = useState<AiUsagePeriod>(30)
  const [productId, setProductId] = useState<number | null>(null)
  const [metric, setMetric] = useState<Metric>('turns')
  // While the index catches up (or empties), the page follows it.
  const state = useQuery<AiResponse>({ queryKey: [usageKey(days)], placeholderData: keepPreviousData,
    refetchInterval: query => semanticBusy(query.state.data?.semantic) ? 5000 : false })
  const products = useQuery<AdminProduct[]>({ queryKey: ['/api/admin/feedback/products'] })
  const data = state.data
  const report = data?.report
  const live = (products.data ?? []).filter(product => product.archived_at === null)

  // The app's <main> grows with its widest content: `contain` lets the wide tables scroll instead of widening the page.
  return <div className="space-y-6 [contain:inline-size]">
    <PageHeader title="Asisten AI" description="Satu penyedia model untuk semua produk, dan pemakaian AI di semua produk. Nyalakan per produk di bagian Asisten AI produknya." />
    {state.error && <p role="alert" className="text-destructive">{state.error.message}</p>}
    <ProviderCard data={data} />
    {data && <SemanticCard status={data.semantic} />}
    <section aria-labelledby="fb-usage-title" className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="fb-usage-title" className="text-lg font-semibold">Pemakaian</h2>
          <p className="text-sm text-muted-foreground">{report ? `${formatDay(report.from)} – ${formatDay(report.to)}, menurut zona waktu perangkat ini.` : 'Memuat…'}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Select value={productId === null ? 'all' : String(productId)} onValueChange={value => setProductId(value === 'all' ? null : Number(value))}>
            <SelectTrigger className="w-48" aria-label="Produk"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Semua produk</SelectItem>
              {live.map(product => <SelectItem key={product.id} value={String(product.id)}>{product.name}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={String(days)} onValueChange={value => setDays(Number(value) as AiUsagePeriod)}>
            <SelectTrigger className="w-36" aria-label="Periode"><SelectValue /></SelectTrigger>
            <SelectContent>{AI_USAGE_PERIODS.map(period => <SelectItem key={period} value={String(period)}>{period} hari</SelectItem>)}</SelectContent>
          </Select>
        </div>
      </div>
      <Tiles report={report} productId={productId} />
      {report && <TestsLine report={report} productId={productId} />}
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 space-y-0">
          <div className="space-y-1.5"><CardTitle>Per hari</CardTitle><CardDescription>{METRICS[metric]} setiap hari pada periode ini.</CardDescription></div>
          <Select value={metric} onValueChange={value => setMetric(value as Metric)}>
            <SelectTrigger className="w-44" aria-label="Yang ditampilkan"><SelectValue /></SelectTrigger>
            <SelectContent>{(Object.keys(METRICS) as Metric[]).map(key => <SelectItem key={key} value={key}>{METRICS[key]}</SelectItem>)}</SelectContent>
          </Select>
        </CardHeader>
        <CardContent>{report ? <DailyChart report={report} productId={productId} metric={metric} /> : <p role="status" className="text-sm text-muted-foreground">Memuat…</p>}</CardContent>
      </Card>
      <ProductTable report={report} products={live} />
      {report && <PricesCard report={report} />}
    </section>
  </div>
}

function ProviderCard({ data }: { data: AiResponse | undefined }) {
  const [test, setTest] = useState<{ ok: boolean; error?: string; ms?: number } | 'running' | null>(null)
  const ready = data && data.baseUrl && data.keySet && data.model
  async function runTest() {
    setTest('running')
    try { setTest(await request<{ ok: boolean; error?: string; ms?: number }>('/api/admin/feedback/ai/test', 'POST')) }
    catch (error) { setTest({ ok: false, error: error instanceof Error ? error.message : 'Gagal.' }) }
  }
  return <Card>
    <CardHeader><CardTitle>Penyedia</CardTitle><CardDescription>API yang kompatibel dengan OpenAI (chat completions dengan tool calling).</CardDescription></CardHeader>
    <CardContent className="space-y-4">
      {data ? <dl className="grid max-w-xl grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
        <dt className="text-muted-foreground">Base URL</dt><dd className="break-all">{data.baseUrl || <span className="text-muted-foreground">Belum diisi</span>}</dd>
        <dt className="text-muted-foreground">API key</dt><dd>{data.keySet ? 'Tersimpan' : <span className="text-muted-foreground">Belum diisi</span>}</dd>
        <dt className="text-muted-foreground">Model bawaan</dt><dd className="break-all">{data.model || <span className="text-muted-foreground">Belum diisi</span>}</dd>
      </dl> : <p role="status" className="text-sm text-muted-foreground">Memuat…</p>}
      <div className="flex flex-wrap items-center gap-2">
        <Button asChild variant="outline"><Link to="/admin/settings"><Settings />Ubah di Pengaturan</Link></Button>
        <Button onClick={() => void runTest()} disabled={!ready || test === 'running'}>{test === 'running' ? 'Menguji…' : 'Uji koneksi'}</Button>
      </div>
      {test && test !== 'running' && <p role="status" className={`flex items-center gap-2 text-sm ${test.ok ? 'text-emerald-700 dark:text-emerald-400' : 'text-destructive'}`}>
        {test.ok ? <><CheckCircle2 className="size-4" aria-hidden="true" />Terhubung ({test.ms} ms).</> : <><XCircle className="size-4" aria-hidden="true" />{test.error}</>}</p>}
      {data && !ready && <p className="text-sm text-muted-foreground">Selama penyedia belum lengkap, semua pesan widget langsung ke tim.</p>}
    </CardContent>
  </Card>
}

/** Admins' test answers ("Uji asisten") of the period: apart from the tiles, which count visitors' answers. */
function TestsLine({ report, productId }: { report: AiUsageReport; productId: number | null }) {
  const rows = report.tests.filter(row => productId === null || row.product_id === productId)
  if (!rows.length) return null
  const turns = rows.reduce((sum, row) => sum + row.turns, 0)
  const tokens = rows.reduce((sum, row) => sum + row.tokens_in + row.tokens_out, 0)
  const priced = new Set(report.prices.map(price => price.model))
  const unpriced = rows.some(row => !priced.has(row.model))
  return <p className="text-sm text-muted-foreground">Uji asisten (tidak termasuk di atas): {formatNumber(turns)} jawaban, {formatCompact(tokens)} token,
    perkiraan {formatUsd(usageCost(rows, report.prices))}{unpriced ? '*' : ''}.</p>
}

function Tiles({ report, productId }: { report: AiUsageReport | undefined; productId: number | null }) {
  const loading = !report
  const { current, previous } = report ? periods(report, productId) : { current: [], previous: [] }
  const now = totals(current, report?.prices ?? [])
  const before = totals(previous, report?.prices ?? [])
  const hadBefore = previous.length > 0
  return <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
    <StatCard label="Jawaban AI" icon={Bot} loading={loading} value={formatNumber(now.turns)}
      delta={hadBefore ? change(now.turns, before.turns) : null} hint={hadBefore ? 'vs periode lalu' : undefined} />
    <StatCard label="Selesai oleh AI" icon={CheckCircle2} loading={loading} value={formatShare(now.answered, now.turns)}
      hint={`${formatNumber(now.answered)} jawaban tanpa diteruskan ke tim`} />
    <StatCard label="Diteruskan ke tim" icon={Hand} loading={loading} value={formatNumber(now.handoffs)} hint={`${formatShare(now.handoffs, now.turns)} dari jawaban AI`} />
    <StatCard label="Gagal" icon={TriangleAlert} loading={loading} value={formatNumber(now.failures)} hint={`${formatShare(now.failures, now.turns)} dari jawaban AI`} />
    <StatCard label="Token" icon={Coins} loading={loading} value={formatCompact(now.tokens_in + now.tokens_out)}
      hint={`Input ${formatCompact(now.tokens_in)}, output ${formatCompact(now.tokens_out)}`} />
    <StatCard label="Perkiraan biaya" icon={CircleDollarSign} loading={loading} value={formatUsd(now.cost)}
      hint={now.unpriced ? 'Ada model tanpa harga: isi di Harga model di bawah.' : hadBefore ? `Periode lalu ${formatUsd(before.cost)}` : undefined} />
  </div>
}

function DailyChart({ report, productId, metric }: { report: AiUsageReport; productId: number | null; metric: Metric }) {
  const { current } = periods(report, productId)
  const data = periodDays(report).map(day => {
    const sum = totals(current.filter(row => row.day === day), report.prices)
    const value = metric === 'turns' ? sum.turns : metric === 'tokens' ? sum.tokens_in + sum.tokens_out : sum.cost
    return { label: formatDay(day), value, detail: <>
      <span className="block">{formatNumber(sum.turns)} jawaban, {formatNumber(sum.handoffs)} diteruskan, {formatNumber(sum.failures)} gagal</span>
      <span className="block">{formatCompact(sum.tokens_in + sum.tokens_out)} token, {formatUsd(sum.cost)}</span>
    </> }
  })
  return <BarChart data={data} label={`${METRICS[metric]} per hari`} format={metric === 'cost' ? formatUsd : formatCompact} empty="Belum ada jawaban AI di periode ini." />
}

function ProductTable({ report, products }: { report: AiUsageReport | undefined; products: AdminProduct[] }) {
  return <Card>
    <CardHeader><CardTitle>Per produk</CardTitle><CardDescription>Pemakaian tiap produk pada periode ini, dan jawaban 24 jam terakhir dibanding batas hariannya.</CardDescription></CardHeader>
    <CardContent className="overflow-x-auto">
      <table className="w-full min-w-[760px] text-sm">
        <thead><tr className="border-b text-left text-muted-foreground">
          <th className="py-2 font-medium">Produk</th><th className="py-2 font-medium">Model</th>
          <th className="py-2 text-right font-medium">Jawaban</th><th className="py-2 text-right font-medium">Diteruskan</th>
          <th className="py-2 text-right font-medium">Gagal</th><th className="py-2 text-right font-medium">Token</th>
          <th className="py-2 text-right font-medium">Biaya</th><th className="py-2 pl-4 font-medium">24 jam terakhir</th>
        </tr></thead>
        <tbody>{products.map(product => {
          const sum = totals(report ? periods(report, product.id).current : [], report?.prices ?? [])
          const limit = report?.limits.find(row => row.product_id === product.id)
          return <tr key={product.id} className="border-b last:border-0">
            <td className="py-2"><a href={`/app/produk/${product.slug}/ai`} className="hover:underline">{product.name}</a></td>
            <td className="max-w-48 truncate py-2">{aiState(product) === 'on' ? (product.ai_model ?? 'Bawaan') : <span className="text-muted-foreground">{AI_STATE_LABELS[aiState(product)]}</span>}</td>
            <td className="py-2 text-right tabular-nums">{formatNumber(sum.turns)}</td>
            <td className="py-2 text-right tabular-nums">{formatNumber(sum.handoffs)}</td>
            <td className="py-2 text-right tabular-nums">{formatNumber(sum.failures)}</td>
            <td className="py-2 text-right tabular-nums">{formatCompact(sum.tokens_in + sum.tokens_out)}</td>
            <td className="py-2 text-right tabular-nums">{formatUsd(sum.cost)}{sum.unpriced && <span className="text-muted-foreground" title="Ada model tanpa harga">*</span>}</td>
            <td className="py-2 pl-4">{limit ? <LimitBar used={limit.last_24h} limit={limit.limit} /> : '–'}</td>
          </tr>
        })}</tbody>
      </table>
    </CardContent>
  </Card>
}

const semanticBusy = (status: SemanticStatus | undefined) => !!status && !status.error && (status.deletes > 0 || (status.enabled && status.indexed < status.chunks))
const timeFormat = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' })
const refreshAi = () => queryClient.invalidateQueries({ predicate: query => String(query.queryKey[0]).startsWith('/api/admin/feedback/ai') })

/** Semantic search: the switch, how much of the help is in the index, its room in Vectorize, the last error. */
function SemanticCard({ status }: { status: SemanticStatus }) {
  const [busy, setBusy] = useState(false)
  const stored = status.indexed * SEMANTIC_DIMENSIONS
  async function run(action: () => Promise<unknown>, done: string) {
    if (busy) return
    setBusy(true)
    try { await action(); await refreshAi(); toast.success(done) }
    catch (failure) { toast.error(failure instanceof Error ? failure.message : 'Gagal menyimpan.') }
    finally { setBusy(false) }
  }
  const toggle = (enabled: boolean) => run(() => request('/api/admin/feedback/ai/semantic', 'PUT', { enabled }),
    enabled ? 'Pencarian semantik menyala. Isi bantuan diindeks di latar belakang.' : 'Pencarian semantik mati. Indeks dikosongkan.')
  return <Card>
    <CardHeader>
      <CardTitle>Pencarian semantik</CardTitle>
      <CardDescription>AI juga mencari menurut makna, bukan hanya kata yang sama: "cara bayar" menemukan "metode pembayaran". Memakai Workers AI dan Vectorize di akun Cloudflare aplikasi ini; keduanya punya jatah gratis. Mati: AI mencari dengan kata kunci saja.</CardDescription>
    </CardHeader>
    <CardContent className="space-y-4">
      <label className="flex items-center gap-3 text-sm font-medium">
        <Switch checked={status.enabled} disabled={busy} onCheckedChange={value => void toggle(value)} />Pencarian semantik
      </label>
      {(status.enabled || status.deletes > 0) && <dl className="grid max-w-xl grid-cols-[auto_1fr] items-center gap-x-4 gap-y-2 text-sm">
        {status.enabled && <><dt className="text-muted-foreground">Terindeks</dt>
          <dd><LimitBar used={status.indexed} limit={Math.max(status.chunks, 1)} label="Potongan bantuan yang sudah terindeks" progress />
            <span className="sr-only"> potongan bantuan dan halaman situs</span></dd></>}
        {status.deletes > 0 && <><dt className="text-muted-foreground">Dihapus dari indeks</dt><dd className="tabular-nums">{formatNumber(status.deletes)} vektor tersisa</dd></>}
        {status.enabled && <><dt className="text-muted-foreground">Ruang Vectorize</dt>
          <dd className="tabular-nums">{formatCompact(stored)} dimensi tersimpan ({formatShare(stored, VECTORIZE_FREE_DIMENSIONS)} jatah paket Free, {formatShare(stored, VECTORIZE_PAID_DIMENSIONS)} jatah paket Paid)</dd></>}
        {status.synced_at && <><dt className="text-muted-foreground">Sinkron berhasil</dt><dd>{timeFormat.format(status.synced_at)}</dd></>}
      </dl>}
      {semanticBusy(status) && <p role="status" className="text-sm text-muted-foreground">Sedang menyelaraskan indeks…</p>}
      {status.error && <p role="alert" className="flex items-start gap-2 text-sm text-destructive"><TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        <span>Sinkron terakhir gagal{status.error_at ? ` (${timeFormat.format(status.error_at)})` : ''}: {/[.!?]$/.test(status.error) ? status.error : `${status.error}.`} Selama itu AI tetap mencari dengan kata kunci.</span></p>}
      {status.enabled && <div className="space-y-1">
        <Button variant="outline" disabled={busy} onClick={() => void run(() => request('/api/admin/feedback/ai/semantic', 'POST', {}), 'Indeks dibangun ulang di latar belakang.')}>Bangun ulang indeks</Button>
        <p className="text-xs text-muted-foreground">Setelah memulihkan backup, atau bila hasil pencarian terasa usang.</p>
      </div>}
    </CardContent>
  </Card>
}

function PricesCard({ report }: { report: AiUsageReport }) {
  return <Card>
    <CardHeader>
      <CardTitle>Harga model</CardTitle>
      <CardDescription>Dalam dolar AS per 1 juta token, sesuai harga penyedia. Dipakai untuk perkiraan biaya; model tanpa harga tidak dihitung.</CardDescription>
    </CardHeader>
    <CardContent>
      {report.models.length === 0 && <p className="text-sm text-muted-foreground">Belum ada model yang dipakai dalam 90 hari terakhir.</p>}
      <ul className="divide-y">{report.models.map(model => <PriceRow key={model} model={model} price={report.prices.find(price => price.model === model)} />)}</ul>
    </CardContent>
  </Card>
}

function PriceRow({ model, price }: { model: string; price: AiPrice | undefined }) {
  const [input, setInput] = useState(price ? String(price.input_per_m) : '')
  const [output, setOutput] = useState(price ? String(price.output_per_m) : '')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const dirty = input !== (price ? String(price.input_per_m) : '') || output !== (price ? String(price.output_per_m) : '')
  const refresh = () => queryClient.invalidateQueries({ predicate: query => String(query.queryKey[0]).startsWith('/api/admin/feedback/ai') })
  const id = `fb-price-${model.replace(/[^\w-]/g, '_')}`

  async function save(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    setBusy(true); setErrors({})
    try {
      await request('/api/admin/feedback/ai/prices', 'PUT', { model, inputPerM: input.trim() === '' ? null : Number(input.replace(',', '.')), outputPerM: output.trim() === '' ? null : Number(output.replace(',', '.')) })
      await refresh()
      toast.success(`Harga ${model} tersimpan.`)
    } catch (failure) {
      setErrors((failure instanceof RequestError ? (failure.data as { errors?: Record<string, string> }).errors : undefined) ?? { form: failure instanceof Error ? failure.message : 'Gagal menyimpan.' })
    } finally { setBusy(false) }
  }

  async function remove() {
    try {
      await request(`/api/admin/feedback/ai/prices?model=${encodeURIComponent(model)}`, 'DELETE')
      setInput(''); setOutput('')
      await refresh()
      toast.success(`Harga ${model} dihapus.`)
    } catch (failure) { toast.error(failure instanceof Error ? failure.message : 'Gagal menghapus.') }
  }

  const error = errors.inputPerM ?? errors.outputPerM ?? errors.model ?? errors.form
  return <li className="py-3">
    <form onSubmit={save} className="flex flex-wrap items-end gap-3" noValidate>
      <div className="min-w-0 flex-1 basis-48">
        <p className="break-all text-sm font-medium">{model}</p>
        <p className="text-xs text-muted-foreground">{price ? `Input ${formatUsd(price.input_per_m)}, output ${formatUsd(price.output_per_m)} per 1 juta token` : 'Belum ada harga'}</p>
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-1 text-xs text-muted-foreground" htmlFor={`${id}-in`}>Input (USD)
          <Input id={`${id}-in`} inputMode="decimal" className="w-24" value={input} onChange={event => setInput(event.target.value)}
            aria-invalid={Boolean(errors.inputPerM)} />
        </label>
        <label className="flex flex-col gap-1 text-xs text-muted-foreground" htmlFor={`${id}-out`}>Output (USD)
          <Input id={`${id}-out`} inputMode="decimal" className="w-24" value={output} onChange={event => setOutput(event.target.value)}
            aria-invalid={Boolean(errors.outputPerM)} />
        </label>
        <Button type="submit" variant="outline" disabled={busy || !dirty}>{busy ? 'Menyimpan…' : 'Simpan'}</Button>
        {price && <Button type="button" variant="ghost" size="icon" aria-label={`Hapus harga ${model}`} onClick={() => void remove()}><Trash2 /></Button>}
      </div>
    </form>
    {error && <p role="alert" className="mt-1 text-sm text-destructive">{error}</p>}
  </li>
}
