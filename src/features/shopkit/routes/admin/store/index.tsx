/** @jsxImportSource react */
import { Navigate } from 'react-router-dom'
import { currentAccess } from '@/features/shopkit/access-client'
import { menuTarget } from '@/features/shopkit/permissions'

/** The sidebar's Pengaturan entry opens General, or the first store setting page this staff account may open. */
export default function StoreHome() {
  const target = menuTarget(currentAccess(), '/admin/store')
  return <Navigate to={target === null || target === '/admin/store' ? '/admin/store/general' : target} replace />
}
