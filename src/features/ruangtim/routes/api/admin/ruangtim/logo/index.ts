import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { LOGO_SIZES, type LogoName } from '../../../../../contract'
import { answer, userIdOf } from '../../../../../http'
import { logoKey } from '../../../../../logo'

// Removes the company logo: the app goes back to the default icon (uploading is logo/upload.ts).
export const DELETE: Handler<Env> = async c => {
  const result = await database(c.env).ruangtimSetLogo(userIdOf(c), 0)
  if ('error' in result) return answer(c, result)
  await c.env.FILES.delete(Object.keys(LOGO_SIZES).map(name => logoKey(name as LogoName)))
  return answer(c, result)
}
