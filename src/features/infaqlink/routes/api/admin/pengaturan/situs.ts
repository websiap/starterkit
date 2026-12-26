import { database, input, reply, route } from '@/features/infaqlink/http'
export const POST = route(async c => reply(c, await database(c.env).infaqlinkSaveHosts(c.get('user').id, (await input(c)).hosts)))
