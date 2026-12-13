// Fetches all 114 chapters from Quran.com API v4 (Uthmani text, QCF v2 word glyphs, Kemenag RI translation id=33)
// and writes compact static JSON files under public/data/ for Cloudflare Workers Static Assets.
// Usage: bun scripts/build-quran-data.ts
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const OUT_DIR = join(ROOT, 'public', 'data')
const SURAH_DIR = join(OUT_DIR, 'surah')
const TRANSLATION_ID = 33 // Indonesian Ministry of Religious Affairs (Kemenag RI)
const API_BASE = 'https://api.quran.com/api/v4'

type ApiChapter = {
  id: number
  name_simple: string
  name_arabic: string
  verses_count: number
}

type ApiWord = {
  char_type_name: string
  code_v2: string
  page_number: number
  text_uthmani?: string
}

type ApiVerse = {
  verse_number: number
  page_number: number
  text_uthmani: string
  translations?: Array<{ text: string }>
  words?: ApiWord[]
}

function cleanTranslation(html: string): string {
  return html
    .replace(/<sup[^>]*>.*?<\/sup>/gi, '')
    .replace(/<[^>]+>/g, '')
    .replace(/&quot;/g, '"')
    .replace(/&apos;|&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim()
}

async function fetchJson<T>(url: string, attempt = 1): Promise<T> {
  const res = await fetch(url, { headers: { Accept: 'application/json' } })
  if (!res.ok) {
    if (attempt < 4 && (res.status === 429 || res.status >= 500)) {
      await new Promise((r) => setTimeout(r, 800 * attempt))
      return fetchJson<T>(url, attempt + 1)
    }
    throw new Error(`HTTP ${res.status} for ${url}`)
  }
  return (await res.json()) as T
}

async function fetchSurahVerses(chapter: number): Promise<ApiVerse[]> {
  const all: ApiVerse[] = []
  let page = 1
  while (true) {
    const url = `${API_BASE}/verses/by_chapter/${chapter}?language=id&words=true&word_fields=code_v2,page_number,text_uthmani&translations=${TRANSLATION_ID}&fields=text_uthmani,page_number&per_page=50&page=${page}`
    const data = await fetchJson<{ verses: ApiVerse[]; pagination: { next_page: number | null } }>(url)
    all.push(...data.verses)
    if (!data.pagination.next_page) break
    page = data.pagination.next_page
  }
  return all
}

await mkdir(SURAH_DIR, { recursive: true })

console.log('Fetching chapter list...')
const { chapters } = await fetchJson<{ chapters: ApiChapter[] }>(`${API_BASE}/chapters?language=id`)
if (chapters.length !== 114) throw new Error(`Expected 114 chapters, got ${chapters.length}`)

const surahsIndex = chapters.map((c) => ({
  n: c.id,
  name: c.name_simple,
  arabic: c.name_arabic,
  count: c.verses_count,
}))
await writeFile(join(OUT_DIR, 'surahs.json'), JSON.stringify(surahsIndex))

let totalVerses = 0
let totalBytes = 0

// Fetch in small parallel batches of 6 to stay polite to Quran.com API
const CONCURRENCY = 6
for (let i = 0; i < chapters.length; i += CONCURRENCY) {
  const batch = chapters.slice(i, i + CONCURRENCY)
  await Promise.all(
    batch.map(async (ch) => {
      const verses = await fetchSurahVerses(ch.id)
      if (verses.length !== ch.verses_count) {
        throw new Error(`Surah ${ch.id}: expected ${ch.verses_count} verses, got ${verses.length}`)
      }
      const payload = {
        s: ch.id,
        name: ch.name_simple,
        arabic: ch.name_arabic,
        verses: verses.map((v) => ({
          a: v.verse_number,
          p: v.page_number,
          u: v.text_uthmani,
          t: cleanTranslation(v.translations?.[0]?.text ?? ''),
          w: (v.words ?? []).map((w) =>
            w.char_type_name === 'end'
              ? [w.code_v2, w.page_number, '', 1]
              : [w.code_v2, w.page_number, w.text_uthmani ?? ''],
          ),
        })),
      }
      const json = JSON.stringify(payload)
      totalVerses += verses.length
      totalBytes += Buffer.byteLength(json)
      await writeFile(join(SURAH_DIR, `${ch.id}.json`), json)
    }),
  )
  process.stdout.write(`\rBuilt ${Math.min(i + CONCURRENCY, 114)}/114 surahs...`)
}

console.log(`\nDone! ${totalVerses} verses across 114 files (${(totalBytes / 1024 / 1024).toFixed(2)} MB).`)
