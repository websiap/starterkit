import jsQR from 'jsqr'

type ScanResult = { data?: unknown } | null

export function decodeResultData(result: ScanResult): string | null {
  return result && typeof result.data === 'string' && result.data ? result.data : null
}

export type CameraScanOptions = {
  video: HTMLVideoElement
  canvas: HTMLCanvasElement
  onDecode: (data: string) => void
  onError: (error: unknown) => void
  onUnsupported: () => void
  onReady: () => void
}

export function startCameraScan(options: CameraScanOptions): { stop: () => void } {
  const { video, canvas, onDecode, onError, onUnsupported, onReady } = options
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  let stopped = false
  let frame = 0
  let stream: MediaStream | null = null
  let lastScan = 0

  const stop = () => {
    if (stopped) return
    stopped = true
    cancelAnimationFrame(frame)
    if (stream) {
      stream.getTracks().forEach((track) => track.stop())
      stream = null
    }
    video.srcObject = null
  }

  if (!ctx || !navigator.mediaDevices?.getUserMedia) {
    onUnsupported()
    return { stop }
  }

  const scanLoop = (now: number) => {
    if (stopped) return
    if (now - lastScan >= 200 && video.readyState === video.HAVE_ENOUGH_DATA && video.videoWidth > 0) {
      lastScan = now
      canvas.width = video.videoWidth
      canvas.height = video.videoHeight
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
      const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height)
      const data = decodeResultData(jsQR(imageData.data, imageData.width, imageData.height, { inversionAttempts: 'dontInvert' }))
      if (data) {
        onDecode(data)
        return
      }
    }
    frame = requestAnimationFrame(scanLoop)
  }

  void navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false })
    .then(async (newStream) => {
      if (stopped) {
        newStream.getTracks().forEach((track) => track.stop())
        return
      }
      stream = newStream
      video.srcObject = stream
      await video.play()
      if (stopped) return
      onReady()
      frame = requestAnimationFrame(scanLoop)
    })
    .catch((error) => {
      if (!stopped) onError(error)
    })
  return { stop }
}

export function scanImageFile(file: File, canvas: HTMLCanvasElement, onError?: () => void): Promise<string | null> {
  const { promise, resolve } = Promise.withResolvers<string | null>()
  const img = new Image()
  const src = URL.createObjectURL(file)
  const finish = (data: string | null) => {
    URL.revokeObjectURL(src)
    resolve(data)
  }
  img.onload = () => {
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) return finish(null)
    canvas.width = img.naturalWidth
    canvas.height = img.naturalHeight
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
    const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height)
    finish(decodeResultData(jsQR(imageData.data, imageData.width, imageData.height, { inversionAttempts: 'attemptBoth' })))
  }
  img.onerror = () => {
    onError?.()
    finish(null)
  }
  img.src = src
  return promise
}
