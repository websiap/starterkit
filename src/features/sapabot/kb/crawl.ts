// Simple, SSRF-safe web page importer for SapaBot Knowledge Base.
import { MAX_KB_CONTENT_CHARS, MAX_KB_TITLE_CHARS } from '../contract'

const BLOCKED_HOSTS = /^(localhost|127\.|10\.|192\.168\.|169\.254\.|0\.0\.0\.0|\[::1\]|172\.(1[6-9]|2\d|3[01])\.)/i

export function validateCrawlUrl(raw: string): URL | null {
  try {
    const url = new URL(raw.trim())
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
    if (BLOCKED_HOSTS.test(url.hostname)) return null
    return url
  } catch {
    return null
  }
}

function decodeEntities(s: string): string {
  return s
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
}

export function extractTextFromHtml(html: string, fallbackTitle: string): { title: string; content: string } {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)
  const rawTitle = titleMatch ? decodeEntities(titleMatch[1]!.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim()) : fallbackTitle
  const title = (rawTitle || fallbackTitle).slice(0, MAX_KB_TITLE_CHARS)

  // Drop scripts, styles, nav, footer, header, and SVG noise.
  const cleaned = html
    .replace(/<(script|style|noscript|svg|nav|footer)[^>]*>[\s\S]*?<\/\1>/gi, '\n')
    .replace(/<(h[1-4])[^>]*>([\s\S]*?)<\/\1>/gi, (_, _tag, inner: string) => `\n\n## ${inner.replace(/<[^>]+>/g, ' ').trim()}\n\n`)
    .replace(/<(p|div|li|br|tr)[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')

  const content = decodeEntities(cleaned)
    .split('\n')
    .map(line => line.replace(/[ \t]+/g, ' ').trim())
    .filter(Boolean)
    .join('\n\n')
    .slice(0, MAX_KB_CONTENT_CHARS)

  return { title, content }
}

export async function fetchWebPageForKb(
  rawUrl: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ title: string; content: string; sourceUrl: string }> {
  const url = validateCrawlUrl(rawUrl)
  if (!url) throw new Error('URL tidak valid atau tidak diizinkan.')

  const res = await fetchImpl(url.toString(), {
    headers: { 'User-Agent': 'SapaBot-KB-Crawler/1.0', Accept: 'text/html,text/plain;q=0.9' },
    signal: AbortSignal.timeout(15_000),
  })
  if (!res.ok) throw new Error(`Gagal mengunduh halaman (HTTP ${res.status}).`)

  const html = await res.text()
  const { title, content } = extractTextFromHtml(html, url.hostname)
  if (!content) throw new Error('Halaman tidak memiliki teks yang dapat dibaca.')
  return { title, content, sourceUrl: url.toString() }
}
