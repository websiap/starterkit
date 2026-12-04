// Workers AI and Vectorize for semantic search (docs/feedback/PLAN.md, "Phase 5c"): the only code that touches the
// `AI` and `VECTORS` bindings. Used by the `vector_sync` job in `Db` (semantic.ts) and by the agent's `search_help`.
// Neither binding is reached in local dev or tests (remote bindings are off): a call fails, and tests set a double.

import { SEMANTIC_DIMENSIONS as DIMENSIONS } from './contract'

/** The embedding model; it gives `DIMENSIONS` numbers per text (Matryoshka truncation of its 768). */
export const EMBEDDING_MODEL = '@cf/google/embeddinggemma-2'

export type VectorMatch = { id: number; score: number }

export type VectorStore = {
  /** One vector per text, in order. Documents and queries get the model's task prefixes. */
  embed(texts: string[], kind: 'document' | 'query'): Promise<number[][]>
  upsert(vectors: { id: number; productId: number; values: number[] }[]): Promise<void>
  remove(ids: number[]): Promise<void>
  /** The closest chunks of one product. */
  query(values: number[], productId: number, topK: number): Promise<VectorMatch[]>
}

let double: VectorStore | null = null

/** Tests only: replace the bindings (null restores them). */
export function setVectorStoreDouble(store: VectorStore | null) {
  double = store
}

/** A chunk as the model reads it when it is stored. */
export const documentText = (heading: string, text: string) => `title: ${heading} | text: ${text}`
const queryText = (query: string) => `task: search result | query: ${query}`

type EmbeddingResponse = { data?: { embedding?: number[] }[] }

/** A binding's failure, named for the admin page (the binding's own message is often bare, e.g. in local dev). */
async function binding<T>(name: 'Workers AI' | 'Vectorize', call: () => Promise<T>): Promise<T> {
  try {
    return await call()
  } catch (error) {
    throw new Error(`${name} gagal: ${error instanceof Error ? error.message : String(error)}`)
  }
}

/** The bindings, or null when the Worker has neither (a build without them). */
export function vectorStore(env: Cloudflare.Env): VectorStore | null {
  if (double) return double
  const { AI: ai, VECTORS: index } = env as Partial<Cloudflare.Env>
  if (!ai || !index) return null
  return {
    async embed(texts, kind) {
      const input = kind === 'query' ? texts.map(queryText) : texts
      // The model is newer than the installed type map, so the call is typed by hand.
      const run = ai.run.bind(ai) as unknown as (model: string, inputs: { input: string[]; dimensions: number }) => Promise<EmbeddingResponse>
      const response = await binding('Workers AI', () => run(EMBEDDING_MODEL, { input, dimensions: DIMENSIONS }))
      const vectors = (response.data ?? []).map(item => item.embedding ?? [])
      if (vectors.length !== texts.length || vectors.some(vector => vector.length !== DIMENSIONS)) {
        throw new Error(`Workers AI mengembalikan ${vectors.length} vektor untuk ${texts.length} teks.`)
      }
      return vectors
    },
    async upsert(vectors) {
      if (vectors.length) await binding('Vectorize', () => index.upsert(vectors.map(vector => ({ id: String(vector.id), values: vector.values, metadata: { product_id: vector.productId } }))))
    },
    async remove(ids) {
      if (ids.length) await binding('Vectorize', () => index.deleteByIds(ids.map(String)))
    },
    async query(values, productId, topK) {
      const { matches } = await binding('Vectorize', () => index.query(values, { topK, filter: { product_id: productId } }))
      return matches.map(match => ({ id: Number(match.id), score: match.score })).filter(match => Number.isSafeInteger(match.id))
    },
  }
}
