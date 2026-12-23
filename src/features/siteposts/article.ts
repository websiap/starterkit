// Shared by client and server: no React, Hono, or database imports.
// Tulisan (SPEC section 15): an article written in the dashboard and sent to WordPress sites as a new post.
import { blocksOf, byteLength } from './blocks'
import { parseRichDoc, plainTextOfRich, type RichDoc } from './richtext'
import type { PostTerm } from './contract'

export const ARTICLE_LIMITS = {
  title: 300, excerpt: 500, tags: 20, tag: 200, alt: 300, bytes: 40_000, sites: 20,
  image: 1.5 * 1024 * 1024, imageSide: 2000, images: 200 * 1024 * 1024,
} as const

export const ARTICLE_MESSAGES = {
  notFound: 'Tulisan tidak ditemukan.',
  badInput: 'Isi tulisan tidak valid. Muat ulang halaman ini.',
  longTitle: 'Judul maksimal 300 karakter.',
  longExcerpt: 'Ringkasan maksimal 500 karakter.',
  tooManyTags: 'Maksimal 20 tag.',
  longTag: 'Satu tag maksimal 200 karakter.',
  longAlt: 'Deskripsi gambar maksimal 300 karakter.',
  tooLong: 'Tulisan terlalu panjang untuk dikirim (maksimal 40.000 byte).',
  stale: 'Tulisan ini sudah diubah di tab lain. Muat ulang dulu.',
  locked: 'Tulisan yang sudah dikirim tidak bisa diubah. Buat salinannya lewat Duplikat.',
  sending: 'Tulisan ini sedang dikirim.',
  badImage: 'Gambar harus JPG, PNG, atau WebP dan tidak lebih dari 1,5 MB setelah diperkecil.',
  imagesFull: 'Ruang gambar penuh. Hapus tulisan lama.',
  noTitle: 'Isi judul dulu.',
  noText: 'Tulisan masih kosong.',
  noImage: 'Gambar unggulannya tidak ikut di file backup. Pilih lagi, atau hapus gambarnya.',
  badSend: 'Pilihan pengiriman tidak valid. Muat ulang halaman ini.',
  noSites: 'Pilih minimal satu situs.',
  tooManySites: 'Maksimal 20 situs sekali kirim.',
  noCategory: 'Pilih minimal satu kategori.',
  noAuthor: 'Pilih penulis.',
  noTime: 'Isi tanggal dan jam terbit.',
  pastTime: 'Waktu itu sudah lewat. Pilih waktu lain, atau terbitkan sekarang.',
  alreadySent: 'Sudah dikirim.',
  alreadyFailed: 'Gagal. Pakai Kirim ulang.',
  alreadyOpen: 'Sedang dikirim atau belum pasti.',
  restoring: 'Situs sedang dipulihkan dari backup.',
  lost: 'Situs tidak menjawab setelah tulisan dikirim. Hasilnya dicek lagi sebentar lagi.',
  lostForGood: 'Situs tidak menjawab setelah tulisan dikirim, dan belum bisa dicek.',
  absent: 'Tulisan ini tidak sampai ke situs. Tidak ada yang diterbitkan.',
  inTrash: 'Pos ini ada di sampah situs, jadi tidak dibuat lagi. Kembalikan lewat Pos & halaman.',
  notUnknown: 'Hasil pengiriman ini sudah pasti. Muat ulang halaman ini.',
  duplicate: 'Artikel yang sama di beberapa situs: mesin pencari biasanya hanya menampilkan salah satunya. Ubah tulisannya per situs kalau semuanya perlu ditemukan.',
  publishNow: 'Terbit berarti langsung terlihat pengunjung. Plugin di situs bisa ikut mengirim email atau membagikannya ke media sosial.',
} as const

/** Waiting, running, done, failed for certain, or without an answer that says which. */
export type PublicationStatus = 'queued' | 'running' | 'sent' | 'failed' | 'unknown'
/** What the post becomes on its site. */
export type SendAs = 'publish' | 'draft' | 'future'
/** One article on one site. `site_id` is null once the site is removed; `message` says why, or what to know about the result. */
export type Publication = {
  id: number; site_id: number | null; site_name: string; status: PublicationStatus; message: string
  as: SendAs; at: string | null; author: PostTerm; categories: PostTerm[]
  post_id: number | null; link: string | null; updated_at: string
}
/** `sha256` names the image's version, for its address. `missing`: a restored dashboard has no images (they are not in its backup). */
export type ArticleImage = { bytes: number; sha256: string; missing: boolean }
export type ArticleSummary = {
  id: number; title: string; image: ArticleImage | null; updated_at: string
  publications: Pick<Publication, 'site_name' | 'status'>[]
}
export type ArticleList = { articles: ArticleSummary[]; image_bytes: number }
export type Article = {
  id: number; version: number; title: string; doc: RichDoc; excerpt: string; tags: string[]; alt: string; image: ArticleImage | null
  created_at: string; updated_at: string; publications: Publication[]
}
/** What Simpan stores. The image is stored by itself, when it is chosen. */
export type ArticleInput = Pick<Article, 'title' | 'doc' | 'excerpt' | 'tags' | 'alt'>

export type ArticleState = 'draft' | 'sending' | 'attention' | 'sent'
export function articleState(publications: readonly Pick<Publication, 'status'>[]): ArticleState {
  if (!publications.length) return 'draft'
  if (publications.some(p => p.status === 'queued' || p.status === 'running')) return 'sending'
  return publications.every(p => p.status === 'sent') ? 'sent' : 'attention'
}
/** An article is locked from its first send on; once every send has failed, it can be edited again. */
export const isLocked = (publications: readonly Pick<Publication, 'status'>[]) => publications.some(p => p.status !== 'failed')

export const SEND_AS: Record<SendAs, string> = { publish: 'Terbit', draft: 'Draf', future: 'Terjadwal' }

/** A site in the send dialog. `problem` says why it cannot be chosen, null when it can. `failed`: its last send failed, so Kirim ulang covers it. */
export type SendTarget = { id: number; name: string; url: string | null; failed: boolean; problem: string | null }
/** What the dialog offers for one site, read from the site: its authors, and the choices it starts from. */
export type SendOptions = { authors: PostTerm[]; author: PostTerm | null; categories: PostTerm[]; as: SendAs; at: string | null; timezone: string; cron_late: boolean }
export type SendChoice = { site: number; author: PostTerm; categories: PostTerm[]; as: SendAs }
/** `at`: the one moment for every site that schedules, null when none does. */
export type SendInput = { sites: SendChoice[]; at: string | null }

/** Characters, as PHP's `mb_strlen` counts them. */
const chars = (text: string) => [...text].length
/** One line, without control characters. */
const oneLine = (value: unknown) => typeof value === 'string' ? value.toWellFormed().replace(/[\s\x00-\x1F\x7F]+/g, ' ').trim() : ''

/** Adds the tags typed in `text` (several with commas) to a list, each once whatever its case. */
export function addTags(tags: readonly string[], text: string): string[] | { error: string } {
  const all = [...tags]
  for (const tag of text.split(',').map(oneLine).filter(Boolean)) {
    if (chars(tag) > ARTICLE_LIMITS.tag) return { error: ARTICLE_MESSAGES.longTag }
    if (!all.some(other => other.toLowerCase() === tag.toLowerCase())) all.push(tag)
  }
  return all.length > ARTICLE_LIMITS.tags ? { error: ARTICLE_MESSAGES.tooManyTags } : all
}

/** A draft as the browser sends it, checked and rebuilt. An empty title or text is fine until it is sent. */
export function parseArticleInput(value: Record<string, unknown> | null): ArticleInput | { error: string } {
  const doc = parseRichDoc(value?.doc)
  if (!value || !doc || !Array.isArray(value.tags) || value.tags.length > 100) return { error: ARTICLE_MESSAGES.badInput }
  const title = oneLine(value.title), alt = oneLine(value.alt)
  const excerpt = typeof value.excerpt === 'string' ? value.excerpt.toWellFormed().replace(/\r\n?/g, '\n').replace(/[\x00-\x08\x0B-\x1F\x7F]/g, '').trim() : ''
  if (chars(title) > ARTICLE_LIMITS.title) return { error: ARTICLE_MESSAGES.longTitle }
  if (chars(excerpt) > ARTICLE_LIMITS.excerpt) return { error: ARTICLE_MESSAGES.longExcerpt }
  if (chars(alt) > ARTICLE_LIMITS.alt) return { error: ARTICLE_MESSAGES.longAlt }
  let tags: string[] = []
  for (const tag of value.tags) {
    const next = addTags(tags, oneLine(tag))
    if ('error' in next) return next
    tags = next
  }
  if (byteLength(blocksOf(doc)) > ARTICLE_LIMITS.bytes) return { error: ARTICLE_MESSAGES.tooLong }
  return { title, doc, excerpt, tags, alt }
}

/** How many words the text has, for the editor's foot. */
export const wordCount = (doc: RichDoc) => plainTextOfRich(doc).split(/\s+/).filter(Boolean).length

/** Whether the bytes are a JPEG the browser made: its signature, and at most 1.5 MB. */
export const isArticleImage = (bytes: Uint8Array) => bytes.length > 3 && bytes.length <= ARTICLE_LIMITS.image && bytes[0] === 0xFF && bytes[1] === 0xD8 && bytes[2] === 0xFF

/** A WordPress term or user as the browser sends it back: the id counts, the name is only shown. */
function parseNamed(value: unknown): PostTerm | null {
  const { id, name } = (value ?? {}) as Record<string, unknown>
  return Number.isSafeInteger(id) && (id as number) > 0 && typeof name === 'string' ? { id: id as number, name: name.slice(0, 200).toWellFormed() } : null
}

/** What **Kirim** asks for. The rules about each site are checked where the sites are known (send.ts). */
export function parseSendInput(value: Record<string, unknown> | null, now = Date.now()): SendInput | { error: string } {
  const bad = { error: ARTICLE_MESSAGES.badSend }
  if (!Array.isArray(value?.sites)) return bad
  if (!value.sites.length) return { error: ARTICLE_MESSAGES.noSites }
  if (value.sites.length > ARTICLE_LIMITS.sites) return { error: ARTICLE_MESSAGES.tooManySites }
  const sites: SendChoice[] = []
  for (const item of value.sites as (Record<string, unknown> | null)[]) {
    const author = parseNamed(item?.author), categories = Array.isArray(item?.categories) && item.categories.length <= 100 ? item.categories.map(parseNamed) : null
    if (!item || !Number.isSafeInteger(item.site) || sites.some(other => other.site === item.site) || !categories || categories.includes(null) || !Object.hasOwn(SEND_AS, String(item.as))) return bad
    if (!categories.length) return { error: ARTICLE_MESSAGES.noCategory }
    if (!author) return { error: ARTICLE_MESSAGES.noAuthor }
    sites.push({ site: item.site as number, author, categories: categories as PostTerm[], as: item.as as SendAs })
  }
  if (!sites.some(choice => choice.as === 'future')) return { sites, at: null }
  const at = typeof value.at === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?Z$/.test(value.at) ? Date.parse(value.at) : NaN
  if (Number.isNaN(at)) return { error: ARTICLE_MESSAGES.noTime }
  // The connector refuses a time within the next minute, which WordPress would publish at once.
  return at < now + 60_000 ? { error: ARTICLE_MESSAGES.pastTime } : { sites, at: new Date(at).toISOString() }
}

/** Why an article cannot be sent yet, or null. */
export function sendProblem(article: Pick<Article, 'title' | 'doc' | 'image'>): string | null {
  if (!article.title) return ARTICLE_MESSAGES.noTitle
  if (!plainTextOfRich(article.doc)) return ARTICLE_MESSAGES.noText
  return article.image?.missing ? ARTICLE_MESSAGES.noImage : null
}
