/** @jsxImportSource react */
import { useEffect, useRef, useState } from 'react'
import { AlertCircle, Camera, Check, Copy, ExternalLink, Upload } from 'lucide-react'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { scanImageFile, startCameraScan } from '@/features/ulaslink/qr-scanner'
import { request } from '@/ui/shared'

export default function ScanPage() {
  const videoRef = useRef<HTMLVideoElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [scanning, setScanning] = useState(false)
  const [loadingCamera, setLoadingCamera] = useState(false)
  const [status, setStatus] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [scannedUrl, setScannedUrl] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)

  const stopRef = useRef<(() => void) | null>(null)

  function stopCamera() {
    if (stopRef.current) {
      stopRef.current()
      stopRef.current()
      stopRef.current = null
    }
    setScanning(false)
    setLoadingCamera(false)
  }

  useEffect(() => {
    return () => {
      stopCamera()
    }
  }, [])

  async function handleResult(data: string) {
    stopCamera()
    setScannedUrl(data)
    setStatus('Memverifikasi QR Code ke server…')
    setError(null)

    try {
      const res = await request<{ activated: boolean; id?: string; name?: string; authorized?: boolean }>(
        `/api/qr-lookup?code=${encodeURIComponent(data)}`
      )
      if (!res.activated) {
        setStatus('QR Code belum diaktifkan. Mengarahkan ke form aktivasi…')
        // navigate to /q/code to claim
        window.location.assign(data.startsWith('http') ? data : `/q/${data}`)
      } else if (res.authorized === false) {
        setStatus('QR Code sudah aktif dan terdaftar milik bisnis lain.')
      } else if (res.id) {
        setStatus(`Bisnis ditemukan: ${res.name}. Mengarahkan ke halaman edit…`)
        window.location.assign(`/app/businesses/${res.id}`)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'QR Code tidak valid atau terjadi kesalahan.')
      setStatus(null)
    }
  }

  function startScanner() {
    setError(null)
    setStatus(null)
    setScannedUrl(null)
    setLoadingCamera(true)
    setScanning(true)

    if (!videoRef.current || !canvasRef.current) return

    const { stop } = startCameraScan({
      video: videoRef.current,
      canvas: canvasRef.current,
      onReady: () => {
        setLoadingCamera(false)
      },
      onDecode: (code) => {
        void handleResult(code)
      },
      onError: (err) => {
        setScanning(false)
        setLoadingCamera(false)
        setError('Akses kamera ditolak atau tidak tersedia. Anda bisa unggah gambar QR.')
        console.warn(err)
      },
      onUnsupported: () => {
        setScanning(false)
        setLoadingCamera(false)
        setError('Browser ini tidak mendukung akses kamera secara langsung. Silakan gunakan opsi unggah gambar.')
      },
    })

    stopRef.current = stop
  }

  async function handleFileUpload(file: File) {
    setError(null)
    setStatus('Membaca gambar…')
    if (!canvasRef.current) return
    const code = await scanImageFile(file, canvasRef.current, () => {
      setError('Gagal membaca QR Code dari gambar yang dipilih.')
      setStatus(null)
    })
    if (code) {
      void handleResult(code)
    } else {
      setError('Tidak ada QR code yang terdeteksi di gambar ini.')
      setStatus(null)
    }
  }

  async function copyUrl() {
    if (!scannedUrl) return
    try {
      await navigator.clipboard.writeText(scannedUrl)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      setError('Gagal menyalin link ke clipboard.')
    }
  }

  return (
    <div className="mx-auto max-w-xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Scan QR Code</h1>
        <p className="text-sm text-muted-foreground">Scan stiker UlasLink untuk mengecek status, mengaktifkan, atau mengedit bisnis.</p>
      </div>

      {error && (
        <Alert variant="destructive">
          <AlertCircle className="size-4" />
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {status && (
        <Alert>
          <AlertDescription>{status}</AlertDescription>
        </Alert>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Kamera Pemindai</CardTitle>
          <CardDescription>Arahkan kamera ke QR code fisik UlasLink.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="relative aspect-video w-full overflow-hidden rounded-xl bg-slate-950 flex items-center justify-center">
            <video ref={videoRef} className={`size-full object-cover ${scanning ? 'block' : 'hidden'}`} playsInline muted />
            <canvas ref={canvasRef} className="hidden" />

            {!scanning && (
              <div className="text-center p-6 text-slate-400">
                <Camera className="mx-auto size-12 mb-2 opacity-50" />
                <p className="text-sm">Kamera tidak aktif</p>
              </div>
            )}

            {loadingCamera && (
              <div className="absolute inset-0 grid place-items-center bg-slate-950/80 text-white">
                <p className="text-sm">Menyiapkan kamera…</p>
              </div>
            )}

            {scanning && !loadingCamera && (
              <div className="pointer-events-none absolute inset-0 grid place-items-center">
                <div className="size-48 rounded-xl border-2 border-emerald-400/80 animate-pulse" />
              </div>
            )}
          </div>

          <div className="flex flex-wrap gap-3">
            {!scanning ? (
              <Button onClick={startScanner} className="flex-1">
                <Camera className="mr-2 size-4" /> Buka Kamera
              </Button>
            ) : (
              <Button variant="secondary" onClick={stopCamera} className="flex-1">
                Tutup Kamera
              </Button>
            )}

            <label className="flex-1">
              <Button variant="outline" asChild className="w-full cursor-pointer">
                <span>
                  <Upload className="mr-2 size-4" /> Unggah Gambar
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => {
                      const file = (e.target as HTMLInputElement).files?.[0]
                      if (file) void handleFileUpload(file)
                    }}
                  />
                </span>
              </Button>
            </label>
          </div>
        </CardContent>
      </Card>

      {scannedUrl && (
        <Card>
          <CardHeader>
            <CardTitle>Hasil Pemindaian</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <p className="break-all rounded-lg border bg-muted p-3 font-mono text-sm">{scannedUrl}</p>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" onClick={() => void copyUrl()}>
                {copied ? <Check className="mr-2 size-4" /> : <Copy className="mr-2 size-4" />}
                {copied ? 'Tersalin' : 'Salin URL'}
              </Button>
              <Button size="sm" asChild>
                <a href={scannedUrl} target="_blank" rel="noreferrer">
                  <ExternalLink className="mr-2 size-4" /> Buka Link
                </a>
              </Button>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  )
}
