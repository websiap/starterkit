/** @jsxImportSource react */
import { useState, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { SETTINGS_LIMITS, TIMEZONES, type Settings as SettingsData } from '@/features/settings/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/ui/components/card'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Skeleton } from '@/ui/components/skeleton'
import { request } from '@/ui/shared'

function SettingsForm({ settings }: { settings: SettingsData }) {
  const [busy, setBusy] = useState(false)
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    setBusy(true)
    try { await request('/api/admin/settings', 'PUT', { late_tolerance_min: Number(data.get('late_tolerance_min')), timezone: data.get('timezone') }); toast.success('Pengaturan disimpan.') }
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
    {data ? <SettingsForm key={`${data.late_tolerance_min}-${data.timezone}`} settings={data} /> : !error && <Skeleton className="h-64 max-w-xl" />}
  </div>
}
