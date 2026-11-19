/** @jsxImportSource react */
import { useState } from 'react'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { request } from '@/ui/shared'
import type { ItemSummary } from '../contract'

type Target = Pick<ItemSummary, 'id' | 'name' | 'active'>

/** Activate, deactivate, and delete for the items page and drawer. Deleting always asks. Render `dialogs` once. */
export function useItemActions(onDeleted?: (item: Target) => void) {
  const [deleting, setDeleting] = useState<Target | null>(null)

  async function toggle(item: Target) {
    try {
      await request(`/api/items/${item.id}/active`, 'POST', { active: !item.active })
      toast.success(item.active ? `${item.name} dinonaktifkan.` : `${item.name} diaktifkan.`)
    } catch (problem) {
      toast.error(problem instanceof Error ? problem.message : 'Gagal mengubah barang.')
    }
  }

  const dialogs = <ConfirmDialog open={deleting !== null} onOpenChange={(open) => { if (!open) setDeleting(null) }} title={`Hapus ${deleting?.name ?? ''}?`}
    description="Barang dihapus dari daftar. Tindakan ini tidak bisa dibatalkan." confirmLabel="Hapus" destructive
    onConfirm={async () => { const item = deleting!; await request(`/api/items/${item.id}`, 'DELETE'); toast.success(`${item.name} dihapus.`); onDeleted?.(item) }} />

  return { toggle, remove: setDeleting, dialogs }
}
