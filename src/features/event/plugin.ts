import { definePlugin, read, write, type RpcContext, type RpcOf } from '@/server/plugin'
import type { BulkDateAction, CategoryInput, DateTicketSetting, CreateEventInput, DateInput, DetailsInput, EventPatch, EventStatus, EventTab, LocationInput, ReserveInput, TicketInput } from './contract'
import type { RecurrenceRule } from './recurrence'
import * as checkout from './checkout'
import * as dates from './dates'
import * as events from './events'
import * as tickets from './tickets'
import { migrations } from './schema'

// Event management (docs/event/SPEC.md): the organizer's workspace at /app, the public organizer and event pages,
// checkout, and check-in. Migrations are named `event_*` and RPC methods start with `event`.
const plugin = definePlugin({
  name: 'event',
  after: ['auth'],
  migrations,
  rowlessTables: ['event_rate'],
  // Expires reserved orders whose time ran out, then waits for the next one.
  alarm: async ({ sql, storage, write: step }) => {
    const next = await step(() => checkout.expireDue(sql))
    if (next) await storage.setAlarm(Math.max(Date.parse(next), Date.now() + 1000))
  },
  rpc: {
    eventList: read(({ sql }: RpcContext, tab: EventTab, q: string) => events.listEvents(sql, tab, q)),
    eventGet: read(({ sql }: RpcContext, id: number) => events.getEvent(sql, id)),
    eventCreate: write(({ sql }: RpcContext, input: CreateEventInput) => events.createEvent(sql, input)),
    eventUpdate: write(({ sql }: RpcContext, id: number, patch: EventPatch) => events.updateEvent(sql, id, patch)),
    eventSetStatus: write(({ sql }: RpcContext, id: number, status: EventStatus) => events.setEventStatus(sql, id, status)),
    eventDuplicate: write(({ sql }: RpcContext, id: number) => events.duplicateEvent(sql, id)),
    eventDelete: write(({ sql }: RpcContext, id: number) => events.deleteEvent(sql, id)),

    eventLocations: read(({ sql }: RpcContext) => events.listLocations(sql)),
    eventSaveLocation: write(({ sql }: RpcContext, input: LocationInput, id?: number) => events.saveLocation(sql, input, id)),
    eventDeleteLocation: write(({ sql }: RpcContext, id: number) => events.deleteLocation(sql, id)),

    eventDates: read(({ sql }: RpcContext, eventId: number) => dates.listDates(sql, eventId)),
    eventSaveSchedule: write(({ sql }: RpcContext, eventId: number, rule: RecurrenceRule) => dates.saveSchedule(sql, eventId, rule)),
    eventAddDate: write(({ sql }: RpcContext, eventId: number, input: DateInput) => dates.addDate(sql, eventId, input)),
    eventUpdateDate: write(({ sql }: RpcContext, eventId: number, dateId: number, input: DateInput) => dates.updateDate(sql, eventId, dateId, input)),
    eventDeleteDate: write(({ sql }: RpcContext, eventId: number, dateId: number) => dates.deleteDate(sql, eventId, dateId)),
    eventDateTickets: read(({ sql }: RpcContext, eventId: number, dateId: number) => dates.dateTickets(sql, eventId, dateId)),
    eventSaveDateTickets: write(({ sql }: RpcContext, eventId: number, dateId: number, settings: DateTicketSetting[]) => dates.saveDateTickets(sql, eventId, dateId, settings)),
    eventBulkDates: write(({ sql }: RpcContext, eventId: number, ids: number[], change: BulkDateAction) => dates.bulkUpdateDates(sql, eventId, ids, change)),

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
    eventPublicTickets: read(({ sql }: RpcContext, slug: string, dateId: number, preview: boolean) => checkout.publicTickets(sql, slug, dateId, preview)),
    eventReserve: write(async ({ sql, storage }: RpcContext, slug: string, input: ReserveInput) => {
      const result = checkout.reserve(sql, slug, input)
      if (result && typeof result === 'object') await scheduleExpiry(storage, result.reserved_until)
      return result
    }),
    eventPublicOrder: read(({ sql }: RpcContext, code: string, token: string) => checkout.publicOrder(sql, code, token)),
    eventSubmitDetails: write(({ sql }: RpcContext, code: string, token: string, input: DetailsInput) => checkout.submitDetails(sql, code, token, input)),
    eventCancelReserved: write(({ sql }: RpcContext, code: string, token: string) => checkout.cancelReserved(sql, code, token)),
    eventLookupOrder: read(({ sql }: RpcContext, code: string, contact: string) => checkout.lookupOrder(sql, code, contact)),
    /** Counts a public call against its limit (event_rate is short-lived, left out of backups, but still a write). */
    eventRateAllowed: write(({ sql }: RpcContext, key: string, limit: number, windowMs: number) => checkout.rateAllowed(sql, key, limit, windowMs)),
  },
})
export default plugin

/** Sets the alarm for `at` unless one is due sooner. */
async function scheduleExpiry(storage: DurableObjectStorage, at: string) {
  const current = await storage.getAlarm()
  const when = Math.max(Date.parse(at), Date.now() + 1000)
  if (current === null || when < current) await storage.setAlarm(when)
}

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
