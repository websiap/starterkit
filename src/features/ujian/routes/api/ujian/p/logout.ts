import { open, setLogin } from '@/features/ujian/http'

export const access = 'public'
export const POST = open(async ({ c, db, caller }) => {
  setLogin(c, null)
  return db.ujianLogout(caller.login)
})
