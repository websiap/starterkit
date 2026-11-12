import { database, input, reply, route } from '@/features/infaq/http'
export const POST = route(async c => reply(c, await database(c.env).saveBrandSettings(c.get('user').id, await input(c))))
