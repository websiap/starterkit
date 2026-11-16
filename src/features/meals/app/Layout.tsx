/** @jsxImportSource react */
import type { AreaLayoutProps } from '@/ui/pages'
import { App } from './App'

/** /app: the meal helper (chat plus side pane) in place of the starter's sidebar layout. The SPA has checked the session. */
export default function MealLayout({ user, logout }: AreaLayoutProps) {
  return <App
    user={{ name: user.username, email: user.username }}
    isAdmin={user.role === 'admin'}
    onSignOut={() => { void logout() }}
  />
}
