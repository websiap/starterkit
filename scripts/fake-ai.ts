// A fake OpenAI-compatible provider for trying the feedback AI agent without a real model (local development only).
//   bun scripts/fake-ai.ts [port]        default port 5390
// Then, in Admin > Pengaturan > Asisten AI: Base URL http://localhost:5390/v1, any API key, model "fake".
// It streams `/v1/chat/completions` like OpenAI and picks tools by keywords in the visitor's last message:
//   "tim" / "manusia" / "refund"   -> handoff_to_human (with the first support rule whose title appears in the message)
//   "bug" / "error" / "fitur" / "tolong tambah" -> search_feedback, then vote_feedback or create_feedback
//   "gagal"                        -> answers with HTTP 500 (to see the failure path)
//   anything else                  -> search_help, read_article (or read_page when the best hit is a website page),
//                                     cite_sources, then a short answer from it
declare const Bun: { serve(options: { port: number; fetch(request: Request): Response | Promise<Response> }): unknown }
export {}
const port = Number(process.argv[2] ?? 5390)

type ToolCall = { id: string; type: 'function'; function: { name: string; arguments: string } }
type ChatMessage = { role: string; content: string | null; tool_calls?: ToolCall[]; tool_call_id?: string }

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))
let calls = 0

/** The visitor's last message, and what the tools answered since (by tool name). */
function turnState(messages: ChatMessage[]) {
  let index = messages.length - 1
  while (index >= 0 && messages[index]!.role !== 'user') index--
  const visitor = (messages[index]?.content ?? '').toLowerCase()
  const results = new Map<string, unknown>()
  const names = new Map<string, string>()
  for (const message of messages.slice(index + 1)) {
    for (const call of message.tool_calls ?? []) names.set(call.id, call.function.name)
    if (message.role === 'tool' && message.tool_call_id) {
      try { results.set(names.get(message.tool_call_id) ?? '', JSON.parse(message.content ?? '{}')) } catch { /* ignore */ }
    }
  }
  return { visitor, results, system: messages[0]?.content ?? '' }
}

type Step = { tool: string; args: Record<string, unknown> } | { text: string } | { fail: true }

function decide(messages: ChatMessage[]): Step {
  const { visitor, results, system } = turnState(messages)
  if (visitor.includes('gagal')) return { fail: true }
  if (/\b(tim|manusia|refund|orang)\b/.test(visitor)) {
    const rule = [...system.matchAll(/Rule (\d+) "([^"]+)"/g)].find(match => visitor.includes(match[2]!.toLowerCase()))
    return { tool: 'handoff_to_human', args: { reason: rule ? rule[2]!.toLowerCase() : 'pengguna minta bicara dengan tim', rule_id: rule ? Number(rule[1]) : null,
      customer_notice: 'Baik, saya teruskan ke tim kami. Mereka akan membalas di percakapan ini.' } }
  }
  if (/\b(bug|error|fitur|tambah|rusak)\b/.test(visitor)) {
    const found = results.get('search_feedback') as { results?: { post_id: number }[] } | undefined
    if (!found) return { tool: 'search_feedback', args: { query: visitor.slice(0, 80) } }
    const done = results.get('vote_feedback') ?? results.get('create_feedback')
    if (done) return { text: (done as { error?: string }).error ? 'Maaf, saya belum bisa mencatatnya. Mau saya teruskan ke tim?' : 'Terima kasih, masukanmu sudah saya catat. Kamu bisa memantau statusnya dari kartu di bawah.' }
    if (found.results?.length) return { tool: 'vote_feedback', args: { post_id: found.results[0]!.post_id } }
    const board = /board_id: name\): (\d+):/.exec(system)
    return { tool: 'create_feedback', args: { board_id: board ? Number(board[1]) : 0, title: visitor.slice(0, 70).replace(/^\w/, c => c.toUpperCase()), body: visitor } }
  }
  const hits = results.get('search_help') as { results?: { article_id?: number; page_id?: number }[] } | undefined
  if (!hits) return { tool: 'search_help', args: { queries: [visitor.slice(0, 100)] } }
  const first = hits.results?.[0]
  if (!first) return { text: 'Maaf, saya belum menemukan jawabannya di pusat bantuan. Mau saya teruskan ke tim?' }
  if (first.page_id !== undefined) {
    const page = results.get('read_page') as { id?: number; title?: string; text?: string } | undefined
    if (!page) return { tool: 'read_page', args: { id: first.page_id } }
    if (!results.has('cite_sources')) return { tool: 'cite_sources', args: { page_ids: [page.id] } }
    const text = (page.text ?? '').replace(/<\/?untrusted_data[^>]*>/g, '').trim().split('\n').filter(Boolean).slice(0, 3).join('\n')
    return { text: `Menurut halaman **${page.title}**:\n\n${text}` }
  }
  const article = results.get('read_article') as { id?: number; title?: string; body?: string } | undefined
  if (!article) return { tool: 'read_article', args: { id: first.article_id } }
  if (!results.has('cite_sources')) return { tool: 'cite_sources', args: { ids: [article.id] } }
  const body = (article.body ?? '').replace(/<\/?untrusted_data[^>]*>/g, '').trim().split('\n').filter(Boolean).slice(0, 3).join('\n')
  return { text: `Menurut artikel **${article.title}**:\n\n${body}` }
}

Bun.serve({
  port,
  async fetch(request) {
    const url = new URL(request.url)
    if (request.method !== 'POST' || !url.pathname.endsWith('/chat/completions')) return new Response('Not found', { status: 404 })
    const body = await request.json() as { messages: ChatMessage[]; tools?: unknown[] }
    const step = body.tools?.length ? decide(body.messages) : { text: 'ok' }
    console.log(`#${++calls}`, JSON.stringify(step).slice(0, 160))
    if ('fail' in step) return Response.json({ error: { message: 'fake provider failure' } }, { status: 500 })
    const encoder = new TextEncoder()
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        const send = (chunk: unknown) => controller.enqueue(encoder.encode(`data: ${JSON.stringify(chunk)}\n\n`))
        await sleep(400)
        if ('text' in step) {
          for (const piece of step.text.match(/.{1,6}/gs) ?? []) { send({ choices: [{ delta: { content: piece } }] }); await sleep(30) }
        } else {
          send({ choices: [{ delta: { tool_calls: [{ index: 0, id: `call_${calls}`, type: 'function', function: { name: step.tool, arguments: JSON.stringify(step.args) } }] } }] })
        }
        send({ choices: [], usage: { prompt_tokens: 800, completion_tokens: 40 } })
        controller.enqueue(encoder.encode('data: [DONE]\n\n'))
        controller.close()
      },
    })
    return new Response(stream, { headers: { 'Content-Type': 'text/event-stream' } })
  },
})
console.log(`Fake AI provider on http://localhost:${port}/v1`)
