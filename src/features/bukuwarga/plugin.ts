import { definePlugin, read, write, type RpcContext, type RpcOf } from '@/server/plugin'
import * as access from './access'
import * as audit from './audit'
import * as book from './book'
import * as dues from './dues'
import * as files from './files'
import * as home from './home'
import * as houses from './houses'
import * as letters from './letters'
import * as link from './link'
import { forgetLedger } from './ledger'
import { migrations } from './migrations'
import * as news from './news'
import * as payments from './payments'
import * as proofs from './proofs'
import * as ronda from './ronda'
import * as staff from './staff'

/** A method that writes: all of it is saved, or (when it throws) none. */
const change = <A extends unknown[], R>(run: (sql: SqlStorage, ...args: A) => R) =>
  write(({ sql, storage }: RpcContext, ...args: A) => {
    try { return storage.transactionSync(() => run(sql, ...args)) } catch (error) { forgetLedger(sql); throw error }
  })
/** Writes that leave the ledger (ledger.ts) right: they do not change dues or houses, or they refresh it themselves. Every other write drops it. */
const KEEPS_LEDGER = new Set(['bukuwargaPay', 'bukuwargaPaymentVoid', 'bukuwargaStaffSet', 'bukuwargaHouseCode',
  'bukuwargaEntryCreate', 'bukuwargaEntryVoid', 'bukuwargaOpeningSet', 'bukuwargaCategorySave', 'bukuwargaMonthClose', 'bukuwargaMonthReopen',
  'bukuwargaHouseBilled', 'bukuwargaLinkSave', 'bukuwargaLinkReplace', 'bukuwargaHouseLogin', 'bukuwargaHouseLogout',
  'bukuwargaEntryPhoto', 'bukuwargaProofSend', 'bukuwargaProofApprove', 'bukuwargaProofReject',
  'bukuwargaAnnouncementSave', 'bukuwargaAnnouncementDelete', 'bukuwargaEventSave', 'bukuwargaEventDelete',
  'bukuwargaLetterCreate', 'bukuwargaLetterRequest', 'bukuwargaLetterApprove', 'bukuwargaLetterReject', 'bukuwargaSignatureSet', 'bukuwargaSignatureRemove',
  'bukuwargaRondaSave', 'bukuwargaRondaDelete', 'bukuwargaRondaAttend', 'bukuwargaSetupSkip'])
/** Writes of a visitor, which change nothing the link shows. */
const KEEPS_LINK = new Set(['bukuwargaHouseLogin', 'bukuwargaHouseLogout', 'bukuwargaProofSend', 'bukuwargaLetterRequest'])

const plugin = definePlugin({
  name: 'bukuwarga',
  after: ['auth', 'settings'],
  migrations,
  rowlessTables: ['bukuwarga_house_sessions', 'bukuwarga_attempts'],
  rpc: {
    bukuwargaMe: read(({ sql }: RpcContext, userId: number) => access.me(sql, userId)),
    bukuwargaHome: read(({ sql }: RpcContext, userId: number) => home.home(sql, userId)),
    bukuwargaSetupSkip: change(home.skipSetup),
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

    bukuwargaBilling: read(({ sql }: RpcContext, userId: number) => link.billing(sql, userId)),
    bukuwargaHouseBilled: change(link.houseBilled),
    bukuwargaLinkGet: read(({ sql }: RpcContext, userId: number) => link.getLink(sql, userId)),
    bukuwargaLinkSave: change(link.saveLink),
    bukuwargaLinkReplace: change(link.replaceLink),
    bukuwargaLinkPage: read(({ sql }: RpcContext, token: string) => link.linkPage(sql, token)),
    bukuwargaHouseLogin: change(link.houseLogin),
    bukuwargaHouseLogout: change(link.houseLogout),
    bukuwargaHouseView: read(({ sql }: RpcContext, token: string, session: string) => link.houseView(sql, token, session)),

    bukuwargaFile: read(({ sql }: RpcContext, userId: number, id: number) => files.fileFor(sql, userId, id)),
    bukuwargaHouseFile: read(({ sql }: RpcContext, token: string, session: string, of: 'proof' | 'letter', id: number) => files.fileForHouse(sql, token, session, of, id)),
    bukuwargaFilesUnknown: read(({ sql }: RpcContext, keys: string[]) => files.unknownKeys(sql, keys)),
    bukuwargaEntryPhoto: change(files.setEntryPhoto),
    bukuwargaProofSend: change(proofs.sendProof),
    bukuwargaProofList: read(({ sql }: RpcContext, userId: number, search: string, done: boolean) => proofs.listProofs(sql, userId, search, done)),
    bukuwargaProofApprove: change(proofs.approveProof),
    bukuwargaProofReject: change(proofs.rejectProof),

    bukuwargaAnnouncementList: read(({ sql }: RpcContext, userId: number) => news.listAnnouncements(sql, userId)),
    bukuwargaAnnouncementSave: change(news.saveAnnouncement),
    bukuwargaAnnouncementDelete: change(news.deleteAnnouncement),
    bukuwargaEventList: read(({ sql }: RpcContext, userId: number) => news.listEvents(sql, userId)),
    bukuwargaEventSave: change(news.saveEvent),
    bukuwargaEventDelete: change(news.deleteEvent),

    bukuwargaLetterList: read(({ sql }: RpcContext, userId: number, search: string) => letters.listLetters(sql, userId, search)),
    bukuwargaLetterCreate: change(letters.createLetter),
    bukuwargaLetterRequest: change(letters.requestLetter),
    bukuwargaLetterApprove: change(letters.approveLetter),
    bukuwargaLetterReject: change(letters.rejectLetter),
    bukuwargaLetterGet: read(({ sql }: RpcContext, userId: number, id: number) => letters.getLetter(sql, userId, id)),
    bukuwargaHouseLetter: read(({ sql }: RpcContext, token: string, session: string, id: number) => letters.houseLetter(sql, token, session, id)),
    bukuwargaSignatureGet: read(({ sql }: RpcContext, userId: number) => letters.getSignature(sql, userId)),
    bukuwargaSignatureSet: change(letters.setSignature),
    bukuwargaSignatureRemove: change(letters.removeSignature),

    bukuwargaRondaList: read(({ sql }: RpcContext, userId: number) => ronda.listRonda(sql, userId)),
    bukuwargaRondaSave: change(ronda.saveGroup),
    bukuwargaRondaDelete: change(ronda.deleteGroup),
    bukuwargaRondaNight: read(({ sql }: RpcContext, userId: number, id: number, date: string) => ronda.night(sql, userId, id, date)),
    bukuwargaRondaAttend: change(ronda.attend),
    bukuwargaRondaRecap: read(({ sql }: RpcContext, userId: number, from: string, to: string) => ronda.recap(sql, userId, from, to)),
  },
  afterWrite: ({ sql }, method) => {
    // Any other write may change what the link shows, the settings too.
    if (!KEEPS_LINK.has(method)) link.forgetLinkPage(sql)
    if (method.startsWith('bukuwarga') && !KEEPS_LEDGER.has(method)) forgetLedger(sql)
  },
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
