/** @jsxImportSource react */
import { Navigate } from 'react-router-dom'
import { currentAccess } from '@/features/shopkit/access-client'
import { menuTarget } from '@/features/shopkit/permissions'

/** The sidebar's Apps entry opens its first page, or the first one this staff account may open. */
export default function AppsHome() {
  const target = menuTarget(currentAccess(), '/admin/app')
  return <Navigate to={target === null || target === '/admin/app' ? '/admin/app/checkoutLinks' : target} replace />
}
