import { getSetting } from '@/features/settings/read'
import { endDayOf, type Settings } from './contract'

/** The attendance settings in one object. Reads SQLite directly: no cache, and a default when nothing valid is saved. */
export function getSettings(sql: SqlStorage): Settings {
  return {
    late_tolerance_min: getSetting(sql, 'attendance.lateToleranceMin'),
    // The settings engine only saves a value that is one of the declared options, which are the TIMEZONES.
    timezone: getSetting(sql, 'attendance.timezone') as Settings['timezone'],
    allow_photo_upload: getSetting(sql, 'attendance.allowPhotoUpload'),
    require_face: getSetting(sql, 'attendance.requireFace'),
    allow_outside: getSetting(sql, 'attendance.allowOutside'),
    period_end_day: endDayOf(getSetting(sql, 'attendance.periodEndDay')),
  }
}
