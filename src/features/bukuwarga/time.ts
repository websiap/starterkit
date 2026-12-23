import { getSetting } from '@/features/settings/read'
import { todayIn } from '@/ui/period'

/** The community's day of a stored time (`…Z`). */
export const localDate = (sql: SqlStorage, at: string) => todayIn(getSetting(sql, 'bukuwarga.timezone'), new Date(at))

/** Today in the community's timezone, `YYYY-MM-DD`. */
export const today = (sql: SqlStorage) => todayIn(getSetting(sql, 'bukuwarga.timezone'))
