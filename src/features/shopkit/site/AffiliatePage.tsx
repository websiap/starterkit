/** @jsxImportSource react */
// Storefront island for `/akun/afiliasi` (16k compact form): status, code, agreed & latest terms, payout/bank settings.
import { useState } from 'react'
import { toast } from 'sonner'
import { AFFILIATE_STATUS_LABELS, type AffiliatePayoutMethod, type StoreAffiliateView } from '../affiliate-contract'

export function AffiliatePage({ initial, latestHtml, agreedHtml }: { initial: StoreAffiliateView; latestHtml: string; agreedHtml: string }) {
  const [data, setData] = useState(initial)
  const [payoutMethod, setPayoutMethod] = useState<AffiliatePayoutMethod>(initial.payoutMethod)
  const [bankName, setBankName] = useState(initial.bankName ?? '')
  const [bankNumber, setBankNumber] = useState(initial.bankNumber ?? '')
  const [bankOwner, setBankOwner] = useState(initial.bankOwner ?? '')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [agreeing, setAgreeing] = useState(false)

  const canBank = data.payoutMode !== 'balance'
  const canBalance = data.payoutMode !== 'bank' && data.balanceEnabled
  const readonly = data.isStaffSession

  async function agreeLatest() {
    if (agreeing || !data.latestTerms || readonly) return
    setAgreeing(true)
    try {
      const res = await fetch('/api/shopkit/affiliate/agree', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ version: data.latestTerms.version }),
      })
      const json = await res.json().catch(() => ({})) as { ok?: boolean; status?: StoreAffiliateView['status']; agreedVersion?: number; error?: string }
      if (!res.ok) {
        toast.error(json.error ?? 'Gagal menyetujui syarat.')
        return
      }
      setData((prev) => ({
        ...prev,
        status: json.status ?? prev.status,
        agreedVersion: json.agreedVersion ?? prev.agreedVersion,
        agreedTerms: prev.latestTerms,
        needsAgreement: false,
      }))
      toast.success('Syarat terbaru disetujui.')
    } catch {
      toast.error('Koneksi bermasalah. Coba lagi.')
    } finally {
      setAgreeing(false)
    }
  }

  async function savePayout(e: React.FormEvent) {
    e.preventDefault()
    if (busy || readonly) return
    setBusy(true); setErrors({})
    try {
      const res = await fetch('/api/shopkit/affiliate/payout', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ payoutMethod, bankName, bankNumber, bankOwner }),
      })
      const json = await res.json().catch(() => ({})) as { ok?: boolean; error?: string; errors?: Record<string, string> }
      if (!res.ok) {
        if (json.errors) setErrors(json.errors)
        toast.error(json.error ?? (json.errors ? 'Periksa isian yang ditandai.' : 'Gagal menyimpan.'))
        return
      }
      setData((prev) => ({ ...prev, payoutMethod, bankName: payoutMethod === 'bank' ? bankName : null, bankNumber: payoutMethod === 'bank' ? bankNumber : null, bankOwner: payoutMethod === 'bank' ? bankOwner : null }))
      toast.success('Cara pencairan disimpan.')
    } catch {
      toast.error('Koneksi bermasalah. Coba lagi.')
    } finally {
      setBusy(false)
    }
  }

  return <div className="space-y-4 text-sm">
    {data.isStaffSession && <section className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-amber-950">
      Sedang dilihat oleh staf (Login Sebagai Pelanggan). Nomor rekening disembunyikan sebagian dan perubahan dimatikan.
    </section>}
    {!data.programEnabled && <section className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-amber-950">
      Program afiliasi sedang dimatikan oleh toko.
    </section>}

    <section className="space-y-2 rounded-xl border bg-card p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-muted-foreground">Status</span>
        <span className="rounded-full border px-2.5 py-0.5 text-xs font-medium">{AFFILIATE_STATUS_LABELS[data.status]}</span>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-muted-foreground">Kode afiliasi</span>
        <span className="font-mono text-base font-semibold tracking-wide">{data.code}</span>
      </div>
      {data.reason && (data.status === 'rejected' || data.status === 'stopped') && <p className="wrap-anywhere rounded-md bg-muted px-3 py-2 text-xs">Alasan: {data.reason}</p>}
      {data.status === 'pending_terms' && <p className="text-xs text-amber-800">Setujui syarat di bawah ini supaya kodemu aktif.</p>}
    </section>

    {data.needsAgreement && data.latestTerms && <section className="space-y-3 rounded-xl border border-amber-300 bg-card p-5">
      <h2 className="font-semibold">Syarat terbaru (versi {data.latestTerms.version})</h2>
      <p className="text-xs text-muted-foreground">
        {data.agreedVersion ? `Kamu tetap aktif dengan syarat versi ${data.agreedVersion}. Setujui versi terbaru untuk memperbarui persetujuanmu.` : 'Setujui syarat berikut agar kodemu bisa mulai dipakai.'}
      </p>
      <div className="prose-store max-h-64 overflow-y-auto text-sm [overflow-wrap:anywhere]" dangerouslySetInnerHTML={{ __html: latestHtml }} />
      {!readonly && <button type="button" disabled={agreeing} onClick={() => void agreeLatest()} className="rounded-md bg-primary px-4 py-2 font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-60">
        {agreeing ? 'Menyimpan…' : 'Setujui Syarat Terbaru'}
      </button>}
    </section>}

    {data.agreedTerms && <section className="space-y-2 rounded-xl border bg-card p-5">
      <h2 className="font-semibold">Syarat yang sudah kamu setujui (versi {data.agreedTerms.version})</h2>
      <div className="prose-store max-h-56 overflow-y-auto text-sm [overflow-wrap:anywhere]" dangerouslySetInnerHTML={{ __html: agreedHtml }} />
    </section>}

    <form onSubmit={(e) => void savePayout(e)} className="space-y-4 rounded-xl border bg-card p-5">
      <h2 className="font-semibold">Pencairan komisi</h2>
      {data.payoutMode !== 'bank' && !data.balanceEnabled && <p className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-950">
        Pencairan ke Saldo sedang dijeda karena fitur Saldo Pelanggan nonaktif.
      </p>}
      {canBank && canBalance && <fieldset className="flex flex-wrap gap-4" disabled={readonly}>
        <label className="flex items-center gap-2"><input type="radio" checked={payoutMethod === 'bank'} onChange={() => setPayoutMethod('bank')} />Transfer bank</label>
        <label className="flex items-center gap-2"><input type="radio" checked={payoutMethod === 'balance'} onChange={() => setPayoutMethod('balance')} />Saldo toko</label>
      </fieldset>}
      {payoutMethod === 'bank' && <div className="space-y-3">
        <div>
          <label className="mb-1 block font-medium" htmlFor="ap-bank">Nama bank</label>
          <input id="ap-bank" disabled={readonly} className="w-full rounded-md border bg-background px-3 py-2" value={bankName} onChange={(e) => setBankName(e.target.value)} maxLength={40} />
          {errors.bankName && <p className="mt-1 text-xs text-destructive">{errors.bankName}</p>}
        </div>
        <div>
          <label className="mb-1 block font-medium" htmlFor="ap-num">Nomor rekening</label>
          <input id="ap-num" disabled={readonly} className="w-full rounded-md border bg-background px-3 py-2" value={bankNumber} onChange={(e) => setBankNumber(e.target.value)} maxLength={40} />
          {errors.bankNumber && <p className="mt-1 text-xs text-destructive">{errors.bankNumber}</p>}
        </div>
        <div>
          <label className="mb-1 block font-medium" htmlFor="ap-own">Nama pemilik rekening</label>
          <input id="ap-own" disabled={readonly} className="w-full rounded-md border bg-background px-3 py-2" value={bankOwner} onChange={(e) => setBankOwner(e.target.value)} maxLength={80} />
          {errors.bankOwner && <p className="mt-1 text-xs text-destructive">{errors.bankOwner}</p>}
        </div>
      </div>}
      {errors.payoutMethod && <p className="text-xs text-destructive">{errors.payoutMethod}</p>}
      {!readonly && <button type="submit" disabled={busy} className="rounded-md bg-primary px-4 py-2 font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-60">
        {busy ? 'Menyimpan…' : 'Simpan Pencairan'}
      </button>}
    </form>
  </div>
}
