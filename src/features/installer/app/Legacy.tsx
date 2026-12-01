/** @jsxImportSource react */
import { Navigate, useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import type { MyInstallations } from '../contract'

// The pages an app's sheet replaced (`/app/domain`, `/app/kit`, `/app/recover`): old links and bookmarks open the
// matching tab of the app's sheet in /app, or /app itself when the app is not the member's.
export function LegacyRedirect({ tab }: { tab: 'domain' | 'kit' | 'admin' }) {
  const [params] = useSearchParams()
  const installations = useQuery<MyInstallations>({ queryKey: ['/api/installations'] })
  // Wait for a fresh list: the app may have been recorded a moment ago (the link at the end of an install).
  if (installations.isFetching || (!installations.data && !installations.error)) return <Loader2 aria-label="Membuka aplikasi" className="animate-spin" />
  const id = params.get('id')
  const found = installations.data?.installations.find(entry => id ? String(entry.id) === id
    : entry.account_id === params.get('account') && entry.worker_name === params.get('worker'))
  const target = tab === 'kit' && params.get('mode') === 'setup' ? 'admin' : tab
  return <Navigate replace to={found ? `/app?view=${found.id}&tab=${target}` : '/app'} />
}
