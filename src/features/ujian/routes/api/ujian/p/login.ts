import { isError } from '@/features/ujian/contract'
import { newSecret, open, setLogin } from '@/features/ujian/http'
import { sessionHash } from '@/features/auth/server'

export const access = 'public'
export const POST = open(async ({ c, db, input }) => {
  const token = newSecret(), result = await db.ujianLogin(input.number, input.pin, (await sessionHash(token))!)
  if (isError(result)) return result
  setLogin(c, token)
  return { ok: true }
})
