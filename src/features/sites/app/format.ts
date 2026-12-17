import type { SiteStatus } from '@/features/sites/contract'
import { LOCALE } from '@/locale'

export const STATUS: Record<SiteStatus, { label: string; variant: 'success' | 'secondary' | 'destructive' | 'outline' }> = {
  connected: { label: 'Terhubung', variant: 'success' },
  pending: { label: 'Menunggu kode', variant: 'secondary' },
  error: { label: 'Bermasalah', variant: 'destructive' },
  paused: { label: 'Dijeda', variant: 'outline' },
}

const dateTime = new Intl.DateTimeFormat(LOCALE, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
export const formatDateTime = (iso: string) => dateTime.format(new Date(iso))

/** Where the connector zip is served (wordpress/jagawp-connector/build.ts). */
export const CONNECTOR_ZIP = '/connector/jagawp-connector.zip'
