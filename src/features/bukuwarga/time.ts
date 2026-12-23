import { getSetting } from '@/features/settings/read'
import { todayIn } from '@/ui/period'

/** Today in the community's timezone, `YYYY-MM-DD`. */
export const today = (sql: SqlStorage) => todayIn(getSetting(sql, 'bukuwarga.timezone'))
