import { definePlugin, read, steps, write, type RpcContext, type RpcOf } from '@/server/plugin'
import type { BulkOrderInput, OrderMailKind, EventDesign, TicketDesignInput, OrganizerDesignInput, QuestionInput, PromoInput, CapacityGroupInput, TaxFeeInput, BulkDateAction, DashboardPeriod, EventPeriod, EventReportId, OrganizerReportId, ReportRange, CategoryInput, CheckinListInput, ContactInput, DateTicketSetting, CreateEventInput, DateInput, DetailsInput, ManualOrderInput, RefundTarget, EventPatch, EventStatus, EventTab, LocationInput, PaymentMethod, ReserveInput, TicketInput } from './contract'
import type { RecurrenceRule } from './recurrence'
import type { Answers } from './answers'
import * as attendees from './attendees'
import * as checkin from './checkin'
import * as checkout from './checkout'
import * as dates from './dates'
import * as changes from './date-changes'
import * as refunds from './refunds'
import { announceRefund } from './refund-notice'
import { duitkuReady } from './duitku'
import * as payments from './payments'
import * as reports from './reports'
import * as taxes from './taxes'
import * as groups from './groups'
import * as promos from './promos'
import * as questions from './questions'
import * as bulk from './bulk-orders'
import * as design from './design'
import * as mails from './mails'
import type { MailTemplate } from './mail-templates'
import * as events from './events'
import * as orders from './orders'
import * as tickets from './tickets'
import { migrations } from './schema'
import { invalidateEventCache } from './cache'

// Event management (docs/event/SPEC.md): the organizer's workspace at /app, the public organizer and event pages,
// checkout, and check-in. Migrations are named `event_*` and RPC methods start with `event`.
const plugin = definePlugin({
  name: 'event',
  after: ['auth', 'settings'],
  migrations,
  rowlessTables: ['event_rate', 'event_checkin_sessions'],
  // Asks Duitku about overdue transactions, expires overdue orders, sends emails, and waits for the next deadline.
  alarm: (ctx) => payments.runAlarm(ctx),
  // Any write may have queued an email or changed public event/ticket state.
  afterWrite: ({ storage, sql }) => {
    invalidateEventCache(sql)
    void payments.scheduleMail(storage).catch((error: unknown) => console.error('Mail scheduling failed', error))
  },
  // Order pages keep a socket open to hear about payments; they ping, and the runtime answers without waking the object.
  init: ({ state }) => state.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong')),
  // Order pages hear about payments; check-in screens about check-ins on their list.
  fetch: ({ state, sql }, request) => {
    const path = new URL(request.url).pathname
    if (/^\/api\/publik\/pesanan\/[^/]+\/status$/.test(path)) return payments.openOrderSocket(state, sql, request)
    if (/^\/api\/publik\/checkin\/[^/]+\/live$/.test(path)) return checkin.openCheckinSocket(state, sql, request)
    return null
  },
  webSocketMessage: () => {},
  webSocketClose: (_ctx, socket, code) => { try { socket.close(code === 1005 ? 1000 : code) } catch { /* closed */ } },
  // Duitku's payment callback: a form post from Duitku's servers, checked by its signature.
  serverApi: { prefix: '/api/webhook/duitku' },
  rpc: {
    eventList: read(({ sql }: RpcContext, tab: EventTab, q: string) => events.listEvents(sql, tab, q)),
    eventGet: read(({ sql, env }: RpcContext, id: number) => events.getEvent(sql, id, undefined, duitkuReady(sql, env))),
    eventCreate: write(({ sql }: RpcContext, input: CreateEventInput) => events.createEvent(sql, input)),
    eventUpdate: write(({ sql, storage, state }: RpcContext, id: number, patch: EventPatch, by: changes.By) => {
      const result = storage.transactionSync(() => events.updateEvent(sql, id, patch, by))
      if (patch.move) payments.notifyAllOrders(state)
      return result
    }),
    eventSetStatus: write(({ sql }: RpcContext, id: number, status: EventStatus) => events.setEventStatus(sql, id, status)),
    eventDuplicate: write(({ sql }: RpcContext, id: number) => events.duplicateEvent(sql, id)),
    eventDelete: write(({ sql }: RpcContext, id: number) => events.deleteEvent(sql, id)),

    eventLocations: read(({ sql }: RpcContext) => events.listLocations(sql)),
    eventSaveLocation: write(({ sql }: RpcContext, input: LocationInput, id?: number) => events.saveLocation(sql, input, id)),
    eventDeleteLocation: write(({ sql }: RpcContext, id: number) => events.deleteLocation(sql, id)),

    eventCapacityGroups: read(({ sql }: RpcContext, eventId: number) => groups.listGroups(sql, eventId)),
    eventSaveCapacityGroup: write(({ sql }: RpcContext, eventId: number, input: CapacityGroupInput, groupId?: number) => groups.saveGroup(sql, eventId, input, groupId)),
    eventDeleteCapacityGroup: write(({ sql }: RpcContext, eventId: number, groupId: number) => groups.deleteGroup(sql, eventId, groupId)),
    eventPromoCodes: read(({ sql }: RpcContext, eventId: number) => promos.listPromos(sql, eventId)),
    eventSavePromo: write(({ sql }: RpcContext, eventId: number, input: PromoInput, promoId?: number) => promos.savePromo(sql, eventId, input, promoId)),
    eventDeletePromo: write(({ sql }: RpcContext, eventId: number, promoId: number) => promos.deletePromo(sql, eventId, promoId)),
    eventQuestions: read(({ sql }: RpcContext, eventId: number) => questions.eventExists(sql, eventId) ? questions.listQuestions(sql, eventId) : null),
    eventSaveQuestion: write(({ sql }: RpcContext, eventId: number, input: QuestionInput, questionId?: number) => questions.saveQuestion(sql, eventId, input, questionId)),
    eventDuplicateQuestion: write(({ sql }: RpcContext, eventId: number, questionId: number) => questions.duplicateQuestion(sql, eventId, questionId)),
    eventDeleteQuestion: write(({ sql }: RpcContext, eventId: number, questionId: number) => questions.deleteQuestion(sql, eventId, questionId)),
    eventSortQuestions: write(({ sql }: RpcContext, eventId: number, ids: number[]) => questions.sortQuestions(sql, eventId, ids)),
    eventEditAnswers: write(({ sql }: RpcContext, eventId: number, orderId: number | null, attendeeId: number | null, answers: Answers) => questions.editAnswers(sql, eventId, orderId, attendeeId, answers)),
    eventSaveDesign: write(({ sql }: RpcContext, eventId: number, input: EventDesign) => design.saveDesign(sql, eventId, input)),
    eventSetCover: write(({ sql }: RpcContext, eventId: number, key: string | null) => design.setCover(sql, eventId, key)),
    eventSaveTicketDesign: write(({ sql }: RpcContext, eventId: number, input: TicketDesignInput) => design.saveTicketDesign(sql, eventId, input)),
    eventSetTicketLogo: write(({ sql }: RpcContext, eventId: number, key: string | null) => design.setTicketLogo(sql, eventId, key)),
    eventTicketSample: read(({ sql }: RpcContext, slug: string, draft: TicketDesignInput | null) => design.ticketSample(sql, slug, draft)),
    eventAddGalleryImage: write(({ sql }: RpcContext, eventId: number, key: string) => design.addGalleryImage(sql, eventId, key)),
    eventRemoveImage: write(({ sql }: RpcContext, eventId: number, key: string) => design.removeEventImage(sql, eventId, key)),
    eventMedia: read(({ sql }: RpcContext, eventId: number) => design.eventMedia(sql, eventId)),
    eventOrganizerDesign: read(({ sql }: RpcContext) => design.organizerDesign(sql)),
    eventSaveOrganizerDesign: write(({ sql }: RpcContext, input: OrganizerDesignInput) => design.saveOrganizerDesign(sql, input)),
    eventSetOrganizerImage: write(({ sql }: RpcContext, kind: 'logo' | 'cover', key: string | null) => design.setOrganizerImage(sql, kind, key)),
    eventRemoveOrganizerImage: write(({ sql }: RpcContext, key: string) => design.removeOrganizerImage(sql, key)),
    eventUnusedMedia: read(({ sql }: RpcContext, keys: string[]) => design.unusedMedia(sql, keys)),
    eventTaxFees: read(({ sql }: RpcContext) => taxes.listTaxFees(sql)),
    eventSaveTaxFee: write(({ sql }: RpcContext, input: TaxFeeInput, id?: number) => taxes.saveTaxFee(sql, input, id)),
    eventDeleteTaxFee: write(({ sql }: RpcContext, id: number) => taxes.deleteTaxFee(sql, id)),

    eventDates: read(({ sql }: RpcContext, eventId: number) => dates.listDates(sql, eventId)),
    eventSaveSchedule: write(({ sql }: RpcContext, eventId: number, rule: RecurrenceRule) => dates.saveSchedule(sql, eventId, rule)),
    eventAddDate: write(({ sql }: RpcContext, eventId: number, input: DateInput) => dates.addDate(sql, eventId, input)),
    eventUpdateDate: write(({ sql, storage, state }: RpcContext, eventId: number, dateId: number, input: DateInput, by: changes.By) => {
      const result = storage.transactionSync(() => dates.updateDate(sql, eventId, dateId, input, by))
      if (input.move) payments.notifyAllOrders(state)
      return result
    }),
    eventDeleteDate: write(({ sql }: RpcContext, eventId: number, dateId: number) => dates.deleteDate(sql, eventId, dateId)),
    eventDateTickets: read(({ sql }: RpcContext, eventId: number, dateId: number) => dates.dateTickets(sql, eventId, dateId)),
    eventSaveDateTickets: write(({ sql }: RpcContext, eventId: number, dateId: number, settings: DateTicketSetting[]) => dates.saveDateTickets(sql, eventId, dateId, settings)),
    eventBulkDates: write(({ sql, storage, state }: RpcContext, eventId: number, ids: number[], change: BulkDateAction, by: changes.By) => {
      const result = storage.transactionSync(() => dates.bulkUpdateDates(sql, eventId, ids, change, by))
      if (change.action === 'cancel' || ('move' in change && change.move)) payments.notifyAllOrders(state)
      return result
    }),
    eventDateImpact: read(({ sql }: RpcContext, eventId: number, ids: number[]) => changes.dateImpact(sql, eventId, ids)),
    eventDateChanges: read(({ sql }: RpcContext, eventId: number) => changes.changesToTell(sql, eventId)),
    eventSetContacted: write(({ sql }: RpcContext, eventId: number, changeId: number, orderId: number, contacted: boolean, actor: string) => changes.setContacted(sql, eventId, changeId, orderId, contacted, actor)),
    eventChangeContacts: read(({ sql }: RpcContext, eventId: number, changeId: number) => changes.changeContacts(sql, eventId, changeId)),

    eventTickets: read(({ sql }: RpcContext, eventId: number) => tickets.listTickets(sql, eventId)),
    eventSaveTicket: write(({ sql }: RpcContext, eventId: number, input: TicketInput, ticketId?: number) => tickets.saveTicket(sql, eventId, input, ticketId)),
    eventDuplicateTicket: write(({ sql }: RpcContext, eventId: number, ticketId: number) => tickets.duplicateTicket(sql, eventId, ticketId)),
    eventDeleteTicket: write(({ sql }: RpcContext, eventId: number, ticketId: number) => tickets.deleteTicket(sql, eventId, ticketId)),
    eventSortTickets: write(({ sql }: RpcContext, eventId: number, ids: number[]) => tickets.sortTickets(sql, eventId, ids)),
    eventSaveCategory: write(({ sql }: RpcContext, eventId: number, input: CategoryInput, categoryId?: number) => tickets.saveCategory(sql, eventId, input, categoryId)),
    eventDeleteCategory: write(({ sql }: RpcContext, eventId: number, categoryId: number) => tickets.deleteCategory(sql, eventId, categoryId)),
    eventSortCategories: write(({ sql }: RpcContext, eventId: number, ids: number[]) => tickets.sortCategories(sql, eventId, ids)),

    eventOrganizerPage: read(({ sql }: RpcContext, title: string) => checkout.organizerPage(sql, title)),
    eventSitemap: read(({ sql }: RpcContext) => checkout.sitemapEvents(sql)),
    eventPublic: read(({ sql }: RpcContext, slug: string, preview: boolean) => checkout.publicEvent(sql, slug, preview)),
    eventPublicTickets: read(({ sql }: RpcContext, slug: string, dateId: number, preview: boolean, promo: string) => checkout.publicTickets(sql, slug, dateId, preview, promo)),
    eventPublicPromo: read(({ sql }: RpcContext, slug: string, code: string) => promos.publicPromo(sql, slug, code)),
    eventReserve: write(async ({ sql, storage }: RpcContext, slug: string, input: ReserveInput) => {
      const result = checkout.reserve(sql, slug, input)
      if (result && typeof result === 'object') await payments.scheduleAt(storage, result.reserved_until)
      return result
    }),
    eventPublicOrder: read(({ sql, env }: RpcContext, code: string, token: string) => checkout.publicOrder(sql, env, code, token)),
    eventSubmitDetails: write(({ sql, env }: RpcContext, code: string, token: string, input: DetailsInput, origin: string) => checkout.submitDetails(sql, env, code, token, input, origin)),
    eventStartPayment: steps((ctx: RpcContext, code: string, token: string, method: PaymentMethod, origin: string) => payments.startPayment(ctx, code, token, method, origin)),
    eventDuitkuCallback: write(async ({ sql, storage, state, env }: RpcContext, fields: Record<string, string>) => {
      const { status, text, code } = await payments.handleCallback(sql, storage, env, fields ?? {})
      if (code) payments.notify(state, [code])
      return { status, text }
    }),
    eventReportTransfer: write(({ sql, state }: RpcContext, code: string, token: string) => {
      const result = payments.reportTransfer(sql, code, token)
      if (result) payments.notify(state, [code])
      return result
    }),
    eventMarkPaid: write(({ sql, state }: RpcContext, eventId: number, orderId: number, actor: string) => {
      const result = payments.markPaid(sql, eventId, orderId, actor)
      if (result && typeof result === 'object') payments.notify(state, [result.code])
      return result
    }),
    eventRenameAttendees: write(({ sql, state }: RpcContext, code: string, token: string, names: { code: string; name: string }[]) => {
      const result = checkout.renameAttendees(sql, code, token, names)
      if (result === true) payments.notify(state, [code])
      return result
    }),
    eventDeclineOrder: write(({ sql, storage, state }: RpcContext, code: string, token: string, target: RefundTarget | null, origin: string) => {
      const result = storage.transactionSync(() => refunds.declineOrder(sql, code, token, target))
      if (result && typeof result === 'object') {
        payments.notify(state, [code])
        announceRefund(storage, code, origin)
      }
      return result
    }),
    eventSaveRefundTarget: write(({ sql, storage }: RpcContext, code: string, token: string, target: RefundTarget) => storage.transactionSync(() => refunds.saveTarget(sql, code, token, target))),
    eventWaitingRefunds: read(({ sql }: RpcContext) => refunds.waitingRefunds(sql)),
    eventRefundTarget: read(({ sql }: RpcContext, eventId: number, orderId: number) => refunds.refundTarget(sql, eventId, orderId)),

    eventOrders: read(({ sql }: RpcContext, eventId: number, search: string) => orders.listOrders(sql, eventId, search)),
    eventOrdersCsv: read(({ sql }: RpcContext, eventId: number, search: string) => orders.ordersCsv(sql, eventId, search)),
    eventOrder: read(({ sql }: RpcContext, eventId: number, orderId: number) => orders.getOrder(sql, eventId, orderId)),
    eventCreateManualOrder: write(async ({ sql, storage }: RpcContext, eventId: number, input: ManualOrderInput, actor: string, origin: string) => {
      const result = orders.createManualOrder(sql, eventId, input, actor, origin)
      if (result && typeof result === 'object' && 'id' in result) await payments.scheduleAt(storage, result.reserved_until)
      return result
    }),
    eventPreviewBulkOrder: read(({ sql }: RpcContext, eventId: number, input: BulkOrderInput) => bulk.previewBulkOrder(sql, eventId, input)),
    eventCreateBulkOrder: write(async ({ sql, storage }: RpcContext, eventId: number, input: BulkOrderInput, actor: string, origin: string) => {
      const result = storage.transactionSync(() => bulk.createBulkOrder(sql, eventId, input, actor, origin))
      if (result && typeof result === 'object' && 'orders' in result) await payments.scheduleAt(storage, result.reserved_until)
      return result
    }),
    eventCancelOrder: write(({ sql, state }: RpcContext, eventId: number, orderId: number, actor: string, refund: boolean) => {
      const result = orders.cancelOrder(sql, eventId, orderId, actor, refund)
      if (result && typeof result === 'object') payments.notify(state, [result.code])
      return result
    }),
    eventRecordRefund: write(({ sql, state }: RpcContext, eventId: number, orderId: number, actor: string, amount: number) => {
      const result = orders.recordRefund(sql, eventId, orderId, actor, amount)
      if (result && typeof result === 'object') payments.notify(state, [result.code])
      return result
    }),
    eventMailTemplates: read(({ sql }: RpcContext, eventId: number | null) => mails.listMailTemplates(sql, eventId)),
    eventSaveMailTemplate: write(({ sql }: RpcContext, eventId: number | null, kind: OrderMailKind, input: MailTemplate) => mails.saveMailTemplate(sql, eventId, kind, input)),
    eventResetMailTemplate: write(({ sql }: RpcContext, eventId: number | null, kind: OrderMailKind) => mails.resetMailTemplate(sql, eventId, kind)),
    eventPreviewMail: read(({ sql }: RpcContext, eventId: number | null, kind: OrderMailKind, template: MailTemplate, origin: string) => mails.previewMail(sql, eventId, kind, template, origin)),
    eventSendTestMail: write(({ sql }: RpcContext, eventId: number | null, kind: OrderMailKind, template: MailTemplate, to: unknown, origin: string) => mails.sendTestMail(sql, eventId, kind, template, to, origin)),
    eventResendMail: write(({ sql }: RpcContext, eventId: number, orderId: number, actor: string, origin: string) => orders.resendMail(sql, eventId, orderId, actor, origin)),
    eventUpdateBuyer: write(({ sql }: RpcContext, eventId: number, orderId: number, actor: string, input: ContactInput) => orders.updateBuyer(sql, eventId, orderId, actor, input)),
    eventSetOrderNotes: write(({ sql }: RpcContext, eventId: number, orderId: number, notes: string) => orders.setOrderNotes(sql, eventId, orderId, notes)),

    eventAttendees: read(({ sql }: RpcContext, eventId: number, search: string) => attendees.listAttendees(sql, eventId, search)),
    eventAttendeesCsv: read(({ sql }: RpcContext, eventId: number, search: string) => attendees.attendeesCsv(sql, eventId, search)),
    eventAttendee: read(({ sql }: RpcContext, eventId: number, attendeeId: number) => attendees.getAttendee(sql, eventId, attendeeId)),
    eventUpdateAttendee: write(({ sql }: RpcContext, eventId: number, attendeeId: number, actor: string, input: ContactInput & { notes: string }) => attendees.updateAttendee(sql, eventId, attendeeId, actor, input)),
    eventChangeAttendeeTicket: write(({ sql }: RpcContext, eventId: number, attendeeId: number, actor: string, ticketTypeId: number, override: boolean) =>
      attendees.changeAttendeeTicket(sql, eventId, attendeeId, actor, ticketTypeId, override)),
    eventCancelAttendee: write(({ sql }: RpcContext, eventId: number, attendeeId: number, actor: string) => attendees.cancelAttendee(sql, eventId, attendeeId, actor)),

    eventCheckinLists: read(({ sql }: RpcContext, eventId: number) => checkin.listCheckinLists(sql, eventId)),
    eventSaveCheckinList: write(({ sql }: RpcContext, eventId: number, input: CheckinListInput, listId?: number) => checkin.saveCheckinList(sql, eventId, input, listId)),
    eventResetCheckinCode: write(({ sql }: RpcContext, eventId: number, listId: number) => checkin.resetAccessCode(sql, eventId, listId)),
    eventDeleteCheckinList: write(({ sql }: RpcContext, eventId: number, listId: number) => checkin.deleteCheckinList(sql, eventId, listId)),
    eventCheckinGate: read(({ sql }: RpcContext, code: string) => checkin.checkinGate(sql, code)),
    /** The access code on a check-in link; counts wrong codes (event_rate) and opens a session: a write. */
    eventCheckinLogin: write(({ sql }: RpcContext, code: string, accessCode: string, name: string, key: string) => checkin.checkinLogin(sql, code, accessCode, name, key)),
    eventCheckinAllowed: read(({ sql }: RpcContext, code: string, who: checkin.CheckinWho) => checkin.checkinAllowed(sql, code, who)),
    eventCheckinApp: read(({ sql }: RpcContext, code: string, who: checkin.CheckinWho) => checkin.checkinApp(sql, code, who)),
    eventCheckinSearch: read(({ sql }: RpcContext, code: string, who: checkin.CheckinWho, q: string) => checkin.searchAttendees(sql, code, who, q)),
    eventCheckinStats: read(({ sql }: RpcContext, code: string, who: checkin.CheckinWho, dateId: number | null) => checkin.checkinStats(sql, code, who, dateId)),
    eventCheckinScan: write(({ sql, state }: RpcContext, code: string, who: checkin.CheckinWho, ticketCode: string) => {
      const done = checkin.scan(sql, code, who, ticketCode)
      if (done && done.result.result !== 'refused' && done.result.result !== 'already') checkin.notifyList(state, done.listId)
      return done?.result ?? null
    }),
    eventCheckinSet: write(({ sql, state }: RpcContext, code: string, who: checkin.CheckinWho, attendeeId: number, action: 'in' | 'out') => {
      const done = checkin.setCheckin(sql, code, who, attendeeId, action)
      if (done && (done.result.result === 'in' || done.result.result === 'out')) checkin.notifyList(state, done.listId)
      return done?.result ?? null
    }),

    eventOrganizerDashboard: read(({ sql, env }: RpcContext, period: DashboardPeriod) => reports.organizerDashboard(sql, env, period)),
    eventStats: read(({ sql }: RpcContext, eventId: number, period: EventPeriod, dateId: number | null) => reports.eventStats(sql, eventId, period, dateId)),
    eventReport: read(({ sql }: RpcContext, eventId: number, id: EventReportId, range: ReportRange) => reports.eventReport(sql, eventId, id, range)),
    eventReportCsv: read(({ sql }: RpcContext, eventId: number, id: EventReportId, range: ReportRange) => {
      const report = reports.eventReport(sql, eventId, id, range)
      return report && reports.reportCsv(report)
    }),
    eventOrganizerReport: read(({ sql }: RpcContext, id: OrganizerReportId, range: ReportRange) => reports.organizerReport(sql, id, range)),
    eventOrganizerReportCsv: read(({ sql }: RpcContext, id: OrganizerReportId, range: ReportRange) => reports.reportCsv(reports.organizerReport(sql, id, range))),

    eventPendingTransfers: read(({ sql }: RpcContext, eventId: number) => payments.pendingTransfers(sql, eventId)),
    eventTestDuitku: read((ctx: RpcContext) => payments.testDuitku(ctx)),
    eventDuitkuStatus: read(({ sql, env }: RpcContext) => payments.duitkuStatus(sql, env)),
    eventCancelReserved: write(({ sql }: RpcContext, code: string, token: string) => checkout.cancelReserved(sql, code, token)),
    eventLookupOrder: read(({ sql }: RpcContext, code: string, contact: string) => checkout.lookupOrder(sql, code, contact)),
    /** Counts a public call against its limit (event_rate is short-lived, left out of backups, but still a write). */
    eventRateAllowed: write(({ sql }: RpcContext, key: string, limit: number, windowMs: number) => checkout.rateAllowed(sql, key, limit, windowMs)),
  },
})
export default plugin


declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
