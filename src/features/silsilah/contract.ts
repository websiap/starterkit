// Shared by the server and the pages: no React, Hono, or database imports.
import { PHOTO_MAX_BYTES } from './photo-file'
import type { FamilyRelationship, Person } from './shared/types'

/** Who is calling, from the session (the route fills it; nothing from the request body). */
export type Actor = { id: number; name: string; admin: boolean }

export type SilsilahError = { error: string; status: 400 | 403 | 404 | 409 }
export const isError = (value: unknown): value is SilsilahError =>
  typeof value === 'object' && value !== null && 'error' in value && 'status' in value

export const MESSAGES = {
  forbidden: 'Kamu hanya bisa melihat silsilah ini.',
  adminOnly: 'Hanya admin yang bisa melakukan ini.',
  personMissing: 'Orang tidak ditemukan.',
  relationshipMissing: 'Hubungan tidak ditemukan.',
  duplicate: 'Hubungan ini sudah ada.',
} as const

export const conflictMessage = (name: string | null) => `Data ini baru saja diubah oleh ${name ?? 'anggota lain'}. Muat ulang untuk melihat perubahannya.`

export type TreeData = { revision: number; people: Person[]; relationships: FamilyRelationship[] }

export type ChangeAction = 'create' | 'update' | 'delete' | 'import'
export type ChangeEntity = 'person' | 'relationship' | 'tree'
export type Change = { id: number; at: string; userId: number | null; userName: string; action: ChangeAction; entity: ChangeEntity; entityId: string | null; summary: string; undone: boolean }
export type ChangesPage = { changes: Change[]; nextCursor: number | null }

export type PersonDetail = { person: Person; relationships: FamilyRelationship[]; changes: Change[] }

/** What a person write returns: the saved records and the tree revision after the write. */
export type PersonWrite = { person: Person; relationships: FamilyRelationship[]; revision: number }
export type RelationshipWrite = { relationship: FamilyRelationship; revision: number }
export type DeleteResult = { deleted: true; revision: number }

export type AccessInfo = { canEdit: boolean; personId: string | null }
export type AccessRow = AccessInfo & { userId: number; username: string; role: 'admin' | 'member'; active: boolean }

/** A row of the people list. */
export type PersonListRow = { id: string; name: string; gender: 'female' | 'male' | 'unspecified'; deceased: number; photo_key: string | null; birth_date: string | null; birth_date_precision: 'exact' | 'month' | 'year'; city: string }

/**
 * The limits of one import, and of one chunk of it. The Free plan allows 100,000 rows written a day for the whole
 * Cloudflare account; 3,000 people with 6,000 relationships write 72,000 into an empty tree and 81,000 in a replace.
 */
export const IMPORT_LIMITS = { people: 3_000, relationships: 6_000, chunk: 500 } as const

/**
 * About how many rows an import writes (measured: 6 a person, 9 a relationship, 9 a photo, 1 for each record it
 * replaces). Past the day's 100,000, the whole account stops writing, sign-in included, until 00:00 UTC.
 */
export const importRows = (file: { people: number; relationships: number; photos: number }, replaced = 0) =>
  6 * file.people + 9 * (file.relationships + file.photos) + replaced
export const IMPORT_ROWS_WARN = 80_000

/** Why a file of this size is not imported, or null. */
export function importTooLarge(people: number, relationships: number): string | null {
  if (people <= IMPORT_LIMITS.people && relationships <= IMPORT_LIMITS.relationships) return null
  const number = (value: number) => value.toLocaleString('id-ID')
  return `Berkas ini berisi ${number(people)} orang dan ${number(relationships)} hubungan. Sekali impor paling banyak ${number(IMPORT_LIMITS.people)} orang dan ${number(IMPORT_LIMITS.relationships)} hubungan, supaya tidak melewati jatah harian paket gratis Cloudflare. Tidak ada yang diubah.`
}
/**
 * The largest file the page writes or reads: every person an import takes with a photo of the largest size, and 16 KB of
 * text each. It is also the bound on what a ZIP may unpack to.
 */
export const MAX_ARCHIVE_BYTES = IMPORT_LIMITS.people * (PHOTO_MAX_BYTES + 16 * 1024)
/** A larger file may not open in the original HERITG app, whose limit this was. */
export const HERITG_APP_BYTES = 32 * 1024 * 1024
export const ARCHIVE_LIMIT_TEXT = `${Math.floor(MAX_ARCHIVE_BYTES / (1024 * 1024))} MB`

/** An export or import problem whose message is written for the person, so the page may show it. */
export class TransferError extends Error {}

export type ImportStaged = { staged: { people: number; relationships: number } }
export type ImportDone = { imported: { people: number; relationships: number }; revision: number }

export type ExportData = { title: string; people: Person[]; relationships: FamilyRelationship[] }

export type UndoResult = { undone: string[]; revision: number }

export type DuplicateSide = { id: string; displayName: string; gender: 'female' | 'male' | 'unspecified'; birthDate: string | null; birthDatePrecision: 'exact' | 'month' | 'year'; deathDate: string | null; city: string; relationships: number; version: number; photoKey: string | null }
export type DuplicatePair = { score: number; a: DuplicateSide; b: DuplicateSide }
export type MergeResult = { person: Person; moved: number; skipped: number; revision: number }

export type Share = { id: string; label: string; createdAt: string; expiresAt: string; createdBy: string; revoked: boolean; showLiving: boolean }
export const SHARE_MAX_DAYS = 90
/**
 * One line of a shared page: a name, and the years only for someone who has died. On a link that hides them, the "name"
 * of a living person is how they are related to someone who has died.
 */
export type SharedName = { id: string; name: string; years: string | null }
export type SharedIndex = { title: string; total: number; people: SharedName[]; expiresAt: string }
export type SharedPerson = { title: string; expiresAt: string; person: SharedName; parents: SharedName[]; partners: SharedName[]; formerPartners: SharedName[]; children: SharedName[]; siblings: SharedName[] }
