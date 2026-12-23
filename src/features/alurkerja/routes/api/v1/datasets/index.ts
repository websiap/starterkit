import { api, shown } from '@/features/alurkerja/api'
import { dataSetSummary } from '@/features/alurkerja/views'

export const GET = api('read', async (_c, db, { userId }) =>
  shown(await db.alurkerjaListDataSets(userId), (data) => ({ dataSets: data.dataSets.map(dataSetSummary) })))
