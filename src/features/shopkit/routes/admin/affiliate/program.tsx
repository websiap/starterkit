/** @jsxImportSource react */
import { withAccess } from '@/features/shopkit/admin/RequireAccess'
import { AffiliateSettings } from '@/features/shopkit/admin/AffiliateSettings'

export default withAccess(() => <AffiliateSettings area="program" />)
