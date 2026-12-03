/** @jsxImportSource react */
import { Inbox } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useInboxCounts, useInboxLive } from './live'
import { ProductSwitcher } from './ProductSwitcher'

/**
 * The right end of the staff top bar: the Inbox's unread count (the starter's sidebar has no badge slot) and the
 * product switcher. It also keeps the tab's live socket open.
 */
export function StaffHeader() {
  useInboxLive()
  const { data: counts } = useInboxCounts()
  return <div className="flex items-center gap-2">
    {counts && counts.total > 0 && <Link to="/app" className="flex items-center gap-1.5 rounded-full bg-primary px-2.5 py-1 text-xs font-semibold text-primary-foreground"
      aria-label={`Inbox: ${counts.total} percakapan perlu dibalas`}>
      <Inbox className="size-3.5" aria-hidden="true" />{counts.total}
    </Link>}
    <ProductSwitcher />
  </div>
}
