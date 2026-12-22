/** @jsxImportSource react */
// The real /tv page in preview mode inside a frame, fed unsaved settings and content. Same page, same CSS, so what the
// admin sees is what the TV shows. The frame's shape decides between the landscape and the portrait form.
import { useCallback, useEffect, useRef } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { ScreenInfo } from '../lib/info'
import type { PhaseId } from '../lib/phases'
import type { ScreenSlide } from '../lib/slides'
import type { TickerItem } from '../lib/ticker'

export type PreviewContent = { settings: Record<string, unknown> | null; ticker: TickerItem[]; slides?: ScreenSlide[] }

export function TvFrame({ settings, ticker, slides, phase = null, near = false, title }: PreviewContent & { phase?: PhaseId | null; near?: boolean; title: string }) {
  const frame = useRef<HTMLIFrameElement>(null)
  const info = useQuery<ScreenInfo>({ queryKey: ['/api/admin/mizwala/info/screen'] }).data
  const send = useCallback(() => {
    if (settings) frame.current?.contentWindow?.postMessage({ type: 'mizwala-preview', settings, ticker, slides, info, phase, near }, location.origin)
  }, [settings, ticker, slides, info, phase, near])

  useEffect(() => { send() }, [send])
  useEffect(() => {
    const ready = (event: MessageEvent) => { if (event.origin === location.origin && event.source === frame.current?.contentWindow && (event.data as { type?: string })?.type === 'mizwala-preview-ready') send() }
    window.addEventListener('message', ready)
    return () => window.removeEventListener('message', ready)
  }, [send])
  return <iframe ref={frame} src="/tv?preview" title={title} className="pointer-events-none h-full w-full border-0" tabIndex={-1} />
}
