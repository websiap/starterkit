// Between this app's records (one shared tree, `Person.photoUrl`) and HERITG's archive model (`AppData` with trees
// and `photoDataUrl`), which the ported `portability.ts` and `heritgArchive.ts` read and write.
import { ARCHIVE_LIMIT_TEXT, MAX_ARCHIVE_BYTES, TransferError } from "../../contract";
import { PHOTO_MAX_BYTES } from "../../photo-file";
import type { FamilyRelationship, Person } from "../../shared/types";
import { exportGedcom, importGedcom, importHeritgBackup, type BackupImportOptions } from "./portability";
import { exportCanonicalHeritgArchive, exportHeritgArchive, HeritgArchivePasswordError, importHeritgArchive } from "./heritgArchive";
import { DEFAULT_EXPORT_PRIVACY_SELECTION, prepareDataForExport, type ExportPrivacySelection } from "./exportPrivacy";
import type { AppData, Person as ArchivePerson, FamilyRelationship as ArchiveRelationship } from "./heritgTypes";

export interface TreeSnapshot {
  title: string;
  people: Person[];
  relationships: FamilyRelationship[];
}

const TREE_ID = "silsilah";

export function toAppData(snapshot: TreeSnapshot, now = new Date().toISOString()): AppData {
  const people: ArchivePerson[] = snapshot.people.map((person) => {
    const { photoUrl, photoKey: _key, isDeceased, version: _version, ...rest } = person;
    return { ...rest, treeId: TREE_ID, ...(isDeceased ? { isDeceased } : {}), ...(photoUrl ? { photoDataUrl: photoUrl } : {}) };
  });
  const relationships: ArchiveRelationship[] = snapshot.relationships.map(({ version: _version, ...rest }) => ({ ...rest, treeId: TREE_ID }));
  return {
    version: 1,
    trees: [{ id: TREE_ID, title: snapshot.title, createdAt: now, updatedAt: now }],
    people,
    relationships,
    selectedTreeId: TREE_ID,
    language: "id",
    relationshipLanguage: "id",
    relationshipTerminology: "id",
    viewports: {}
  };
}

/**
 * The people with their photos as data URLs. Refuses when one is missing: a file that silently lacks a photo looks
 * like a complete copy.
 */
export function attachPhotos(people: Person[], urls: ReadonlyMap<string, string>): Person[] {
  const missing = people.filter((person) => person.photoKey && !urls.has(person.photoKey));
  if (missing.length) {
    const names = missing.slice(0, 3).map((person) => person.displayName).join(", ");
    throw new TransferError(`Berkas tidak dibuat: foto ${names}${missing.length > 3 ? ` dan ${missing.length - 3} orang lain` : ""} tidak bisa dimuat. Periksa sambungan lalu coba lagi. Bila tetap gagal, ganti atau hapus fotonya.`);
  }
  return people.map((person) => (person.photoKey ? { ...person, photoUrl: urls.get(person.photoKey)! } : person));
}

export interface ImportedTree extends TreeSnapshot {
  /** Other trees in the file that were left out: this app keeps one tree. */
  skippedTrees: number;
}

/**
 * Why the tree with its photos does not fit in one file, or null. Asked before any photo is loaded, so it counts every
 * photo at the largest size a photo may have.
 */
export function photoExportTooLarge(people: Person[]): string | null {
  const photos = new Set(people.flatMap((person) => (person.photoKey ? [person.photoKey] : []))).size;
  if (photos * PHOTO_MAX_BYTES + JSON.stringify(people).length <= MAX_ARCHIVE_BYTES) return null;
  return `Silsilah ini berisi ${photos.toLocaleString("id-ID")} foto, terlalu banyak untuk satu berkas .heritg (paling besar ${ARCHIVE_LIMIT_TEXT}). Unduh .heritg tanpa foto, atau kurangi foto.`;
}

/** The tree with the most people from a parsed file, as this app's records. */
export function fromAppData(data: AppData): ImportedTree {
  const sizes = data.trees.map((tree) => ({ tree, count: data.people.filter((person) => person.treeId === tree.id).length }));
  const chosen = sizes.sort((left, right) => right.count - left.count)[0]?.tree;
  if (!chosen) return { title: "", people: [], relationships: [], skippedTrees: 0 };
  const people: Person[] = data.people.filter((person) => person.treeId === chosen.id).map(({ treeId: _tree, photoDataUrl, ...rest }) => ({
    ...rest,
    ...(photoDataUrl ? { photoUrl: photoDataUrl } : {})
  }));
  const relationships: FamilyRelationship[] = data.relationships.filter((item) => item.treeId === chosen.id).map(({ treeId: _tree, ...rest }) => rest);
  return { title: chosen.title, people, relationships, skippedTrees: data.trees.length - 1 };
}

/** The whole tree as a `.heritg` ZIP, sealed with `password` when it is not empty (otherwise a plain ZIP). Photos are included. */
export function exportArchive(snapshot: TreeSnapshot, password: string): Promise<Uint8Array> {
  const data = toAppData(snapshot);
  return password ? exportHeritgArchive(data, TREE_ID, password) : exportCanonicalHeritgArchive(data, TREE_ID);
}

/** The tree as GEDCOM 7 text, with the privacy choices applied. */
export function exportGedcomText(snapshot: TreeSnapshot, privacy: ExportPrivacySelection = DEFAULT_EXPORT_PRIVACY_SELECTION): string {
  return exportGedcom(toAppData(snapshot), TREE_ID, privacy);
}

export const withPrivacy = (snapshot: TreeSnapshot, privacy: ExportPrivacySelection) =>
  prepareDataForExport(toAppData(snapshot), TREE_ID, privacy);

/**
 * Why a file could not be read, for the person who chose it (the parsers' own messages are for developers), and
 * whether to ask for the file's password.
 */
export function importProblem(error: unknown, triedPassword: boolean): { password: boolean; message: string } {
  if (error instanceof TransferError) return { password: false, message: error.message };
  if (error instanceof HeritgArchivePasswordError) return { password: true, message: triedPassword ? "Kata sandi salah, atau berkasnya rusak." : "Berkas ini dikunci. Masukkan kata sandinya." };
  if (error instanceof Error && error.message.includes("early iOS")) return { password: false, message: "Berkas ini dari aplikasi HERITG versi iOS yang lama dan belum bisa dibaca. Ekspor lagi dari HERITG versi terbaru." };
  return { password: false, message: "Berkas ini tidak bisa dibaca. Pilih berkas .heritg, cadangan JSON HERITG, atau GEDCOM yang tidak rusak." };
}

export type ImportKind = "archive" | "backup" | "gedcom";

/** What a file is, from its first bytes: the JSON backup, GEDCOM text, or else an archive (a ZIP, plain or sealed). */
export function importKind(bytes: Uint8Array): ImportKind {
  const head = new TextDecoder().decode(bytes.subarray(0, 32)).replace(/^\uFEFF/, "").trimStart();
  if (head.startsWith("{")) return "backup";
  if (/^0\s+HEAD\b/.test(head)) return "gedcom";
  return "archive";
}

/** Reads a `.heritg` archive (`password` when sealed), the JSON backup, or GEDCOM into this app's records. Nothing is saved. */
export async function readImportFile(bytes: Uint8Array, password = "", options: BackupImportOptions = {}): Promise<ImportedTree> {
  const kind = importKind(bytes);
  if (kind === "archive") return fromAppData(await importHeritgArchive(bytes, password, options));
  const text = new TextDecoder().decode(bytes);
  return fromAppData(kind === "backup" ? importHeritgBackup(text, options) : importGedcom(text, { language: "id", ...options }));
}
