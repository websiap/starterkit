// An admin's test answer, "Uji asisten" (docs/feedback/PLAN.md, "Phase 5d"): the visitor's turn with the product's
// context and the settings form as it stands, but nothing stored. The feedback tools only check what they would write,
// each tool call is traced, and the tokens are recorded apart (`fb_ai_tests`). Runs in the route's request.
import type { database } from '@/server/db'
import type { AiTestInput, TestEvent } from '../contract'
import { HISTORY_CHARS, type ProductContext } from '../turns'
import type { ProviderConfig } from './client'
import { modelLoop, turnMessages, turnState } from './agent'
import { runTool, semanticSearch, sourceCards, type FeedbackWrites } from './tools'

type Db = ReturnType<typeof database>

/** Writes a test only checks: the board takes posts, the post is public. A new post has id 0. */
const testWrites = (db: Db, context: ProductContext): FeedbackWrites => ({
  async create(input) {
    if (!context.boards.some(board => board.id === input.boardId)) return { error: 'Board not found.' }
    return { type: 'post', post_id: 0, slug: '', title: input.title, status: 'review', action: 'created' }
  },
  vote: async postId => await db.feedbackAgentPostPreview(context.product.id, postId, 'voted') ?? { error: 'Post not found.' },
  comment: async postId => await db.feedbackAgentPostPreview(context.product.id, postId, 'commented') ?? { error: 'Post not found.' },
})

/** The history within a turn's limit, newest kept. */
function recent(messages: AiTestInput['messages']) {
  const kept: AiTestInput['messages'] = []
  let chars = 0
  for (const message of [...messages].reverse()) {
    chars += message.body.length
    if (chars > HISTORY_CHARS && kept.length) break
    kept.unshift(message)
  }
  return kept
}

/** Runs one test answer and emits its events; `provider` has the model the draft picks. */
export async function runAiTest(env: Cloudflare.Env, db: Db, context: ProductContext, provider: ProviderConfig, input: AiTestInput, emit: (event: TestEvent) => void) {
  const started = Date.now()
  const product = { ...context.product, assistantName: input.draft.assistantName, instructions: input.draft.instructions.slice(0, 2000) }
  const messages = turnMessages({ ...context, product, history: recent(input.messages), visitor: { kind: 'guest', name: '' }, page: null })
  const state = turnState()
  const semantic = semanticSearch(env, db, product.id)
  const writes = testWrites(db, context)
  let usage = { input: 0, output: 0 }
  let rounds = 0
  try {
    const answer = await modelLoop(provider, messages, state, emit, (name, args) =>
      runTool(db, product.id, writes, name, args, state, card => emit({ t: 'card', card }), semantic, step => emit({ t: 'trace', step })))
    usage = answer.usage
    rounds = answer.rounds
    for (const card of sourceCards(state)) emit({ t: 'card', card })
    if (state.handoff) emit({ t: 'handoff' })
  } catch (error) {
    emit({ t: 'error', text: `Model gagal menjawab: ${error instanceof Error ? error.message : String(error)}`.slice(0, 500) })
  }
  await db.feedbackRecordAiTest(product.id, provider.model, usage).catch(() => {})
  emit({ t: 'usage', model: provider.model, input: usage.input, output: usage.output, rounds, ms: Date.now() - started })
  emit({ t: 'done' })
}
