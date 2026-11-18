/** @jsxImportSource react */
import { useState, type FormEvent } from 'react'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { api } from './api'

/** The way back to a lost order link: the order code and the email or WhatsApp number used to order. */
export function LookupPage() {
  const [code, setCode] = useState('')
  const [contact, setContact] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true); setError('')
    try { const { url } = await api<{ url: string }>('/api/publik/cek-pesanan', 'POST', { code, contact }); location.assign(url) }
    catch (failure) { setError((failure as Error).message); setBusy(false) }
  }
  return <form onSubmit={submit} className="mx-auto max-w-md space-y-5 rounded-xl border bg-background p-6">
    <div className="space-y-1"><h1 className="text-xl font-semibold">Cek pesanan</h1><p className="text-sm text-muted-foreground">Masukkan kode pesanan (mis. AC-7K2Q9M) dan email atau nomor WhatsApp yang dipakai saat memesan.</p></div>
    <div className="space-y-2"><Label htmlFor="lookup-code">Kode pesanan</Label><Input id="lookup-code" required autoCapitalize="characters" value={code} placeholder="AC-XXXXXX" onChange={(e) => setCode(e.target.value)} /></div>
    <div className="space-y-2"><Label htmlFor="lookup-contact">Email atau nomor WhatsApp</Label><Input id="lookup-contact" required value={contact} onChange={(e) => setContact(e.target.value)} /></div>
    {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
    <Button type="submit" className="w-full" disabled={busy}>{busy ? 'Mencari…' : 'Cari pesanan'}</Button>
  </form>
}
