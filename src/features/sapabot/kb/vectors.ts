// Optional Cloudflare Workers AI + Vectorize wrapper for semantic KB search.
// Adapted from usecase/feedback's vectors.ts pattern: local dev & tests stay on FTS5
// unless remote bindings or a test double (`setVectorStoreDouble`) are active.
import { SEMANTIC_DIMENSIONS as DIMENSIONS } from '../contract'

export const EMBEDDING_MODEL = '@cf/google/embeddinggemma-2'

export interface VectorMatch {
  id: number
  score: number
}

export interface VectorStore {
  embed(texts: string[], kind: 'document' | 'query'): Promise<number[][]>
  upsert(vectors: { id: number; values: number[] }[]): Promise<void>
  remove(ids: number[]): Promise<void>
  query(values: number[], topK: number): Promise<VectorMatch[]>
}

let double: VectorStore | null = null

/** Tests only: replace Workers AI + Vectorize bindings (null restores defaults). */
export function setVectorStoreDouble(store: VectorStore | null) {
  double = store
}

export const documentText = (heading: string, text: string) => `title: ${heading} | text: ${text}`
const queryText = (query: string) => `task: search result | query: ${query}`

type EmbeddingResponse = { data?: { embedding?: number[] }[] }

async function callBinding<T>(name: 'Workers AI' | 'Vectorize', fn: () => Promise<T>): Promise<T> {
  try {
    return await fn()
  } catch (error) {
    throw new Error(`${name} gagal: ${error instanceof Error ? error.message : String(error)}`)
  }
}

export function vectorStore(env: Cloudflare.Env): VectorStore | null {
  if (double) return double
  const { AI: ai, VECTORS: index } = env as Partial<Cloudflare.Env>
  if (!ai || !index) return null
  return {
    async embed(texts, kind) {
      const input = kind === 'query' ? texts.map(queryText) : texts
      const run = ai.run.bind(ai) as unknown as (
        model: string,
        inputs: { input: string[]; dimensions: number },
      ) => Promise<EmbeddingResponse>
      const response = await callBinding('Workers AI', () => run(EMBEDDING_MODEL, { input, dimensions: DIMENSIONS }))
      const vectors = (response.data ?? []).map(item => item.embedding ?? [])
      if (vectors.length !== texts.length || vectors.some(v => v.length !== DIMENSIONS)) {
        throw new Error(`Workers AI mengembalikan ${vectors.length} vektor untuk ${texts.length} teks.`)
      }
      return vectors
    },
    async upsert(vectors) {
      if (vectors.length) {
        await callBinding('Vectorize', () =>
          index.upsert(vectors.map(v => ({ id: String(v.id), values: v.values }))),
        )
      }
    },
    async remove(ids) {
      if (ids.length) {
        await callBinding('Vectorize', () => index.deleteByIds(ids.map(String)))
      }
    },
    async query(values, topK) {
      const { matches } = await callBinding('Vectorize', () => index.query(values, { topK }))
      return matches
        .map(m => ({ id: Number(m.id), score: m.score }))
        .filter(m => Number.isSafeInteger(m.id))
    },
  }
}
