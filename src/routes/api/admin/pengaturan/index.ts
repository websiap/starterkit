import { database, input, reply, route } from '@/features/infaq/http'
export const GET = route(async c => c.json(await database(c.env).infaqSettings()))
