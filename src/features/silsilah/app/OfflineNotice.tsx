/** @jsxImportSource react */
import { WifiOff } from 'lucide-react'
import { useOnline } from './offline'

/** Shown without a connection: the pages read what was last loaded, and nothing can be changed until it is back. */
export function OfflineNotice() {
  if (useOnline()) return null
  return <div className="flex items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900" role="status">
    <WifiOff aria-hidden="true" className="size-4 shrink-0" />Tidak ada sambungan. Anda membaca salinan terakhir; perubahan baru bisa dibuat setelah tersambung lagi.
  </div>
}
