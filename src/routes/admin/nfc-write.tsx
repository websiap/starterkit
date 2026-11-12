/** @jsxImportSource react */
import { useEffect, useRef, useState } from 'react'
import { AlertCircle, Camera, Nfc, Radio, ShieldAlert, Upload, Loader2 } from 'lucide-react'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { scanImageFile, startCameraScan } from '@/features/ulaslink/qr-scanner'

declare global {
  interface Window {
    NDEFReader?: new () => {
      write: (message: { records: Array<{ recordType: string; data: string }> }, options?: { signal?: AbortSignal }) => Promise<void>
      scan: (options?: { signal?: AbortSignal }) => Promise<void>
      makeReadOnly: (options?: { signal?: AbortSignal }) => Promise<void>
      addEventListener: (event: string, callback: (event: { serialNumber?: string; message?: { records: Array<{ recordType: string; data: unknown }> } }) => void) => void
    }
  }
}

export default function NfcWritePage() {
  const [supported, setSupported] = useState(false)
  const [url, setUrl] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [statusMessage, setStatusMessage] = useState<string | null>(null)
  const [logs, setLogs] = useState<Array<{ id: string; time: string; text: string; type?: 'info' | 'error' | 'success' }>>([])

  // Camera QR
  const [showScanner, setShowScanner] = useState(false)
  const videoRef = useRef<HTMLVideoElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const stopScanRef = useRef<(() => void) | null>(null)

  const abortCtrlRef = useRef<AbortController | null>(null)

  useEffect(() => {
    setSupported('NDEFReader' in window)
    return () => {
      if (abortCtrlRef.current) abortCtrlRef.current.abort()
      if (stopScanRef.current) stopScanRef.current()
    }
  }, [])

  function addLog(text: string, type: 'info' | 'error' | 'success' = 'info') {
    const time = new Date().toLocaleTimeString('id-ID')
    setLogs((prev) => [{ id: crypto.randomUUID(), time, text, type }, ...prev.slice(0, 30)])
  }

  function startOperation(): AbortSignal {
    if (abortCtrlRef.current) abortCtrlRef.current.abort()
    const ctrl = new AbortController()
    abortCtrlRef.current = ctrl
    setTimeout(() => {
      if (!ctrl.signal.aborted) {
        ctrl.abort('Timeout operasi NFC (25 detik). Dekatkan tag ke antena HP.')
      }
    }, 25000)
    return ctrl.signal
  }

  async function handleWrite() {
    if (!url.trim() || !/^https?:\/\//i.test(url.trim())) {
      setError('Masukkan URL yang valid (harus dimulai dengan https:// atau http://).')
      return
    }
    if (!window.NDEFReader) {
      setError('Browser tidak mendukung Web NFC API. Gunakan Chrome di Android.')
      return
    }

    setBusy(true)
    setError(null)
    setStatusMessage('Mendekatkan tag NFC ke bagian belakang HP…')
    addLog(`Memulai penulisan URL: ${url}`, 'info')

    try {
      const signal = startOperation()
      const ndef = new window.NDEFReader()
      await ndef.write(
        {
          records: [{ recordType: 'url', data: url.trim() }],
        },
        { signal }
      )
      addLog('URL berhasil ditulis ke tag NFC!', 'success')
      setStatusMessage('Sukses! Link berhasil ditulis ke tag NFC.')
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err)
      setError(`Gagal menulis NFC: ${msg}`)
      addLog(`Error tulis: ${msg}`, 'error')
      setStatusMessage(null)
    } finally {
      setBusy(false)
    }
  }

  async function handleRead() {
    if (!window.NDEFReader) {
      setError('Browser tidak mendukung Web NFC API. Gunakan Chrome di Android.')
      return
    }

    setBusy(true)
    setError(null)
    setStatusMessage('Dekatkan tag NFC ke bagian belakang HP untuk membaca…')
    addLog('Menunggu pembacaan tag NFC…', 'info')

    try {
      const signal = startOperation()
      const ndef = new window.NDEFReader()
      await ndef.scan({ signal })
      ndef.addEventListener('reading', (event) => {
        const serial = event.serialNumber ?? 'Unknown'
        const records = event.message?.records ?? []
        addLog(`Tag terdeteksi! Serial: ${serial}, Record: ${records.length}`, 'success')
        setStatusMessage(`Tag dibaca. Serial: ${serial}. Total record: ${records.length}.`)
        setBusy(false)
        if (abortCtrlRef.current) abortCtrlRef.current.abort()
      })
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err)
      setError(`Gagal membaca NFC: ${msg}`)
      addLog(`Error baca: ${msg}`, 'error')
      setBusy(false)
      setStatusMessage(null)
    }
  }

  async function handleLock() {
    if (!window.NDEFReader) {
      setError('Browser tidak mendukung Web NFC API. Gunakan Chrome di Android.')
      return
    }
    const confirmLock = window.confirm(
      'PERINGATAN: Mengunci tag NFC menjadikannya READ-ONLY PERMANEN dan tidak akan pernah bisa ditulis ulang lagi! Pastikan URL sudah benar. Lanjutkan?'
    )
    if (!confirmLock) return

    setBusy(true)
    setError(null)
    setStatusMessage('Dekatkan tag NFC ke bagian belakang HP untuk MENGUNCI PERMANEN…')
    addLog('Memulai prosedur penguncian tag permanen…', 'info')

    try {
      const signal = startOperation()
      const ndef = new window.NDEFReader()
      await ndef.makeReadOnly({ signal })
      addLog('Tag NFC berhasil dikunci menjadi READ-ONLY!', 'success')
      setStatusMessage('Tag telah dikunci permanen.')
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err)
      setError(`Gagal mengunci NFC: ${msg}`)
      addLog(`Error kunci: ${msg}`, 'error')
      setStatusMessage(null)
    } finally {
      setBusy(false)
    }
  }

  function toggleCamera() {
    if (showScanner) {
      if (stopScanRef.current) stopScanRef.current()
      setShowScanner(false)
      return
    }
    setShowScanner(true)
    setTimeout(() => {
      if (!videoRef.current || !canvasRef.current) return
      const { stop } = startCameraScan({
        video: videoRef.current,
        canvas: canvasRef.current,
        onReady: () => {},
        onDecode: (data) => {
          setUrl(data)
          stop()
          setShowScanner(false)
          addLog(`URL diisi dari QR Code: ${data}`, 'info')
        },
        onError: () => {
          setError('Akses kamera gagal.')
          setShowScanner(false)
        },
        onUnsupported: () => {
          setError('Kamera tidak didukung.')
          setShowScanner(false)
        },
      })
      stopScanRef.current = stop
    }, 100)
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Tulis & Kunci Tag NFC</h1>
        <p className="text-sm text-muted-foreground">
          Tulis URL tujuan ke stiker / kartu NTAG213/NTAG215 untuk operasional tap pelanggan.
        </p>
      </div>

      {!supported && (
        <Alert variant="destructive">
          <AlertCircle className="size-4" />
          <AlertDescription>
            Browser Anda tidak mendukung Web NFC API. Fitur penulisan tag fisik NFC hanya berfungsi di Google Chrome pada perangkat Android dengan NFC aktif.
          </AlertDescription>
        </Alert>
      )}

      {error && (
        <Alert variant="destructive">
          <AlertCircle className="size-4" />
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {statusMessage && (
        <Alert>
          <Radio className="size-4 animate-pulse text-primary" />
          <AlertDescription>{statusMessage}</AlertDescription>
        </Alert>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Tulis Link ke NFC</CardTitle>
          <CardDescription>Ketik URL atau pindai QR code fisik untuk mengisi input.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="url">URL Tujuan</Label>
            <div className="flex gap-2">
              <Input
                id="url"
                type="url"
                placeholder="https://ulaslink.my.id/q/..."
                value={url}
                onChange={(e) => setUrl(e.target.value)}
              />
              <Button type="button" variant="outline" onClick={toggleCamera}>
                <Camera className="size-4" />
              </Button>
              <label className="cursor-pointer">
                <span className="inline-flex items-center justify-center rounded-md border border-input bg-background px-3 py-2 text-sm font-medium hover:bg-accent hover:text-accent-foreground h-9">
                  <Upload className="size-4" />
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={async (e) => {
                      const inputEl = e.target as HTMLInputElement
                      const file = inputEl.files?.[0]
                      if (!file) return
                      setError(null)
                      addLog(`Membaca file gambar: ${file.name}…`, 'info')
                      const res = await scanImageFile(file, canvasRef.current, () => {
                        setError('Gagal membaca gambar QR code.')
                      })
                      if (res) {
                        setUrl(res)
                        addLog(`QR Code berhasil terbaca: ${res}`, 'success')
                      } else {
                        setError('Tidak ada QR code yang terdeteksi pada gambar. Pastikan gambar jelas dan tidak terlalu buram.')
                        addLog('QR Code tidak ditemukan dalam gambar.', 'error')
                      }
                      inputEl.value = ''
                    }}
                  />
                </span>
              </label>
            </div>
            <canvas ref={canvasRef} className="hidden" />
          </div>

          {showScanner && (
            <div className="relative aspect-video w-full overflow-hidden rounded-xl bg-slate-950">
              <video ref={videoRef} className="size-full object-cover" playsInline muted />
              <canvas ref={canvasRef} className="hidden" />
              <div className="absolute top-2 right-2">
                <Button size="sm" variant="secondary" onClick={toggleCamera}>
                  Tutup Kamera
                </Button>
              </div>
            </div>
          )}

          <div className="flex flex-wrap gap-3 pt-2">
            <Button
              className="flex-1"
              disabled={!supported || busy}
              onClick={() => void handleWrite()}
            >
              {busy ? <Loader2 className="mr-2 size-4 animate-spin" /> : <Nfc className="mr-2 size-4" />}
              Tulis ke Tag NFC
            </Button>
            <Button
              variant="outline"
              disabled={!supported || busy}
              onClick={() => void handleRead()}
            >
              Baca Tag
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card className="border-destructive/40 bg-destructive/5">
        <CardHeader>
          <CardTitle className="text-destructive flex items-center gap-2">
            <ShieldAlert className="size-5" /> Kunci Tag (Read-Only)
          </CardTitle>
          <CardDescription>
            Kunci tag agar tidak dapat diubah oleh orang lain. Tindakan ini permanen pada chip NTAG.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button
            variant="destructive"
            disabled={!supported || busy}
            onClick={() => void handleLock()}
          >
            Kunci Tag Permanen
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Log Aktivitas NFC</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="max-h-48 overflow-y-auto space-y-1 font-mono text-xs text-muted-foreground">
            {logs.length === 0 ? (
              <p>Belum ada aktivitas.</p>
            ) : (
              logs.map((log) => (
                <div key={log.id} className="flex gap-2">
                  <span className="text-slate-400">[{log.time}]</span>
                  <span className={log.type === 'error' ? 'text-destructive' : log.type === 'success' ? 'text-emerald-600 dark:text-emerald-400' : ''}>
                    {log.text}
                  </span>
                </div>
              ))
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
