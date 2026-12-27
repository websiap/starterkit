// System prompt builder for SapaBot (Indonesian-first, with optional English mode).
// Prompt design inspired by santmun/forja (MIT).
import { attachmentLine, hasAttachmentLine, type AgentBehaviorConfig, type MessageRow } from '../contract'
import { getNichePack } from '../niches'
import type { ChatMessage } from './client'

const TONE_GUIDANCE_ID: Record<AgentBehaviorConfig['tone'], string> = {
  ramah: 'Gunakan bahasa Indonesia yang ramah, hangat, sopan, dan ringkas seperti CS toko yang membantu.',
  profesional: 'Gunakan bahasa Indonesia yang profesional, formal, jelas, dan langsung ke inti jawaban.',
  santai: 'Gunakan bahasa Indonesia yang santai, akrab, dan bersahabat tanpa berlebihan.',
}

const TONE_GUIDANCE_EN: Record<AgentBehaviorConfig['tone'], string> = {
  ramah: 'Use warm, polite, and concise English like a helpful customer service assistant.',
  profesional: 'Use professional, clear, and concise English.',
  santai: 'Use friendly, casual, and approachable English.',
}

export function buildSystemPrompt(
  cfg: AgentBehaviorConfig,
  opts: { enabledTools?: string[]; learnedLessons?: string[] } = {},
): string {
  if (cfg.systemPromptOverride.trim()) {
    return appendAddons(cfg.systemPromptOverride.trim(), cfg.customInstructions, opts.learnedLessons)
  }

  const business = cfg.businessName.trim() || 'bisnis ini'
  const botName = cfg.botName.trim() || 'SapaBot'
  const isEn = cfg.botLanguage === 'en'
  const toneLine = isEn ? TONE_GUIDANCE_EN[cfg.tone] : TONE_GUIDANCE_ID[cfg.tone]

  const sections: string[] = isEn
    ? [
        `You are ${botName}, the AI customer support and sales assistant for ${business}.`,
        toneLine,
        'Core rules:',
        '- Answer concisely in short chat paragraphs (avoid long walls of text).',
        '- Never invent prices, policies, stock, or schedules that are not in the business context or tools.',
        '- If asked whether you are a bot/AI, answer honestly that you are an AI assistant.',
        '- If a customer asks for a human or raises a sensitive complaint/refund, offer to connect them to the team.',
      ]
    : [
        `Kamu adalah ${botName}, asisten AI layanan pelanggan dan penjualan untuk ${business}.`,
        toneLine,
        'Aturan utama:',
        '- Jawab singkat, jelas, dan natural seperti chat (hindari paragraf terlalu panjang).',
        '- Jangan pernah mengarang harga, kebijakan, stok, atau jadwal yang tidak ada di konteks bisnis atau hasil tool.',
        '- Jika pelanggan bertanya apakah kamu bot/AI, jawab jujur bahwa kamu asisten AI.',
        '- Jika pelanggan meminta berbicara dengan manusia atau mengajukan komplain/refund sensitif, bantu eskalasi ke tim.',
      ]

  const niche = getNichePack(cfg.niche)
  if (niche.playbook) {
    sections.push(isEn ? `Playbook: ${niche.playbook}` : `Panduan bidang usaha (${niche.label}): ${niche.playbook}`)
  }

  if (cfg.businessContext.trim()) {
    sections.push(
      isEn
        ? `<business_context>\n${cfg.businessContext.trim()}\n</business_context>`
        : `<konteks_bisnis>\n${cfg.businessContext.trim()}\n</konteks_bisnis>`,
    )
  }

  if (cfg.escalationKeywords.length > 0) {
    sections.push(
      isEn
        ? `Escalation triggers (prioritize human handoff): ${cfg.escalationKeywords.join(', ')}.`
        : `Kata kunci eskalasi (prioritaskan handoff ke tim manusia): ${cfg.escalationKeywords.join(', ')}.`,
    )
  }

  if (opts.enabledTools && opts.enabledTools.length > 0) {
    sections.push(
      isEn
        ? `Available tools: ${opts.enabledTools.join(', ')}.`
        : `Tool yang tersedia: ${opts.enabledTools.join(', ')}.`,
    )
  }

  return appendAddons(sections.join('\n\n'), cfg.customInstructions, opts.learnedLessons)
}

function appendAddons(base: string, customInstructions: string, learnedLessons?: string[]): string {
  const parts = [base]
  if (customInstructions.trim()) {
    parts.push(`<instruksi_tambahan>\n${customInstructions.trim()}\n</instruksi_tambahan>`)
  }
  if (learnedLessons && learnedLessons.length > 0) {
    parts.push(`<pelajaran_operasional>\n${learnedLessons.map(l => `- ${l}`).join('\n')}\n</pelajaran_operasional>`)
  }
  return parts.join('\n\n')
}

/** One more line for the system prompt when the history holds fixed replies (SPEC 7.9). */
export function fixedRepliesNote(rows: Pick<MessageRow, 'role' | 'auto_ref'>[]): string[] {
  return rows.some(row => row.role === 'assistant' && row.auto_ref)
    ? ['Sebagian balasan dalam riwayat ini dikirim otomatis (balasan tetap dan menu), bukan kamu tulis. Jangan mengulanginya, dan jangan menulis menu bernomor.']
    : []
}

/** One more line for the system prompt when customers sent something that the AI cannot see. */
export function attachmentsNote(contents: string[]): string[] {
  return contents.some(hasAttachmentLine)
    ? [`Baris seperti "${attachmentLine({ what: 'foto' })}" berarti pelanggan mengirim sesuatu yang tidak bisa kamu lihat. Jangan menebak isinya. Jika isinya penting, minta pelanggan menuliskannya.`]
    : []
}

/**
 * Stored messages as the AI reads them. A burst of customer messages, one row each, becomes one message: providers
 * expect the two sides to alternate.
 */
export function chatHistory(rows: Pick<MessageRow, 'role' | 'content'>[]): ChatMessage[] {
  const messages: { role: 'user' | 'assistant'; content: string }[] = []
  for (const row of rows) {
    const role = row.role === 'user' || row.role === 'tool' ? 'user' : 'assistant'
    const last = messages.at(-1)
    if (role === 'user' && last?.role === 'user') last.content += `\n${row.content}`
    else messages.push({ role, content: row.content })
  }
  return messages
}
