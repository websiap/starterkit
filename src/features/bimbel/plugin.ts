// The bimbel plugin (docs/bimbel): its migrations and its Durable Object RPC methods. Logic lives in the files
// imported below; each entry only delegates. Writes run inside the backup write lock (src/server/plugin.ts).
import { definePlugin, read, write, type RpcContext, type RpcOf } from '@/server/plugin'
import { meOf } from './access'
import * as assign from './assign'
import * as attendance from './attendance'
import * as audit from './audit'
import * as autobilling from './autobilling'
import * as balance from './balance'
import * as dashboard from './dashboard'
import * as cash from './cash'
import * as branches from './branches'
import { defaultsOf } from './defaults'
import * as discounts from './discounts'
import { migrations } from './migrations'
import * as enrollments from './enrollments'
import * as invoices from './invoices'
import * as kiosk from './kiosk'
import * as pauses from './pauses'
import * as packages from './packages'
import * as payments from './payments'
import * as programs from './programs'
import * as refills from './refills'
import * as requests from './requests'
import * as rules from './rules'
import * as schedule from './schedule'
import * as staff from './staff'
import * as lessons from './student-attendance'
import * as students from './students'
import * as teachers from './teachers'
import * as transfers from './transfers'

const plugin = definePlugin({
  name: 'bimbel',
  after: ['auth', 'settings'], // migration 0004 reads the saved settings
  migrations,
  rpc: {
    bimbelMe: read(({ sql }: RpcContext, userId: number) => meOf(sql, userId)),

    bimbelDefaults: read(({ sql }: RpcContext, userId: number) => defaultsOf(sql, userId)),

    bimbelDashboard: read(({ sql }: RpcContext, userId: number, branchId: number | null) => dashboard.dashboard(sql, userId, branchId)),

    bimbelBranchList: read(({ sql }: RpcContext, userId: number) => branches.listBranches(sql, userId)),
    bimbelBranchCreate: write(({ sql }: RpcContext, userId: number, input: unknown) => branches.createBranch(sql, userId, input)),
    bimbelBranchUpdate: write(({ sql }: RpcContext, userId: number, id: number, input: unknown) => branches.updateBranch(sql, userId, id, input)),

    bimbelStaffList: read(({ sql }: RpcContext, userId: number, branchId: number | null) => staff.listStaff(sql, userId, branchId)),
    bimbelStaffCreate: write(({ storage, env }: RpcContext, userId: number, input: unknown) => staff.createStaff(storage, env.AUTH_PEPPER, userId, input)),
    bimbelStaffMove: write(({ sql }: RpcContext, userId: number, staffId: number, input: unknown) => staff.moveStaff(sql, userId, staffId, input)),

    bimbelStudentList: read(({ sql }: RpcContext, userId: number, search: string) => students.listStudents(sql, userId, search)),
    bimbelStudentGet: read(({ sql }: RpcContext, userId: number, id: number) => students.getStudent(sql, userId, id)),
    bimbelStudentCard: read(({ sql }: RpcContext, userId: number, id: number) => students.studentCard(sql, userId, id)),
    bimbelStudentRegister: write(({ sql }: RpcContext, userId: number, branchId: number | null, input: unknown) => students.registerStudent(sql, userId, branchId, input)),
    bimbelStudentUpdate: write(({ sql }: RpcContext, userId: number, id: number, input: unknown) => students.updateStudent(sql, userId, id, input)),
    bimbelStudentStatus: write(({ sql }: RpcContext, userId: number, id: number, input: unknown) => students.setStatus(sql, userId, id, input)),
    bimbelStudentArchive: write(({ sql }: RpcContext, userId: number, id: number, archived: boolean) => students.setArchived(sql, userId, id, archived)),
    bimbelPromotionPreview: read(({ sql }: RpcContext, userId: number, branchId: number | null) => students.promotionPreview(sql, userId, branchId)),
    bimbelPromotionRun: write(({ sql }: RpcContext, userId: number, branchId: number | null, input: unknown) => students.promote(sql, userId, branchId, input)),
    bimbelStudentImportPreview: read(({ sql }: RpcContext, userId: number, branchId: number | null, records: unknown) => students.previewImport(sql, userId, branchId, records)),
    bimbelStudentImport: write(({ sql }: RpcContext, userId: number, branchId: number | null, input: unknown) => students.importStudents(sql, userId, branchId, input)),

    bimbelTeacherList: read(({ sql }: RpcContext, userId: number, search: string) => teachers.listTeachers(sql, userId, search)),
    bimbelTeacherGet: read(({ sql }: RpcContext, userId: number, id: number) => teachers.getTeacher(sql, userId, id)),
    bimbelTeacherCreate: write(({ sql }: RpcContext, userId: number, input: unknown) => teachers.createTeacher(sql, userId, input)),
    bimbelTeacherUpdate: write(({ sql }: RpcContext, userId: number, id: number, input: unknown) => teachers.updateTeacher(sql, userId, id, input)),
    bimbelTeacherActive: write(({ sql }: RpcContext, userId: number, id: number, input: unknown) => teachers.setTeacherActive(sql, userId, id, input)),
    bimbelTeacherAccount: write(({ storage, env }: RpcContext, userId: number, id: number, input: unknown) => teachers.createTeacherAccount(storage, env.AUTH_PEPPER, userId, id, input)),
    bimbelTeacherReset: write(({ storage, env }: RpcContext, userId: number, id: number, input: unknown) => teachers.resetTeacherPassword(storage, env.AUTH_PEPPER, userId, id, input)),
    bimbelTeacherImportPreview: read(({ sql }: RpcContext, userId: number, branchId: number | null, records: unknown) => teachers.previewTeacherImport(sql, userId, branchId, records)),
    bimbelTeacherImport: write(({ sql }: RpcContext, userId: number, branchId: number | null, records: unknown) => teachers.importTeachers(sql, userId, branchId, records)),
    bimbelMyStudents: read(({ sql }: RpcContext, userId: number) => teachers.myStudents(sql, userId)),

    bimbelAssign: write(({ sql }: RpcContext, userId: number, studentId: number, input: unknown) => assign.assignStudent(sql, userId, studentId, input)),
    bimbelUnassign: write(({ sql }: RpcContext, userId: number, studentId: number) => assign.unassignStudent(sql, userId, studentId)),
    bimbelAssignBatch: write(({ sql }: RpcContext, userId: number, input: unknown) => assign.batchAssign(sql, userId, input)),
    bimbelAutoPreview: read(({ sql }: RpcContext, userId: number, branchId: number | null) => assign.autoPreview(sql, userId, branchId)),
    bimbelAutoApply: write(({ sql }: RpcContext, userId: number, branchId: number | null, input: unknown) => assign.autoApply(sql, userId, branchId, input)),

    bimbelSessionList: read(({ sql }: RpcContext, userId: number, branchId: number | null, teacherId: number | null) => schedule.listSessions(sql, userId, branchId, teacherId)),
    bimbelMySchedule: read(({ sql }: RpcContext, userId: number) => schedule.mySchedule(sql, userId)),
    bimbelSessionCreate: write(({ sql }: RpcContext, userId: number, branchId: number | null, input: unknown) => schedule.createSession(sql, userId, branchId, input)),
    bimbelSessionUpdate: write(({ sql }: RpcContext, userId: number, id: number, input: unknown) => schedule.updateSession(sql, userId, id, input)),
    bimbelSessionDelete: write(({ sql }: RpcContext, userId: number, id: number) => schedule.deleteSession(sql, userId, id)),
    bimbelLessonDaysSave: write(({ sql }: RpcContext, userId: number, input: unknown) => schedule.saveLessonDays(sql, userId, input)),

    bimbelProgramList: read(({ sql }: RpcContext, userId: number, branchId: number | null) => programs.listPrograms(sql, userId, branchId)),
    bimbelProgramCreate: write(({ sql }: RpcContext, userId: number, input: unknown) => programs.createProgram(sql, userId, input)),
    bimbelProgramUpdate: write(({ sql }: RpcContext, userId: number, id: number, input: unknown) => programs.updateProgram(sql, userId, id, input)),
    bimbelFeeItemCreate: write(({ sql }: RpcContext, userId: number, programId: number, input: unknown) => programs.createItem(sql, userId, programId, input)),
    bimbelFeeItemUpdate: write(({ sql }: RpcContext, userId: number, id: number, input: unknown) => programs.updateItem(sql, userId, id, input)),
    bimbelFeePriceCreate: write(({ sql }: RpcContext, userId: number, itemId: number, input: unknown) => programs.createPrice(sql, userId, itemId, input)),
    bimbelFeePriceUpdate: write(({ sql }: RpcContext, userId: number, id: number, input: unknown) => programs.updatePrice(sql, userId, id, input)),
    bimbelFeePriceDelete: write(({ sql }: RpcContext, userId: number, id: number) => programs.deletePrice(sql, userId, id)),

    bimbelDiscountList: read(({ sql }: RpcContext, userId: number) => discounts.listDiscounts(sql, userId)),
    bimbelDiscountCreate: write(({ sql }: RpcContext, userId: number, input: unknown) => discounts.createDiscount(sql, userId, input)),
    bimbelDiscountUpdate: write(({ sql }: RpcContext, userId: number, id: number, input: unknown) => discounts.updateDiscount(sql, userId, id, input)),
    bimbelDiscountAttach: write(({ sql }: RpcContext, userId: number, feeId: number, input: unknown) => discounts.attachDiscount(sql, userId, feeId, input)),
    bimbelDiscountEnd: write(({ sql }: RpcContext, userId: number, id: number) => discounts.endDiscount(sql, userId, id)),

    bimbelEnroll: write(({ sql }: RpcContext, userId: number, studentId: number, input: unknown) => enrollments.enroll(sql, userId, studentId, input)),
    bimbelEnrollmentStop: write(({ sql }: RpcContext, userId: number, id: number, input: unknown) => enrollments.stopEnrollment(sql, userId, id, input)),
    bimbelEnrollmentPause: write(({ sql }: RpcContext, userId: number, id: number, input: unknown) => pauses.pauseEnrollment(sql, userId, id, input)),
    bimbelEnrollmentResume: write(({ sql }: RpcContext, userId: number, id: number, input: unknown) => pauses.resumeEnrollment(sql, userId, id, input)),
    bimbelRefillOffer: read(({ sql }: RpcContext, userId: number, id: number) => refills.refillOffer(sql, userId, id)),
    bimbelRefill: write(({ sql }: RpcContext, userId: number, id: number, input: unknown) => refills.refill(sql, userId, id, input)),
    bimbelDebtOffer: read(({ sql }: RpcContext, userId: number, id: number) => refills.debtOffer(sql, userId, id)),
    bimbelDebtSettle: write(({ sql }: RpcContext, userId: number, id: number, input: unknown) => refills.settleDebt(sql, userId, id, input)),
    bimbelPriceOffers: read(({ sql }: RpcContext, userId: number, branchId: number | null, bulan: string | null) => enrollments.listOffers(sql, userId, branchId, bulan)),
    bimbelPriceOffersApply: write(({ sql }: RpcContext, userId: number, branchId: number | null, input: unknown) => enrollments.applyOffers(sql, userId, branchId, input)),

    bimbelInvoiceList: read(({ sql }: RpcContext, userId: number, search: string) => invoices.listInvoices(sql, userId, search)),
    bimbelInvoiceGet: read(({ sql }: RpcContext, userId: number, id: number) => invoices.getInvoice(sql, userId, id)),
    bimbelGenerateInvoices: write(({ sql }: RpcContext, userId: number, branchId: number | null, input: unknown) => invoices.generateInvoices(sql, userId, branchId, input)),
    bimbelInvoiceVoid: write(({ sql }: RpcContext, userId: number, id: number, input: unknown) => invoices.voidInvoice(sql, userId, id, input)),
    bimbelInvoicesOpen: read(({ sql }: RpcContext, userId: number, studentId: number) => invoices.openInvoices(sql, userId, studentId)),
    bimbelArrears: read(({ sql }: RpcContext, userId: number, branchId: number | null) => invoices.overdue(sql, userId, branchId)),
    bimbelProgramReport: read(({ sql }: RpcContext, userId: number, branchId: number | null, bulan: string | null) => invoices.programReport(sql, userId, branchId, bulan)),
    bimbelPay: write(({ sql }: RpcContext, userId: number, studentId: number, input: unknown) => payments.pay(sql, userId, studentId, input)),
    bimbelReceiptGet: read(({ sql }: RpcContext, userId: number, id: number) => payments.getReceipt(sql, userId, id)),
    bimbelReceiptPublic: read(({ sql }: RpcContext, token: string) => payments.publicReceipt(sql, token)),
    bimbelReceiptSent: write(({ sql }: RpcContext, userId: number, id: number) => payments.markSent(sql, userId, id)),
    bimbelReceiptVoid: write(({ sql }: RpcContext, userId: number, id: number, input: unknown) => payments.voidReceipt(sql, userId, id, input)),
    bimbelTransferList: read(({ sql }: RpcContext, userId: number, branchId: number | null) => transfers.listTransfers(sql, userId, branchId)),
    bimbelTransferRequests: read(({ sql }: RpcContext, userId: number, branchId: number | null) => requests.listRequests(sql, userId, branchId)),
    bimbelTransferSend: write(({ sql }: RpcContext, userId: number, studentId: number, input: unknown) => requests.sendBill(sql, userId, studentId, input)),
    // A write: it closes a lapsed request that is in the way.
    bimbelTransferFind: write(({ sql }: RpcContext, userId: number, input: unknown) => requests.findRequest(sql, userId, input)),
    bimbelTransferRecord: write(({ sql }: RpcContext, userId: number, id: number, input: unknown) => requests.recordRequest(sql, userId, id, input)),
    bimbelTransferVerify: write(({ sql }: RpcContext, userId: number, id: number) => transfers.verifyTransfer(sql, userId, id)),
    bimbelTransferReject: write(({ sql }: RpcContext, userId: number, id: number, input: unknown) => transfers.rejectTransfer(sql, userId, id, input)),
    bimbelSessionReport: read(({ sql }: RpcContext, userId: number, branchId: number | null) => packages.sessionReport(sql, userId, branchId)),
    bimbelBalanceList: read(({ sql }: RpcContext, userId: number, branchId: number | null) => balance.listBalances(sql, userId, branchId)),
    bimbelBalanceUse: write(({ sql }: RpcContext, userId: number, studentId: number, input: unknown) => balance.useBalance(sql, userId, studentId, input)),
    bimbelBalanceRefund: write(({ sql }: RpcContext, userId: number, studentId: number, input: unknown) => balance.refund(sql, userId, studentId, input)),
    bimbelBalanceUndo: write(({ sql }: RpcContext, userId: number, id: number, input: unknown) => balance.undoEntry(sql, userId, id, input)),
    bimbelCreditNoteCreate: write(({ sql }: RpcContext, userId: number, lineId: number, input: unknown) => balance.creditNote(sql, userId, lineId, input)),
    bimbelCreditNoteVoid: write(({ sql }: RpcContext, userId: number, id: number, input: unknown) => balance.voidCreditNote(sql, userId, id, input)),
    bimbelPaymentRules: read(({ sql }: RpcContext, userId: number) => rules.paymentRules(sql, userId)),
    bimbelPaymentRulesSave: write((ctx: RpcContext, userId: number, input: unknown) => rules.saveRules(ctx, userId, input)),
    bimbelBillingGet: read((ctx: RpcContext, userId: number) => autobilling.billingSettings(ctx, userId)),
    bimbelBillingSave: write((ctx: RpcContext, userId: number, input: unknown) => autobilling.saveBillingSettings(ctx, userId, input)),

    bimbelCashList: read(({ sql }: RpcContext, userId: number, search: string) => cash.listCash(sql, userId, search)),
    bimbelCashCategories: read(({ sql }: RpcContext, userId: number, branchId: number | null) => cash.categories(sql, userId, branchId)),
    bimbelCashCreate: write(({ sql }: RpcContext, userId: number, branchId: number | null, input: unknown) => cash.createCash(sql, userId, branchId, input)),
    bimbelCashUpdate: write(({ sql }: RpcContext, userId: number, id: number, input: unknown) => cash.updateCash(sql, userId, id, input)),
    bimbelCashVoid: write(({ sql }: RpcContext, userId: number, id: number, input: unknown) => cash.voidCash(sql, userId, id, input)),
    bimbelCashReport: read(({ sql }: RpcContext, userId: number, branchId: number | null, bulan: string | null) => cash.report(sql, userId, branchId, bulan)),
    bimbelCashExport: read(({ sql }: RpcContext, userId: number, branchId: number | null, bulan: string | null) => cash.exportCsv(sql, userId, branchId, bulan)),

    bimbelLessonDay: read(({ sql }: RpcContext, userId: number, branchId: number | null, date: string | null) => lessons.lessonDay(sql, userId, branchId, date)),
    bimbelLessonStrip: read(({ sql }: RpcContext, userId: number, branchId: number | null) => lessons.lessonStrip(sql, userId, branchId)),
    bimbelLessonStudents: read(({ sql }: RpcContext, userId: number, branchId: number | null, date: string | null, q: string) => lessons.lessonStudents(sql, userId, branchId, date, q)),
    bimbelLessonSave: write(({ sql }: RpcContext, userId: number, input: unknown) => lessons.saveLesson(sql, userId, input)),
    bimbelLessonChange: write(({ sql }: RpcContext, userId: number, id: number, input: unknown) => lessons.changeLesson(sql, userId, id, input)),
    bimbelLessonDelete: write(({ sql }: RpcContext, userId: number, id: number) => lessons.deleteLesson(sql, userId, id)),

    bimbelScan: write((ctx: RpcContext, userId: number, input: unknown) => attendance.scan(ctx.sql, userId, input)),
    bimbelAttendanceSave: write(({ sql }: RpcContext, userId: number, branchId: number | null, teacherId: number, input: unknown) => attendance.saveAttendance(sql, userId, branchId, teacherId, input)),
    bimbelAttendanceToday: read(({ sql }: RpcContext, userId: number, branchId: number | null) => attendance.todaySummary(sql, userId, branchId)),
    bimbelAttendanceWeek: read(({ sql }: RpcContext, userId: number, branchId: number | null) => attendance.weekSummary(sql, userId, branchId)),
    bimbelAttendanceMonth: read(({ sql }: RpcContext, userId: number, branchId: number | null, bulan: string | null) => attendance.monthSummary(sql, userId, branchId, bulan)),
    bimbelMyAttendance: read(({ sql }: RpcContext, userId: number, bulan: string | null) => attendance.myAttendance(sql, userId, bulan)),

    bimbelKioskPair: write(({ sql }: RpcContext, tokenHash: string, agent: string) => kiosk.pair(sql, tokenHash, agent)),
    bimbelKioskState: write(({ sql }: RpcContext, tokenHash: string) => kiosk.state(sql, tokenHash)),
    bimbelKioskLookup: read(({ sql }: RpcContext, userId: number, code: unknown) => kiosk.lookup(sql, userId, code)),
    bimbelKioskApprove: write(({ sql }: RpcContext, userId: number, input: unknown) => kiosk.approve(sql, userId, input)),
    bimbelKioskRevoke: write(({ sql }: RpcContext, userId: number, id: number) => kiosk.revoke(sql, userId, id)),
    bimbelKioskList: read(({ sql }: RpcContext, userId: number, branchId: number | null) => kiosk.listDevices(sql, userId, branchId)),
    bimbelQrSecretRotate: write(({ sql }: RpcContext, userId: number, branchId: number) => kiosk.rotateSecret(sql, userId, branchId)),

    bimbelAuditList: read(({ sql }: RpcContext, userId: number, search: string) => audit.listAudit(sql, userId, search)),
    bimbelAuditActions: read(({ sql }: RpcContext, userId: number) => audit.auditActions(sql, userId)),
  },
  // The only alarm of the Worker: automatic monthly bills and late fees. The first bimbel write after a deploy or a restore arms it.
  alarm: autobilling.alarm,
  afterWrite: (ctx: RpcContext, method: string) => { if (method.startsWith('bimbel')) void autobilling.ensureAlarm(ctx) },
  // Pending kiosk pairing requests live for minutes; after a restore a screen simply asks for a new code.
  rowlessTables: ['bimbel_kiosk_pairings'],
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
