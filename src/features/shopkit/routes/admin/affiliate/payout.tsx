/** @jsxImportSource react */
import { withAccess } from '@/features/shopkit/admin/RequireAccess'
import { PayoutList } from '@/features/shopkit/admin/PayoutList'

export default withAccess(() => <PayoutList />)
