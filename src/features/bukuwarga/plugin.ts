import { definePlugin, read, write, type RpcContext, type RpcOf } from '@/server/plugin'
import * as access from './access'
import * as audit from './audit'
import * as houses from './houses'
import { migrations } from './migrations'
import * as staff from './staff'

const plugin = definePlugin({
  name: 'bukuwarga',
  after: ['auth', 'settings'],
  migrations,
  rowlessTables: ['bukuwarga_house_sessions'],
  rpc: {
    bukuwargaMe: read(({ sql }: RpcContext, userId: number) => access.me(sql, userId)),
    bukuwargaAuditList: read(({ sql }: RpcContext, userId: number, search: string) => audit.listAudit(sql, userId, search)),
    bukuwargaStaffList: read(({ sql }: RpcContext, userId: number) => staff.listStaff(sql, userId)),
    bukuwargaStaffSet: write(({ sql }: RpcContext, userId: number, memberId: number, input: unknown) => staff.setStaff(sql, userId, memberId, input)),

    bukuwargaHouseList: read(({ sql }: RpcContext, userId: number, search: string) => houses.listHouses(sql, userId, search)),
    bukuwargaHouseGet: read(({ sql }: RpcContext, userId: number, id: number) => houses.getHouse(sql, userId, id)),
    bukuwargaHouseCreate: write(({ sql }: RpcContext, userId: number, input: unknown) => houses.createHouse(sql, userId, input)),
    bukuwargaHouseUpdate: write(({ sql }: RpcContext, userId: number, id: number, input: unknown) => houses.updateHouse(sql, userId, id, input)),
    bukuwargaHouseArchive: write(({ sql }: RpcContext, userId: number, id: number, archived: boolean) => houses.archiveHouse(sql, userId, id, archived)),
    bukuwargaHouseDelete: write(({ sql }: RpcContext, userId: number, id: number) => houses.deleteHouse(sql, userId, id)),
    bukuwargaHouseCode: write(({ sql }: RpcContext, userId: number, id: number) => houses.replaceCode(sql, userId, id)),
    bukuwargaHouseImportPreview: read(({ sql }: RpcContext, userId: number, records: unknown) => houses.previewImport(sql, userId, records)),
    bukuwargaHouseImport: write(({ sql }: RpcContext, userId: number, records: unknown) => houses.importHouses(sql, userId, records)),
  },
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
