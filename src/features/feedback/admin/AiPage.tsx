/** @jsxImportSource react */
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { CheckCircle2, Settings, XCircle } from 'lucide-react'
import type { AiUsageRow, Product } from '@/features/feedback/contract'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { PageHeader } from '@/ui/page'
import { request } from '@/ui/shared'
import type { AiState } from './AiSettings'

const number = new Intl.NumberFormat('id-ID')

/**
 * `/admin/feedback/ai`: the shared AI provider (edited in Pengaturan, section "Asisten AI"), a connection test, which
 * products use it, and usage over the last 30 days.
 */
export default function AiPage() {
  const state = useQuery<AiState & { usage: AiUsageRow[] }>({ queryKey: ['/api/admin/feedback/ai'] })
  const products = useQuery<Product[]>({ queryKey: ['/api/admin/feedback/products'] })
  const [test, setTest] = useState<{ ok: boolean; error?: string; ms?: number } | 'running' | null>(null)
  const data = state.data

  async function runTest() {
    setTest('running')
    try { setTest(await request<{ ok: boolean; error?: string; ms?: number }>('/api/admin/feedback/ai/test', 'POST')) }
    catch (error) { setTest({ ok: false, error: error instanceof Error ? error.message : 'Gagal.' }) }
  }

  const byProduct = new Map<number, { turns: number; tokens: number; handoffs: number; failures: number }>()
  for (const row of data?.usage ?? []) {
    const total = byProduct.get(row.product_id) ?? { turns: 0, tokens: 0, handoffs: 0, failures: 0 }
    byProduct.set(row.product_id, { turns: total.turns + row.turns, tokens: total.tokens + row.tokens_in + row.tokens_out, handoffs: total.handoffs + row.handoffs, failures: total.failures + row.failures })
  }
  const ready = data && data.baseUrl && data.keySet && data.model

  return <div className="space-y-6">
    <PageHeader title="Asisten AI" description="Satu penyedia model untuk semua produk. Nyalakan per produk di tab AI halaman produk." />
    {state.error && <p role="alert" className="text-destructive">{state.error.message}</p>}
    <Card>
      <CardHeader><CardTitle>Penyedia</CardTitle><CardDescription>API yang kompatibel dengan OpenAI (chat completions dengan tool calling).</CardDescription></CardHeader>
      <CardContent className="space-y-4">
        {data ? <dl className="grid max-w-xl grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
          <dt className="text-muted-foreground">Base URL</dt><dd className="break-all">{data.baseUrl || <span className="text-muted-foreground">Belum diisi</span>}</dd>
          <dt className="text-muted-foreground">API key</dt><dd>{data.keySet ? 'Tersimpan' : <span className="text-muted-foreground">Belum diisi</span>}</dd>
          <dt className="text-muted-foreground">Model bawaan</dt><dd>{data.model || <span className="text-muted-foreground">Belum diisi</span>}</dd>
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
    <Card>
      <CardHeader><CardTitle>Pemakaian 30 hari</CardTitle><CardDescription>Jawaban AI, token, berapa yang diteruskan ke tim, dan yang gagal.</CardDescription></CardHeader>
      <CardContent className="overflow-x-auto">
        <table className="w-full min-w-[560px] text-sm">
          <thead><tr className="border-b text-left text-muted-foreground">
            <th className="py-2 font-medium">Produk</th><th className="py-2 font-medium">AI</th>
            <th className="py-2 text-right font-medium">Jawaban</th><th className="py-2 text-right font-medium">Token</th>
            <th className="py-2 text-right font-medium">Diteruskan</th><th className="py-2 text-right font-medium">Gagal</th>
          </tr></thead>
          <tbody>{(products.data ?? []).filter(product => product.archived_at === null).map(product => {
            const usage = byProduct.get(product.id)
            return <tr key={product.id} className="border-b last:border-0">
              <td className="py-2"><Link to={`/admin/feedback/produk/${product.slug}?tab=ai`} className="hover:underline">{product.name}</Link></td>
              <td className="py-2">{product.ai_enabled ? (product.ai_model ?? 'Bawaan') : <span className="text-muted-foreground">Mati</span>}</td>
              <td className="py-2 text-right tabular-nums">{number.format(usage?.turns ?? 0)}</td>
              <td className="py-2 text-right tabular-nums">{number.format(usage?.tokens ?? 0)}</td>
              <td className="py-2 text-right tabular-nums">{number.format(usage?.handoffs ?? 0)}</td>
              <td className="py-2 text-right tabular-nums">{number.format(usage?.failures ?? 0)}</td>
            </tr>
          })}</tbody>
        </table>
      </CardContent>
    </Card>
  </div>
}
