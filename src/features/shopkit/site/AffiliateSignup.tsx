/** @jsxImportSource react */
// Storefront island for `/daftar-afiliasi`: terms (live-updated on 409), payout choice, bank details, agreement tick, and submit.
import { useRef, useState } from 'react'
import { toast } from 'sonner'
import type { AffiliatePayoutMethod, AffiliateSignupPageView, AffiliateTermsVersion } from '../affiliate-contract'

export function AffiliateSignup({ data, initialTermsHtml }: { data: AffiliateSignupPageView; initialTermsHtml: string }) {
  const canBank = data.program.payoutMode !== 'balance'
  const canBalance = data.program.payoutMode !== 'bank' && data.balanceEnabled
  const balancePaused = data.program.payoutMode !== 'bank' && !data.balanceEnabled
  const [terms, setTerms] = useState<AffiliateTermsVersion | null>(data.latestTerms)
  const [termsHtml, setTermsHtml] = useState(initialTermsHtml)
  const [termsNotice, setTermsNotice] = useState('')
  const [payoutMethod, setPayoutMethod] = useState<AffiliatePayoutMethod>(canBank ? 'bank' : 'balance')
  const [bankName, setBankName] = useState('')
  const [bankNumber, setBankNumber] = useState('')
  const [bankOwner, setBankOwner] = useState('')
  const [agreed, setAgreed] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const busyRef = useRef(false)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (busyRef.current || !terms) return
    busyRef.current = true
    setBusy(true); setErrors({}); setTermsNotice('')
    try {
      const res = await fetch('/api/shopkit/affiliate/join', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ agreed, termsVersion: terms.version, payoutMethod, bankName, bankNumber, bankOwner }),
      })
      const json = await res.json().catch(() => ({})) as {
        ok?: boolean
        error?: string
        errors?: Record<string, string>
        latestTerms?: AffiliateTermsVersion
        latestHtml?: string
      }
      if (!res.ok) {
        if (res.status === 409 && json.latestTerms) {
          setTerms(json.latestTerms)
          if (json.latestHtml) setTermsHtml(json.latestHtml)
          setAgreed(false)
          setTermsNotice(json.error ?? 'Syarat baru saja diperbarui. Baca dulu yang baru.')
          toast.error(json.error ?? 'Syarat baru saja diperbarui. Baca dulu yang baru.')
          return
        }
        if (json.errors) setErrors(json.errors)
        toast.error(json.error ?? (json.errors ? 'Periksa isian yang ditandai.' : 'Gagal mendaftar.'))
        return
      }
      toast.success('Pendaftaran afiliasi berhasil.')
      location.href = '/akun/afiliasi'
    } catch {
      toast.error('Koneksi bermasalah. Coba lagi.')
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  return <div className="space-y-5 text-sm">
    {terms && <section className="space-y-2 rounded-xl border bg-card p-5">
      <h2 className="font-semibold">Syarat Program (versi {terms.version})</h2>
      {termsNotice && <p className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-950">{termsNotice}</p>}
      <div className="prose-store max-h-72 overflow-y-auto text-sm [overflow-wrap:anywhere]" dangerouslySetInnerHTML={{ __html: termsHtml }} />
    </section>}
    <form onSubmit={(e) => void submit(e)} className="space-y-4 rounded-xl border bg-card p-5">
      {balancePaused && <p className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-950">
        Pencairan ke Saldo sedang dijeda karena fitur Saldo Pelanggan nonaktif.
      </p>}
      {canBank && canBalance && <fieldset className="space-y-2">
        <legend className="font-medium">Pencairan komisi</legend>
        <div className="flex flex-wrap gap-4">
          <label className="flex items-center gap-2"><input type="radio" checked={payoutMethod === 'bank'} onChange={() => setPayoutMethod('bank')} />Transfer bank</label>
          <label className="flex items-center gap-2"><input type="radio" checked={payoutMethod === 'balance'} onChange={() => setPayoutMethod('balance')} />Saldo toko</label>
        </div>
      </fieldset>}
      {payoutMethod === 'bank' && canBank && <div className="space-y-3">
        <div>
          <label className="mb-1 block font-medium" htmlFor="aff-bank">Nama bank</label>
          <input id="aff-bank" className="w-full rounded-md border bg-background px-3 py-2" value={bankName} onChange={(e) => setBankName(e.target.value)} maxLength={40} placeholder="BCA, BRI, Mandiri, dll." />
          {errors.bankName && <p className="mt-1 text-xs text-destructive">{errors.bankName}</p>}
        </div>
        <div>
          <label className="mb-1 block font-medium" htmlFor="aff-number">Nomor rekening</label>
          <input id="aff-number" className="w-full rounded-md border bg-background px-3 py-2" value={bankNumber} onChange={(e) => setBankNumber(e.target.value)} maxLength={40} inputMode="numeric" />
          {errors.bankNumber && <p className="mt-1 text-xs text-destructive">{errors.bankNumber}</p>}
        </div>
        <div>
          <label className="mb-1 block font-medium" htmlFor="aff-owner">Nama pemilik rekening</label>
          <input id="aff-owner" className="w-full rounded-md border bg-background px-3 py-2" value={bankOwner} onChange={(e) => setBankOwner(e.target.value)} maxLength={80} />
          {errors.bankOwner && <p className="mt-1 text-xs text-destructive">{errors.bankOwner}</p>}
        </div>
      </div>}
      {errors.payoutMethod && <p className="text-xs text-destructive">{errors.payoutMethod}</p>}
      <label className="flex items-start gap-2.5">
        <input type="checkbox" className="mt-1" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
        <span>Saya setuju dengan syarat program afiliasi di atas.</span>
      </label>
      {errors.agreed && <p className="text-xs text-destructive">{errors.agreed}</p>}
      <button type="submit" disabled={busy || (!canBank && !canBalance)} className="w-full rounded-md bg-primary px-4 py-2.5 font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-60">
        {busy ? 'Mengirim…' : 'Daftar Afiliasi'}
      </button>
    </form>
  </div>
}
