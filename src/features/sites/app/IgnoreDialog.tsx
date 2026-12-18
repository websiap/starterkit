/** @jsxImportSource react */
import { useState } from 'react'
import { toast } from 'sonner'
import type { IgnoreItem, IgnoreResult } from '@/features/sites/contract'
import { Checkbox } from '@/ui/components/checkbox'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { request } from '@/ui/shared'

// SPEC section 10: setting updates aside. The dashboard only hides them (nothing is sent to a site), so it asks once and
// can be undone from the same lists.

/**
 * Asks before ignoring `items`, for their own sites or for every site. `what` names them in the title ("WooCommerce", "3
 * pembaruan"). `onDone` runs once they are ignored; `onClose` whenever the dialog closes, done or not.
 */
export function IgnoreDialog({ items, what, onDone, onClose }: { items: IgnoreItem[]; what: string; onDone?: () => void; onClose: () => void }) {
  const [everywhere, setEverywhere] = useState(false)
  return <ConfirmDialog open onOpenChange={(open) => { if (!open) onClose() }}
    title={`Abaikan ${what}?`} confirmLabel="Abaikan"
    description="Pembaruan ini hilang dari daftar Pembaruan dan dari hitungan di daftar situs. Versi yang lebih baru muncul lagi. Pengabaian bisa dibatalkan kapan saja."
    onConfirm={async () => {
      const result = await request<IgnoreResult>('/api/updates/ignore', 'POST', { items, everywhere })
      toast.success(result.skipped ? `${result.done} pembaruan diabaikan, ${result.skipped} dilewati karena sudah tidak tersedia.` : `${result.done} pembaruan diabaikan.`)
      onDone?.()
    }}>
    <label className="flex items-center gap-2 text-sm">
      <Checkbox checked={everywhere} onCheckedChange={(value) => setEverywhere(value === true)} />Berlaku untuk semua situs
    </label>
  </ConfirmDialog>
}

/** Shows the versions of `items` again. A version ignored for every site is shown again on every site. */
export async function unignore(items: IgnoreItem[]) {
  try {
    const result = await request<IgnoreResult>('/api/updates/unignore', 'POST', { items })
    toast.success(result.skipped ? `${result.done} pembaruan ditampilkan lagi, ${result.skipped} tidak sedang diabaikan.` : `${result.done} pembaruan ditampilkan lagi.`)
  } catch (error) {
    toast.error(error instanceof Error ? error.message : 'Gagal. Coba lagi.')
  }
}
