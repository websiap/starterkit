import { definePlugin, read, write, type RpcContext, type RpcOf } from '@/server/plugin'
import type { BulkDateAction, CreateEventInput, DateInput, EventPatch, EventStatus, EventTab, LocationInput } from './contract'
import type { RecurrenceRule } from './recurrence'
import * as dates from './dates'
import * as events from './events'
import { migrations } from './schema'

// Event management (docs/event/SPEC.md): the organizer's workspace at /app, the public organizer and event pages,
// checkout, and check-in. Migrations are named `event_*` and RPC methods start with `event`.
const plugin = definePlugin({
  name: 'event',
  after: ['auth'],
  migrations,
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
    eventBulkDates: write(({ sql }: RpcContext, eventId: number, ids: number[], change: BulkDateAction) => dates.bulkUpdateDates(sql, eventId, ids, change)),
  },
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
