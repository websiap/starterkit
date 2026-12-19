import { sha256Hex } from '@/features/mcp/tokens'

export const MEMORY_TYPES = ['fact', 'decision', 'procedure', 'preference', 'note'] as const
export const RELATIONS = ['supersedes', 'contradicts', 'references', 'similar_to'] as const
export type MemoryType = typeof MEMORY_TYPES[number]
export type Relation = typeof RELATIONS[number]
type Dates = { created_at: string; updated_at: string }
export type Space = Dates & { id: number; slug: string; title: string; description: string }
export type Doc = Dates & { id: number; slug: string; space_id: number | null; title: string; content: string }
export type Edge = { id: number; from_id: number; to_id: number; relation: Relation; weight: number; created_at: string }
export type Tombstone = { id: number; normalized_hash: string; preview: string; reason: string; created_at: string }
export type MemoryInput = {
  content: string; space_id: number | null; memory_type: MemoryType; tags: string[]; entities: string[]
  source: string; author: string; author_kind: 'agent' | 'human'; importance: number; pinned: boolean
}
export type Memory = Dates & MemoryInput & {
  id: number; decay_score: number; access_count: number; last_accessed_at: string | null
  valid_from: string; valid_to: string | null; superseded_by: number | null
}
export type Search = {
  query?: string; space_id?: number | null; memory_type?: MemoryType; tag?: string; pinned?: boolean
  at?: string; limit?: number; page?: number
  /** `recall` only: `similarity` lists vector hits by cosine, highest first, and keyword-only hits after them. Default: the hybrid rank. */
  order?: 'relevance' | 'similarity'
}
/** `similarity` is the cosine score of the semantic neighbour (0 to 1); absent on hits found by keywords only. */
export type Hit = ((Memory & { entity_type: 'memory' }) | {
  entity_type: 'chunk'; id: number; doc_id: number; slug: string; title: string; heading: string; content: string; space_id: number | null
}) & { similarity?: number }
export type Hits = { items: Hit[]; total: number; mode: 'fts' | 'hybrid' }
export type Failure = { error: string; status: 400 | 401 | 403 | 404 | 409 | 503 }
export const fail = (error: string, status: Failure['status'] = 400): Failure => ({ error, status })
export const object = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x)
export const isFailure = (x: unknown): x is Failure => object(x) && typeof x.error === 'string' && typeof x.status === 'number'
export const only = (x: Record<string, unknown>, keys: readonly string[]) => Object.keys(x).every(key => keys.includes(key))
export const isId = (x: unknown): x is number => typeof x === 'number' && Number.isSafeInteger(x) && x > 0
export const sha256 = sha256Hex
export const normalize = (text: string) => text.normalize('NFKC').toLowerCase().replace(/\p{P}/gu, '').replace(/\s+/g, ' ').trim()

export function iso(x: unknown): x is string {
  if (typeof x !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(x)) return false
  const date = new Date(x)
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 19) === x.slice(0, 19)
}

const isType = (value: unknown): value is MemoryType => MEMORY_TYPES.some(t => t === value)
const labels = (value: unknown, max: number): value is string[] => Array.isArray(value) && value.length <= 20 &&
  value.every(item => typeof item === 'string' && item.trim().length > 0 && item.length <= max)
const editable = ['content', 'space_id', 'memory_type', 'tags', 'entities', 'source', 'author', 'author_kind', 'importance', 'pinned']

export function parseMemory(input: unknown, partial = false): Partial<MemoryInput> | Failure {
  if (!object(input) || !only(input, editable) || (partial && !Object.keys(input).length)) return fail('Data memori tidak valid.')
  const { content, space_id, memory_type, tags, entities, source, author, author_kind, importance, pinned } = input
  if ((!partial || content !== undefined) && (typeof content !== 'string' || !content.trim() || content.length > 10_000)) return fail('Isi memori wajib diisi dan maksimal 10.000 karakter.')
  if (space_id != null && !isId(space_id)) return fail('Ruang tidak valid.')
  if (memory_type !== undefined && !isType(memory_type)) return fail('Tipe memori tidak valid.')
  if (importance !== undefined && (typeof importance !== 'number' || !Number.isFinite(importance) || importance < 0 || importance > 1)) return fail('Nilai kepentingan harus antara 0 sampai 1.')
  if (tags !== undefined && !labels(tags, 40)) return fail('Maksimal 20 tag, masing-masing 1–40 karakter.')
  if (entities !== undefined && !labels(entities, 80)) return fail('Maksimal 20 entitas, masing-masing 1–80 karakter.')
  if (source !== undefined && (typeof source !== 'string' || source.length > 300)) return fail('Sumber maksimal 300 karakter.')
  if (author !== undefined && (typeof author !== 'string' || author.length > 80)) return fail('Penulis maksimal 80 karakter.')
  if (author_kind !== undefined && author_kind !== 'human' && author_kind !== 'agent') return fail('Jenis penulis tidak valid.')
  if (pinned !== undefined && typeof pinned !== 'boolean') return fail('Status sematan tidak valid.')
  const fields = { ...input } as Partial<MemoryInput>
  if (fields.content) fields.content = fields.content.trim()
  if (fields.tags) fields.tags = [...new Set(fields.tags.map(tag => tag.trim().toLowerCase()))]
  if (fields.entities) fields.entities = [...new Set(fields.entities.map(name => name.trim()))]
  return fields
}

export function queryInput(params: URLSearchParams): Record<string, unknown> {
  const result: Record<string, unknown> = {}
  for (const [key, value] of params) {
    if (key === 'q') { if (value.trim()) result.query = value; continue }
    if (key === 'size' || key === 'limit' || key === 'page') result[key === 'size' ? 'limit' : key] = Number(value)
    else if (key === 'space_id') result.space_id = value === 'null' ? null : Number(value)
    else if (key === 'pinned') result.pinned = ['true', '1'].includes(value) ? true : ['false', '0'].includes(value) ? false : value
    else result[key] = value
  }
  return result
}

export function parseSearch(input: unknown, requireQuery = true): Search | Failure {
  if (!object(input) || !only(input, ['query', 'space_id', 'memory_type', 'tag', 'pinned', 'at', 'limit', 'page', 'order'])) return fail('Filter pencarian tidak valid.')
  const { query, space_id, memory_type, tag, pinned, at, limit, page } = input
  if ((requireQuery || query !== undefined) && (typeof query !== 'string' || !query.trim() || query.length > 500)) return fail('Kata kunci pencarian wajib diisi (maksimal 500 karakter).')
  if (limit !== undefined && (!isId(limit) || limit > 50)) return fail('Batas hasil pencarian harus antara 1 sampai 50.')
  if (page !== undefined && (!isId(page) || page > 1_000_000)) return fail('Nomor halaman tidak valid.')
  if (at !== undefined && !iso(at)) return fail('Format waktu tidak valid. Gunakan format ISO 8601.')
  if (space_id != null && !isId(space_id)) return fail('Ruang tidak valid.')
  if (memory_type !== undefined && !isType(memory_type)) return fail('Tipe memori tidak valid.')
  if (tag !== undefined && (typeof tag !== 'string' || !tag.trim() || tag.length > 40)) return fail('Tag tidak valid.')
  if (input.order !== undefined && input.order !== 'relevance' && input.order !== 'similarity') return fail('Urutan pencarian tidak valid.')
  if (pinned !== undefined && typeof pinned !== 'boolean') return fail('Status sematan tidak valid.')
  const filters = { ...input } as Search
  if (filters.at) filters.at = new Date(filters.at).toISOString()
  if (filters.query) filters.query = filters.query.trim()
  if (filters.tag) filters.tag = filters.tag.trim().toLowerCase()
  return filters
}
