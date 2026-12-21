// Client reports (SPEC section 11): shared by the Worker, the Durable Object, the public page, and the Laporan page. Pure.
import { clockToMoment, isTimeZone, type UpdateKind } from '@/features/sites/contract'
import type { PerfMetrics, PerfStrategy } from '@/features/monitor/contract'

/** A report's link works this long after the report is made, unless it is revoked first. */
export const REPORT_LINK_DAYS = 90
export const REPORT_LIMITS = { note: 5000, zone: 60, list: 200 } as const
/** 32 random bytes as base64url. */
export const REPORT_TOKEN = /^[A-Za-z0-9_-]{43}$/

export const REPORT_MESSAGES = {
  badReport: 'Pilih klien dan bulan yang sudah berjalan, zona waktu yang dikenal, dan catatan maksimal 5000 karakter.',
  noSites: 'Klien ini belum punya situs. Pilih kliennya di halaman situs dulu.',
  notFound: 'Laporan tidak ditemukan.',
  noEmail: 'Klien ini belum punya email. Isi di halaman Klien.',
  noMail: 'Pengiriman email belum diatur. Isi Email (SMTP) di Pengaturan.',
  revoked: 'Link laporan ini sudah dicabut atau kedaluwarsa. Buat laporan baru.',
} as const

/** What Buat laporan sends: a client, a month as YYYY-MM, the browser's time zone, and a free note. */
export type ReportInput = { client: number; month: string; time_zone: string; note: string }

export function parseReportInput(value: unknown): ReportInput | null {
  const body = value as Record<string, unknown> | null
  if (!body || typeof body !== 'object') return null
  const { client, month, time_zone, note = '' } = body
  if (typeof client !== 'number' || !Number.isSafeInteger(client) || client < 1) return null
  if (typeof month !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return null
  if (typeof time_zone !== 'string' || !time_zone.trim() || time_zone.length > REPORT_LIMITS.zone || !isTimeZone(time_zone.trim())) return null
  if (typeof note !== 'string' || note.length > REPORT_LIMITS.note) return null
  return { client, month, time_zone: time_zone.trim(), note }
}

const MONTHS = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember']

/**
 * A calendar month on the clock of a time zone: its first and last moment (`end` is the first moment of the next
 * month), the UTC days that uptime totals use, and its name ("November 2026").
 */
export function monthPeriod(month: string, timeZone: string) {
  const [year, number] = month.split('-').map(Number) as [number, number]
  const next = number === 12 ? [year + 1, 1] : [year, number + 1]
  const day = (y: number, m: number) => `${y}-${String(m).padStart(2, '0')}-01`
  return {
    start: clockToMoment(year, number - 1, 1, 0, timeZone),
    end: clockToMoment(next[0]!, next[1]! - 1, 1, 0, timeZone),
    fromDay: day(year, number),
    toDay: day(next[0]!, next[1]!),
    label: `${MONTHS[number - 1]} ${year}`,
  }
}

/** Successful updates per kind. */
export type UpdateCounts = Record<UpdateKind, number>
export type ReportPerf = PerfMetrics & { at: string }

/** One site in a report, as it was when the report was made. */
export type ReportSite = {
  name: string
  url: string | null
  updates: UpdateCounts
  /** Share of passed uptime checks, 0 to 100, over the month's UTC days; null without checks. */
  uptime: number | null
  checks: number
  incidents: number
  /** Minutes the site was down within the period. */
  downtime_min: number
  fixed: number
  performance: Record<PerfStrategy, ReportPerf | null>
  /** Backups that finished in the period, from the activity log (retention keeps fewer rows). Absent in reports made before 0.5. */
  backups?: { done: number; last_at: string | null }
}

/** Everything a report shows, worked out once when it is made; it never changes afterwards (TC-34). */
export type ReportData = {
  sites: ReportSite[]
  totals: { updates: number; fixed: number; incidents: number; downtime_min: number; uptime: number | null; backups?: number }
  /** Up to 200 each, oldest first; `more` counts what was left out. */
  updates: { at: string; site: string; kind: UpdateKind; target: string }[]
  fixed: { at: string; site: string; name: string; title: string }[]
  incident_list: { site: string; started_at: string; ended_at: string | null; problem: string }[]
  more: { updates: number; fixed: number; incidents: number }
}

export type ReportStatus = 'active' | 'expired' | 'revoked'

/** A report on the Laporan page. `token` is its link's secret: shown to an admin only (user, 2026-12-21). */
export type ReportSummary = {
  id: number
  client_id: number | null
  client_name: string
  client_email: string
  period_label: string
  period_start: string
  period_end: string
  time_zone: string
  token: string
  expires_at: string
  revoked_at: string | null
  emailed_at: string | null
  created_by: string
  created_at: string
  status: ReportStatus
  sites: number
}

/** What the public page shows: the stored report and who it is for. */
export type PublicReport = {
  client_name: string
  period_label: string
  period_start: string
  period_end: string
  time_zone: string
  note: string
  created_at: string
  data: ReportData
}

export const reportPath = (token: string) => `/reports/${token}`
export const REPORT_STATUS_LABEL: Record<ReportStatus, string> = { active: 'Aktif', expired: 'Kedaluwarsa', revoked: 'Dicabut' }
