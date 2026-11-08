import { FACE_DESCRIPTOR_LENGTH } from '@/features/face/contract'

// The face library (about 1.3 MB with its math engine) and the three model files (about 6.4 MB, cached by the browser after
// the first use) load only when a face is actually needed, so nobody else pays for them.

type FaceApi = typeof import('@vladmandic/face-api')
type Source = HTMLImageElement | HTMLVideoElement | HTMLCanvasElement

let loading: Promise<FaceApi> | null = null

export function loadFaceApi(): Promise<FaceApi> {
  loading ??= (async () => {
    const faceapi = await import('@vladmandic/face-api')
    await Promise.all([
      faceapi.nets.tinyFaceDetector.loadFromUri('/models'),
      faceapi.nets.faceLandmark68TinyNet.loadFromUri('/models'),
      faceapi.nets.faceRecognitionNet.loadFromUri('/models'),
    ])
    return faceapi
  })().catch((error) => { loading = null; throw error }) // a failed load can be retried
  return loading
}

export type FaceResult = { ok: true; descriptor: number[] } | { ok: false; message: string }

/** The descriptor of the one face in `source`, or why there is not exactly one clear face. */
export async function describeFaces(source: Source): Promise<FaceResult> {
  let faceapi: FaceApi
  try { faceapi = await loadFaceApi() } catch { return { ok: false, message: 'Pemeriksa wajah gagal dimuat. Periksa koneksi lalu coba lagi.' } }
  const faces = await faceapi.detectAllFaces(source, new faceapi.TinyFaceDetectorOptions({ inputSize: 320, scoreThreshold: 0.5 })).withFaceLandmarks(true).withFaceDescriptors()
  if (faces.length === 0) return { ok: false, message: 'Wajah tidak terdeteksi. Hadap kamera, pastikan wajah terang dan tidak tertutup.' }
  if (faces.length > 1) return { ok: false, message: 'Terdeteksi lebih dari satu wajah. Pastikan hanya wajah Anda yang terlihat.' }
  const descriptor = Array.from(faces[0]!.descriptor)
  return descriptor.length === FACE_DESCRIPTOR_LENGTH ? { ok: true, descriptor } : { ok: false, message: 'Pemeriksa wajah gagal. Coba lagi.' }
}

/** Same as `describeFaces`, for a picture held as a data URL (the photo that is about to be sent). */
export async function describePhoto(dataUrl: string): Promise<FaceResult> {
  const image = new Image()
  image.src = dataUrl
  try { await image.decode() } catch { return { ok: false, message: 'Foto tidak bisa dibaca. Ambil foto lagi.' } }
  return describeFaces(image)
}
