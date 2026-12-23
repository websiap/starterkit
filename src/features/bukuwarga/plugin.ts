import { definePlugin, read, write, type RpcContext, type RpcOf } from '@/server/plugin'
import * as access from './access'
import * as audit from './audit'
import * as book from './book'
import * as dues from './dues'
import * as houses from './houses'
import { forgetLedger } from './ledger'
import { migrations } from './migrations'
import * as payments from './payments'
import * as staff from './staff'

/** A method that writes: all of it is saved, or (when it throws) none. */
const change = <A extends unknown[], R>(run: (sql: SqlStorage, ...args: A) => R) =>
  write(({ sql, storage }: RpcContext, ...args: A) => {
    try { return storage.transactionSync(() => run(sql, ...args)) } catch (error) { forgetLedger(sql); throw error }
  })
/** Writes that leave the ledger (ledger.ts) right: they do not change dues or houses, or they refresh it themselves. Every other write drops it. */
const KEEPS_LEDGER = new Set(['bukuwargaPay', 'bukuwargaPaymentVoid', 'bukuwargaStaffSet', 'bukuwargaHouseCode',
  'bukuwargaEntryCreate', 'bukuwargaEntryVoid', 'bukuwargaOpeningSet', 'bukuwargaCategorySave', 'bukuwargaMonthClose', 'bukuwargaMonthReopen'])

const plugin = definePlugin({
  name: 'bukuwarga',
  after: ['auth', 'settings'],
  migrations,
  rowlessTables: ['bukuwarga_house_sessions'],
  rpc: {
    bukuwargaMe: read(({ sql }: RpcContext, userId: number) => access.me(sql, userId)),
    bukuwargaAuditList: read(({ sql }: RpcContext, userId: number, search: string) => audit.listAudit(sql, userId, search)),
    bukuwargaStaffList: read(({ sql }: RpcContext, userId: number) => staff.listStaff(sql, userId)),
    bukuwargaStaffSet: change(staff.setStaff),

    bukuwargaHouseList: read(({ sql }: RpcContext, userId: number, search: string) => houses.listHouses(sql, userId, search)),
    bukuwargaHouseGet: read(({ sql }: RpcContext, userId: number, id: number) => houses.getHouse(sql, userId, id)),
    bukuwargaHouseCreate: change(houses.createHouse),
    bukuwargaHouseUpdate: change(houses.updateHouse),
    bukuwargaHouseArchive: change(houses.archiveHouse),
    bukuwargaHouseDelete: change(houses.deleteHouse),
    bukuwargaHouseCode: change(houses.replaceCode),
    bukuwargaHouseImportPreview: read(({ sql }: RpcContext, userId: number, records: unknown) => houses.previewImport(sql, userId, records)),
    bukuwargaHouseImport: change(houses.importHouses),

    bukuwargaDuesTypeList: read(({ sql }: RpcContext, userId: number) => dues.listTypes(sql, userId)),
    bukuwargaDuesTypeCreate: change(dues.createType),
    bukuwargaDuesTypeUpdate: change(dues.updateType),
    bukuwargaDuesTypeDelete: change(dues.deleteType),
    bukuwargaDuesRateSet: change(dues.setRate),
    bukuwargaDuesRateDelete: change(dues.deleteRate),
    bukuwargaExemptionSave: change(dues.saveExemption),
    bukuwargaExemptionDelete: change(dues.deleteExemption),
    bukuwargaHouseBilling: change(dues.setHouseBilling),
    bukuwargaHouseDues: read(({ sql }: RpcContext, userId: number, id: number) => dues.houseDues(sql, userId, id)),
    bukuwargaDuesGrid: read(({ sql }: RpcContext, userId: number, search: string) => dues.duesGrid(sql, userId, search)),

    bukuwargaPay: change(payments.pay),
    bukuwargaPaymentVoid: change(payments.voidPayment),
    bukuwargaPaymentList: read(({ sql }: RpcContext, userId: number, search: string) => payments.listPayments(sql, userId, search)),
    bukuwargaReceipt: read(({ sql }: RpcContext, token: string) => payments.receipt(sql, token)),

    bukuwargaCash: read(({ sql }: RpcContext, userId: number) => book.summary(sql, userId)),
    bukuwargaEntryList: read(({ sql }: RpcContext, userId: number, search: string) => book.listEntries(sql, userId, search)),
    bukuwargaEntryCreate: change(book.createEntry),
    bukuwargaEntryVoid: change(book.voidEntry),
    bukuwargaOpeningSet: change(book.setOpeningBalance),
    bukuwargaCategoryList: read(({ sql }: RpcContext, userId: number) => book.listCategories(sql, userId)),
    bukuwargaCategorySave: change(book.saveCategory),
    bukuwargaReport: read(({ sql }: RpcContext, userId: number, month: string) => book.report(sql, userId, month)),
    bukuwargaMonthClose: change(book.closeMonth),
    bukuwargaMonthReopen: change(book.reopenMonth),
  },
  afterWrite: ({ sql }, method) => { if (method.startsWith('bukuwarga') && !KEEPS_LEDGER.has(method)) forgetLedger(sql) },
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
