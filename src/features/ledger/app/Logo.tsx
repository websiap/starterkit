/** @jsxImportSource react */
import { useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertCircle, ImagePlus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Skeleton } from '@/ui/components/skeleton'
import { EmptyState, PageHeader } from '@/ui/page'
import { request } from '@/ui/shared'
import { LOGO_MAX_LENGTH, type BusinessProfile } from '../profile'

const MAX_WIDTH = 480
const MAX_HEIGHT = 160

/** The picked file as a data URL of at most LOGO_MAX_LENGTH characters: scaled down to fit 480 × 160, as PNG, else as JPEG. */
async function logoFrom(file: File): Promise<string> {
  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) throw new Error('Pilih gambar PNG, JPEG, atau WebP.')
  const bitmap = await createImageBitmap(file).catch(() => { throw new Error('Gambar tidak bisa dibaca.') })
  const scale = Math.min(1, MAX_WIDTH / bitmap.width, MAX_HEIGHT / bitmap.height)
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(bitmap.width * scale))
  canvas.height = Math.max(1, Math.round(bitmap.height * scale))
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Gambar tidak bisa diproses di browser ini.')
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  for (const attempt of [() => canvas.toDataURL('image/png'), () => canvas.toDataURL('image/jpeg', 0.85), () => canvas.toDataURL('image/jpeg', 0.6)]) {
    const url = attempt()
    if (url.length <= LOGO_MAX_LENGTH) return url
  }
  throw new Error('Logo terlalu besar. Pakai gambar yang lebih sederhana.')
}

/** /admin/logo: the logo printed at the top of invoices and other documents. */
export default function Logo() {
  const queryClient = useQueryClient()
  const { data, isPending, error, refetch } = useQuery<BusinessProfile>({ queryKey: ['/api/ledger/profile'] })
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)

  if (isPending) return <div className="space-y-4"><Skeleton className="h-8 w-56" /><Skeleton className="h-48 w-full max-w-xl" /></div>
  if (error || !data) return <EmptyState title="Gagal memuat profil usaha." description={error?.message} action={<Button variant="outline" onClick={() => void refetch()}>Coba lagi</Button>} />

  async function send(dataUrl: string | null) {
    await request('/api/admin/ledger/logo', 'PUT', { dataUrl })
    await queryClient.invalidateQueries({ queryKey: ['/api/ledger/profile'] })
  }

  async function pick(file: File | undefined) {
    if (!file) return
    setBusy(true); setProblem(null)
    try {
      await send(await logoFrom(file))
      toast.success('Logo disimpan.')
    } catch (failure) { setProblem(failure instanceof Error ? failure.message : 'Gagal menyimpan logo.') } finally {
      setBusy(false)
      if (input.current) input.current.value = ''
    }
  }

  async function remove() {
    setBusy(true); setProblem(null)
    try { await send(null); toast.success('Logo dihapus.') } catch (failure) { setProblem(failure instanceof Error ? failure.message : 'Gagal menghapus logo.') } finally { setBusy(false) }
  }

  return <div className="space-y-6">
    <PageHeader title="Logo usaha" description="Tampil di bagian atas faktur dan dokumen cetak lainnya. Nama, alamat, NPWP, dan rekening bank diatur di Pengaturan → Profil usaha." />
    <Card className="max-w-2xl">
      <CardHeader>
        <CardTitle>Logo</CardTitle>
        <CardDescription>PNG, JPEG, atau WebP. Gambar diperkecil otomatis (maks. 480 × 160 piksel); logo dengan latar transparan paling bagus dalam PNG.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {problem && <Alert variant="destructive"><AlertCircle /><AlertDescription>{problem}</AlertDescription></Alert>}
        <div className="flex min-h-28 items-center justify-center rounded-lg border bg-white p-4">
          {data.logo ? <img src={data.logo} alt={`Logo ${data.name}`} className="max-h-24 max-w-full object-contain" /> : <p className="text-sm text-neutral-500">Belum ada logo. Dokumen cetak memakai nama usaha saja.</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" aria-label="Pilih gambar logo" onChange={(event) => void pick(event.target.files?.[0])} />
          <Button type="button" disabled={busy} onClick={() => input.current?.click()}><ImagePlus />{data.logo ? 'Ganti logo' : 'Unggah logo'}</Button>
          {data.logo && <Button type="button" variant="outline" disabled={busy} onClick={() => void remove()}><Trash2 />Hapus logo</Button>}
        </div>
      </CardContent>
    </Card>
  </div>
}
