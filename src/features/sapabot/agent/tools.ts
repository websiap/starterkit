// The 7 built-in SapaBot agent tools (adapted in spirit from santmun/forja, MIT).
import { database } from '@/server/db'
import type { ChannelConfig, TicketCategory } from '../contract'
import { notifyTicket } from '../channels/sender'
import { createCalcomBooking, getAvailableSlots, resolveEventTypeId } from '../integrations/calcom'
import { hybridSearchKb } from '../kb/semantic'
import { resolveDateInput, todayInTz } from '../time/resolveDate'
import type { ToolDefinition } from './client'

export const ALL_TOOL_NAMES = [
  'searchKb',
  'catalogQuery',
  'captureLead',
  'scheduleAppointment',
  'handoffHuman',
  'pauseBot',
  'snoozeUser',
] as const

export type ToolName = (typeof ALL_TOOL_NAMES)[number]

export const TOOL_DEFINITIONS: Record<ToolName, ToolDefinition> = {
  searchKb: {
    type: 'function',
    function: {
      name: 'searchKb',
      description: 'Cari jawaban di Basis Pengetahuan bisnis (FAQ, kebijakan, panduan). Gunakan sebelum menjawab pertanyaan spesifik toko.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Kata kunci atau pertanyaan pelanggan' },
        },
        required: ['query'],
      },
    },
  },
  catalogQuery: {
    type: 'function',
    function: {
      name: 'catalogQuery',
      description: 'Cari produk atau layanan di katalog bisnis berdasarkan nama, deskripsi, atau SKU. Mengembalikan maks 5 hasil dengan harga.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Nama produk, kategori, atau SKU' },
        },
        required: ['query'],
      },
    },
  },
  captureLead: {
    type: 'function',
    function: {
      name: 'captureLead',
      description: 'Simpan data prospek (lead) ketika pelanggan tertarik membeli, mendaftar, atau meminta penawaran.',
      parameters: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'Nama pelanggan' },
          contact: { type: 'string', description: 'Nomor WA / email / kontak pelanggan' },
          intent: { type: 'string', description: 'Kebutuhan atau produk yang diminati' },
          notes: { type: 'string', description: 'Catatan tambahan' },
        },
        required: ['intent'],
      },
    },
  },
  scheduleAppointment: {
    type: 'function',
    function: {
      name: 'scheduleAppointment',
      description:
        'Cek jadwal kosong atau buat janji temu di Cal.com. Untuk cek slot: kirim `date` persis seperti ucapan pelanggan (mis. "besok", "selasa depan", atau YYYY-MM-DD). Untuk booking: kirim `startTime` (ISO), `attendeeName`, dan `attendeeEmail`.',
      parameters: {
        type: 'object',
        properties: {
          date: { type: 'string', description: 'Tanggal dari pelanggan (mis. "besok", "kamis", atau YYYY-MM-DD)' },
          startTime: { type: 'string', description: 'Waktu ISO untuk booking' },
          attendeeName: { type: 'string' },
          attendeeEmail: { type: 'string' },
          service: { type: 'string', description: 'Nama layanan bila ada beberapa jenis jadwal' },
          notes: { type: 'string' },
        },
      },
    },
  },
  handoffHuman: {
    type: 'function',
    function: {
      name: 'handoffHuman',
      description: 'Buat tiket eskalasi dan beri tahu pemilik bisnis. Gunakan jika pelanggan minta manusia, komplain berat, refund, atau bot tidak bisa menyelesaikan.',
      parameters: {
        type: 'object',
        properties: {
          reason: { type: 'string', description: 'Alasan singkat eskalasi' },
          summary: { type: 'string', description: 'Ringkasan 1 kalimat konteks pelanggan' },
          category: { type: 'string', enum: ['billing', 'product', 'complaint', 'other'] },
        },
        required: ['reason', 'summary'],
      },
    },
  },
  pauseBot: {
    type: 'function',
    function: {
      name: 'pauseBot',
      description: 'Jeda balasan otomatis bot pada percakapan ini agar tim manusia bisa mengambil alih.',
      parameters: {
        type: 'object',
        properties: {
          minutes: { type: 'number', description: 'Durasi jeda dalam menit (default 60)' },
        },
      },
    },
  },
  snoozeUser: {
    type: 'function',
    function: {
      name: 'snoozeUser',
      description: 'Istirahatkan percakapan pelanggan sementara waktu sesuai permintaan pelanggan.',
      parameters: {
        type: 'object',
        properties: {
          minutes: { type: 'number', description: 'Durasi snooze dalam menit (default 60)' },
        },
      },
    },
  },
}

export function enabledToolDefinitions(disabledTools: string[]): ToolDefinition[] {
  const disabled = new Set(disabledTools)
  return ALL_TOOL_NAMES.filter(n => !disabled.has(n)).map(n => TOOL_DEFINITIONS[n])
}

export interface ToolExecContext {
  env: Cloudflare.Env
  conversationId: string
  channelUserId: string
  channelCfg: ChannelConfig
  fetchImpl?: typeof fetch
  onKbScore?: (bestScore: number) => void
  /** The AI paused the conversation itself, until this time. */
  onPause?: (until: number) => void
}

type Args = Record<string, unknown>

function parseArgs(rawArgs: string): Args {
  try {
    const parsed = JSON.parse(rawArgs || '{}')
    return parsed && typeof parsed === 'object' ? parsed as Args : {}
  } catch {
    return {}
  }
}
const minutesOf = (args: Args) => Math.max(1, Math.min(24 * 60, Number(args.minutes ?? 60) || 60))

/** The tools that only read. Null for the others, which change something or tell someone. */
async function searchTool(name: string, args: Args, ctx: Pick<ToolExecContext, 'env' | 'onKbScore'>): Promise<object | null> {
  const query = String(args.query ?? '').trim()
  if (name === 'searchKb') {
    if (!query) return { hits: [] }
    const hits = await hybridSearchKb(ctx.env, query, 5)
    ctx.onKbScore?.(hits[0]?.score ?? 0)
    // No scores: they rank these against each other, and the first always looks certain.
    return {
      hits: hits.map(h => ({ title: h.docTitle, heading: h.heading, content: h.content })),
      ...(hits.length > 0 && { note: 'Ini potongan yang paling mirip, belum tentu menjawab. Jika tidak ada yang menjawab, katakan kamu belum tahu.' }),
    }
  }
  if (name === 'catalogQuery') {
    const matches = await database(ctx.env).sapabotSearchCatalog(query, 5)
    return { matches: matches.map(m => ({ name: m.name, sku: m.sku, price: m.price, currency: m.currency, description: m.description })) }
  }
  return null
}

/**
 * A tool in Uji Bot: searches are real, anything else is not done. `instead` is what it would do for a customer, in words;
 * the AI gets an answer as if it had been done, so that it goes on as it would then. No calendar is opened, so no hour is made up.
 */
export async function rehearseTool(name: string, rawArgs: string, env: Cloudflare.Env): Promise<{ output: unknown; instead: string | null }> {
  const args = parseArgs(rawArgs)
  const found = await searchTool(name, args, { env })
  if (found) return { output: found, instead: null }
  const minutes = minutesOf(args)
  switch (name) {
    case 'captureLead': return { output: { saved: true }, instead: 'prospek dicatat' }
    case 'handoffHuman': return { output: { escalated: true }, instead: 'tiket dibuat dan Pemilik diberi tahu' }
    case 'pauseBot': return { output: { paused: true, minutes }, instead: `bot berhenti membalas pelanggan ini selama ${minutes} menit` }
    case 'snoozeUser': return { output: { paused: true, minutes }, instead: `balasan ditunda ${minutes} menit` }
    case 'scheduleAppointment': return {
      output: { error: 'calendar_not_opened_in_test', note: 'Ini percakapan uji: kalender tidak dibuka dan tidak ada janji temu yang dibuat. Jangan menyebut jam yang kosong.' },
      instead: args.startTime ? 'janji temu dibuat' : 'jadwal kosong dicek',
    }
    default: return { output: { error: `Tool tidak dikenal: ${name}` }, instead: null }
  }
}

export async function executeTool(
  name: string,
  rawArgs: string,
  ctx: ToolExecContext,
): Promise<{ output: unknown; parsedArgs: unknown }> {
  const args = parseArgs(rawArgs)
  const db = database(ctx.env)

  const found = await searchTool(name, args, ctx)
  if (found) return { output: found, parsedArgs: args }

  if (name === 'captureLead') {
    const intent = String(args.intent ?? '').trim() || 'Minat umum'
    const id = await db.sapabotCreateLead({
      conversationId: ctx.conversationId,
      channelUserId: ctx.channelUserId,
      name: typeof args.name === 'string' ? args.name.trim() : null,
      contact: typeof args.contact === 'string' ? args.contact.trim() : null,
      intent,
      notes: typeof args.notes === 'string' ? args.notes.trim() : null,
    })
    return { output: { saved: true, leadId: id }, parsedArgs: args }
  }

  if (name === 'scheduleAppointment') {
    const calCfg = await db.sapabotCalcomConfig()
    if (!calCfg.apiKey) return { output: { error: 'calcom_not_configured' }, parsedArgs: args }
    const service = typeof args.service === 'string' ? args.service : undefined
    const eventTypeId = resolveEventTypeId(calCfg, service)
    if (!eventTypeId) return { output: { error: 'calcom_not_configured' }, parsedArgs: args }

    const startTime = typeof args.startTime === 'string' ? args.startTime.trim() : ''
    const attendeeName = typeof args.attendeeName === 'string' ? args.attendeeName.trim() : ''
    const attendeeEmail = typeof args.attendeeEmail === 'string' ? args.attendeeEmail.trim() : ''
    if (startTime && attendeeName && attendeeEmail) {
      const booking = await createCalcomBooking(
        calCfg,
        {
          eventTypeId,
          start: startTime,
          name: attendeeName,
          email: attendeeEmail,
          notes: typeof args.notes === 'string' ? args.notes : undefined,
        },
        ctx.fetchImpl,
      )
      return { output: booking, parsedArgs: args }
    }

    const rawDate = typeof args.date === 'string' ? args.date : ''
    const resolved = resolveDateInput(rawDate, { timeZone: calCfg.timeZone })
    const today = todayInTz(calCfg.timeZone)
    if (!resolved.ok) {
      return { output: { error: 'unparseable_date', today }, parsedArgs: args }
    }
    if (resolved.date < today) {
      return { output: { error: 'date_in_past', today, date: resolved.date }, parsedArgs: args }
    }
    const slots = await getAvailableSlots(calCfg, eventTypeId, resolved.date, ctx.fetchImpl)
    return { output: { ...slots, date: resolved.date, weekday: resolved.weekday }, parsedArgs: args }
  }

  if (name === 'handoffHuman') {
    const reason = String(args.reason ?? 'Eskalasi').trim()
    const summary = String(args.summary ?? '').trim() || reason
    const rawCat = String(args.category ?? 'other')
    const category: TicketCategory =
      rawCat === 'billing' || rawCat === 'product' || rawCat === 'complaint' ? rawCat : 'other'

    const ticketId = await db.sapabotCreateTicket({
      conversationId: ctx.conversationId,
      category,
      summary: `[${reason}] ${summary}`,
    })
    await notifyTicket(ctx.env, ctx.channelCfg, { ticketId, category, reason, summary }, ctx.conversationId, ctx.fetchImpl)
    return { output: { ticketId, escalated: true }, parsedArgs: args }
  }

  if (name === 'pauseBot' || name === 'snoozeUser') {
    const mins = minutesOf(args)
    const until = Date.now() + mins * 60_000
    await db.sapabotSetConvPaused(ctx.conversationId, until)
    ctx.onPause?.(until)
    return { output: { paused: true, minutes: mins }, parsedArgs: args }
  }

  return { output: { error: `Tool tidak dikenal: ${name}` }, parsedArgs: args }
}
