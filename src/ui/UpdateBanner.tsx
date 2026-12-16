/** @jsxImportSource react */
import { useSyncExternalStore } from 'react'
import { Info } from 'lucide-react'
import { Button } from '@/ui/components/button'
import type { UpdateWatcher } from '@/ui/update'
import { t } from '@/locale'

/** Offers to reload once a newer build is live. The next page change reloads anyway (see mountArea). */
export function UpdateBanner({ watcher }: { watcher: UpdateWatcher }) {
  const ready = useSyncExternalStore(watcher.subscribe, watcher.ready)
  if (!ready) return null
  return <div role="status" className="fixed inset-x-3 top-3 z-50 mx-auto flex max-w-md items-center gap-3 rounded-lg border bg-card px-4 py-3 text-sm text-card-foreground shadow-lg">
    <Info className="size-5 shrink-0 text-primary" aria-hidden />
    <div className="min-w-0 flex-1 leading-tight">
      <p className="font-medium">{t('Versi baru tersedia')}</p>
      <p className="text-muted-foreground">{t('Muat ulang agar tampilan & fitur terbaru aktif.')}</p>
    </div>
    <Button size="sm" onClick={() => window.location.reload()}>{t('Muat ulang')}</Button>
  </div>
}
