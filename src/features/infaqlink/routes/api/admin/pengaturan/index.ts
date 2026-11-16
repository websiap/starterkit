import { database, input, reply, route } from '@/features/infaqlink/http'
export const GET = route(async c => c.json(await database(c.env).infaqlinkInfaqSettings()))
