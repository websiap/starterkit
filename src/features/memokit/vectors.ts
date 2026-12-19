import { getSetting } from '@/features/settings/read'

export const EMBEDDING_MODEL = '@cf/google/embeddinggemma-2'
export const SEMANTIC_DIMENSIONS = 256
/** Vectorize always returns its top-K neighbours, relevant or not; below this cosine score a match is noise. */
export const SEMANTIC_MIN_SCORE = 0.35

type VectorMatch = { id: string; score: number }
export type VectorInput = { id: string; values: number[]; user_id: number; space_id: number | null; entity_type: 'memory' | 'chunk'; entity_id: number }
export type VectorStore = {
  embed(texts: string[], kind: 'document' | 'query'): Promise<number[][]>
  upsert(vectors: VectorInput[]): Promise<void>
  remove(ids: string[]): Promise<void>
  query(values: number[], userId: number, spaceId: number | null | undefined, topK: number): Promise<VectorMatch[]>
}

let double: VectorStore | null = null

/** Tests only: replace the Cloudflare bindings; null restores the Worker bindings. */
export function setVectorStoreDouble(store: VectorStore | null): void {
  double = store
}

export const documentText = (heading: string, content: string) => heading ? `title: ${heading} | text: ${content}` : content
const queryText = (query: string) => `task: search result | query: ${query}`
type EmbeddingResponse = { data?: { embedding?: number[] }[] }

async function callBinding<T>(name: 'Workers AI' | 'Vectorize', call: () => Promise<T>): Promise<T> {
  try {
    return await call()
  } catch (error) {
    throw new Error(`${name} gagal: ${error instanceof Error ? error.message : String(error)}`)
  }
}

/** Returns null when semantic search is disabled or either optional binding is absent. */
export function vectorStore(env: Cloudflare.Env, sql?: SqlStorage): VectorStore | null {
  if (sql && !getSetting(sql, 'memokit.semanticSearch')) return null
  if (double) return double
  // Local bindings are proxies that throw on first use. Keep local development and tests offline.
  if (import.meta.env.DEV && import.meta.env.VITE_MEMOKIT_REMOTE !== '1') return null
  const { AI: ai, VECTORS: index } = env as Cloudflare.Env & {
    AI?: { run(model: string, inputs: { input: string[]; dimensions: number }): Promise<EmbeddingResponse> }
    VECTORS?: {
      upsert(vectors: { id: string; values: number[]; metadata: Record<string, string | number | null> }[]): Promise<unknown>
      deleteByIds(ids: string[]): Promise<unknown>
      query(values: number[], options: { topK: number; filter: Record<string, string | number> }): Promise<{ matches: { id: string; score: number }[] }>
    }
  }
  if (!ai || !index) return null
  return {
    async embed(texts, kind) {
      const input = kind === 'query' ? texts.map(queryText) : texts
      const response = await callBinding('Workers AI', () => ai.run(EMBEDDING_MODEL, { input, dimensions: SEMANTIC_DIMENSIONS }))
      const data: EmbeddingResponse = response
      const vectors = (data.data ?? []).map((item: { embedding?: number[] }) => item.embedding ?? [])
      if (vectors.length !== texts.length || vectors.some((vector: number[]) => vector.length !== SEMANTIC_DIMENSIONS || vector.some((value: number) => !Number.isFinite(value)))) {
        throw new Error(`Workers AI mengembalikan vektor yang tidak valid (${vectors.length}/${texts.length}).`)
      }
      return vectors
    },
    async upsert(vectors) {
      if (!vectors.length) return
      await callBinding('Vectorize', () => index.upsert(vectors.map(({ id, values, user_id, space_id, entity_type, entity_id }) => ({
        id, values, metadata: { user_id, space_id: space_id ?? 0, entity_type, entity_id },
      }))))
    },
    async remove(ids) {
      if (ids.length) await callBinding('Vectorize', () => index.deleteByIds(ids))
    },
    async query(values, userId, spaceId, topK) {
      const filter: Record<string, string | number> = { user_id: userId }
      if (spaceId !== undefined) filter.space_id = spaceId ?? 0
      const { matches } = await callBinding('Vectorize', () => index.query(values, { topK, filter }))
      return matches.map(({ id, score }) => ({ id, score })).filter(match => /^([mc]):[1-9]\d*$/.test(match.id) && Number.isFinite(match.score))
    },
  }
}

/** EmbeddingGemma's retrieval task prefix. Shared to keep indexing and query inputs consistent. */
export { queryText }
