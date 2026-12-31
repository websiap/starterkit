// The schoolpay plugin (docs/school-payment): its migrations and its Durable Object RPC methods. Logic lives in the
// files imported below; each entry only delegates. Writes run inside the backup write lock (src/server/plugin.ts).
import { definePlugin, read, write, type RpcContext, type RpcOf } from '@/server/plugin'
import { meOf } from './access'
import * as audit from './audit'
import * as cashier from './cashier'
import * as invoices from './invoices'
import * as masters from './masters'
import { migrations } from './migrations'
import * as onboarding from './onboarding'
import * as portal from './portal'
import * as preparation from './preparation'
import * as reports from './reports'
import * as savings from './savings'
import * as scholarships from './scholarships'
import * as staff from './staff'
import * as students from './students'
import * as types from './types'

const plugin = definePlugin({
  name: 'schoolpay',
  after: ['auth'],
  migrations,
  rpc: {
    schoolpayMe: read(({ sql }: RpcContext, userId: number) => meOf(sql, userId)),

    schoolpayOnboarding: read(({ sql }: RpcContext, userId: number) => onboarding.onboardingOf(sql, userId)),
    schoolpayOnboardingFinish: write(({ sql }: RpcContext, userId: number) => onboarding.finishOnboarding(sql, userId)),
    schoolpayOnboardingHide: write(({ sql }: RpcContext, userId: number) => onboarding.hideSetup(sql, userId)),
    schoolpayDemoStart: write(({ storage, env }: RpcContext, userId: number, token: string | null, input: unknown) => onboarding.startDemo(storage, env.AUTH_PEPPER, userId, token, input)),
    schoolpayDemoBatch: write(({ sql }: RpcContext, userId: number, input: unknown) => onboarding.demoBatch(sql, userId, input)),
    schoolpayDemoFinish: write(({ sql }: RpcContext, userId: number) => onboarding.finishDemo(sql, userId)),
    schoolpayReset: write(({ storage, env }: RpcContext, userId: number, token: string | null, input: unknown) => onboarding.resetSchool(storage, env.AUTH_PEPPER, userId, token, input)),

    schoolpayYearList: read(({ sql }: RpcContext, userId: number) => masters.listYears(sql, userId)),
    schoolpayYearCreate: write(({ sql }: RpcContext, userId: number, input: unknown) => masters.createYear(sql, userId, input)),
    schoolpayYearActivate: write(({ sql }: RpcContext, userId: number, id: number) => masters.activateYear(sql, userId, id)),
    schoolpayYearDelete: write(({ sql }: RpcContext, userId: number, id: number) => masters.deleteYear(sql, userId, id)),

    schoolpayClassList: read(({ sql }: RpcContext, userId: number, yearId: number | null) => masters.listClasses(sql, userId, yearId)),
    schoolpayClassCreate: write(({ sql }: RpcContext, userId: number, yearId: number | null, input: unknown) => masters.createClass(sql, userId, yearId, input)),
    schoolpayClassCreateMany: write(({ sql }: RpcContext, userId: number, yearId: number | null, input: unknown) => masters.createClasses(sql, userId, yearId, input)),
    schoolpayClassUpdate: write(({ sql }: RpcContext, userId: number, id: number, input: unknown) => masters.updateClass(sql, userId, id, input)),
    schoolpayClassCopy: write(({ sql }: RpcContext, userId: number, yearId: number | null, classIds: number[] | null) => masters.copyClasses(sql, userId, yearId, classIds)),
    schoolpayClassDelete: write(({ sql }: RpcContext, userId: number, id: number) => masters.deleteClass(sql, userId, id)),

    schoolpayMethodList: read(({ sql }: RpcContext, userId: number) => masters.listMethods(sql, userId)),
    schoolpayMethodCreate: write(({ sql }: RpcContext, userId: number, input: unknown) => masters.createMethod(sql, userId, input)),
    schoolpayMethodUpdate: write(({ sql }: RpcContext, userId: number, id: number, input: unknown) => masters.updateMethod(sql, userId, id, input)),

    schoolpayCashierList: read(({ sql }: RpcContext, userId: number) => staff.listCashiers(sql, userId)),
    schoolpayCashierAdd: write(({ storage, env }: RpcContext, userId: number, input: unknown) => staff.addCashier(storage, env.AUTH_PEPPER, userId, input)),
    schoolpayCashierRemove: write(({ sql }: RpcContext, userId: number, memberId: number) => staff.removeCashier(sql, userId, memberId)),

    schoolpayStudentList: read(({ sql }: RpcContext, userId: number, search: string) => students.listStudents(sql, userId, search)),
    schoolpayStudentCreate: write(({ sql }: RpcContext, userId: number, input: unknown) => students.createStudent(sql, userId, input)),
    schoolpayStudentUpdate: write(({ sql }: RpcContext, userId: number, id: number, input: unknown) => students.updateStudent(sql, userId, id, input)),
    schoolpayStudentStatus: write(({ sql }: RpcContext, userId: number, id: number, input: unknown) => students.setStatus(sql, userId, id, input)),
    schoolpayStudentArchive: write(({ sql }: RpcContext, userId: number, id: number, input: unknown) => students.setArchived(sql, userId, id, input)),
    schoolpayStudentImportPreview: read(({ sql }: RpcContext, userId: number, records: unknown, yearId: number | null) => students.previewImport(sql, userId, records, yearId)),
    schoolpayStudentImport: write(({ sql }: RpcContext, userId: number, records: unknown, yearId: number | null) => students.importStudents(sql, userId, records, yearId)),
    schoolpayPromotionPreview: read(({ sql }: RpcContext, userId: number, classId: number) => students.promotionPreview(sql, userId, classId)),
    schoolpayPromote: write(({ sql }: RpcContext, userId: number, input: unknown) => students.promote(sql, userId, input)),
    schoolpayPromoteClasses: write(({ sql }: RpcContext, userId: number, input: unknown) => students.promoteClasses(sql, userId, input)),

    schoolpayTypeList: read(({ sql }: RpcContext, userId: number, yearId: number | null) => types.listTypes(sql, userId, yearId)),
    schoolpayTypeCreate: write(({ sql }: RpcContext, userId: number, yearId: number | null, input: unknown) => types.createType(sql, userId, yearId, input)),
    schoolpayTypeUpdate: write(({ sql }: RpcContext, userId: number, id: number, input: unknown) => types.updateType(sql, userId, id, input)),
    schoolpayTypeDelete: write(({ sql }: RpcContext, userId: number, id: number) => types.deleteType(sql, userId, id)),
    schoolpayTypeCopy: write(({ sql }: RpcContext, userId: number, yearId: number | null, typeIds: unknown, tariffs: unknown) => types.copyTypes(sql, userId, yearId, typeIds, tariffs)),
    schoolpayTypeInvoices: read(({ sql }: RpcContext, userId: number, id: number, search: string) => invoices.typeInvoices(sql, userId, id, search)),

    schoolpayInvoicePreview: read(({ sql }: RpcContext, userId: number, input: unknown) => invoices.previewGenerate(sql, userId, input)),
    schoolpayInvoiceGenerateYear: write(({ sql }: RpcContext, userId: number, yearId: number) => invoices.generateYear(sql, userId, yearId, true)),
    schoolpayInvoiceGenerate: write(({ sql }: RpcContext, userId: number, input: unknown) => invoices.generateInvoices(sql, userId, input)),
    schoolpayTariffPreview: read(({ sql }: RpcContext, userId: number, input: unknown) => invoices.previewTariffChange(sql, userId, input)),
    schoolpayTariffApply: write(({ sql }: RpcContext, userId: number, input: unknown) => invoices.applyTariffChange(sql, userId, input)),
    schoolpayInvoiceLines: write(({ sql }: RpcContext, userId: number, id: number, input: unknown) => invoices.editInvoiceLines(sql, userId, id, input)),
    schoolpayInvoiceCancel: write(({ sql }: RpcContext, userId: number, id: number, input: unknown) => invoices.cancelInvoice(sql, userId, id, input)),
    schoolpayStudentInvoiceMissing: write(({ sql }: RpcContext, userId: number, id: number, input: unknown) => invoices.invoiceStudent(sql, userId, id, input)),
    schoolpayStudentInvoices: read(({ sql }: RpcContext, userId: number, id: number) => invoices.studentInvoices(sql, userId, id)),
    schoolpayLinePayments: read(({ sql }: RpcContext, userId: number, lineId: number) => invoices.linePayments(sql, userId, lineId)),

    schoolpayCashierStudent: read(({ sql }: RpcContext, userId: number, studentId: number) => cashier.cashierStudent(sql, userId, studentId)),
    schoolpayPay: write(({ sql }: RpcContext, userId: number, input: unknown) => cashier.pay(sql, userId, input)),
    schoolpayPaymentList: read(({ sql }: RpcContext, userId: number, search: string) => cashier.listTransactions(sql, userId, search)),
    schoolpayReceipt: read(({ sql }: RpcContext, userId: number, id: number) => cashier.getReceipt(sql, userId, id)),
    schoolpayReceiptPublic: read(({ sql }: RpcContext, token: string) => cashier.publicReceipt(sql, token)),
    schoolpayPaymentVoid: write(({ sql }: RpcContext, userId: number, id: number, input: unknown) => cashier.voidTransaction(sql, userId, id, input)),
    schoolpayPaymentPrinted: write(({ sql }: RpcContext, userId: number, id: number) => cashier.receiptPrinted(sql, userId, id)),

    schoolpayStudentSavings: read(({ sql }: RpcContext, userId: number, studentId: number, from: string | null, to: string | null) => savings.studentSavings(sql, userId, studentId, from, to)),
    schoolpaySavingsCreate: write(({ sql }: RpcContext, userId: number, input: unknown) => savings.recordSavings(sql, userId, input)),
    schoolpaySavingsVoid: write(({ sql }: RpcContext, userId: number, id: number, input: unknown) => savings.voidSavings(sql, userId, id, input)),
    schoolpaySavingsPrinted: write(({ sql }: RpcContext, userId: number, id: number) => savings.savingsPrinted(sql, userId, id)),

    schoolpayScholarshipCopy: write(({ sql }: RpcContext, userId: number, yearId: number | null, items: unknown) => scholarships.copyScholarships(sql, userId, yearId, items)),
    schoolpayScholarshipCopyPreview: read(({ sql }: RpcContext, userId: number, yearId: number | null) => scholarships.scholarshipCopyPreview(sql, userId, yearId)),
    schoolpayScholarshipCategoryList: read(({ sql }: RpcContext, userId: number) => scholarships.listCategories(sql, userId)),
    schoolpayScholarshipCategoryCreate: write(({ sql }: RpcContext, userId: number, input: unknown) => scholarships.createCategory(sql, userId, input)),
    schoolpayScholarshipCategoryUpdate: write(({ sql }: RpcContext, userId: number, id: number, input: unknown) => scholarships.updateCategory(sql, userId, id, input)),
    schoolpayScholarshipCategoryDelete: write(({ sql }: RpcContext, userId: number, id: number) => scholarships.deleteCategory(sql, userId, id)),
    schoolpayScholarshipList: read(({ sql }: RpcContext, userId: number, search: string) => scholarships.listScholarships(sql, userId, search)),
    schoolpayScholarshipCreate: write(({ sql }: RpcContext, userId: number, input: unknown) => scholarships.createScholarship(sql, userId, input)),
    schoolpayScholarshipGet: read(({ sql }: RpcContext, userId: number, id: number) => scholarships.getScholarship(sql, userId, id)),
    schoolpayScholarshipUpdate: write(({ sql }: RpcContext, userId: number, id: number, input: unknown) => scholarships.updateScholarship(sql, userId, id, input)),
    schoolpayScholarshipDelete: write(({ sql }: RpcContext, userId: number, id: number) => scholarships.deleteScholarship(sql, userId, id)),
    schoolpayScholarshipPreview: read(({ sql }: RpcContext, userId: number, input: unknown) => scholarships.previewScholarship(sql, userId, input)),
    schoolpayScholarshipRecap: read(({ sql }: RpcContext, userId: number, yearId: number | null) => scholarships.scholarshipRecap(sql, userId, yearId)),
    schoolpayScholarshipImportPreview: read(({ sql }: RpcContext, userId: number, records: unknown) => scholarships.previewScholarshipImport(sql, userId, records)),
    schoolpayScholarshipImport: write(({ sql }: RpcContext, userId: number, records: unknown) => scholarships.importScholarships(sql, userId, records)),

    schoolpayDailyCash: read(({ sql }: RpcContext, userId: number, date: string | null) => reports.dailyCash(sql, userId, date)),
    schoolpayArrears: read(({ sql }: RpcContext, userId: number, yearId: number | null, month: number | null, classId: number | null) => reports.arrears(sql, userId, yearId, month, classId)),
    schoolpaySavingsBalances: read(({ sql }: RpcContext, userId: number) => reports.savingsBalances(sql, userId)),
    schoolpayPreparation: read(({ sql }: RpcContext, userId: number) => preparation.preparation(sql, userId)),
    schoolpayDashboard: read(({ sql }: RpcContext, userId: number) => reports.dashboard(sql, userId)),

    schoolpayGuardianList: read(({ sql }: RpcContext, userId: number, studentId: number) => portal.listGuardians(sql, userId, studentId)),
    schoolpayGuardianAdd: write(({ storage, env }: RpcContext, userId: number, studentId: number, input: unknown) => portal.addGuardian(storage, env.AUTH_PEPPER, userId, studentId, input)),
    schoolpayGuardianRemove: write(({ sql }: RpcContext, userId: number, studentId: number, memberId: number) => portal.removeGuardian(sql, userId, studentId, memberId)),
    schoolpayPortalChildren: read(({ sql }: RpcContext, userId: number) => portal.guardianChildren(sql, userId)),
    schoolpayPortalStudent: read(({ sql }: RpcContext, userId: number, studentId: number) => portal.guardianStudent(sql, userId, studentId)),
    schoolpayRequestCreate: write(({ sql }: RpcContext, userId: number, input: unknown, proof: { key: string; type: string; size: number }) => portal.createRequest(sql, userId, input, proof)),
    schoolpayRequestList: read(({ sql }: RpcContext, userId: number, search: string) => portal.listRequests(sql, userId, search)),
    schoolpayRequestGet: read(({ sql }: RpcContext, userId: number, id: number) => portal.getRequest(sql, userId, id)),
    schoolpayRequestProof: read(({ sql }: RpcContext, userId: number, id: number) => portal.requestProof(sql, userId, id)),
    schoolpayRequestApprove: write(({ sql }: RpcContext, userId: number, id: number) => portal.approveRequest(sql, userId, id)),
    schoolpayRequestReject: write(({ sql }: RpcContext, userId: number, id: number, input: unknown) => portal.rejectRequest(sql, userId, id, input)),
    schoolpayRequestCancel: write(({ sql }: RpcContext, userId: number, id: number) => portal.cancelRequest(sql, userId, id)),

    schoolpayAuditList: read(({ sql }: RpcContext, userId: number, search: string) => audit.listAudit(sql, userId, search)),
    schoolpayAuditActions: read(({ sql }: RpcContext, userId: number) => audit.auditActions(sql, userId)),
  },
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
