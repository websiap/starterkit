/** @jsxImportSource react */
// Home: what still keeps buyers from ordering physical goods, with a button for each. A new store fetches its region
// data here by itself; the server takes only the first such request (`syncRegions`), so opening Home again is free.
import { useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, Loader2 } from 'lucide-react'
import { Link } from 'react-router-dom'
import { allowed } from '../access-client'
import { toast } from 'sonner'
import type { DeliverySetup } from '../shipping'
import { Alert, AlertDescription, AlertTitle } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { request } from '@/ui/shared'

const SYNC = '/api/admin/shopkit/regions/sync'

export function DeliveryNotice({ setup }: { setup: DeliverySetup }) {
  const client = useQueryClient()
  const [busy, setBusy] = useState(!setup.regions)
  const [error, setError] = useState('')
  const asked = useRef(false)

  async function fetchRegions(first: boolean) {
    setBusy(true); setError('')
    try {
      const { changed } = await request<{ changed: boolean }>(first ? `${SYNC}?first=1` : SYNC, 'POST')
      if (changed) toast.success('Daftar kecamatan sudah siap.')
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Gagal mengambil daftar kecamatan.') }
    // Keep "Menyiapkan" until Home knows the result, so the missing notice does not flash.
    await client.invalidateQueries({ queryKey: ['/api/admin/shopkit/home'] })
    setBusy(false)
  }
  useEffect(() => {
    if (setup.regions || asked.current) return
    asked.current = true
    void fetchRegions(true)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  if (!setup.regions && busy) return <Alert role="status"><Loader2 className="animate-spin" /><AlertDescription>Menyiapkan daftar kecamatan untuk alamat pembeli…</AlertDescription></Alert>
  if (setup.regions && setup.courier) return null
  return <Alert role="status" className="border-amber-300 bg-amber-50 text-amber-950 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-100">
    <AlertTriangle />
    <AlertTitle className="line-clamp-none">Pembeli belum bisa memesan barang kiriman</AlertTitle>
    <AlertDescription className="space-y-3 text-inherit">
      {!setup.regions && <div className="space-y-2">
        <p>Daftar kecamatan belum ada, jadi pembeli tidak bisa mengisi alamat.{error && ` ${error}`}</p>
        <Button size="sm" onClick={() => void fetchRegions(false)}>Ambil daftar kecamatan</Button>
      </div>}
      {!setup.courier && <div className="space-y-2">
        <p>Belum ada kurir, jadi pembeli tidak bisa memilih pengiriman.</p>
        {allowed('settings.shipping') && <Button size="sm" asChild><Link to="/admin/store/shipping?courier=new">Tambah kurir</Link></Button>}
      </div>}
    </AlertDescription>
  </Alert>
}
