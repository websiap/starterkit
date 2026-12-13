// Cal.com v2 API integration for checking available slots and booking appointments.
import type { CalcomConfig } from '../contract'

const CALCOM_BASE = 'https://api.cal.com/v2'

export function resolveEventTypeId(cfg: CalcomConfig, service?: string): number | null {
  if (service && cfg.eventTypesJson) {
    try {
      const map = JSON.parse(cfg.eventTypesJson) as Record<string, unknown>
      const lower = service.trim().toLowerCase()
      for (const [key, val] of Object.entries(map)) {
        if (key.toLowerCase() === lower || lower.includes(key.toLowerCase())) {
          const n = Number(val)
          if (Number.isInteger(n) && n > 0) return n
        }
      }
    } catch {
      // ignore malformed JSON, fall through to default
    }
  }
  const def = Number(cfg.eventTypeId)
  return Number.isInteger(def) && def > 0 ? def : null
}

export async function getAvailableSlots(
  cfg: CalcomConfig,
  eventTypeId: number,
  isoDate: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ ok: true; slots: string[] } | { ok: false; reason: string }> {
  const startTime = `${isoDate}T00:00:00Z`
  const endTime = `${isoDate}T23:59:59Z`
  const url = `${CALCOM_BASE}/slots/available?eventTypeId=${eventTypeId}&startTime=${encodeURIComponent(startTime)}&endTime=${encodeURIComponent(endTime)}&timeZone=${encodeURIComponent(cfg.timeZone)}`
  const res = await fetchImpl(url, {
    headers: { Authorization: `Bearer ${cfg.apiKey}`, 'cal-api-version': '2024-08-13' },
  })
  if (!res.ok) return { ok: false, reason: `Cal.com HTTP ${res.status}` }
  const data = (await res.json()) as { data?: { slots?: Record<string, Array<{ time: string }>> } }
  const slots: string[] = []
  for (const list of Object.values(data.data?.slots ?? {})) {
    for (const s of list) {
      if (s.time) slots.push(s.time)
    }
  }
  return { ok: true, slots }
}

export async function createCalcomBooking(
  cfg: CalcomConfig,
  input: { eventTypeId: number; start: string; name: string; email: string; notes?: string },
  fetchImpl: typeof fetch = fetch,
): Promise<{ ok: true; bookingId: string; status: string; start: string } | { ok: false; reason: string }> {
  const res = await fetchImpl(`${CALCOM_BASE}/bookings`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${cfg.apiKey}`,
      'cal-api-version': '2024-08-13',
    },
    body: JSON.stringify({
      eventTypeId: input.eventTypeId,
      start: input.start,
      attendee: { name: input.name, email: input.email, timeZone: cfg.timeZone },
      metadata: input.notes ? { notes: input.notes } : undefined,
    }),
  })
  if (!res.ok) {
    const detail = (await res.text().catch(() => '')).slice(0, 200)
    return { ok: false, reason: `Cal.com HTTP ${res.status}: ${detail}` }
  }
  const data = (await res.json()) as { data?: { uid?: string; id?: number; status?: string; start?: string } }
  return {
    ok: true,
    bookingId: String(data.data?.uid ?? data.data?.id ?? ''),
    status: data.data?.status ?? 'accepted',
    start: data.data?.start ?? input.start,
  }
}
