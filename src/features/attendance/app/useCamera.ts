import { useCallback, useEffect, useRef, useState } from 'react'

export type CameraProblem = 'unsupported' | 'denied'

/**
 * Opens the camera while the component is mounted and stops it again afterwards. `attach` goes on a `<video ref>`: it is a callback
 * ref because dialog content mounts in a portal after the first render. `problem` says why there is no stream; `retry` tries again.
 * `ready` is true only once the video shows real frames: a picture taken before that is black.
 */
export function useCamera(facing: 'user' | 'environment') {
  const [stream, setStream] = useState<MediaStream | null>(null)
  const [problem, setProblem] = useState<CameraProblem | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [ready, setReady] = useState(false)
  const video = useRef<HTMLVideoElement | null>(null)

  useEffect(() => {
    setProblem(null)
    setReady(false)
    if (!navigator.mediaDevices?.getUserMedia) { setProblem('unsupported'); return }
    let cancelled = false
    let opened: MediaStream | null = null
    navigator.mediaDevices.getUserMedia({ video: { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 960 } }, audio: false }).then(
      (media) => { if (cancelled) { media.getTracks().forEach((track) => track.stop()); return } opened = media; setStream(media) },
      () => { if (!cancelled) setProblem('denied') },
    )
    return () => { cancelled = true; opened?.getTracks().forEach((track) => track.stop()); setStream(null) }
  }, [facing, attempt])

  const attach = useCallback((element: HTMLVideoElement | null) => {
    video.current = element
    if (!element) return
    element.srcObject = stream
    const check = () => setReady(element.readyState >= 2 && element.videoWidth >= 64 && element.videoHeight >= 64)
    setReady(false)
    for (const event of ['loadeddata', 'playing', 'resize']) element.addEventListener(event, check) // they go away with the element
    check()
  }, [stream])
  const retry = useCallback(() => setAttempt((count) => count + 1), [])
  return { stream, ready, problem, attach, retry, video }
}
