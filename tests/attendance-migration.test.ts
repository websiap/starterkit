import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { applyMigrations, migrations } from '@/server/migrations'

const BEFORE = migrations.slice(0, migrations.findIndex((m) => m.name === 'absensi_0005_corrections'))

describe('absensi_0005_corrections (rebuilds attendance)', () => {
  it('keeps every attendance row, work report, and link, and then allows rows without a GPS fix', async () => {
    await runInDurableObject(env.DB.get(env.DB.idFromName(crypto.randomUUID())), async (_, state) => {
      const { storage } = state
      const sql = storage.sql
      // Rewind to a database that has applied everything up to 0004 and holds real data.
      await storage.deleteAll()
      applyMigrations(storage, BEFORE)
      sql.exec("INSERT INTO users (username, password_hash, role, must_change_password, active, created_at) VALUES ('uone', 'x', 'member', 0, 1, '2026-01-01T00:00:00.000Z'), ('utwo', 'x', 'member', 0, 1, '2026-01-01T00:00:00.000Z')")
      sql.exec(`INSERT INTO attendance (user_id, date, check_in_at, check_in_lat, check_in_lng, check_in_photo, late, check_out_at, check_out_lat, check_out_lng, check_out_photo)
        VALUES (1, '2026-11-09', '2026-11-09T01:00:00.000Z', -6.2, 106.8, 'attendance/a.jpg', 1, '2026-11-09T09:00:00.000Z', -6.21, 106.81, 'attendance/b.jpg'),
               (1, '2026-11-10', '2026-11-10T01:00:00.000Z', -6.2, 106.8, 'attendance/c.jpg', 0, NULL, NULL, NULL, NULL),
               (2, '2026-11-09', '2026-11-09T02:00:00.000Z', -6.2, 106.8, 'attendance/d.jpg', 0, NULL, NULL, NULL, NULL)`)
      sql.exec("INSERT INTO work_reports (attendance_id, kind, photo, note) VALUES (1, 'start', 'report/a.jpg', 'awal'), (1, 'end', 'report/b.jpg', 'akhir'), (3, 'start', 'report/c.jpg', '')")

      applyMigrations(storage) // the whole list, including 0005

      expect(sql.exec('SELECT id, user_id, date, check_in_lat, check_in_photo, late, check_out_at, check_out_photo FROM attendance ORDER BY id').toArray()).toEqual([
        { id: 1, user_id: 1, date: '2026-11-09', check_in_lat: -6.2, check_in_photo: 'attendance/a.jpg', late: 1, check_out_at: '2026-11-09T09:00:00.000Z', check_out_photo: 'attendance/b.jpg' },
        { id: 2, user_id: 1, date: '2026-11-10', check_in_lat: -6.2, check_in_photo: 'attendance/c.jpg', late: 0, check_out_at: null, check_out_photo: null },
        { id: 3, user_id: 2, date: '2026-11-09', check_in_lat: -6.2, check_in_photo: 'attendance/d.jpg', late: 0, check_out_at: null, check_out_photo: null },
      ])
      expect(sql.exec('SELECT attendance_id, kind, photo, note FROM work_reports ORDER BY id').toArray()).toEqual([
        { attendance_id: 1, kind: 'start', photo: 'report/a.jpg', note: 'awal' },
        { attendance_id: 1, kind: 'end', photo: 'report/b.jpg', note: 'akhir' },
        { attendance_id: 3, kind: 'start', photo: 'report/c.jpg', note: '' },
      ])
      expect(sql.exec('PRAGMA foreign_key_check').toArray()).toEqual([])
      expect(sql.exec("SELECT name FROM sqlite_master WHERE name IN ('work_reports_old', 'attendance_new')").toArray()).toEqual([])

      // New rows continue the numbering, may lack a fix, and the unique rule and the cascade still hold.
      const id = sql.exec<{ id: number }>("INSERT INTO attendance (user_id, date, check_in_at, late, corrected_by, corrected_at) VALUES (2, '2026-11-11', '2026-11-11T01:00:00.000Z', 0, 1, '2026-11-12T00:00:00.000Z') RETURNING id").one().id
      expect(id).toBeGreaterThan(3)
      expect(() => sql.exec("INSERT INTO attendance (user_id, date, check_in_at, late) VALUES (2, '2026-11-11', '2026-11-11T02:00:00.000Z', 0)")).toThrow()
      sql.exec('DELETE FROM attendance WHERE id = 1')
      expect(sql.exec('SELECT count(*) AS n FROM work_reports WHERE attendance_id = 1').one().n).toBe(0)
      expect(sql.exec('SELECT count(*) AS n FROM work_reports').one().n).toBe(1)
    })
  })
})
