import { route } from '@/features/ujian/http'

/** What a proctor does for one participant: `unlock`, `reset`, `minutes` (`{ minutes }`), `submit`. */
export const POST = route(({ c, db, user, id, input, param }) => {
  const attempt = Number(param('attempt')) || 0
  switch (param('action')) {
    case 'unlock': return db.ujianUnlock(user, id, attempt)
    case 'reset': return db.ujianDeviceReset(user, id, attempt)
    case 'minutes': return db.ujianMinutesAdd(user, id, attempt, input.minutes)
    case 'submit': return db.ujianSubmitFor(user, id, attempt)
    default: return c.json({ error: 'Tidak ditemukan.' }, 404)
  }
})
