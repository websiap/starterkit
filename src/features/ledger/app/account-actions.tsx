/** @jsxImportSource react */
import { useState } from 'react'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { RequestError, request } from '@/ui/shared'
import type { Account } from '../contract'

/**
 * Activate, deactivate, and delete for the accounts page and drawer. Deactivating an account with a balance asks
 * first (the server answers 409 with `confirm`); deleting always asks. Render `dialogs` once.
 */
export function useAccountActions(onDeleted?: (account: Account) => void) {
  const [confirming, setConfirming] = useState<{ account: Account; message: string } | null>(null)
  const [deleting, setDeleting] = useState<Account | null>(null)

  async function setActive(account: Account, active: boolean, confirm = false) {
    await request(`/api/ledger/accounts/${account.id}/active`, 'POST', { active, confirm })
    toast.success(active ? `${account.name} diaktifkan.` : `${account.name} dinonaktifkan.`)
  }

  async function toggle(account: Account) {
    try {
      await setActive(account, !account.active)
    } catch (problem) {
      if (problem instanceof RequestError && (problem.data as { confirm?: boolean }).confirm) setConfirming({ account, message: problem.message })
      else toast.error(problem instanceof Error ? problem.message : 'Gagal mengubah akun.')
    }
  }

  const dialogs = <>
    <ConfirmDialog open={confirming !== null} onOpenChange={(open) => { if (!open) setConfirming(null) }} title={`Nonaktifkan ${confirming?.account.name ?? ''}?`}
      description={`${confirming?.message ?? ''} Akun nonaktif tidak bisa dipilih di transaksi baru, tetapi saldonya tetap tampil di laporan.`}
      confirmLabel="Nonaktifkan" onConfirm={() => setActive(confirming!.account, false, true)} />
    <ConfirmDialog open={deleting !== null} onOpenChange={(open) => { if (!open) setDeleting(null) }} title={`Hapus ${deleting?.name ?? ''}?`}
      description="Akun dihapus dari daftar akun. Tindakan ini tidak bisa dibatalkan." confirmLabel="Hapus" destructive
      onConfirm={async () => { const account = deleting!; await request(`/api/ledger/accounts/${account.id}`, 'DELETE'); toast.success(`${account.name} dihapus.`); onDeleted?.(account) }} />
  </>

  return { toggle, remove: setDeleting, dialogs }
}

/** Why an account cannot be deleted, or null when it can. */
export function deleteBlocker(account: Account): string | null {
  if (account.system_key) return 'Akun sistem'
  if (account.entries > 0) return 'Sudah punya transaksi'
  if (account.children > 0) return 'Punya sub-akun'
  return null
}
