import { scoped } from '@/features/memokit/scoped'
import * as session from '@/features/memokit/routes/api/memokit/search'

export const POST = scoped('read', session.POST)
