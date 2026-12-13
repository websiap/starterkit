// The public MCP server (docs/wilayah/SPEC.md, "MCP"): read-only tools over the same lookups as the HTTP endpoints,
// for AI apps, with no account. The starter's own MCP (`/mcp`, features/mcp) is for signed-in accounts only, so this
// one is separate: stateless, one server and transport per request (as features/mcp/transport.ts does), raw JSON
// Schema through the SDK's `fromJsonSchema`, plain JSON responses. No Hono here; routes/api/v1/mcp.ts wraps it.
import { McpServer, WebStandardStreamableHTTPServerTransport, fromJsonSchema, type CallToolResult, type JsonSchemaType } from '@modelcontextprotocol/server'
import { CODE, DEFAULT_LIMIT, LEVELS, MAX_LIMIT, MAX_QUERY, POSTAL_CODE, levelOf, parseSearchQuery, type Level } from './contract'
import type { Read } from './files'
import { NoData, postalLookup, regionDetail, search } from './lookup'

export const MAX_REQUEST_BYTES = 16 * 1024

const INSTRUCTIONS = 'Data wilayah administrasi Indonesia (provinsi, kabupaten/kota, kecamatan, desa/kelurahan) dan kode pos. '
  + 'Kode wilayah mengikuti Kepmendagri: 35 (provinsi), 35.78 (kabupaten/kota), 35.78.01 (kecamatan), 35.78.01.1001 (desa). '
  + 'Mulai dari wilayah.search bila hanya tahu nama. Data: cahyadsn/wilayah dan cahyadsn/wilayah_kodepos © Cahya DSN, lisensi MIT.'

/** A tool's answer, or an Indonesian message the AI app shows as a tool error. */
type Outcome = { data: unknown } | { error: string }

type Tool = {
  name: string
  title: string
  description: string
  inputSchema: Record<string, unknown>
  run: (read: Read, args: Record<string, unknown>) => Promise<Outcome>
}

const object = (properties: Record<string, unknown>, required: string[] = []) =>
  ({ type: 'object', properties, required, additionalProperties: false })
const codeField = (description: string) => ({ type: 'string', pattern: CODE.source, description })

const notFound = (what: string): Outcome => ({ error: `${what} tidak ditemukan.` })

/** The list file of a code's children, or null for a desa (nothing below it). */
const childrenPath = (code: string | undefined) => {
  if (!code) return 'provinces.json'
  const folder = ({ province: 'regencies', regency: 'districts', district: 'villages' } as Partial<Record<Level, string>>)[levelOf(code)]
  return folder ? `${folder}/${code}.json` : null
}

export const TOOLS: Tool[] = [
  {
    name: 'wilayah.search',
    title: 'Cari wilayah',
    description: 'Mencari wilayah Indonesia menurut nama, di semua tingkat. Setiap kata harus menjadi awal sebuah kata '
      + 'di nama wilayah atau induknya ("pilang surabaya" menemukan Kecamatan Karang Pilang di Kota Surabaya). Salah ketik '
      + 'dan ejaan lama dibetulkan bila tidak ada yang cocok; jawabannya lalu membawa "corrected".',
    inputSchema: object({
      query: { type: 'string', minLength: 3, maxLength: MAX_QUERY, description: 'Nama wilayah, minimal 3 huruf.' },
      levels: { type: 'array', items: { type: 'string', enum: [...LEVELS] }, uniqueItems: true, description: 'Batasi ke tingkat ini: province, regency, district, village.' },
      limit: { type: 'integer', minimum: 1, maximum: MAX_LIMIT, description: `Jumlah hasil, bawaan ${DEFAULT_LIMIT}.` },
    }, ['query']),
    async run(read, args) {
      const params = new URLSearchParams({ q: String(args.query) })
      if (Array.isArray(args.levels) && args.levels.length) params.set('level', args.levels.join(','))
      if (args.limit !== undefined) params.set('limit', String(args.limit))
      const query = parseSearchQuery(params)
      if ('error' in query) return { error: query.error }
      return { data: await search(read, query) }
    },
  },
  {
    name: 'wilayah.region',
    title: 'Detail kode wilayah',
    description: 'Nama, tingkat, induk, jalur lengkap, kode pos (untuk kecamatan dan desa), serta luas (km²) dan jumlah penduduk (untuk provinsi dan kabupaten/kota) dari satu kode wilayah di tingkat mana pun.',
    inputSchema: object({ code: codeField('Kode wilayah, misalnya 35.78.01.') }, ['code']),
    async run(read, args) {
      const detail = await regionDetail(read, String(args.code))
      return detail ? { data: detail } : notFound(`Kode wilayah ${args.code}`)
    },
  },
  {
    name: 'wilayah.children',
    title: 'Wilayah di bawah sebuah kode',
    description: 'Daftar wilayah tepat di bawah sebuah kode: tanpa code semua provinsi; kode provinsi → kabupaten/kota; '
      + 'kabupaten/kota → kecamatan (dengan postal_codes); kecamatan → desa/kelurahan (dengan postal_code).',
    inputSchema: object({ code: codeField('Kode induk; kosongkan untuk daftar provinsi.') }),
    async run(read, args) {
      const code = args.code === undefined ? undefined : String(args.code)
      const path = childrenPath(code)
      if (!path) return { error: 'Desa/kelurahan tidak punya wilayah di bawahnya.' }
      const list = await read<{ data: unknown[]; meta: { parents: unknown[] } }>(path)
      if (!list) {
        if (!await read('version.json')) throw new NoData(path)
        return notFound(`Kode wilayah ${code}`)
      }
      return { data: { parents: list.meta.parents, data: list.data } }
    },
  },
  {
    name: 'wilayah.postalCode',
    title: 'Wilayah dari kode pos',
    description: 'Desa/kelurahan yang memakai sebuah kode pos, dikelompokkan per kecamatan dengan jalur lengkapnya.',
    inputSchema: object({ postal_code: { type: 'string', pattern: POSTAL_CODE.source, description: 'Kode pos 5 angka, misalnya 60221.' } }, ['postal_code']),
    async run(read, args) {
      const found = await postalLookup(read, String(args.postal_code))
      return found ? { data: found } : notFound(`Kode pos ${args.postal_code}`)
    },
  },
]

function serverFor(read: Read) {
  const server = new McpServer({ name: 'wilayah', title: 'Wilayah Indonesia', version: '1.0.0' }, { instructions: INSTRUCTIONS })
  for (const tool of TOOLS) {
    server.registerTool(
      tool.name,
      {
        title: tool.title,
        description: tool.description,
        inputSchema: fromJsonSchema<Record<string, unknown>>(tool.inputSchema as JsonSchemaType),
        annotations: { readOnlyHint: true, idempotentHint: true, destructiveHint: false, openWorldHint: false },
      },
      async (args): Promise<CallToolResult> => {
        let outcome: Outcome
        try {
          outcome = await tool.run(read, args)
        } catch (cause) {
          if (cause instanceof NoData) outcome = { error: 'Data wilayah belum tersedia.' }
          else throw cause
        }
        if ('error' in outcome) return { isError: true, content: [{ type: 'text', text: outcome.error }] }
        return { content: [{ type: 'text', text: JSON.stringify(outcome.data) }], structuredContent: outcome.data as Record<string, unknown> }
      },
    )
  }
  return server
}

/** Answers one MCP POST (`body` already parsed, one message) with the tools over `read`. */
export async function answerMcp(request: Request, body: unknown, read: Read): Promise<Response> {
  const server = serverFor(read)
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
  await server.connect(transport)
  return transport.handleRequest(request, { parsedBody: body })
}
