import { positiveId } from '../../../../../../contract'
import { onRecord } from '../../../../../../http'

export const POST = onRecord((db, user, id, body) => db.urunjawabMergeTag(user, id, positiveId(body.into)))
