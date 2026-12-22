/** @jsxImportSource react */
import { Navigate } from 'react-router-dom'
import { currentAccess } from '@/features/shopkit/access-client'
import { menuTarget } from '@/features/shopkit/permissions'

/** The sidebar's PO List entry (every /admin/po/* page highlights it) opens the periods, or the first page this staff account may open. */
export default function PoHome() {
  const target = menuTarget(currentAccess(), '/admin/po')
  return <Navigate to={target === null || target === '/admin/po' ? '/admin/po/list' : target} replace />
}
