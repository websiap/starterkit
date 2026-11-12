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

function tryDecode(ctx: CanvasRenderingContext2D, width: number, height: number): string | null {
  const imageData = ctx.getImageData(0, 0, width, height)
  return decodeResultData(jsQR(imageData.data, imageData.width, imageData.height, { inversionAttempts: 'attemptBoth' }))
}

export function scanImageFile(file: File, fallbackCanvas?: HTMLCanvasElement | null, onError?: () => void): Promise<string | null> {
  const { promise, resolve } = Promise.withResolvers<string | null>()
  const img = new Image()
  const src = URL.createObjectURL(file)
  const finish = (data: string | null) => {
    URL.revokeObjectURL(src)
    resolve(data)
  }

  img.onload = () => {
    const canvas = fallbackCanvas ?? document.createElement('canvas')
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) return finish(null)

    const origW = img.naturalWidth
    const origH = img.naturalHeight

    // 1. Try original resolution
    canvas.width = origW
    canvas.height = origH
    ctx.drawImage(img, 0, 0, origW, origH)
    let code = tryDecode(ctx, origW, origH)
    if (code) return finish(code)

    // 2. Try scaled down if image is high-res (smartphones 12MP-48MP photos)
    const maxDimension = 1200
    if (origW > maxDimension || origH > maxDimension) {
      const scale = maxDimension / Math.max(origW, origH)
      const scaledW = Math.round(origW * scale)
      const scaledH = Math.round(origH * scale)
      canvas.width = scaledW
      canvas.height = scaledH
      ctx.drawImage(img, 0, 0, scaledW, scaledH)
      code = tryDecode(ctx, scaledW, scaledH)
      if (code) return finish(code)
    }

    // 3. Try scale 800px
    const mediumDimension = 800
    if (origW > mediumDimension || origH > mediumDimension) {
      const scale = mediumDimension / Math.max(origW, origH)
      const scaledW = Math.round(origW * scale)
      const scaledH = Math.round(origH * scale)
      canvas.width = scaledW
      canvas.height = scaledH
      ctx.drawImage(img, 0, 0, scaledW, scaledH)
      code = tryDecode(ctx, scaledW, scaledH)
      if (code) return finish(code)
    }

    // 4. Try scale 500px
    const smallDimension = 500
    if (origW > smallDimension || origH > smallDimension) {
      const scale = smallDimension / Math.max(origW, origH)
      const scaledW = Math.round(origW * scale)
      const scaledH = Math.round(origH * scale)
      canvas.width = scaledW
      canvas.height = scaledH
      ctx.drawImage(img, 0, 0, scaledW, scaledH)
      code = tryDecode(ctx, scaledW, scaledH)
      if (code) return finish(code)
    }

    finish(null)
  }

  img.onerror = () => {
    onError?.()
    finish(null)
  }
  img.src = src
  return promise
}
