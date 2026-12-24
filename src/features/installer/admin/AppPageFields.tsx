/** @jsxImportSource react */
import { Plus, Trash2 } from 'lucide-react'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Switch } from '@/ui/components/switch'
import { Textarea } from '@/ui/components/textarea'
import { PAGE_LIMITS, SENT_WHEN, type AppPage, type DataSent } from '../contract'

// The release editor's fields for the app's own page (/aplikasi/<usecase>). What is empty is left out there.

/** What the starter brings to most apps. Offered as a start, never saved by itself: an admin checks it for this app. */
const COMMON: DataSent[] = [
  { service: 'Google (huruf tampilan)', what: 'Alamat internet (IP) perangkat yang membuka aplikasi', when: 'selalu' },
  { service: 'Login Google', what: 'Google mengetahui siapa yang masuk ke aplikasi', when: 'nyala' },
  { service: 'Asisten AI pilihan Anda', what: 'Data yang diminta asisten itu dari aplikasi', when: 'nyala' },
]

export function AppPageFields({ page, versions, offered, onChange }: { page: AppPage; versions: string[]; offered: string | null; onChange: (page: AppPage) => void }) {
  const set = <K extends keyof AppPage>(key: K, value: AppPage[K]) => onChange({ ...page, [key]: value })
  const setRow = (at: number, change: Partial<DataSent>) => set('data_sent', page.data_sent.map((row, index) => index === at ? { ...row, ...change } : row))
  const lines = (key: 'audience' | 'features', label: string, limit: { rows: number; length: number }) => <div className="space-y-2">
    <Label htmlFor={`page-${key}`}>{label}</Label>
    <Textarea id={`page-${key}`} rows={4} aria-describedby={`page-${key}-help`} value={page[key].join('\n')} onChange={event => set(key, event.target.value ? event.target.value.split('\n') : [])} />
    <p id={`page-${key}-help`} className="text-xs text-muted-foreground">Satu per baris, paling banyak {limit.rows} baris dan {limit.length} karakter per baris.</p>
  </div>

  return <>
    <div className="space-y-1 border-t pt-4">
      <h3 className="font-medium">Halaman aplikasi</h3>
      <p className="text-xs text-muted-foreground">Yang kosong tidak ditampilkan. Tulis untuk orang yang tidak paham teknis.</p>
    </div>
    <div className="space-y-2">
      <Label htmlFor="page-summary">Ringkasan satu baris</Label>
      <Input id="page-summary" value={page.summary ?? ''} maxLength={PAGE_LIMITS.summary} onChange={event => set('summary', event.target.value || null)} />
    </div>
    <div className="space-y-2">
      <Label htmlFor="page-tagline">Kalimat pembuka</Label>
      <Textarea id="page-tagline" rows={2} value={page.tagline ?? ''} maxLength={PAGE_LIMITS.tagline} onChange={event => set('tagline', event.target.value || null)} />
    </div>
    {lines('audience', 'Untuk siapa', PAGE_LIMITS.audience)}
    {lines('features', 'Yang bisa dilakukan', PAGE_LIMITS.features)}
    <div className="space-y-2">
      <Label htmlFor="page-demo">Alamat demo</Label>
      <Input id="page-demo" type="url" value={page.demo_url ?? ''} maxLength={PAGE_LIMITS.demoUrl} placeholder="https://" onChange={event => set('demo_url', event.target.value || null)} />
      <p className="text-xs text-muted-foreground">Tombol “Coba demo” hanya ada kalau ini terisi.</p>
    </div>

    <fieldset className="space-y-3">
      <legend className="text-sm font-medium">Dikirim ke mana</legend>
      <p className="text-xs text-muted-foreground">Layanan di luar akun Cloudflare pemilik yang menerima data dari aplikasi ini. Tempat penyimpanannya diisi otomatis dari rilis.</p>
      {page.data_sent.map((row, index) => <div key={index} role="group" aria-label={`Layanan ${index + 1}`} className="space-y-3 rounded-lg border p-3">
        <div className="space-y-2">
          <Label htmlFor={`sent-service-${index}`}>Layanan</Label>
          <Input id={`sent-service-${index}`} value={row.service} maxLength={PAGE_LIMITS.sent.service} onChange={event => setRow(index, { service: event.target.value })} />
        </div>
        <div className="space-y-2">
          <Label htmlFor={`sent-what-${index}`}>Data yang dikirim</Label>
          <Input id={`sent-what-${index}`} value={row.what} maxLength={PAGE_LIMITS.sent.what} onChange={event => setRow(index, { what: event.target.value })} />
        </div>
        <div className="space-y-2">
          <Label htmlFor={`sent-when-${index}`}>Kapan</Label>
          <Select value={row.when} onValueChange={value => setRow(index, { when: value as DataSent['when'] })}>
            <SelectTrigger id={`sent-when-${index}`} className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent>{Object.entries(SENT_WHEN).map(([key, label]) => <SelectItem key={key} value={key}>{label}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <Button type="button" variant="ghost" size="sm" onClick={() => set('data_sent', page.data_sent.filter((_, at) => at !== index))}><Trash2 />Hapus layanan</Button>
      </div>)}
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" size="sm" disabled={page.data_sent.length >= PAGE_LIMITS.sent.rows} onClick={() => set('data_sent', [...page.data_sent, { service: '', what: '', when: 'nyala' }])}><Plus />Tambah layanan</Button>
        {!page.data_sent.length && <Button type="button" variant="outline" size="sm" onClick={() => set('data_sent', COMMON)}>Isi dengan yang umum</Button>}
      </div>
      <div className="flex items-center justify-between gap-4 rounded-lg border p-3">
        <div className="space-y-0.5">
          <Label htmlFor="sent-checked">Sudah diperiksa, tidak ada layanan lain</Label>
          <p id="sent-checked-help" className="text-xs text-muted-foreground">Selama mati, halaman aplikasi menulis bahwa daftarnya belum diperiksa.</p>
        </div>
        <Switch id="sent-checked" aria-describedby="sent-checked-help" checked={page.data_sent_version !== null} disabled={!versions.length} onCheckedChange={checked => set('data_sent_version', checked ? offered ?? versions[0] ?? null : null)} />
      </div>
      {page.data_sent_version !== null && <div className="space-y-2">
        <Label htmlFor="sent-version">Diperiksa pada versi</Label>
        <Select value={page.data_sent_version} onValueChange={value => set('data_sent_version', value)}>
          <SelectTrigger id="sent-version" className="w-full"><SelectValue /></SelectTrigger>
          <SelectContent>{versions.map(entry => <SelectItem key={entry} value={entry}>{entry}</SelectItem>)}</SelectContent>
        </Select>
        <p className="text-xs text-muted-foreground">Kalau versi yang ditawarkan sudah berbeda, halaman aplikasi menyebutkannya.</p>
      </div>}
    </fieldset>
  </>
}
