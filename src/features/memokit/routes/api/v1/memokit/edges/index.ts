import { scoped } from '@/features/memokit/scoped'
import * as session from '@/features/memokit/routes/api/memokit/edges/index'

export const POST = scoped('write', session.POST)
