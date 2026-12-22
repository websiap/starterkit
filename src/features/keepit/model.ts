// The language model (docs/keepit/SPEC.md, "AI"): the only code that touches the `AI` binding. Neither `dev` nor the
// tests reach Workers AI: there a call fails, and tests put a double in its place. Runs inside the Durable Object,
// outside the write lock.

/** Reads Indonesian and English well, and is among the cheapest: 9091 neurons per million tokens in, 27273 out (2026-12-23). */
const MODEL = '@cf/google/gemma-4-26b-a4b-it'
const TIMEOUT_MS = 60_000

/** `schema`: the JSON object to answer with. */
export type Question = { system: string; content: string; schema: object }
/** `exhausted`: Cloudflare gives no more today. Any other error may pass. */
export type Answer = { ok: true; value: Record<string, unknown> } | { ok: false; exhausted: boolean; error: string }

type Completion = { choices?: { message?: { content?: unknown }; finish_reason?: string }[] }
type Run = (model: string, input: object) => Promise<Completion>

/** The JSON object in an answer, also when words or a code fence stand around it. */
function readObject(content: unknown): Record<string, unknown> | null {
  if (typeof content === 'object' && content !== null && !Array.isArray(content)) return content as Record<string, unknown>
  if (typeof content !== 'string') return null
  try {
    const value: unknown = JSON.parse(content.slice(content.indexOf('{'), content.lastIndexOf('}') + 1))
    return typeof value === 'object' && value !== null ? value as Record<string, unknown> : null
  } catch { return null }
}

/** Asks once. Never throws. */
export async function ask(env: Cloudflare.Env, { system, content, schema }: Question): Promise<Answer> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('Workers AI did not answer in time.')), TIMEOUT_MS) })
  try {
    // The model is newer than the installed types.
    const run = env.AI.run.bind(env.AI) as unknown as Run
    const completion = await Promise.race([run(MODEL, {
      messages: [{ role: 'system', content: system }, { role: 'user', content }],
      response_format: { type: 'json_schema', json_schema: { name: 'answer', schema } },
      // Thinking is on by default, and costs far more than the answer.
      chat_template_kwargs: { enable_thinking: false },
      max_completion_tokens: 700, temperature: 0.2,
    }), late])
    const choice = completion.choices?.[0]
    const value = readObject(choice?.message?.content)
    return value ? { ok: true, value } : { ok: false, exhausted: false, error: `The model gave no usable answer (${choice?.finish_reason ?? 'empty'}).` }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    // 3036: the account's free neurons of today are used up.
    return { ok: false, exhausted: /\b3036\b|daily free allocation/i.test(message), error: message.slice(0, 500) }
  } finally { clearTimeout(timer) }
}
