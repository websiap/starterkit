import { sessionToken } from '@/features/auth/http'
import { sessionHash } from '@/features/auth/server'
import { socket } from '@/features/ujian/http'

export const GET = socket(async c => ({ 'X-User': String(c.get('user')?.id ?? 0), 'X-Session': await sessionHash(sessionToken(c) ?? null) }))
