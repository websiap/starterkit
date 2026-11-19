/** @jsxImportSource react */
import { useState } from 'react'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { RequestError, request } from '@/ui/shared'
import type { ContactSummary } from '../contract'

type Target = Pick<ContactSummary, 'id' | 'display_name' | 'active'>

/**
 * Activate, deactivate, and delete for the contacts page and drawer. Deactivating a contact with a balance asks
 * first (the server answers 409 with `confirm`); deleting always asks. Render `dialogs` once.
 */
export function useContactActions(onDeleted?: (contact: Target) => void) {
  const [confirming, setConfirming] = useState<{ contact: Target; message: string } | null>(null)
  const [deleting, setDeleting] = useState<Target | null>(null)

  async function setActive(contact: Target, active: boolean, confirm = false) {
    await request(`/api/contacts/${contact.id}/active`, 'POST', { active, confirm })
    toast.success(active ? `${contact.display_name} diaktifkan.` : `${contact.display_name} dinonaktifkan.`)
  }

  async function toggle(contact: Target) {
    try {
      await setActive(contact, !contact.active)
    } catch (problem) {
      if (problem instanceof RequestError && (problem.data as { confirm?: boolean }).confirm) setConfirming({ contact, message: problem.message })
      else toast.error(problem instanceof Error ? problem.message : 'Gagal mengubah kontak.')
    }
  }

  const dialogs = <>
    <ConfirmDialog open={confirming !== null} onOpenChange={(open) => { if (!open) setConfirming(null) }} title={`Nonaktifkan ${confirming?.contact.display_name ?? ''}?`}
      description={`${confirming?.message ?? ''} Kontak nonaktif tidak muncul di pilihan transaksi baru, tetapi tetap ada di transaksi lama.`}
      confirmLabel="Nonaktifkan" onConfirm={() => setActive(confirming!.contact, false, true)} />
    <ConfirmDialog open={deleting !== null} onOpenChange={(open) => { if (!open) setDeleting(null) }} title={`Hapus ${deleting?.display_name ?? ''}?`}
      description="Kontak dihapus dari daftar. Tindakan ini tidak bisa dibatalkan." confirmLabel="Hapus" destructive
      onConfirm={async () => { const contact = deleting!; await request(`/api/contacts/${contact.id}`, 'DELETE'); toast.success(`${contact.display_name} dihapus.`); onDeleted?.(contact) }} />
  </>

  return { toggle, remove: setDeleting, dialogs }
}
