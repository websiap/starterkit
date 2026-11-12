import { queryClient, request, RequestError } from '@/ui/shared'
import type { ItemStatus } from '../../contract'

/** How often the kitchen and waiter screens refetch until live notices replace this (step 8). Hidden tabs do not poll. */
export const POLL_MS = 4000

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

export const clock = new Intl.DateTimeFormat('id-ID', { hour: '2-digit', minute: '2-digit' })
export const timeOf = (iso: string | null) => iso ? clock.format(new Date(iso)) : '—'
