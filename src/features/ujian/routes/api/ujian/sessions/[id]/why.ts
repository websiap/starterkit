import { route } from '@/features/ujian/http'

export const GET = route(({ c, db, user, id }) => db.ujianSessionWhy(user, id, c.req.query('number') ?? ''))
