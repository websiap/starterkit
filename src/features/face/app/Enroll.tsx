/** @jsxImportSource react */
import { useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { CheckCircle, Loader, RotateCcw, ScanFace, ShieldCheck } from 'lucide-react'
import { toast } from 'sonner'
import { useCamera } from '@/features/attendance/app/useCamera'
import type { TodayStatus } from '@/features/attendance/contract'
import { ENROLL_SAMPLE_SPREAD, faceDistance } from '@/features/face/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Checkbox } from '@/ui/components/checkbox'
import { Label } from '@/ui/components/label'
import { Skeleton } from '@/ui/components/skeleton'
import { request, type Workspace } from '@/ui/shared'
import { describeFaces, loadFaceApi } from './faceapi'

const SAMPLES = 3
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** Takes SAMPLES descriptors half a second apart and returns their average, or says why the capture is not good enough. */
async function captureAverage(video: HTMLVideoElement, progress: (done: number) => void): Promise<number[]> {
  const samples: number[][] = []
  for (let i = 0; i < SAMPLES; i++) {
    progress(i)
    const result = await describeFaces(video)
    if (!result.ok) throw new Error(result.message)
    samples.push(result.descriptor)
    if (i < SAMPLES - 1) await wait(500)
  }
  for (const a of samples) for (const b of samples) {
    if (faceDistance(a, b) > ENROLL_SAMPLE_SPREAD) throw new Error('Wajah tidak terbaca konsisten. Coba lagi dengan cahaya yang lebih baik dan wajah menghadap kamera.')
  }
  return samples[0]!.map((_, index) => samples.reduce((sum, sample) => sum + sample[index]!, 0) / samples.length)
}

/** The employee registers their own face, once. Camera only: the picture is never stored, only 128 numbers. */
export default function Enroll() {
  const { user } = useOutletContext<Workspace>()
  const { data: today, error } = useQuery<TodayStatus>({ queryKey: ['/api/attendance/today'] })
  const camera = useCamera('user')
  const [agreed, setAgreed] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [failure, setFailure] = useState('')

  if (error) return <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert>
  if (!today) return <Skeleton className="h-96" />
  if (!today.employee) return <div className="space-y-4 pt-3"><h1 className="text-2xl font-bold">Wajah saya</h1>
    <Alert role="status"><AlertDescription>{user.role === 'admin' ? 'Akun admin tidak absen, jadi tidak perlu mendaftarkan wajah.' : 'Akun Anda belum terdaftar sebagai karyawan. Hubungi admin.'}</AlertDescription></Alert></div>
  if (today.face.enrolled) return <div className="space-y-4 pt-3"><h1 className="text-2xl font-bold">Wajah saya</h1>
    <div className="flex items-start gap-3 rounded-2xl bg-card p-5 shadow-sm"><CheckCircle className="mt-0.5 size-6 shrink-0 text-green-600 dark:text-green-400" />
      <div className="space-y-1"><p className="font-semibold">Wajah Anda sudah terdaftar.</p><p className="text-sm text-muted-foreground">Untuk mendaftar ulang, misalnya setelah berubah penampilan, minta admin mereset data wajah Anda.</p></div></div></div>

  async function enroll() {
    const element = camera.video.current
    if (!camera.ready || !element || busy) return
    setFailure('')
    try {
      setBusy('Memuat pemeriksa wajah…')
      await loadFaceApi().catch(() => { throw new Error('Pemeriksa wajah gagal dimuat. Periksa koneksi lalu coba lagi.') })
      const descriptor = await captureAverage(element, (done) => setBusy(`Mengambil sampel ${done + 1} dari ${SAMPLES}… tetap hadap kamera`))
      setBusy('Menyimpan…')
      await request('/api/face', 'POST', { descriptor })
      toast.success('Wajah berhasil didaftarkan.')
    } catch (problem) { setFailure(problem instanceof Error ? problem.message : 'Gagal mendaftarkan wajah.') }
    finally { setBusy(null) }
  }

  const cameraMessage = camera.problem === 'unsupported' ? 'Kamera tidak tersedia. Buka aplikasi lewat alamat HTTPS dan pakai peramban yang mendukung kamera.'
    : camera.problem === 'denied' ? 'Kamera tidak bisa dibuka. Izinkan akses kamera di pengaturan peramban, lalu coba lagi.' : ''

  return <div className="space-y-5 pt-3">
    <div className="space-y-1"><h1 className="text-2xl font-bold">Daftarkan wajah</h1><p className="text-sm text-muted-foreground">Dipakai untuk mencocokkan wajah Anda saat check-in dan check-out, bila admin mewajibkannya.</p></div>
    <div className="flex items-start gap-3 rounded-2xl bg-card p-4 text-sm shadow-sm"><ShieldCheck className="mt-0.5 size-5 shrink-0 text-primary" />
      <p>Gambar wajah <strong>tidak disimpan</strong>. Aplikasi mengubah wajah Anda menjadi 128 angka di perangkat ini, dan hanya angka itu yang disimpan. Angka tersebut tidak bisa diubah kembali menjadi foto, tidak ditampilkan kepada siapa pun, dan dihapus bila admin mereset atau akun dihapus.</p></div>

    <div className="relative aspect-[4/3] overflow-hidden rounded-2xl bg-muted">
      <video ref={camera.attach} autoPlay playsInline muted aria-label="Pratinjau kamera" className="size-full -scale-x-100 object-cover" />
      {!camera.stream && !cameraMessage && <p className="absolute inset-0 grid place-items-center text-sm text-muted-foreground">Membuka kamera…</p>}
    </div>
    {(failure || cameraMessage) && <Alert variant="destructive" role="alert"><AlertDescription>{failure || cameraMessage}</AlertDescription></Alert>}
    {busy && <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status" aria-live="polite"><Loader className="size-4 animate-spin" />{busy}</p>}

    <div className="flex items-start gap-3">
      <Checkbox id="face-consent" checked={agreed} onCheckedChange={(checked) => setAgreed(checked === true)} className="mt-0.5" disabled={busy !== null} />
      <Label htmlFor="face-consent" className="font-normal">Saya setuju data wajah saya (angka, bukan foto) disimpan untuk verifikasi absen.</Label>
    </div>
    <div className="grid gap-2">
      <Button size="lg" onClick={() => void enroll()} disabled={!agreed || !camera.ready || busy !== null}><ScanFace />Daftarkan wajah</Button>
      {camera.problem && <Button variant="outline" onClick={camera.retry}><RotateCcw />Coba buka kamera lagi</Button>}
    </div>
    <p className="text-xs text-muted-foreground">Hadap kamera di tempat yang terang, tanpa masker atau kacamata hitam. Pastikan hanya Anda yang terlihat.</p>
  </div>
}
