import { scoped } from '@/features/memokit/scoped'
import * as session from '@/features/memokit/routes/api/memokit/memories/[id]'

export const GET = scoped('read', session.GET)
export const PATCH = scoped('write', session.PATCH)
export const DELETE = scoped('write', session.DELETE)
