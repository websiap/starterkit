import { scoped } from '@/features/memokit/scoped'

export const GET = scoped('read', c => c.json({ ok: true }))
