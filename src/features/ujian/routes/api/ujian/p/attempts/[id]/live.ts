import { callerOf, socket } from '@/features/ujian/http'

export const access = 'public'
export const GET = socket(async c => { const { login, device } = await callerOf(c); return { 'X-Login': login, 'X-Device': device } })
