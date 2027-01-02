/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { DollarSign, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { PageHeader } from '@/ui/page'
import { StatCard } from '@/ui/StatCard'
import { Button } from '@/ui/components/button'
import { request } from '@/ui/shared'
import { AI_PURPOSES } from '../contract'
import type { CostReport } from '../costs'

export default function CostsPage() {
  const { data } = useQuery({
    queryKey: ['sapabot', 'costs'],
    queryFn: () => request<CostReport>('/api/admin/sapabot/costs?days=30'),
  })

  const [budgetInput, setBudgetInput] = useState('')
  const [savingBudget, setSavingBudget] = useState(false)

  const [modelId, setModelId] = useState('')
  const [inRate, setInRate] = useState('0.5')
  const [cachedRate, setCachedRate] = useState('0.1')
  const [outRate, setOutRate] = useState('1.5')

  async function saveBudget(e: React.FormEvent) {
    e.preventDefault()
    setSavingBudget(true)
    try {
      const usd = Number(budgetInput || 0)
      await request('/api/admin/sapabot/costs/budget', 'PUT', { usd })
      toast.success(usd > 0 ? `Batas biaya bulanan diset ke $${usd.toFixed(2)}.` : 'Batas biaya bulanan dihapus.')
      setBudgetInput('')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menyimpan batas biaya.')
    } finally {
      setSavingBudget(false)
    }
  }

  async function addPrice(e: React.FormEvent) {
    e.preventDefault()
    if (!modelId.trim()) return
    try {
      await request('/api/admin/sapabot/costs/prices', 'PUT', {
        model_id: modelId.trim(),
        input_per_1m: Number(inRate),
        cached_per_1m: Number(cachedRate),
        output_per_1m: Number(outRate),
      })
      toast.success('Tarif model disimpan.')
      setModelId('')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menyimpan tarif model.')
    }
  }

  async function removePrice(id: string) {
    try {
      await request(`/api/admin/sapabot/costs/prices/${encodeURIComponent(id)}`, 'DELETE')
      toast.success('Tarif khusus dihapus.')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menghapus tarif.')
    }
  }

  const byPurpose = data?.byPurpose ?? []
  const byModel = data?.byModel ?? []
  const customPrices = data?.customPrices ?? []

  return (
    <div className="space-y-6">
      <PageHeader
        title="Statistik & Biaya AI"
        description="Lihat untuk apa kunci AI Anda dipakai, atur batas biaya bulanan, dan sesuaikan tarif model."
      />

      <div className="grid gap-4 sm:grid-cols-2">
        <StatCard
          label="Estimasi Biaya Bulan Ini"
          value={`$${(data?.monthSpentUsd ?? 0).toFixed(4)}`}
          hint={data && data.monthlyBudgetUsd > 0 ? `Batas: $${data.monthlyBudgetUsd.toFixed(2)}/bulan` : 'Tanpa batas'}
          icon={DollarSign}
        />
        <form onSubmit={saveBudget} className="flex flex-col justify-between gap-2 rounded-lg border bg-card p-4">
          <label className="text-sm font-medium" htmlFor="budget-usd">
            Atur Batas Biaya Bulanan (USD, 0 = tanpa batas)
          </label>
          <div className="flex gap-2">
            <input
              id="budget-usd"
              type="number"
              step="0.5"
              min="0"
              value={budgetInput}
              onChange={e => setBudgetInput(e.target.value)}
              placeholder={data ? String(data.monthlyBudgetUsd) : '10'}
              className="min-w-0 flex-1 rounded-md border bg-background px-3 py-1.5 text-sm"
            />
            <Button type="submit" size="sm" disabled={savingBudget}>Simpan</Button>
          </div>
          <p className="text-xs text-muted-foreground">
            Saat batas tercapai, analisis, pencarian perbaikan, dan tindak lanjut otomatis berhenti. Jawaban ke pelanggan mengikuti
            pilihan Anda di <a href="/app/agent?atur=koneksi" className="underline underline-offset-2">Agen Saya</a>: pakai model hemat, atau
            hentikan AI.
          </p>
        </form>
      </div>

      <div className="rounded-lg border bg-card">
        <div className="space-y-1 border-b px-4 py-3">
          <h2 className="text-sm font-semibold">Dipakai untuk Apa, 30 Hari Terakhir</h2>
          <p className="text-xs text-muted-foreground">
            Perkiraan dari jumlah token yang dilaporkan penyedia AI. Pesan suara dan pencarian semantik memakai Cloudflare AI di akun
            Cloudflare Anda, bukan kunci ini, jadi tidak dihitung di sini.
          </p>
        </div>
        {byPurpose.length === 0 ? (
          <p className="p-6 text-center text-sm text-muted-foreground">Belum ada pemakaian AI.</p>
        ) : (
          <ul className="divide-y text-sm">
            {byPurpose.map(r => (
              <li key={r.purpose} className="flex items-center justify-between gap-4 px-4 py-2">
                <span className="min-w-0">
                  {AI_PURPOSES[r.purpose as keyof typeof AI_PURPOSES] ?? r.purpose}
                  <span className="block text-xs text-muted-foreground">{r.calls.toLocaleString('id-ID')} permintaan</span>
                </span>
                <span className="font-medium tabular-nums">${r.cost_usd.toFixed(5)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="rounded-lg border bg-card">
        <div className="border-b px-4 py-3">
          <h2 className="text-sm font-semibold">Pemakaian 30 Hari Terakhir per Model</h2>
        </div>
        {byModel.length === 0 ? (
          <p className="p-6 text-center text-sm text-muted-foreground">Belum ada catatan pemakaian token AI.</p>
        ) : (
          <>
            <ul role="list" className="divide-y sm:hidden" data-slot="costs-model-cards">
              {byModel.map(r => (
                <li key={r.model} className="space-y-2.5 p-4 text-sm">
                  <div className="flex items-start justify-between gap-3">
                    <span className="min-w-0 break-all font-mono text-xs font-medium">{r.model}</span>
                    <span className="shrink-0 font-medium tabular-nums">${r.cost_usd.toFixed(5)}</span>
                  </div>
                  <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
                    <div className="flex items-baseline justify-between gap-2">
                      <dt className="text-muted-foreground">Permintaan</dt>
                      <dd className="tabular-nums">{r.calls.toLocaleString('id-ID')}</dd>
                    </div>
                    <div className="flex items-baseline justify-between gap-2">
                      <dt className="text-muted-foreground">Input</dt>
                      <dd className="tabular-nums">{r.input_tokens.toLocaleString('id-ID')}</dd>
                    </div>
                    <div className="flex items-baseline justify-between gap-2">
                      <dt className="text-muted-foreground">Cached</dt>
                      <dd className="tabular-nums">{r.cached_tokens.toLocaleString('id-ID')}</dd>
                    </div>
                    <div className="flex items-baseline justify-between gap-2">
                      <dt className="text-muted-foreground">Output</dt>
                      <dd className="tabular-nums">{r.output_tokens.toLocaleString('id-ID')}</dd>
                    </div>
                  </dl>
                </li>
              ))}
            </ul>
            <div className="hidden overflow-x-auto sm:block">
              <table className="w-full text-left text-sm">
                <thead className="border-b bg-muted/40 text-xs text-muted-foreground">
                  <tr>
                    <th className="px-4 py-2">Model</th>
                    <th className="px-4 py-2">Permintaan</th>
                    <th className="px-4 py-2">Input</th>
                    <th className="px-4 py-2">Cached</th>
                    <th className="px-4 py-2">Output</th>
                    <th className="px-4 py-2">Biaya (USD)</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {byModel.map(r => (
                    <tr key={r.model}>
                      <td className="px-4 py-2 font-mono text-xs">{r.model}</td>
                      <td className="px-4 py-2">{r.calls}</td>
                      <td className="px-4 py-2">{r.input_tokens.toLocaleString('id-ID')}</td>
                      <td className="px-4 py-2">{r.cached_tokens.toLocaleString('id-ID')}</td>
                      <td className="px-4 py-2">{r.output_tokens.toLocaleString('id-ID')}</td>
                      <td className="px-4 py-2 font-medium">${r.cost_usd.toFixed(5)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      <div className="space-y-4 rounded-lg border bg-card p-4">
        <h2 className="text-sm font-semibold">Tarif Model Kustom (USD per 1 juta token)</h2>
        <form onSubmit={addPrice} className="grid gap-3 sm:grid-cols-5">
          <div className="space-y-1 sm:col-span-2">
            <label className="text-xs font-medium text-muted-foreground" htmlFor="p-model">ID Model</label>
            <input
              id="p-model"
              type="text"
              value={modelId}
              onChange={e => setModelId(e.target.value)}
              placeholder="mis. gpt-6-luna"
              className="w-full rounded-md border bg-background px-2.5 py-1.5 text-sm"
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium text-muted-foreground" htmlFor="p-in">Input / 1jt ($)</label>
            <input id="p-in" type="number" step="0.01" value={inRate} onChange={e => setInRate(e.target.value)} className="w-full rounded-md border bg-background px-2.5 py-1.5 text-sm" />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium text-muted-foreground" htmlFor="p-cache">Cached / 1jt ($)</label>
            <input id="p-cache" type="number" step="0.01" value={cachedRate} onChange={e => setCachedRate(e.target.value)} className="w-full rounded-md border bg-background px-2.5 py-1.5 text-sm" />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium text-muted-foreground" htmlFor="p-out">Output / 1jt ($)</label>
            <div className="flex gap-1.5">
              <input id="p-out" type="number" step="0.01" value={outRate} onChange={e => setOutRate(e.target.value)} className="w-full rounded-md border bg-background px-2.5 py-1.5 text-sm" />
              <Button type="submit" size="sm" aria-label="Tambah tarif model">
                <Plus className="h-4 w-4" />
              </Button>
            </div>
          </div>
        </form>

        {customPrices.length > 0 && (
          <div className="divide-y rounded border">
            {customPrices.map(p => (
              <div key={p.model_id} className="flex flex-col gap-1 px-3 py-2 text-xs sm:flex-row sm:items-center sm:justify-between">
                <span className="min-w-0 break-all font-mono">{p.model_id}</span>
                <div className="flex items-center justify-between gap-3 sm:justify-end">
                  <span className="text-muted-foreground sm:text-foreground">In: ${p.input_per_1m} · Cache: ${p.cached_per_1m} · Out: ${p.output_per_1m}</span>
                  <Button variant="ghost" size="icon" className="h-6 w-6 shrink-0" aria-label={`Hapus tarif ${p.model_id}`} onClick={() => removePrice(p.model_id)}>
                    <Trash2 className="h-3.5 w-3.5 text-destructive" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
