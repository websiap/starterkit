import { queryClient, request, RequestError } from '@/ui/shared'
import type { ItemStatus } from '../../contract'

/**
 * Moves a line along the state table. `from` is the state the screen showed: if another device got there first the
 * server answers 409, and every query is refetched here so the screen shows what really happened instead of an error
 * that implies nothing changed.
 */
export async function changeItemStatus(outletId: number, item: { id: number; status: ItemStatus }, to: ItemStatus, reason?: string) {
  try {
    await request(`/api/resto/outlets/${outletId}/items/${item.id}/status`, 'POST', { from: item.status, to, ...(reason ? { reason } : {}) })
  } catch (error) {
    if (error instanceof RequestError && error.status === 409) void queryClient.invalidateQueries()
    throw error
  }
}

/** Moves several lines (a kitchen card) to `to` together, all or nothing; a 409 refetches every query, as above. */
export async function advanceItems(outletId: number, items: { id: number; status: ItemStatus }[], to: ItemStatus) {
  try {
    await request(`/api/resto/outlets/${outletId}/items/advance`, 'POST', { to, items: items.map((i) => ({ id: i.id, from: i.status })) })
  } catch (error) {
    if (error instanceof RequestError && error.status === 409) void queryClient.invalidateQueries()
    throw error
  }
}

export const clock = new Intl.DateTimeFormat('id-ID', { hour: '2-digit', minute: '2-digit' })
export const timeOf = (iso: string | null) => iso ? clock.format(new Date(iso)) : '—'
