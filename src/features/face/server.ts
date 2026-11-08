import type { Failure } from '@/features/common/contract'
import { FACE_MATCH_THRESHOLD, faceDistance, parseDescriptor } from './contract'

// Runs inside the AbsensiDb Durable Object. The stored descriptor never leaves this file: no query that returns data to a client
// selects it, and an enrolled face can only be replaced by an admin resetting it first.

export function isEnrolled(sql: SqlStorage, userId: number): boolean {
  return sql.exec('SELECT 1 FROM face_profiles WHERE user_id = ?', userId).toArray().length > 0
}

/** The employee registers their own face. Only once: a second registration needs an admin reset (otherwise a taken-over account could swap the face). */
export function enrollFace(sql: SqlStorage, userId: number, descriptor: number[]): { enrolled: true } | Failure {
  if (!sql.exec('SELECT 1 FROM employees WHERE user_id = ?', userId).toArray().length) return { error: 'Akun Anda belum terdaftar sebagai karyawan. Hubungi admin.', status: 403 }
  if (isEnrolled(sql, userId)) return { error: 'Wajah Anda sudah terdaftar. Minta admin mereset untuk mendaftar ulang.', status: 409 }
  sql.exec('INSERT INTO face_profiles (user_id, descriptor) VALUES (?, ?)', userId, JSON.stringify(descriptor))
  return { enrolled: true }
}

/** Admin: forget an employee's face so they can register again. */
export function resetFace(sql: SqlStorage, userId: number): { reset: true } | Failure {
  return sql.exec('DELETE FROM face_profiles WHERE user_id = ? RETURNING user_id', userId).toArray().length
    ? { reset: true }
    : { error: 'Karyawan itu belum mendaftarkan wajah.', status: 404 }
}

/** Compares the descriptor a punch carries with the enrolled one. Returns the distance, or why it was refused. */
export function verifyFace(sql: SqlStorage, userId: number, given: unknown): { distance: number } | Failure {
  const row = sql.exec<{ descriptor: string }>('SELECT descriptor FROM face_profiles WHERE user_id = ?', userId).toArray()[0]
  if (!row) return { error: 'Wajah Anda belum terdaftar. Daftarkan wajah di menu Akun terlebih dahulu.', status: 403 }
  const descriptor = parseDescriptor(given)
  if (!descriptor) return { error: 'Verifikasi wajah wajib. Pastikan satu wajah terlihat jelas di foto.', status: 400 }
  const distance = faceDistance(JSON.parse(row.descriptor) as number[], descriptor)
  return distance > FACE_MATCH_THRESHOLD ? { error: 'Verifikasi wajah gagal: wajah tidak cocok dengan yang terdaftar.', status: 403 } : { distance }
}
