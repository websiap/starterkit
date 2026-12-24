/** @jsxImportSource react */
// The manual schedule: a CSV of dates and times (a printed mosque schedule) that replaces the computed times on its dates.
import { useState, type ChangeEvent } from 'react'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Label } from '@/ui/components/label'
import { RequestError, request } from '@/ui/shared'
import { SCHEDULE_CSV_MAX, type Schedule } from '../contract'
import type { PrayerConfig } from '../lib/config'
import { addDays, dayTimes, isoDate, mosqueDate } from '../lib/prayer'
import { scheduleCsv } from '../lib/schedule-csv'

const TEMPLATE_DAYS = 31

export function download(text: string, name: string) {
  const url = URL.createObjectURL(new Blob(['﻿', text], { type: 'text/csv;charset=utf-8' }))
  const link = Object.assign(document.createElement('a'), { href: url, download: name })
  link.click()
  URL.revokeObjectURL(url)
}

export default function ScheduleCard({ schedule, config }: { schedule?: Schedule; config: PrayerConfig }) {
  const [errors, setErrors] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const rows = schedule?.rows ?? []
  const today = isoDate(mosqueDate(Date.now(), config.place.utcOffsetMin))
  const coversToday = rows.some(row => row.date === today)

  function template() {
    const start = mosqueDate(Date.now(), config.place.utcOffsetMin)
    download(scheduleCsv(Array.from({ length: TEMPLATE_DAYS }, (_, i) => {
      const date = addDays(start, i)
      const times = dayTimes(date, config.place, config.options)
      return { date: isoDate(date), ...times }
    })), `jadwal-sholat-${isoDate(start)}.csv`)
  }

  async function upload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    if (file.size > SCHEDULE_CSV_MAX) { setErrors(['File terlalu besar. Pecah per tahun atau per bulan.']); return }
    setBusy(true); setErrors([])
    try {
      const result = await request<{ imported: number }>('/api/admin/mizwala/schedule', 'PUT', { csv: await file.text() })
      toast.success(`${result.imported} hari jadwal tersimpan.`)
    } catch (error) {
      if (error instanceof RequestError && error.status === 422) setErrors((error.data as { errors?: string[] }).errors ?? [])
      else toast.error(error instanceof Error ? error.message : 'Gagal mengunggah.')
    } finally { setBusy(false) }
  }

  async function clear() {
    if (!window.confirm('Hapus semua jadwal manual? TV kembali memakai hitungan otomatis.')) return
    setBusy(true)
    try { const result = await request<{ deleted: number }>('/api/admin/mizwala/schedule', 'DELETE'); toast.success(`${result.deleted} hari jadwal manual dihapus.`) }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal menghapus.') }
    finally { setBusy(false) }
  }

  return <Card>
    <CardHeader><CardTitle>Jadwal manual (CSV)</CardTitle>
      <CardDescription>Untuk masjid yang memakai jadwal cetak. Tanggal yang ada di file memakai jam dari file; tanggal lain tetap dihitung otomatis. Imsak dan Terbit boleh dikosongkan.</CardDescription></CardHeader>
    <CardContent className="space-y-4">
      <p className="text-sm" role="status">{rows.length
        ? <>Tersimpan <strong>{rows.length}</strong> hari, {rows[0].date} sampai {rows[rows.length - 1].date}. Hari ini {coversToday ? 'memakai jadwal manual' : 'tidak ada di jadwal manual'}.</>
        : 'Belum ada jadwal manual. Semua hari dihitung otomatis.'}</p>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" variant="outline" className="h-auto min-h-9 max-w-full whitespace-normal" onClick={template}>Unduh template ({TEMPLATE_DAYS} hari, sudah terisi hitungan)</Button>
        <Label htmlFor="schedule-file" className="inline-flex h-9 cursor-pointer items-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground has-[:disabled]:opacity-50">
          {busy ? 'Memproses…' : 'Unggah CSV'}
          <input id="schedule-file" type="file" accept=".csv,text/csv" className="sr-only" disabled={busy} onChange={upload} />
        </Label>
        {rows.length > 0 && <Button type="button" variant="ghost" disabled={busy} onClick={() => void clear()}>Hapus semua</Button>}
      </div>
      {errors.length > 0 && <Alert variant="destructive" role="alert"><AlertDescription>
        <p className="font-medium">Tidak ada yang disimpan. Perbaiki lalu unggah lagi:</p>
        <ul className="mt-2 list-disc space-y-1 pl-5">{errors.map(error => <li key={error}>{error}</li>)}</ul>
      </AlertDescription></Alert>}
    </CardContent>
  </Card>
}
