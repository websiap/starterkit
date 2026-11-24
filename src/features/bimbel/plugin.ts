// The bimbel plugin (docs/bimbel): its migrations and its Durable Object RPC methods. Logic lives in the files
// imported below; each entry only delegates. Writes run inside the backup write lock (src/server/plugin.ts).
import { definePlugin, read, write, type RpcContext, type RpcOf } from '@/server/plugin'
import { meOf } from './access'
import * as audit from './audit'
import * as branches from './branches'
import { migrations } from './migrations'
import * as staff from './staff'

const plugin = definePlugin({
  name: 'bimbel',
  after: ['auth'],
  migrations,
  rpc: {
    bimbelMe: read(({ sql }: RpcContext, userId: number) => meOf(sql, userId)),

    bimbelBranchList: read(({ sql }: RpcContext, userId: number) => branches.listBranches(sql, userId)),
    bimbelBranchCreate: write(({ sql }: RpcContext, userId: number, input: unknown) => branches.createBranch(sql, userId, input)),
    bimbelBranchUpdate: write(({ sql }: RpcContext, userId: number, id: number, input: unknown) => branches.updateBranch(sql, userId, id, input)),

    bimbelStaffList: read(({ sql }: RpcContext, userId: number, branchId: number | null) => staff.listStaff(sql, userId, branchId)),
    bimbelStaffCreate: write(({ storage, env }: RpcContext, userId: number, input: unknown) => staff.createStaff(storage, env.AUTH_PEPPER, userId, input)),
    bimbelStaffMove: write(({ sql }: RpcContext, userId: number, staffId: number, input: unknown) => staff.moveStaff(sql, userId, staffId, input)),

    bimbelAuditList: read(({ sql }: RpcContext, userId: number, search: string) => audit.listAudit(sql, userId, search)),
    bimbelAuditActions: read(({ sql }: RpcContext, userId: number) => audit.auditActions(sql, userId)),
  },
  // Pending kiosk pairing requests live for minutes; after a restore a screen simply asks for a new code.
  rowlessTables: ['bimbel_kiosk_pairings'],
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
