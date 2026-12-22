// The models (docs/keepit/SPEC.md, "AI"): the only code that touches the `AI` binding. Neither `dev` nor the tests reach
// Workers AI: there a call fails, and tests put a double in its place. Runs in the Worker and, outside the write lock, in
// the Durable Object.

/** Reads Indonesian, English, and pictures, and is among the cheapest: 9091 neurons per million tokens in, 27273 out (2026-12-23). */
const MODEL = '@cf/google/gemma-4-26b-a4b-it'
/** What texts mean, as numbers: 154 neurons per million tokens. */
const EMBEDDING_MODEL = '@cf/google/embeddinggemma-2'
/** Of 768: enough to tell bookmarks apart, and three times as many fit in Vectorize's free plan. Also in src/project/installer.json. */
export const DIMENSIONS = 256
const TIMEOUT_MS = 60_000

/** `exhausted`: Cloudflare gives no more today. Any other error may pass. */
export type Problem = { ok: false; exhausted: boolean; error: string }
export type Answer<T> = { ok: true; value: T } | Problem

/** `image`: a data URI. `schema`: the JSON object to answer with. */
export type Question = { system: string; content: string; image?: string; schema: object }

export const problem = (error: string): Problem => ({ ok: false, exhausted: false, error })

/** Calls a model once. Never throws. */
async function attempt<T>(call: () => Promise<Answer<T>>, timeout = TIMEOUT_MS): Promise<Answer<T>> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<Problem>(resolve => { timer = setTimeout(() => resolve(problem('Workers AI did not answer in time.')), timeout) })
  try {
    return await Promise.race([call(), late])
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    // 3036: the account's free neurons of today are used up.
    return { ok: false, exhausted: /\b3036\b|daily free allocation/i.test(message), error: message.slice(0, 500) }
  } finally { clearTimeout(timer) }
}

/** The models are newer than the installed types. */
const run = <T>(env: Cloudflare.Env, model: string, input: object) => (env.AI.run.bind(env.AI) as unknown as (model: string, input: object) => Promise<T>)(model, input)

/** The JSON object in an answer, also when words or a code fence stand around it. */
function readObject(content: unknown): Record<string, unknown> | null {
  if (typeof content === 'object' && content !== null && !Array.isArray(content)) return content as Record<string, unknown>
  if (typeof content !== 'string') return null
  try {
    const value: unknown = JSON.parse(content.slice(content.indexOf('{'), content.lastIndexOf('}') + 1))
    return typeof value === 'object' && value !== null ? value as Record<string, unknown> : null
  } catch { return null }
}

export const ask = (env: Cloudflare.Env, { system, content, image, schema }: Question) => attempt<Record<string, unknown>>(async () => {
  const completion = await run<{ choices?: { message?: { content?: unknown }; finish_reason?: string }[] }>(env, MODEL, {
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: image ? [{ type: 'text', text: content }, { type: 'image_url', image_url: { url: image } }] : content },
    ],
    response_format: { type: 'json_schema', json_schema: { name: 'answer', schema } },
    // Thinking is on by default, and costs far more than the answer.
    chat_template_kwargs: { enable_thinking: false },
    max_completion_tokens: image ? 1200 : 700, temperature: 0.2,
  })
  const choice = completion.choices?.[0]
  const value = readObject(choice?.message?.content)
  return value ? { ok: true, value } : problem(`The model gave no usable answer (${choice?.finish_reason ?? 'empty'}).`)
})

/** The text of a PDF. Empty for one that only holds pictures of pages. No model reads it, so it costs no neurons. */
export const readPdf = (env: Cloudflare.Env, pdf: Blob) => attempt<string>(async () => {
  const result = await env.AI.toMarkdown({ name: 'file.pdf', blob: pdf }, { conversionOptions: { pdf: { metadata: false } } })
  return result.format === 'error' ? problem(`The PDF could not be read: ${result.error}`.slice(0, 500)) : { ok: true, value: result.data.trim() }
})

/** One vector per text, in order. The model wants to know which side of a search a text is on: `documentText`, `queryText`. */
export const embed = (env: Cloudflare.Env, texts: string[], timeout?: number) => attempt<number[][]>(async () => {
  const { data = [] } = await run<{ data?: { embedding?: number[] }[] }>(env, EMBEDDING_MODEL, { input: texts, dimensions: DIMENSIONS })
  const vectors = data.map(item => item.embedding ?? [])
  return vectors.length === texts.length && vectors.every(vector => vector.length === DIMENSIONS) ? { ok: true, value: vectors } : problem('The model gave no usable vectors.')
}, timeout)
export const documentText = (title: string, text: string) => `title: ${title} | text: ${text}`
export const queryText = (query: string) => `task: search result | query: ${query}`
