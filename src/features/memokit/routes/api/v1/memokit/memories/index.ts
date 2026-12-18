import { scoped } from '@/features/memokit/scoped'
import * as session from '@/features/memokit/routes/api/memokit/memories/index'

export const GET = scoped('read', session.GET)
export const POST = scoped('write', session.POST)
