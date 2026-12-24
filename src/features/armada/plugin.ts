import { definePlugin, read, write, type RpcContext, type RpcOf } from '@/server/plugin'
import * as bookings from './bookings'
import * as calendar from './calendar'
import * as cars from './cars'
import type { BookingChange, BookingInput, CarInput } from './contract'
import * as notifications from './notifications'
import * as report from './report'

// Shared office cars: cars, bookings, approval, calendar, report (docs/armada/SPEC.md).
const plugin = definePlugin({
  name: 'armada',
  after: ['auth'],
  migrations: [
    {
      // Instants are UTC ISO text of one fixed form, so they compare as text. A booking holds its car during
      // [starts_at, held_until) unless it was rejected or cancelled (overlap.ts).
      name: 'armada_0001_core',
      sql: `CREATE TABLE armada_cars (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 100),
    plate TEXT NOT NULL UNIQUE CHECK(length(plate) BETWEEN 1 AND 15),
    seats INTEGER NOT NULL CHECK(seats BETWEEN 1 AND 60),
    fuel TEXT CHECK(fuel IN ('bensin', 'solar', 'listrik', 'hibrida')),
    features TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(features)),
    notes TEXT NOT NULL DEFAULT '' CHECK(length(notes) <= 1000),
    available INTEGER NOT NULL DEFAULT 1 CHECK(available IN (0, 1)),
    created_at TEXT NOT NULL CHECK(length(created_at) = 24)
  );
  CREATE TABLE armada_bookings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id),
    car_id INTEGER NOT NULL REFERENCES armada_cars(id),
    starts_at TEXT NOT NULL CHECK(length(starts_at) = 24),
    ends_at TEXT NOT NULL CHECK(length(ends_at) = 24),
    held_until TEXT NOT NULL CHECK(length(held_until) = 24),
    purpose TEXT NOT NULL CHECK(purpose IN ('dinas', 'pribadi')),
    destination TEXT NOT NULL CHECK(length(destination) BETWEEN 1 AND 500),
    distance_km INTEGER CHECK(distance_km BETWEEN 1 AND 10000),
    status TEXT NOT NULL CHECK(status IN ('pending', 'approved', 'rejected', 'cancelled', 'finished')),
    created_at TEXT NOT NULL CHECK(length(created_at) = 24),
    CHECK(ends_at > starts_at AND held_until BETWEEN starts_at AND ends_at)
  );
  CREATE INDEX armada_bookings_car ON armada_bookings(car_id, starts_at);
  CREATE INDEX armada_bookings_start ON armada_bookings(starts_at);
  CREATE INDEX armada_bookings_user ON armada_bookings(user_id, starts_at);
  CREATE INDEX armada_bookings_status ON armada_bookings(status, ends_at);
  CREATE TABLE armada_booking_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    booking_id INTEGER NOT NULL REFERENCES armada_bookings(id) ON DELETE CASCADE,
    actor_id INTEGER REFERENCES users(id),
    action TEXT NOT NULL CHECK(action IN ('created', 'approved', 'rejected', 'cancelled', 'reopened', 'changed', 'finished')),
    note TEXT CHECK(length(note) BETWEEN 1 AND 500),
    created_at TEXT NOT NULL CHECK(length(created_at) = 24)
  );
  CREATE INDEX armada_booking_logs_booking ON armada_booking_logs(booking_id, id);
  CREATE TABLE armada_notifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    booking_id INTEGER NOT NULL REFERENCES armada_bookings(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK(length(kind) BETWEEN 1 AND 40),
    actor_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL CHECK(length(created_at) = 24),
    read_at TEXT CHECK(length(read_at) = 24)
  );
  CREATE INDEX armada_notifications_user ON armada_notifications(user_id, id);
  CREATE INDEX armada_notifications_unread ON armada_notifications(user_id) WHERE read_at IS NULL;`,
    },
    {
      // 'B1234XY' and 'B 1234 XY' are one plate.
      name: 'armada_0002_plate_unspaced',
      sql: "CREATE UNIQUE INDEX armada_cars_plate_unspaced ON armada_cars(replace(plate, ' ', ''));",
    },
  ],
  rpc: {
    armadaListCars: read(({ sql }: RpcContext, search: string) => cars.listCars(sql, search)),
    armadaSaveCar: write(({ storage }: RpcContext, input: CarInput, id?: number) => cars.saveCar(storage, input, id)),
    armadaDeleteCar: write(({ storage }: RpcContext, id: number) => cars.deleteCar(storage, id)),
    armadaFreeCars: read(({ sql }: RpcContext, times: { start: string; end: string }) => bookings.freeCars(sql, times)),
    armadaListOwnBookings: read(({ sql }: RpcContext, userId: number, search: string) => bookings.listOwnBookings(sql, userId, search)),
    armadaGetBooking: read(({ sql }: RpcContext, userId: number, id: number) => bookings.getBooking(sql, userId, id)),
    armadaCreateBooking: write(({ storage }: RpcContext, userId: number, input: BookingInput) => bookings.createBooking(storage, userId, input)),
    armadaCancelBooking: write(({ storage }: RpcContext, userId: number, id: number, note: string | null) => bookings.cancelBooking(storage, userId, id, note)),
    armadaFinishBooking: write(({ storage }: RpcContext, userId: number, id: number, note: string | null) => bookings.finishBooking(storage, userId, id, note)),
    armadaCalendar: read(({ sql }: RpcContext, userId: number, range: { from: string; to: string; car: number | null }) => calendar.calendar(sql, userId, range)),
    armadaHome: read(({ sql }: RpcContext, userId: number) => calendar.home(sql, userId)),
    armadaNotifications: read(({ sql }: RpcContext, userId: number) => notifications.listNotifications(sql, userId)),
    armadaUnread: read(({ sql }: RpcContext, userId: number) => notifications.unreadCount(sql, userId)),
    armadaReadNotifications: write(({ sql }: RpcContext, userId: number, which: { id: number } | { until: number }) => notifications.readNotifications(sql, userId, which)),
    armadaListAllBookings: read(({ sql }: RpcContext, userId: number, search: string) => bookings.listAllBookings(sql, userId, search)),
    armadaOpenBookings: read(({ sql }: RpcContext, userId: number, carId: number) => bookings.openBookings(sql, userId, carId)),
    armadaReport: read(({ sql }: RpcContext, userId: number, month: string) => report.report(sql, userId, month)),
    armadaUsage: read(({ sql }: RpcContext, userId: number, month: string) => report.usage(sql, userId, month)),
    armadaApproveBooking: write(({ storage }: RpcContext, userId: number, id: number, note: string | null) => bookings.approveBooking(storage, userId, id, note)),
    armadaRejectBooking: write(({ storage }: RpcContext, userId: number, id: number, note: string | null) => bookings.rejectBooking(storage, userId, id, note)),
    armadaReopenBooking: write(({ storage }: RpcContext, userId: number, id: number, note: string | null) => bookings.reopenBooking(storage, userId, id, note)),
    armadaChangeBooking: write(({ storage }: RpcContext, userId: number, id: number, input: BookingChange) => bookings.changeBooking(storage, userId, id, input)),
  },
  // The starter switches accounts on and off; what a switched-off one had booked is freed in the same call (SPEC 8).
  afterWrite: ({ sql, storage }, method) => {
    if (method === 'updateUser') bookings.dropInactive(storage)
    if (method === 'updateUser' || method.startsWith('armada')) calendar.forgetFigures(sql)
  },
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
