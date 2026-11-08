/** @jsxImportSource react */
import { useState, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { SETTINGS_LIMITS, TIMEZONES, type Settings as SettingsData } from '@/features/settings/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Checkbox } from '@/ui/components/checkbox'
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/ui/components/card'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Skeleton } from '@/ui/components/skeleton'
import { request } from '@/ui/shared'

function SettingsForm({ settings }: { settings: SettingsData }) {
  const [busy, setBusy] = useState(false)
  const [allowUpload, setAllowUpload] = useState(settings.allow_photo_upload)
  const [requireFace, setRequireFace] = useState(settings.require_face)
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    setBusy(true)
    try { await request('/api/admin/settings', 'PUT', { late_tolerance_min: Number(data.get('late_tolerance_min')), timezone: data.get('timezone'), allow_photo_upload: allowUpload, require_face: requireFace }); toast.success('Pengaturan disimpan.') }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal menyimpan pengaturan.') }
    finally { setBusy(false) }
  }
  return <form onSubmit={save}>
    <Card className="max-w-xl">
      <CardHeader><CardTitle>Absensi</CardTitle><CardDescription>Berlaku untuk semua karyawan.</CardDescription></CardHeader>
      <CardContent className="grid gap-4">
        <div className="space-y-2">
          <Label htmlFor="tolerance">Toleransi keterlambatan (menit)</Label>
          <Input id="tolerance" name="late_tolerance_min" type="number" min={0} max={SETTINGS_LIMITS.toleranceMax} step={1} required defaultValue={settings.late_tolerance_min} aria-describedby="tolerance-help" />
          <p id="tolerance-help" className="text-xs text-muted-foreground">Absen masuk setelah jam shift ditambah toleransi ini dihitung terlambat.</p>
        </div>
        <div className="space-y-2">
          <Label htmlFor="timezone">Zona waktu</Label>
          <Select name="timezone" defaultValue={settings.timezone}>
            <SelectTrigger id="timezone" className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent>{TIMEZONES.map((zone) => <SelectItem key={zone.value} value={zone.value}>{zone.label}</SelectItem>)}</SelectContent>
          </Select>
          <p className="text-xs text-muted-foreground">Menentukan jam shift dan batas pergantian hari.</p>
        </div>
        <div className="flex items-start gap-3">
          <Checkbox id="require-face" checked={requireFace} onCheckedChange={(checked) => setRequireFace(checked === true)} className="mt-0.5" aria-describedby="require-face-help" />
          <div className="space-y-1">
            <Label htmlFor="require-face">Wajibkan verifikasi wajah saat check-in dan check-out</Label>
            <p id="require-face-help" className="text-xs text-muted-foreground">Bawaannya mati: cukup selfie. Jika dinyalakan, karyawan mendaftarkan wajahnya sendiri (menu Akun → Wajah saya; admin bisa mereset di halaman Karyawan) dan wajahnya dicocokkan setiap absen. Karyawan yang belum mendaftar tidak bisa absen. Pencocokan dilakukan di perangkat karyawan lalu angkanya dikirim ke server, jadi ini menyulitkan titip absen biasa tetapi bukan pengaman penuh terhadap orang yang sengaja memanipulasi aplikasi.</p>
          </div>
        </div>
        <div className="flex items-start gap-3">
          <Checkbox id="allow-upload" checked={allowUpload} onCheckedChange={(checked) => setAllowUpload(checked === true)} className="mt-0.5" aria-describedby="allow-upload-help" />
          <div className="space-y-1">
            <Label htmlFor="allow-upload">Izinkan memilih foto dari perangkat</Label>
            <p id="allow-upload-help" className="text-xs text-muted-foreground">Bawaannya mati: selfie hanya dari kamera langsung. Jika dinyalakan, dialog selfie menampilkan tombol "Pilih foto" (berguna jika kamera tidak bisa dibuka). Ini hanya mengatur tampilan, bukan pengaman: server tidak bisa membedakan foto kamera dari foto unggahan.</p>
          </div>
        </div>
      </CardContent>
      <CardFooter><Button type="submit" disabled={busy}>{busy ? 'Menyimpan…' : 'Simpan'}</Button></CardFooter>
    </Card>
  </form>
}

export default function Settings() {
  const { data, error } = useQuery<SettingsData>({ queryKey: ['/api/admin/settings'] })
  return <div className="space-y-6">
    <div className="space-y-1"><h1 className="text-2xl font-semibold tracking-tight">Pengaturan</h1><p className="text-sm text-muted-foreground">Aturan umum absensi.</p></div>
    {error && <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert>}
    {data ? <SettingsForm key={`${data.late_tolerance_min}-${data.timezone}-${data.allow_photo_upload}-${data.require_face}`} settings={data} /> : !error && <Skeleton className="h-64 max-w-xl" />}
  </div>
}
