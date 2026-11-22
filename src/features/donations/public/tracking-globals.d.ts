// The globals the tracking entry creates (public/tracking-tags.ts). Declared here, in a file the browser bundle never
// imports, so the client code stays plain JavaScript instead of casting on every line.
type TrackingQueue = (...args: unknown[]) => void
type TikTokQueue = {
  methods: unknown[][]
  load: (id: string) => void
  page: () => void
  track: (...args: unknown[]) => void
}

declare global {
  interface Window {
    fbq?: TrackingQueue & { queue?: unknown[][] }
    ttq?: TikTokQueue
    dataLayer?: unknown[]
  }
}

export {}
