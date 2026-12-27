// Self-Improvement Flywheel: drafts KB entries from missed questions and distills lessons from owner takeovers.
// Supports Manual review and Copilot auto-apply for safe suggestions.
// Adapted in spirit from santmun/forja (MIT).
import { database } from '@/server/db'
import { BackgroundAi } from '../agent/ask'
import { PLACEHOLDER_MARKER } from '../auto/contract'

function extractJson<T>(raw: string): T | null {
  const start = raw.indexOf('{')
  const end = raw.lastIndexOf('}')
  if (start === -1 || end <= start) return null
  try {
    return JSON.parse(raw.slice(start, end + 1)) as T
  } catch {
    return null
  }
}

const text = (value: unknown) => typeof value === 'string' ? value.trim() : ''

export async function runFlywheel(
  env: Cloudflare.Env,
  opts: { now?: number; limitPerKind?: number; fetchImpl?: typeof fetch } = {},
): Promise<{ created: number; errors: number; problem: string | null }> {
  const now = opts.now ?? Date.now()
  const limit = opts.limitPerKind ?? 3
  const db = database(env)
  const ai = new BackgroundAi(env, 'improvement', opts.fetchImpl)
  if (!(await ai.ready())) return { created: 0, errors: 0, problem: ai.problem }
  const behavior = await db.sapabotAgentBehavior()

  let created = 0
  let errors = 0

  // 1. KB gaps → kb_entry suggestions
  const gaps = await db.sapabotListMissedKb(now - 30 * 86_400_000, 10)
  let kbCreated = 0
  for (const gap of gaps) {
    if (kbCreated >= limit || !(await ai.ready())) break
    try {
      const res = await ai.ask([{
        role: 'user',
        content: `Kamu penulis Basis Pengetahuan untuk "${behavior.businessName || 'bisnis ini'}".
Konteks bisnis:
${behavior.businessContext || '(belum diisi)'}

Pelanggan menanyakan hal ini dan bot tidak tahu jawabannya:
"${gap.question}"

Susun draf artikel KB singkat (2–5 kalimat bahasa Indonesia). Jika ada fakta bisnis yang belum diketahui, tandai dengan ${PLACEHOLDER_MARKER}.
Balas HANYA dengan JSON: {"title": "...", "content": "..."}`,
      }], { temperature: 0.3, maxTokens: 400 })
      if (!res) {
        errors++
        continue
      }
      const draft = extractJson<{ title?: unknown; content?: unknown }>(res.content)
      const content = text(draft?.content)
      if (!content) {
        ai.unusable('Jawaban AI untuk sebagian pertanyaan tidak bisa dipakai. Pertanyaan itu dilewati sampai ditanyakan lagi.')
        await db.sapabotDraftFailed(gap.question)
        errors++
        continue
      }
      const title = text(draft?.title) || gap.question
      const id = await db.sapabotCreateSuggestion({
        kind: 'kb_entry',
        fingerprint: gap.question,
        title,
        payload: { question: gap.question, title, content },
        evidence: `${gap.n} percakapan menanyakan hal ini dan belum ada di Basis Pengetahuan.`,
      })
      if (id) {
        created++
        kbCreated++
      }
    } catch {
      errors++
    }
  }

  // 2. Owner takeovers → lesson suggestions
  const takeovers = await db.sapabotListRecentTakeovers(now - 7 * 86_400_000, 10)
  let lessonCreated = 0
  for (const conv of takeovers) {
    if (lessonCreated >= limit || !(await ai.ready())) break
    try {
      const history = await db.sapabotLastMessages(conv.conversation_id, 30)
      const transcript = history
        .map(m => `${m.role === 'user' ? 'Pelanggan' : m.role === 'owner' ? 'Tim' : 'Bot'}: ${m.content.slice(0, 400)}`)
        .join('\n')

      const res = await ai.ask([{
        role: 'user',
        content: `Pada percakapan ini, tim manusia harus turun tangan mengambil alih dari bot.
${transcript}

Apa SATU aturan operasional singkat (maks 140 karakter, bahasa Indonesia, kalimat perintah umum bukan khusus 1 pelanggan) agar bot bisa menangani kasus serupa lain kali?
Jika tidak ada pelajaran umum yang jelas, balas {"lesson": null}.
Balas HANYA dengan JSON: {"lesson": "..." | null}`,
      }], { temperature: 0.2, maxTokens: 200 })
      if (!res) {
        errors++
        continue
      }
      const parsed = extractJson<{ lesson?: unknown }>(res.content)
      if (!parsed) {
        ai.unusable('Jawaban AI untuk sebagian percakapan tidak bisa dipakai. Percakapan itu dilewati sampai tim membalas lagi.')
        await db.sapabotNoLesson(conv.conversation_id, conv.last_at)
        errors++
        continue
      }
      const lesson = text(parsed.lesson)
      if (!lesson) {
        await db.sapabotNoLesson(conv.conversation_id, conv.last_at)
        continue
      }
      const short = lesson.slice(0, 140)
      const id = await db.sapabotCreateSuggestion({
        kind: 'leccion',
        fingerprint: conv.conversation_id,
        title: short,
        payload: { lesson: short, conversationId: conv.conversation_id },
        evidence: `Dari intervensi tim pada percakapan dengan ${conv.display_name || conv.conversation_id}.`,
      })
      if (id) {
        created++
        lessonCreated++
      }
    } catch {
      errors++
    }
  }

  return { created, errors, problem: ai.problem }
}

export async function applySuggestion(env: Cloudflare.Env, id: string): Promise<boolean> {
  const db = database(env)
  const s = await db.sapabotGetSuggestion(id)
  if (!s || s.status !== 'proposed') return false

  if (s.kind === 'kb_entry') {
    const title = String(s.payload.title ?? s.title).trim()
    const content = String(s.payload.content ?? '').trim()
    if (!title || !content) return false
    await db.sapabotSaveKbDoc({ title, content, sourceType: 'flywheel' })
  } else if (s.kind === 'leccion') {
    const lesson = String(s.payload.lesson ?? s.title).trim()
    if (!lesson) return false
    const current = await db.sapabotGetLessons()
    await db.sapabotSaveLessons([...current, lesson])
  }

  return db.sapabotSetSuggestionStatus(id, 'applied')
}

/** Copilot mode: auto-applies lessons and complete KB drafts (skips drafts with placeholders). */
export async function autoApplyCopilot(env: Cloudflare.Env): Promise<{ applied: number }> {
  const db = database(env)
  const level = await db.sapabotGetAutonomy()
  if (level !== 'copilot') return { applied: 0 }

  const pending = await db.sapabotListSuggestions('proposed')
  let applied = 0
  for (const s of pending) {
    if (s.kind === 'kb_entry') {
      const content = String(s.payload.content ?? '')
      if (!content || content.includes(PLACEHOLDER_MARKER)) continue
    }
    if (await applySuggestion(env, s.id)) applied++
  }
  return { applied }
}
