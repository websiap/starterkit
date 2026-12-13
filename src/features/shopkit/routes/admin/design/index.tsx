/** @jsxImportSource react */
import { Navigate } from 'react-router-dom'
import { currentAccess } from '@/features/shopkit/access-client'
import { menuTarget } from '@/features/shopkit/permissions'

/** The sidebar's Tampilan entry opens its first page, or the first one this staff account may open. */
export default function DesignHome() {
  const target = menuTarget(currentAccess(), '/admin/design')
  return <Navigate to={target === null || target === '/admin/design' ? '/admin/design/page' : target} replace />
}
