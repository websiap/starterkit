import { route } from '@/features/ujian/http'

// `?kelas=<group>`, `?pilih=1,2,3`, or everybody.
const ids = (text: string | null) => text === null ? null : text.split(',').map(Number).filter(Number.isSafeInteger)
export const GET = route(({ db, user, search }) => {
  const query = new URLSearchParams(search)
  return db.ujianCards(user, { group: ids(query.get('kelas'))?.[0] ?? null, ids: ids(query.get('pilih')) })
})
