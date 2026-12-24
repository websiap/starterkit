import { fail } from '../../../../../contract'
import { onRecord } from '../../../../../http'

export const PUT = onRecord(async (db, user, id, { value }) =>
  value === 1 || value === 0 || value === -1 ? db.urunjawabVote(user, id, value) : fail('Input tidak valid.'))
