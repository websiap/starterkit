import { scoped } from '@/features/memokit/scoped'
import * as session from '@/features/memokit/routes/api/memokit/recall'

export const POST = scoped('read', session.POST)
