/** @jsxImportSource react */
// The CS queue of reverse number verifications (DESIGN §2, the "Nomor WhatsApp" tab of the verification prototype):
// each card is a code waiting for its message at the organization's WhatsApp. CS types the code from the message that
// arrived — the server keeps only its hash, so the expected code is never shown here — or records that none came.
import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, MessageCircle, X } from 'lucide-react'
import { toast } from 'sonner'
import type { PendingCode } from '@/features/donations/contract'
import { CODE_PURPOSE_LABEL, showNumber } from '@/features/donations/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardContent } from '@/ui/components/card'
import { Input } from '@/ui/components/input'
import { Skeleton } from '@/ui/components/skeleton'
import { request } from '@/ui/shared'

const when = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
const KEY = ['/api/operasional/nomor']

function CodeCard({ code }: { code: PendingCode }) {
  const client = useQueryClient()
  const [value, setValue] = useState('')
  const [busy, setBusy] = useState(false)
  const refresh = () => void client.invalidateQueries({ queryKey: KEY })
  async function act(action: 'match' | 'cancel') {
    setBusy(true)
    try {
      await request(`/api/operasional/nomor/${code.id}`, 'POST', { action, code: value.trim() })
      toast.success(action === 'match' ? `${code.name}: ${CODE_PURPOSE_LABEL[code.purpose].toLowerCase()} selesai.` : 'Kode ditandai tidak ada pesan.')
      refresh()
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal.'); setBusy(false) }
  }
  return <Card className="gap-0 py-0"><CardContent className="flex flex-wrap items-center gap-4 py-4">
    <div className="min-w-0 flex-1 space-y-0.5">
      <p className="font-medium">{code.name}</p>
      <p className="text-sm tabular-nums">{code.number !== code.whatsapp ? `${showNumber(code.whatsapp ?? '')} → ${showNumber(code.number)}` : showNumber(code.number)}</p>
      <p className="text-xs text-muted-foreground">{CODE_PURPOSE_LABEL[code.purpose]} · dibuat {when.format(code.createdAt)}, berlaku sampai {when.format(code.expiresAt)}</p>
    </div>
    <form className="flex flex-wrap items-center gap-2" onSubmit={event => { event.preventDefault(); if (value.trim()) void act('match') }}>
      <Input className="w-32 font-mono tracking-widest tabular-nums" inputMode="numeric" maxLength={7} placeholder="1234-56"
        aria-label={`Kode dari ${code.name}`} value={value} onChange={event => setValue(event.target.value.replace(/[^0-9-]/g, ''))} disabled={busy} />
      <Button type="submit" disabled={busy || value.trim().length < 6}><Check />Cocokkan</Button>
      <Button type="button" variant="outline" disabled={busy} onClick={() => void act('cancel')}><X />Tidak ada pesan</Button>
    </form>
  </CardContent></Card>
}

export default function Nomor() {
  const { data, error, isLoading } = useQuery<{ codes: PendingCode[] }>({ queryKey: KEY })
  const codes = data?.codes ?? []
  return <div className="space-y-6">
    <div className="space-y-1">
      <h1 className="text-2xl font-semibold tracking-tight">Verifikasi nomor</h1>
      <p className="text-sm text-muted-foreground">Kepemilikan nomor WhatsApp member, dibuktikan dengan kode yang dikirim member sendiri.</p>
    </div>
    <div className="flex items-start gap-3 rounded-lg border bg-muted/30 p-4 text-sm">
      <MessageCircle className="mt-0.5 size-5 shrink-0 text-primary" />
      <div className="space-y-1">
        <p className="font-medium">Cara mencocokkan</p>
        <p className="text-muted-foreground">Member mengirim kode dari WhatsApp-nya ke nomor organisasi. Buka WhatsApp organisasi, cari pesan dari nomor di bawah, lalu cocokkan kodenya. Tandai cocok hanya kalau pesan itu benar-benar datang dari nomor tersebut; nomor yang sekadar disebut di dalam pesan tidak cukup.</p>
      </div>
    </div>
    {error && <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert>}
    {isLoading && <Skeleton className="h-24 w-full" />}
    {!isLoading && !error && !codes.length && <Alert role="status"><AlertDescription>Tidak ada kode yang menunggu. Semua pesan sudah dicocokkan.</AlertDescription></Alert>}
    <div className="space-y-3">{codes.map(code => <CodeCard key={code.id} code={code} />)}</div>
    {!isLoading && codes.some(code => code.purpose === 'change') && <p className="text-xs text-muted-foreground">Untuk ganti nomor: setelah cocok, nomor baru menjadi nama masuk member dan nomor lamanya tidak bisa dipakai lagi.</p>}
    {!isLoading && codes.length > 0 && <p className="text-xs text-muted-foreground"><Badge variant="outline">{codes.length}</Badge> menunggu. Kode yang lewat waktu hilang sendiri dari daftar ini.</p>}
  </div>
}
