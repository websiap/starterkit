/** @jsxImportSource react */
// Imports by paste (PLAN phase 7, the prototype's "Impor & ekspor" screen): the administrator copies cells out of
// Excel or Google Sheets into the starter's PasteImport — paste, match columns, check, save. The legacy DonasiAja
// templates paste as they are, because their header names are field aliases. The server checks every cell again on
// save, which keeps all rows or none and carries an idempotency key, so a retried save cannot duplicate gifts.
// Imported history is inert: a paid imported donation creates no task, message or commission. Exports are built in
// the browser from the report's filters (the next slice), so there are no stored export files to list here.
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ClipboardPaste } from 'lucide-react'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Skeleton } from '@/ui/components/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/ui/components/tabs'
import { PasteImport, type ImportIssue, type ImportRecord } from '@/ui/paste/PasteImport'
import { DONATION_EXAMPLE, DONATION_FIELDS, GROUP_EXAMPLE, GROUP_FIELDS } from '@/features/donations/import-fields'
import { request } from '@/ui/shared'

const when = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })

type Targets = {
  campaigns: { id: number; title: string; currency: 'IDR' | 'MYR' }[]
  groups: { id: number; name: string }[]
  history: { id: number; kind: 'donations' | 'contacts'; targetId: number; rowsSaved: number; createdAt: number; actorName: string }[]
}

type Kind = 'donations' | 'contacts'
const ENDPOINT: Record<Kind, string> = { donations: '/api/admin/impor/donasi', contacts: '/api/admin/impor/kontak' }
const KEY = ['/api/admin/impor']

export default function Impor() {
  const { data, error, isLoading } = useQuery<Targets>({ queryKey: KEY })
  const [campaignId, setCampaignId] = useState('')
  const [groupId, setGroupId] = useState('')
  const [open, setOpen] = useState<Kind | null>(null)
  const [key, setKey] = useState('')

  const targets = data
  const campaign = targets?.campaigns.find(entry => String(entry.id) === campaignId)
  const group = targets?.groups.find(entry => String(entry.id) === groupId)

  const start = (kind: Kind) => {
    // One key per opened sheet: retrying the same save replays it instead of importing twice.
    setKey(crypto.randomUUID())
    setOpen(kind)
  }

  const preview = (kind: Kind, targetId: number) => async (records: ImportRecord[]) => {
    const result = await request<{ issues: ImportIssue[] }>(ENDPOINT[kind], 'POST', { action: 'preview', targetId, records })
    return result.issues
  }

  const commit = (kind: Kind, targetId: number, name: string) => async (records: ImportRecord[]) => {
    const result = await request<{ saved: number; replay: boolean }>(ENDPOINT[kind], 'POST', { action: 'save', targetId, key, records })
    return result.replay
      ? `Impor ini sudah tersimpan sebelumnya (${result.saved} baris). Tidak ada yang ditambahkan lagi.`
      : `${result.saved} baris ditambahkan ke ${name}. Tidak ada pesan, tugas, atau komisi yang dibuat.`
  }

  return <div className="space-y-6">
    <div className="space-y-1">
      <h1 className="text-2xl font-semibold tracking-tight">Impor &amp; ekspor</h1>
      <p className="text-sm text-muted-foreground">Hanya administrator. Impor dilakukan dengan menempel sel dari Excel atau Google Sheets. Impor tidak pernah mengirim pesan, membuat tugas tindak lanjut, atau menghitung ulang komisi.</p>
    </div>

    {isLoading && <Skeleton className="h-48 w-full" />}
    {error && <p className="text-sm text-destructive">{error instanceof Error ? error.message : 'Gagal memuat.'}</p>}

    {targets && <Tabs defaultValue="donasi" className="gap-4">
      <TabsList className="max-w-full justify-start overflow-x-auto">
        <TabsTrigger value="donasi">Impor donasi</TabsTrigger>
        <TabsTrigger value="kontak">Impor kontak</TabsTrigger>
        <TabsTrigger value="riwayat">Riwayat</TabsTrigger>
      </TabsList>

      <TabsContent value="donasi" className="space-y-4">
        <Card><CardHeader>
          <CardTitle className="text-base">Impor donasi</CardTitle>
          <CardDescription>Maksimal 1.000 baris sekali tempel. Disimpan semua atau tidak sama sekali; baris bermasalah diperbaiki di spreadsheet atau dilewati. Donasi lunas hasil impor dicatat sebagai riwayat.</CardDescription>
        </CardHeader><CardContent className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-[minmax(0,20rem)_1fr] sm:items-end">
            <div className="grid gap-1.5">
              <Label htmlFor="impor-kampanye" className="text-xs text-muted-foreground">Kampanye tujuan</Label>
              <Select value={campaignId} onValueChange={setCampaignId}>
                <SelectTrigger id="impor-kampanye" className="w-full"><SelectValue placeholder="Pilih kampanye" /></SelectTrigger>
                <SelectContent>{targets.campaigns.map(entry => <SelectItem key={entry.id} value={String(entry.id)}>{entry.title} · {entry.currency}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="sm:justify-self-end">
              <Button type="button" disabled={!campaign} onClick={() => start('donations')}><ClipboardPaste />Tempel dari spreadsheet</Button>
            </div>
          </div>
          <div className="rounded-lg border bg-muted/30 p-3 text-sm">
            <p className="font-medium">Kolom yang dibaca</p>
            <ul className="mt-1 grid gap-x-6 gap-y-0.5 text-muted-foreground sm:grid-cols-2">
              {DONATION_FIELDS.map(field => <li key={field.id}>{field.label}{field.required && <span className="text-destructive"> *</span>}{field.hint && <span className="text-xs"> — {field.hint}</span>}</li>)}
            </ul>
          </div>
          <p className="text-sm text-muted-foreground">Punya berkas template DonasiAja lama? Buka di Excel atau Google Sheets, pilih semua sel termasuk baris judul, salin, lalu tempel. Judul kolom lamanya (<code>invoice_id</code>, <code>name</code>, <code>whatsapp</code>, <code>nominal</code>, …) dikenali otomatis.</p>
        </CardContent></Card>
      </TabsContent>

      <TabsContent value="kontak" className="space-y-4">
        <Card><CardHeader>
          <CardTitle className="text-base">Impor kontak</CardTitle>
          <CardDescription>Kontak masuk ke grup tujuan, maksimal 1.000 baris sekali tempel. Nomor yang sudah tercatat digabung ke grup, tidak dibuat dua kali.</CardDescription>
        </CardHeader><CardContent className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-[minmax(0,20rem)_1fr] sm:items-end">
            <div className="grid gap-1.5">
              <Label htmlFor="impor-grup" className="text-xs text-muted-foreground">Grup tujuan</Label>
              <Select value={groupId} onValueChange={setGroupId}>
                <SelectTrigger id="impor-grup" className="w-full"><SelectValue placeholder="Pilih grup" /></SelectTrigger>
                <SelectContent>{targets.groups.map(entry => <SelectItem key={entry.id} value={String(entry.id)}>{entry.name}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="sm:justify-self-end">
              <Button type="button" disabled={!group} onClick={() => start('contacts')}><ClipboardPaste />Tempel dari spreadsheet</Button>
            </div>
          </div>
          <div className="rounded-lg border bg-muted/30 p-3 text-sm">
            <p className="font-medium">Kolom yang dibaca</p>
            <ul className="mt-1 grid gap-x-6 gap-y-0.5 text-muted-foreground sm:grid-cols-2">
              {GROUP_FIELDS.map(field => <li key={field.id}>{field.label}{field.required && <span className="text-destructive"> *</span>}{field.hint && <span className="text-xs"> — {field.hint}</span>}</li>)}
            </ul>
          </div>
          {!targets.groups.length && <p className="text-sm text-muted-foreground">Belum ada grup. Buat grup dulu di halaman Kontak &amp; grup.</p>}
        </CardContent></Card>
      </TabsContent>

      <TabsContent value="riwayat" className="space-y-4">
        <Card><CardHeader>
          <CardTitle className="text-base">Riwayat impor</CardTitle>
          <CardDescription>Impor yang tersimpan. Ekspor XLSX dibuat langsung di browser dari halaman Laporan, jadi tidak ada berkas ekspor yang disimpan di sini.</CardDescription>
        </CardHeader><CardContent className="px-0 pb-1 sm:px-5">
          {targets.history.length
            ? <Table><TableHeader><TableRow>
              <TableHead>Jenis</TableHead><TableHead>Rincian</TableHead><TableHead>Oleh</TableHead>
              <TableHead>Waktu</TableHead><TableHead>Status</TableHead>
            </TableRow></TableHeader><TableBody>
              {targets.history.map(entry => {
                const name = entry.kind === 'donations'
                  ? targets.campaigns.find(entry2 => entry2.id === entry.targetId)?.title
                  : targets.groups.find(entry2 => entry2.id === entry.targetId)?.name
                return <TableRow key={entry.id}>
                  <TableCell className="font-medium whitespace-nowrap">{entry.kind === 'donations' ? 'Impor donasi' : 'Impor kontak'}</TableCell>
                  <TableCell className="text-muted-foreground">{entry.rowsSaved} baris → {name ?? `#${entry.targetId}`}</TableCell>
                  <TableCell className="whitespace-nowrap">{entry.actorName || '—'}</TableCell>
                  <TableCell className="whitespace-nowrap text-muted-foreground">{when.format(entry.createdAt)}</TableCell>
                  <TableCell><span className="badge badge-success">Tersimpan</span></TableCell>
                </TableRow>
              })}
            </TableBody></Table>
            : <p className="px-5 pb-4 text-sm text-muted-foreground">Belum ada impor.</p>}
        </CardContent></Card>
      </TabsContent>
    </Tabs>}

    {open === 'donations' && campaign && <PasteImport
      open onOpenChange={next => { if (!next) setOpen(null) }}
      title={`Impor donasi ke ${campaign.title}`}
      description="Salin sel dari Excel atau Google Sheets, lalu tempel di sini."
      fields={DONATION_FIELDS}
      example={DONATION_EXAMPLE}
      preview={preview('donations', campaign.id)}
      commit={commit('donations', campaign.id, campaign.title)}
    />}

    {open === 'contacts' && group && <PasteImport
      open onOpenChange={next => { if (!next) setOpen(null) }}
      title={`Impor kontak ke ${group.name}`}
      description="Salin sel dari Excel atau Google Sheets, lalu tempel di sini."
      fields={GROUP_FIELDS}
      example={GROUP_EXAMPLE}
      preview={preview('contacts', group.id)}
      commit={commit('contacts', group.id, group.name)}
    />}
  </div>
}
