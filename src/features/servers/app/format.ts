import type { Server } from '@/features/servers/contract'

const dateTime = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
export const formatDateTime = (value: string | number) => dateTime.format(new Date(value))

/** "Online", "Offline sejak …", or "Belum terpasang". */
export function statusLabel(server: Server) {
  if (!server.enrolled) return 'Belum terpasang'
  if (server.online) return 'Online'
  return server.last_seen ? `Offline sejak ${formatDateTime(server.last_seen)}` : 'Offline'
}
