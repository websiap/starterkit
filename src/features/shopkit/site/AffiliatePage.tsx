/** @jsxImportSource react */
// Storefront island for `/akun/afiliasi` (16n Part 1): link maker (own shop only), coupons, balance summary,
// Komisi & Penyesuaian, Pencairan (tax split only when > 0, masked bank), rules in plain words, terms, and payout settings.
// Strictly ZERO buyer/order/product PII.
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import {
  AFFILIATE_STATUS_LABELS,
  buildAffiliateLink,
  COMMISSION_STATE_LABELS,
  formatPayoutMonths,
  formatShortDate,
  PAYOUT_STATUS_LABELS,
  type AffiliatePayoutMethod,
  type StoreAffiliateAdjustmentItem,
  type StoreAffiliateCommissionItem,
  type StoreAffiliatePayoutItem,
  type StoreAffiliateView,
} from '../affiliate-contract'
import { rupiah } from '../format'

type Tab = 'links' | 'commissions' | 'payouts' | 'settings'
type Paged<T> = { items: T[]; hasMore: boolean; page: number; pageSize: number }

async function copyText(text: string, label = 'Disalin.') {
  try {
    await navigator.clipboard.writeText(text)
    toast.success(label)
  } catch {
    toast.error('Tidak bisa menyalin otomatis. Pilih teksnya lalu salin.')
  }
}

export function AffiliatePage({ initial, latestHtml, agreedHtml }: { initial: StoreAffiliateView; latestHtml: string; agreedHtml: string }) {
  const [data, setData] = useState(initial)
  const isActive = data.status === 'active'
  const showEarnings = isActive || data.status === 'stopped'
  const [tab, setTab] = useState<Tab>(isActive ? 'links' : showEarnings ? 'commissions' : 'settings')

  // Link maker state
  const [rawUrl, setRawUrl] = useState('')
  const [pickedSlug, setPickedSlug] = useState('')
  const [builtLink, setBuiltLink] = useState('')
  const [linkErr, setLinkErr] = useState('')

  // Lazy-loaded tab data
  const [commPage, setCommPage] = useState(1)
  const [comms, setComms] = useState<Paged<StoreAffiliateCommissionItem> | null>(null)
  const [commErr, setCommErr] = useState(false)
  const [adjPage, setAdjPage] = useState(1)
  const [adjs, setAdjs] = useState<Paged<StoreAffiliateAdjustmentItem> | null>(null)
  const [payPage, setPayPage] = useState(1)
  const [payouts, setPayouts] = useState<Paged<StoreAffiliatePayoutItem> | null>(null)
  const [payErr, setPayErr] = useState(false)

  // Payout/bank form state
  const [payoutMethod, setPayoutMethod] = useState<AffiliatePayoutMethod>(initial.payoutMethod)
  const [bankName, setBankName] = useState(initial.bankName ?? '')
  const [bankNumber, setBankNumber] = useState(initial.bankNumber ?? '')
  const [bankOwner, setBankOwner] = useState(initial.bankOwner ?? '')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [agreeing, setAgreeing] = useState(false)
  const busyRef = useRef(false)
  const agreeingRef = useRef(false)

  const canBank = data.payoutMode !== 'balance'
  const canBalance = data.payoutMode !== 'bank' && data.balanceEnabled
  const readonly = data.isStaffSession
  const rules = data.rules
  const origin = rules?.origin || (typeof window !== 'undefined' ? window.location.origin : '')

  useEffect(() => {
    if (tab !== 'commissions' || !showEarnings) return
    let live = true
    setCommErr(false)
    void fetch(`/api/shopkit/affiliate/commissions?page=${commPage}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('fail'))))
      .then((d) => { if (live) setComms(d as Paged<StoreAffiliateCommissionItem>) })
      .catch(() => { if (live) setCommErr(true) })
    void fetch(`/api/shopkit/affiliate/adjustments?page=${adjPage}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (live && d) setAdjs(d as Paged<StoreAffiliateAdjustmentItem>) })
      .catch(() => {})
    return () => { live = false }
  }, [tab, commPage, adjPage, showEarnings])

  useEffect(() => {
    if (tab !== 'payouts' || !showEarnings) return
    let live = true
    setPayErr(false)
    void fetch(`/api/shopkit/affiliate/payouts?page=${payPage}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('fail'))))
      .then((d) => { if (live) setPayouts(d as Paged<StoreAffiliatePayoutItem>) })
      .catch(() => { if (live) setPayErr(true) })
    return () => { live = false }
  }, [tab, payPage, showEarnings])

  function makeLink(input: string) {
    if (!rules) return
    const res = buildAffiliateLink(input, origin, rules.queryCode, data.code)
    if (!res.ok) {
      setBuiltLink('')
      setLinkErr(res.error)
      return
    }
    setLinkErr('')
    setBuiltLink(res.url)
  }

  async function agreeLatest() {
    if (agreeingRef.current || !data.latestTerms || readonly) return
    agreeingRef.current = true
    setAgreeing(true)
    try {
      const res = await fetch('/api/shopkit/affiliate/agree', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ version: data.latestTerms.version }),
      })
      const json = await res.json().catch(() => ({})) as { ok?: boolean; status?: StoreAffiliateView['status']; agreedVersion?: number; view?: StoreAffiliateView; error?: string }
      if (!res.ok) {
        toast.error(json.error ?? 'Gagal menyetujui syarat.')
        return
      }
      if (json.view) {
        setData(json.view)
      } else {
        setData((prev) => ({
          ...prev,
          status: json.status ?? prev.status,
          agreedVersion: json.agreedVersion ?? prev.agreedVersion,
          agreedTerms: prev.latestTerms,
          needsAgreement: false,
        }))
      }
      if (json.status === 'active') setTab('links')
      toast.success('Syarat terbaru disetujui.')
    } catch {
      toast.error('Koneksi bermasalah. Coba lagi.')
    } finally {
      agreeingRef.current = false
      setAgreeing(false)
    }
  }

  async function savePayout(e: React.FormEvent) {
    e.preventDefault()
    if (busyRef.current || readonly) return
    busyRef.current = true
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
      setData((prev) => ({
        ...prev,
        payoutMethod,
        bankName: payoutMethod === 'bank' ? bankName : null,
        bankNumber: payoutMethod === 'bank' ? bankNumber : null,
        bankOwner: payoutMethod === 'bank' ? bankOwner : null,
      }))
      toast.success('Cara pencairan disimpan.')
    } catch {
      toast.error('Koneksi bermasalah. Coba lagi.')
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  const tabs: { id: Tab; label: string }[] = [
    ...(isActive ? [{ id: 'links' as const, label: 'Tautan' }] : []),
    ...(showEarnings ? [{ id: 'commissions' as const, label: 'Komisi' }, { id: 'payouts' as const, label: 'Pencairan' }] : []),
    { id: 'settings' as const, label: 'Syarat' },
  ]

  const homeLink = rules && origin ? `${origin}/?${rules.queryCode}=${data.code}` : ''

  return <div className="space-y-4 text-sm">
    {data.isStaffSession && <section className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-amber-950">
      Sedang dilihat oleh staf (Login Sebagai Pelanggan). Nomor rekening disembunyikan sebagian dan perubahan dimatikan.
    </section>}
    {!data.programEnabled && <section className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-amber-950">
      Program afiliasi sedang dimatikan oleh toko.
    </section>}

    <section className="space-y-3 rounded-xl border bg-card p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-muted-foreground">Status</span>
        <span className="rounded-full border px-2.5 py-0.5 text-xs font-medium">{AFFILIATE_STATUS_LABELS[data.status]}</span>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-muted-foreground">Kode afiliasi</span>
        <div className="flex items-center gap-2">
          <span className="font-mono text-base font-semibold tracking-wide">{data.code}</span>
          <button type="button" onClick={() => void copyText(data.code, 'Kode disalin.')} className="rounded-md border px-2 py-0.5 text-xs hover:bg-muted">Salin</button>
        </div>
      </div>
      {data.reason && (data.status === 'rejected' || data.status === 'stopped') && (
        <p className="wrap-anywhere rounded-md bg-muted px-3 py-2 text-xs">Alasan: {data.reason}</p>
      )}
      {data.status === 'waiting' && <p className="text-xs text-muted-foreground">Pendaftaranmu sedang menunggu persetujuan toko. Tautan dan kupon aktif setelah disetujui.</p>}
      {data.status === 'pending_terms' && <p className="text-xs text-amber-800">Setujui syarat program di tab Syarat supaya kodemu aktif.</p>}
      {data.status === 'rejected' && <p className="text-xs text-muted-foreground">
        Pendaftaran sebelumnya belum disetujui. <a href="/daftar-afiliasi" className="font-medium text-foreground underline">Daftar lagi</a>.
      </p>}
      {data.status === 'stopped' && <p className="text-xs text-muted-foreground">
        Keanggotaanmu dihentikan. Tautan tidak lagi menghasilkan komisi baru, tetapi komisi yang sudah diperoleh tetap bisa dicairkan.
      </p>}
      {data.payoutMethod === 'bank' && (!data.bankName || !data.bankNumber || !data.bankOwner) && (
        <p className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-950">
          Isi rekening dulu supaya komisimu bisa dicairkan.{' '}
          <button type="button" onClick={() => setTab('settings')} className="font-medium underline">Isi rekening</button>
        </p>
      )}
    </section>

    {showEarnings && data.balance && <section className="grid gap-3 sm:grid-cols-3">
      <div className="rounded-xl border bg-card p-4">
        <p className="text-xs text-muted-foreground">Belum dicairkan</p>
        <p className="mt-1 text-lg font-semibold tabular-nums">{rupiah(data.balance.total)}</p>
      </div>
      <div className="rounded-xl border bg-card p-4">
        <p className="text-xs text-muted-foreground">Tertunda</p>
        <p className="mt-1 text-lg font-semibold tabular-nums">{rupiah(data.balance.pending)}</p>
      </div>
      <div className="rounded-xl border bg-card p-4">
        <p className="text-xs text-muted-foreground">Sudah dicairkan</p>
        <p className="mt-1 text-lg font-semibold tabular-nums">{rupiah(data.balance.paid)}</p>
      </div>
    </section>}

    {data.needsAgreement && data.latestTerms && tab !== 'settings' && <section className="space-y-2 rounded-xl border border-amber-300 bg-amber-50/70 p-4 text-xs text-amber-950">
      <p className="font-medium">Ada syarat program terbaru (versi {data.latestTerms.version}).</p>
      <button type="button" onClick={() => setTab('settings')} className="font-medium underline">Baca dan setujui</button>
    </section>}

    <nav aria-label="Menu afiliasi" className="-mx-1 flex gap-1 overflow-x-auto border-b">
      {tabs.map((t) => (
        <button
          key={t.id}
          type="button"
          onClick={() => setTab(t.id)}
          className={`whitespace-nowrap border-b-2 px-3 py-2 text-sm transition-colors ${tab === t.id ? 'border-primary font-medium text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground'}`}
        >
          {t.label}
        </button>
      ))}
    </nav>

    {tab === 'links' && isActive && rules && <div className="space-y-4">
      <section className="space-y-3 rounded-xl border bg-card p-5">
        <h2 className="font-semibold">Tautan utama toko</h2>
        <div className="flex flex-col gap-2 sm:flex-row">
          <input readOnly className="w-full min-w-0 flex-1 rounded-md border bg-muted/40 px-3 py-2 font-mono text-xs" value={homeLink} />
          <button type="button" onClick={() => void copyText(homeLink, 'Tautan disalin.')} className="shrink-0 rounded-md bg-primary px-4 py-2 font-medium text-primary-foreground hover:bg-primary/90">Salin</button>
        </div>
      </section>

      <section className="space-y-3 rounded-xl border bg-card p-5">
        <h2 className="font-semibold">Pembuat tautan</h2>
        <p className="text-xs text-muted-foreground">Tempel alamat halaman toko ini atau pilih produk untuk membuat tautan dengan kodemu.</p>
        {data.products && data.products.length > 0 && (
          <div>
            <label htmlFor="aff-pick-prod" className="mb-1 block text-xs font-medium">Pilih produk</label>
            <select
              id="aff-pick-prod"
              className="w-full rounded-md border bg-background px-3 py-2"
              value={pickedSlug}
              onChange={(e) => {
                const slug = e.target.value
                setPickedSlug(slug)
                if (slug) {
                  const path = `/produk/${slug}`
                  setRawUrl(path)
                  makeLink(path)
                }
              }}
            >
              <option value="">-- Pilih produk --</option>
              {data.products.map((p) => <option key={p.slug} value={p.slug}>{p.name}</option>)}
            </select>
          </div>
        )}
        <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); makeLink(rawUrl) }}>
          <label htmlFor="aff-url-in" className="block text-xs font-medium">Alamat halaman toko</label>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              id="aff-url-in"
              className="w-full min-w-0 flex-1 rounded-md border bg-background px-3 py-2 text-xs"
              placeholder={`${origin}/produk/contoh-produk`}
              value={rawUrl}
              onChange={(e) => { setRawUrl(e.target.value); setLinkErr('') }}
            />
            <button type="submit" className="shrink-0 rounded-md border px-4 py-2 font-medium hover:bg-muted">Buat Tautan</button>
          </div>
          {linkErr && <p className="text-xs text-destructive">{linkErr}</p>}
        </form>
        {builtLink && (
          <div className="flex flex-col gap-2 rounded-md border bg-muted/30 p-3 sm:flex-row sm:items-center">
            <span className="min-w-0 flex-1 break-all font-mono text-xs">{builtLink}</span>
            <button type="button" onClick={() => void copyText(builtLink, 'Tautan disalin.')} className="shrink-0 rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground">Salin</button>
          </div>
        )}
      </section>

      {data.coupons && data.coupons.length > 0 && <section className="space-y-3 rounded-xl border bg-card p-5">
        <h2 className="font-semibold">Kupon afiliasi</h2>
        <p className="text-xs text-muted-foreground">Bagikan kode gabungan berikut agar pembeli mendapat diskon dan pesanan terhitung untukmu.</p>
        <ul className="divide-y rounded-md border">
          {data.coupons.map((c) => (
            <li key={c.code} className="flex flex-wrap items-center justify-between gap-2 p-3">
              <div className="min-w-0">
                <p className="font-mono font-semibold">{c.combinedCode}</p>
                <p className="wrap-anywhere text-xs text-muted-foreground">{c.name}</p>
              </div>
              <button type="button" onClick={() => void copyText(c.combinedCode, 'Kode kupon disalin.')} className="rounded-md border px-3 py-1 text-xs hover:bg-muted">Salin</button>
            </li>
          ))}
        </ul>
      </section>}

      <section className="space-y-1.5 rounded-xl border bg-card p-5 text-xs text-muted-foreground">
        <h2 className="text-sm font-semibold text-foreground">Aturan komisi &amp; pencairan</h2>
        <p>Komisi {String(rules.rate).replace('.', ',')}% dari nilai bersih barang (tanpa ongkir dan kode unik). Masa aktif tautan {rules.days} hari.</p>
        <p>Komisi menjadi Siap Dicairkan {rules.waitDays} hari setelah pesanan sampai (otomatis dianggap sampai {rules.arrivalDays} hari setelah dikirim).</p>
        <p>
          Pembayaran minimal {rupiah(rules.minPayout)}.{' '}
          {rules.payoutDay > 0
            ? `Pencairan dilakukan mulai tanggal ${rules.payoutDay} untuk komisi yang siap sampai akhir bulan lalu.`
            : 'Pencairan dilakukan sesuai jadwal toko untuk komisi yang siap sampai akhir bulan lalu.'}
        </p>
        <p>Pembelian sendiri dan pesanan PO List tidak menghasilkan komisi. {rules.countReseller ? 'Pembelian reseller ikut menghasilkan komisi.' : 'Pembelian reseller tidak menghasilkan komisi.'}</p>
        <p>Pajak atas komisi menjadi urusan masing-masing dan tidak dihitung oleh toko.</p>
      </section>
    </div>}

    {tab === 'commissions' && showEarnings && <div className="space-y-4">
      <section className="space-y-3 rounded-xl border bg-card p-5">
        <h2 className="font-semibold">Riwayat komisi</h2>
        {commErr ? <p className="text-xs text-destructive">Gagal memuat riwayat komisi. Muat ulang halaman.</p>
          : !comms ? <p className="text-xs text-muted-foreground">Memuat…</p>
          : comms.items.length === 0 ? <p className="text-xs text-muted-foreground">Belum ada komisi.</p>
          : <>
            <ul className="divide-y rounded-md border">
              {comms.items.map((item, i) => (
                <li key={i} className="flex flex-wrap items-start justify-between gap-2 p-3">
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-medium">{formatShortDate(item.date)}</span>
                      <span className="rounded-full border px-2 py-0.5 text-[11px]">{COMMISSION_STATE_LABELS[item.state]}</span>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {item.source === 'coupon' ? `Kupon ${item.couponCode ?? ''}`.trim() : 'Tautan'} · Nilai bersih {rupiah(item.net)} × {String(item.rate).replace('.', ',')}%
                    </p>
                    {item.cancelReason && <p className="wrap-anywhere text-xs text-muted-foreground">Alasan: {item.cancelReason}</p>}
                  </div>
                  <span className="shrink-0 font-semibold tabular-nums">{rupiah(item.amount)}</span>
                </li>
              ))}
            </ul>
            {(commPage > 1 || comms.hasMore) && <Pager page={commPage} hasMore={comms.hasMore} onPage={setCommPage} />}
          </>}
      </section>

      {adjs && adjs.items.length > 0 && <section className="space-y-3 rounded-xl border bg-card p-5">
        <h2 className="font-semibold">Penyesuaian</h2>
        <ul className="divide-y rounded-md border">
          {adjs.items.map((a, i) => (
            <li key={i} className="flex flex-wrap items-start justify-between gap-2 p-3">
              <div className="min-w-0 space-y-0.5">
                <p className="text-xs font-medium">{formatShortDate(a.date)}</p>
                <p className="wrap-anywhere text-xs text-muted-foreground">{a.reason}</p>
              </div>
              <span className={`shrink-0 font-semibold tabular-nums ${a.delta < 0 ? 'text-destructive' : ''}`}>
                {a.delta > 0 ? `+${rupiah(a.delta)}` : rupiah(a.delta)}
              </span>
            </li>
          ))}
        </ul>
        {(adjPage > 1 || adjs.hasMore) && <Pager page={adjPage} hasMore={adjs.hasMore} onPage={setAdjPage} />}
      </section>}
    </div>}

    {tab === 'payouts' && showEarnings && <section className="space-y-3 rounded-xl border bg-card p-5">
      <h2 className="font-semibold">Riwayat pencairan</h2>
      {payErr ? <p className="text-xs text-destructive">Gagal memuat riwayat pencairan. Muat ulang halaman.</p>
        : !payouts ? <p className="text-xs text-muted-foreground">Memuat…</p>
        : payouts.items.length === 0 ? <p className="text-xs text-muted-foreground">Belum ada pencairan.</p>
        : <>
          <ul className="divide-y rounded-md border">
            {payouts.items.map((p, i) => (
              <li key={i} className="flex flex-col gap-2 p-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-medium">{formatShortDate(p.paidDate)}</span>
                    <span className="rounded-full border px-2 py-0.5 text-[11px]">{PAYOUT_STATUS_LABELS[p.status]}</span>
                    <span className="text-xs text-muted-foreground">{p.method === 'balance' ? 'Saldo toko' : 'Transfer bank'}</span>
                  </div>
                  <p className="text-xs text-muted-foreground">Periode: {formatPayoutMonths(p.months)}</p>
                  {p.method === 'bank' && p.bankNumber && (
                    <p className="text-xs text-muted-foreground">{p.bankName} · <span className="font-mono">{p.bankNumber}</span></p>
                  )}
                  {p.cancelReason && <p className="wrap-anywhere text-xs text-destructive">Dibatalkan: {p.cancelReason}</p>}
                </div>
                <div className="shrink-0 text-left text-xs tabular-nums sm:text-right">
                  {p.taxAmount > 0 ? (
                    <div className="space-y-0.5">
                      <p>Komisi: <span className="font-medium">{rupiah(p.grossAmount)}</span></p>
                      <p className="text-muted-foreground">Potongan pajak: {rupiah(p.taxAmount)}</p>
                      <p className="font-semibold text-foreground">Ditransfer: {rupiah(p.netAmount)}</p>
                    </div>
                  ) : (
                    <span className="text-sm font-semibold">{rupiah(p.grossAmount)}</span>
                  )}
                </div>
              </li>
            ))}
          </ul>
          {(payPage > 1 || payouts.hasMore) && <Pager page={payPage} hasMore={payouts.hasMore} onPage={setPayPage} />}
        </>}
    </section>}

    {tab === 'settings' && <div className="space-y-4">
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
    </div>}
  </div>
}

function Pager({ page, hasMore, onPage }: { page: number; hasMore: boolean; onPage: (p: number) => void }) {
  return <div className="flex items-center justify-between text-xs text-muted-foreground">
    <span>Halaman {page}</span>
    <div className="flex gap-2">
      <button type="button" disabled={page <= 1} onClick={() => onPage(page - 1)} className="rounded-md border px-2.5 py-1 disabled:opacity-50">Sebelumnya</button>
      <button type="button" disabled={!hasMore} onClick={() => onPage(page + 1)} className="rounded-md border px-2.5 py-1 disabled:opacity-50">Berikutnya</button>
    </div>
  </div>
}
