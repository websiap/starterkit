/** @jsxImportSource react */
// Admin Afiliasi settings (`Apps > Afiliasi` and `Pelanggan > Afiliasi > Program`).
import { useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import type { AffiliatePayoutMode, AffiliateSeparator, AffiliateSettingsView } from '@/features/shopkit/affiliate-contract'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Input } from '@/ui/components/input'
import { Switch } from '@/ui/components/switch'
import { Textarea } from '@/ui/components/textarea'
import { PageHeader } from '@/ui/page'
import { request, RequestError } from '@/ui/shared'
import { refreshAccess } from '../access-client'
import { Field, Select } from './fields'
import { NumberInput } from './NumberInput'
import { AdminLink } from './RequireAccess'
import { AFFILIATE_LINKS, APP_LINKS, SectionNav } from './SectionNav'

const API = '/api/admin/shopkit/affiliate'

export function AffiliateSettings({ area }: { area: 'app' | 'program' }) {
  const qc = useQueryClient()
  const { data, isLoading, error } = useQuery<AffiliateSettingsView>({ queryKey: [API] })
  const [form, setForm] = useState<AffiliateSettingsView | null>(null)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const busyRef = useRef(false)

  useEffect(() => { if (data) setForm(data) }, [data])

  const set = <K extends keyof AffiliateSettingsView>(key: K, value: AffiliateSettingsView[K]) => {
    setForm((prev) => (prev ? { ...prev, [key]: value } : prev))
    if (errors[key as string]) setErrors(({ [key as string]: _, ...rest }) => rest)
  }

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (!form || busyRef.current) return
    busyRef.current = true
    setBusy(true); setErrors({})
    try {
      const res = await request<{ ok: true; settings: AffiliateSettingsView }>(API, 'PUT', form)
      setForm(res.settings)
      qc.setQueryData([API], res.settings)
      await refreshAccess()
      toast.success(form.enabled ? 'Pengaturan afiliasi disimpan.' : 'Program afiliasi dimatikan.')
    } catch (failure) {
      const fields = failure instanceof RequestError ? (failure.data as { errors?: Record<string, string> } | null)?.errors : undefined
      if (fields) setErrors(fields)
      toast.error(fields ? 'Periksa isian yang ditandai.' : failure instanceof Error ? failure.message : 'Gagal menyimpan.')
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  const header = area === 'app'
    ? <><PageHeader title="Afiliasi" description="Program afiliasi untuk pelanggan yang membagikan tautan toko." /><SectionNav links={APP_LINKS} label="Apps" /></>
    : <><PageHeader title="Afiliasi" description="Kelola anggota dan aturan program afiliasi." /><SectionNav links={AFFILIATE_LINKS} label="Afiliasi" /></>

  if (isLoading || !form) {
    return <div className="space-y-6">{header}{error ? <p className="text-sm text-destructive">{error.message}</p> : <div className="grid place-items-center py-12 text-muted-foreground"><Loader2 className="animate-spin" /></div>}</div>
  }

  return <div className="space-y-6">
    {header}
    <form className="space-y-6" onSubmit={(e) => void save(e)}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          {form.termsVersion ? `Versi syarat saat ini: ${form.termsVersion}.` : 'Isi syarat program sebelum mengaktifkan Afiliasi.'}
        </p>
        <Button type="submit" disabled={busy}>{busy ? <><Loader2 className="animate-spin" />Menyimpan…</> : 'Simpan Pengaturan'}</Button>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Status</CardTitle>
          <CardDescription>Saat dimatikan, tautan afiliasi dan pendaftaran (/daftar-afiliasi) tidak aktif.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-center justify-between gap-4">
            <label htmlFor="aff-enabled" className="cursor-pointer">
              <span className="block font-medium">Aktifkan Program Afiliasi</span>
              <span className="text-xs text-muted-foreground">Perlu syarat program yang tidak kosong.</span>
            </label>
            <Switch id="aff-enabled" checked={form.enabled} onCheckedChange={(v) => set('enabled', v)} />
          </div>
          <div className="flex items-center justify-between gap-4">
            <label htmlFor="aff-signup" className="cursor-pointer">
              <span className="block font-medium">Buka pendaftaran (/daftar-afiliasi)</span>
              <span className="text-xs text-muted-foreground">Pelanggan Bisa Login bisa mendaftar sendiri.</span>
            </label>
            <Switch id="aff-signup" checked={form.signupOpen} onCheckedChange={(v) => set('signupOpen', v)} />
          </div>
          <div className="flex items-center justify-between gap-4">
            <label htmlFor="aff-auto" className="cursor-pointer">
              <span className="block font-medium">Setujui otomatis</span>
              <span className="text-xs text-muted-foreground">Jika mati, pendaftaran menunggu persetujuan staf.</span>
            </label>
            <Switch id="aff-auto" checked={form.autoApprove} onCheckedChange={(v) => set('autoApprove', v)} />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Tautan & Kode</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-3">
          <Field id="aff-name" label="Nama program" error={errors.name}>
            <Input id="aff-name" value={form.name} maxLength={80} onChange={(e) => set('name', e.target.value)} />
          </Field>
          <Field id="aff-query" label="Query Code" error={errors.queryCode} hint="Contoh: ?affiliate=KODE. Tidak boleh memakai nama bawaan toko atau utm_*.">
            <Input id="aff-query" value={form.queryCode} maxLength={20} onChange={(e) => set('queryCode', e.target.value)} />
          </Field>
          <Field id="aff-sep" label="Pemisah kode kupon" error={errors.separator}>
            <Select id="aff-sep" value={form.separator} onChange={(v) => set('separator', v as AffiliateSeparator)} options={[
              { value: '-', label: '- (tanda hubung)' },
              { value: '_', label: '_ (garis bawah)' },
              { value: '.', label: '. (titik)' },
            ]} />
          </Field>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Aturan Komisi & Pencairan</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Field id="aff-days" label="Masa aktif (hari)" error={errors.days} hint="1–365 hari.">
              <NumberInput id="aff-days" value={form.days || null} onChange={(v) => set('days', v ?? 0)} />
            </Field>
            <Field id="aff-rate" label="Komisi (%)" error={errors.rate} hint="0,1% – 90% dari nilai bersih.">
              <Input id="aff-rate" type="number" step="0.1" min="0.1" max="90" value={String(form.rate)} onChange={(e) => set('rate', Number(e.target.value))} />
            </Field>
            <Field id="aff-min" label="Pembayaran minimal (Rp)" error={errors.minPayout}>
              <NumberInput id="aff-min" value={form.minPayout || null} onChange={(v) => set('minPayout', v ?? 0)} />
            </Field>
            <Field id="aff-payday" label="Tanggal pencairan" error={errors.payoutDay} hint="0 = Tidak Ada, atau 1–31.">
              <NumberInput id="aff-payday" value={form.payoutDay} onChange={(v) => set('payoutDay', v ?? 0)} />
            </Field>
          </div>
          <Field id="aff-mode" label="Dibayar lewat" error={errors.payoutMode}>
            <Select id="aff-mode" value={form.payoutMode} onChange={(v) => set('payoutMode', v as AffiliatePayoutMode)} options={[
              { value: 'bank', label: 'Transfer bank' },
              { value: 'balance', label: 'Saldo' },
              { value: 'both', label: 'Transfer bank atau Saldo' },
            ]} />
          </Field>
          {!form.balanceEnabled && <p className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-950 dark:border-amber-900 dark:bg-amber-950/60 dark:text-amber-100">
            {form.payoutMode !== 'bank'
              ? <>Pencairan ke Saldo sedang dijeda karena <AdminLink to="/admin/app/balance" className="underline">Saldo Pelanggan</AdminLink> nonaktif. Pilihan lama tetap disimpan.</>
              : <>Pilihan Saldo memerlukan <AdminLink to="/admin/app/balance" className="underline">Saldo Pelanggan</AdminLink> aktif.</>}
          </p>}
          <div className="flex items-center justify-between gap-4">
            <label htmlFor="aff-reseller" className="cursor-pointer">
              <span className="block font-medium">Hitung pembelian reseller</span>
              <span className="text-xs text-muted-foreground">Jika mati, pembelian dari pelanggan grup reseller tidak menghasilkan komisi.</span>
            </label>
            <Switch id="aff-reseller" checked={form.countReseller} onCheckedChange={(v) => set('countReseller', v)} />
          </div>
          <p className="rounded-md border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
            Masa tunggu (<span className="font-medium text-foreground">{form.waitDays} hari</span>) dan Anggap sampai setelah (<span className="font-medium text-foreground">{form.arrivalDays} hari</span>) diatur di{' '}
            <AdminLink to="/admin/app/points" className="font-medium text-foreground underline">Apps &gt; Poin Loyalitas</AdminLink>.
            Aturan tersebut tetap dipakai untuk komisi afiliasi walaupun Poin Loyalitas nonaktif.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Syarat Program</CardTitle>
          <CardDescription>Setiap perubahan teks disimpan sebagai versi baru. Anggota lama tetap aktif dengan versi yang pernah mereka setujui.</CardDescription>
        </CardHeader>
        <CardContent>
          <Field id="aff-terms" label="Isi syarat" error={errors.terms} hint="Bisa pakai judul (#), teks tebal (**teks**), dan daftar (- item).">
            <Textarea id="aff-terms" className="field-sizing-fixed font-mono text-xs" rows={8} value={form.terms} onChange={(e) => set('terms', e.target.value)} />
          </Field>
        </CardContent>
      </Card>
    </form>
  </div>
}
