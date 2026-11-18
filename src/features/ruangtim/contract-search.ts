// Types and limits of search (phase 4). Shared by the route, the server, and the browser. Pure.
import type { SearchKind } from './search-schema'

export const SEARCH_LIMITS = {
  /** Words of a query (more are ignored). */
  words: 8,
  query: 200,
  /** Hits on the results page; the top bar asks for fewer. */
  page: 50,
  /** Candidates read from the index before access checks. */
  candidates: 300,
  snippetWords: 14,
} as const

export const SEARCH_KIND_LABELS: Record<SearchKind, string> = {
  room: 'Ruang', card: 'Tugas', checklist_item: 'Item ceklis', comment: 'Komentar', post: 'Pengumuman', doc: 'Dokumen', event: 'Jadwal',
  checkin: 'Pertanyaan', checkin_answer: 'Jawaban', message: 'Pesan', file: 'Berkas',
}

/** One result. `snippet` marks matched words with \u0002 … \u0003. */
export type SearchHit = {
  kind: SearchKind
  id: number
  title: string
  /** What it is inside ("Komentar", "Ceklis di “Denah”"). */
  where: string | null
  snippet: string
  link: string
  roomId: number | null
  roomName: string | null
}

export type SearchPage = { hits: SearchHit[]; more: boolean }
