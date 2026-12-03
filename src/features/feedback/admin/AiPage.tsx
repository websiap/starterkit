/** @jsxImportSource react */
import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Bot, CheckCircle2, CircleDollarSign, Coins, Hand, Settings, TriangleAlert, Trash2, XCircle } from 'lucide-react'
import { toast } from 'sonner'
import { AI_USAGE_PERIODS, type AiPrice, type AiUsagePeriod, type AiUsageReport, type Product } from '@/features/feedback/contract'
import { BarChart } from '@/ui/BarChart'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Input } from '@/ui/components/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { PageHeader } from '@/ui/page'
import { RequestError, queryClient, request } from '@/ui/shared'
import { StatCard, change } from '@/ui/StatCard'
import { LimitBar, type AiResponse } from './AiSettings'
import { formatCompact, formatDay, formatNumber, formatShare, formatUsd, periodDays, periods, totals, usageKey } from './usage'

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
  const state = useQuery<AiResponse>({ queryKey: [usageKey(days)], placeholderData: keepPreviousData })
  const products = useQuery<Product[]>({ queryKey: ['/api/admin/feedback/products'] })
  const data = state.data
  const report = data?.report
  const live = (products.data ?? []).filter(product => product.archived_at === null)

  return <div className="space-y-6">
    <PageHeader title="Asisten AI" description="Satu penyedia model untuk semua produk, dan pemakaian AI di semua produk. Nyalakan per produk di bagian Asisten AI produknya." />
    {state.error && <p role="alert" className="text-destructive">{state.error.message}</p>}
    <ProviderCard data={data} />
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

function ProductTable({ report, products }: { report: AiUsageReport | undefined; products: Product[] }) {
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
            <td className="max-w-48 truncate py-2">{product.ai_enabled ? (product.ai_model ?? 'Bawaan') : <span className="text-muted-foreground">AI mati</span>}</td>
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
