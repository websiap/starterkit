/** @jsxImportSource react */
import { useOutletContext } from 'react-router-dom'
import type { Workspace } from '@/ui/shared'

// The administrator dashboard: operations, queues and finance totals (phases 2–7). A greeting until then.
export default function Dashboard() {
  const { user } = useOutletContext<Workspace>()
  return <div className="space-y-1">
    <h1 className="text-2xl font-semibold tracking-tight">Dashboard</h1>
    <p className="text-sm text-muted-foreground">Halo, {user.display_name || user.username}.</p>
  </div>
}
