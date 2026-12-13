// Splits long LLM replies into natural WhatsApp/Telegram-style chat bubbles.
// Adapted in spirit from santmun/forja (MIT).

export function chunkReply(text: string, maxChunks = 3): string[] {
  const cleaned = text.trim()
  if (!cleaned) return []
  const cap = Math.max(1, Math.min(5, Math.round(maxChunks)))
  if (cap === 1) return [cleaned]

  // Prefer splitting on blank lines (paragraphs)
  const paragraphs = cleaned
    .split(/\n{2,}/)
    .map(p => p.trim())
    .filter(Boolean)

  if (paragraphs.length <= 1) return [cleaned]
  if (paragraphs.length <= cap) return paragraphs

  // Merge excess paragraphs into the last chunk so nothing is lost
  const head = paragraphs.slice(0, cap - 1)
  const tail = paragraphs.slice(cap - 1).join('\n\n')
  return [...head, tail]
}
