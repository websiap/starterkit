import { scoped } from '@/features/memokit/scoped'
import * as session from '@/features/memokit/routes/api/memokit/docs/[slug]'

export const GET = scoped('read', session.GET)
export const PUT = scoped('write', session.PUT)
