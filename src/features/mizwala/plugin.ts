import { definePlugin, read, write, type RpcContext, type RpcOf } from '@/server/plugin'
import * as mizwala from './server'
import * as screens from './screens'
import * as media from './media'
import * as info from './info'
import * as audio from './audio'
import * as seasonal from './seasonal'
import type { AudioScheduleInput, BookInput, KajianInput, LineInput, QuoteInput, QurbanInput, SlideInput } from './contract'
import type { RamadhanNames } from './lib/seasonal'
import type { DailyOfficer, FridayOfficers } from './lib/info'
import type { Look } from './lib/look'
import type { AdzanAudio } from './lib/audio'
import type { MediaKind } from './lib/media'
import type { ScreenReport } from './contract'

// Writes after which screens fetch the snapshot again: Mizwala's own (minus those that change nothing a screen shows),
// settings, and the logo. A restored backup is not a plugin write: screens catch up on their next poll.
const QUIET = new Set(['mizwalaRequestPairing', 'mizwalaScreenSnapshot', 'mizwalaApproveScreen', 'mizwalaRenameScreen', 'mizwalaDeleteScreen', 'mizwalaStartMedia', 'mizwalaSetUploadId', 'mizwalaFinishMedia', 'mizwalaDeleteMedia'])
const changesScreens = (method: string) => (method.startsWith('mizwala') && !QUIET.has(method)) || method === 'saveSettings' || method.startsWith('brand')

// Mizwala, the mosque TV display (docs/mizwala/SPEC.md).
const plugin = definePlugin({
  name: 'mizwala',
  after: ['auth', 'settings'], // mizwala_0008 writes the settings table
  migrations: [
    {
      name: 'mizwala_0001_calendar',
      sql: `CREATE TABLE mizwala_month_starts (
    year INTEGER NOT NULL,
    month INTEGER NOT NULL CHECK(month BETWEEN 1 AND 12),
    start TEXT NOT NULL UNIQUE,
    PRIMARY KEY (year, month)
  );
  CREATE TABLE mizwala_agenda (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    date TEXT NOT NULL,
    name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 80),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  );
  CREATE INDEX mizwala_agenda_date ON mizwala_agenda(date);
  CREATE TABLE mizwala_schedule (
    date TEXT PRIMARY KEY,
    imsak INTEGER,
    subuh INTEGER NOT NULL,
    terbit INTEGER,
    dzuhur INTEGER NOT NULL,
    ashar INTEGER NOT NULL,
    maghrib INTEGER NOT NULL,
    isya INTEGER NOT NULL
  );`,
    },
    {
      name: 'mizwala_0002_screens',
      sql: `CREATE TABLE mizwala_screens (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 60),
    token_hash TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    revoked_at TEXT,
    last_seen_at TEXT,
    applied_version TEXT,
    storage_free INTEGER,
    app_version TEXT
  );
  CREATE TABLE mizwala_pairings (
    code TEXT PRIMARY KEY,
    token_hash TEXT NOT NULL UNIQUE,
    expires_at TEXT NOT NULL
  );`,
    },
    {
      name: 'mizwala_0003_ticker',
      sql: `CREATE TABLE mizwala_ticker (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    position INTEGER NOT NULL,
    label TEXT NOT NULL DEFAULT '' CHECK(length(label) <= 40),
    text TEXT NOT NULL CHECK(length(text) BETWEEN 1 AND 300),
    enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0, 1))
  );`,
    },
    {
      name: 'mizwala_0004_media_slides',
      sql: `CREATE TABLE mizwala_media (
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL CHECK(kind IN ('image', 'video', 'audio')),
    name TEXT NOT NULL,
    mime TEXT NOT NULL,
    size INTEGER NOT NULL CHECK(size > 0),
    r2_key TEXT NOT NULL UNIQUE,
    upload_id TEXT,
    ready INTEGER NOT NULL DEFAULT 0 CHECK(ready IN (0, 1)),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  );
  CREATE TABLE mizwala_slides (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    position INTEGER NOT NULL,
    type TEXT NOT NULL CHECK(type IN ('image', 'video', 'text', 'youtube', 'web')),
    media_id TEXT REFERENCES mizwala_media(id),
    title TEXT NOT NULL DEFAULT '',
    body TEXT NOT NULL DEFAULT '',
    url TEXT NOT NULL DEFAULT '',
    duration_s INTEGER,
    exclusive INTEGER NOT NULL DEFAULT 0,
    fullscreen INTEGER NOT NULL DEFAULT 0,
    enabled INTEGER NOT NULL DEFAULT 1,
    schedule TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  );
  CREATE INDEX mizwala_slides_media ON mizwala_slides(media_id);`,
    },
    {
      // Mosque information, and slides of more types (with `ref`, the book of a finance slide): SQLite cannot widen a
      // CHECK, so the slides table is rebuilt with its rows.
      name: 'mizwala_0005_info',
      sql: `CREATE TABLE mizwala_officers_daily (
    weekday INTEGER NOT NULL CHECK(weekday BETWEEN 0 AND 6),
    prayer TEXT NOT NULL CHECK(prayer IN ('subuh', 'dzuhur', 'ashar', 'maghrib', 'isya')),
    imam TEXT NOT NULL DEFAULT '' CHECK(length(imam) <= 60),
    muadzin TEXT NOT NULL DEFAULT '' CHECK(length(muadzin) <= 60),
    PRIMARY KEY (weekday, prayer)
  );
  CREATE TABLE mizwala_officers_friday (
    date TEXT PRIMARY KEY,
    khatib TEXT NOT NULL DEFAULT '' CHECK(length(khatib) <= 60),
    imam TEXT NOT NULL DEFAULT '' CHECK(length(imam) <= 60),
    muadzin TEXT NOT NULL DEFAULT '' CHECK(length(muadzin) <= 60)
  );
  CREATE TABLE mizwala_books (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 60),
    opening INTEGER NOT NULL DEFAULT 0,
    position INTEGER NOT NULL
  );
  CREATE TABLE mizwala_book_lines (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    book_id INTEGER NOT NULL,
    date TEXT NOT NULL,
    kind TEXT NOT NULL CHECK(kind IN ('in', 'out')),
    amount INTEGER NOT NULL CHECK(amount > 0),
    note TEXT NOT NULL CHECK(length(note) BETWEEN 1 AND 120)
  );
  CREATE INDEX mizwala_book_lines_book ON mizwala_book_lines(book_id, date);
  CREATE TABLE mizwala_kajian (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 80),
    speaker TEXT NOT NULL DEFAULT '',
    date TEXT NOT NULL,
    time TEXT NOT NULL DEFAULT '',
    place TEXT NOT NULL DEFAULT '',
    media_id TEXT REFERENCES mizwala_media(id)
  );
  CREATE INDEX mizwala_kajian_date ON mizwala_kajian(date);
  CREATE TABLE mizwala_quotes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    text TEXT NOT NULL CHECK(length(text) BETWEEN 1 AND 400),
    source TEXT NOT NULL DEFAULT '' CHECK(length(source) <= 100),
    enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0, 1))
  );
  CREATE TABLE mizwala_slides_new (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    position INTEGER NOT NULL,
    type TEXT NOT NULL CHECK(type IN ('image', 'video', 'text', 'youtube', 'web', 'quote', 'finance', 'kajian', 'officers', 'friday')),
    media_id TEXT REFERENCES mizwala_media(id),
    ref INTEGER,
    title TEXT NOT NULL DEFAULT '',
    body TEXT NOT NULL DEFAULT '',
    url TEXT NOT NULL DEFAULT '',
    duration_s INTEGER,
    exclusive INTEGER NOT NULL DEFAULT 0,
    fullscreen INTEGER NOT NULL DEFAULT 0,
    enabled INTEGER NOT NULL DEFAULT 1,
    schedule TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  );
  INSERT INTO mizwala_slides_new (id, position, type, media_id, title, body, url, duration_s, exclusive, fullscreen, enabled, schedule, created_at)
    SELECT id, position, type, media_id, title, body, url, duration_s, exclusive, fullscreen, enabled, schedule, created_at FROM mizwala_slides;
  DROP TABLE mizwala_slides;
  ALTER TABLE mizwala_slides_new RENAME TO mizwala_slides;
  CREATE INDEX mizwala_slides_media ON mizwala_slides(media_id);`,
    },
    {
      name: 'mizwala_0006_audio',
      sql: `ALTER TABLE mizwala_media ADD COLUMN duration_s REAL;
  CREATE TABLE mizwala_audio_schedules (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 60),
    mode TEXT NOT NULL CHECK(mode IN ('before', 'after', 'fixed')),
    prayers TEXT NOT NULL DEFAULT '[]',
    at_min INTEGER CHECK(at_min BETWEEN 0 AND 1439),
    offset_min INTEGER NOT NULL DEFAULT 0 CHECK(offset_min BETWEEN 0 AND 180),
    days TEXT NOT NULL DEFAULT '[]',
    catch_up INTEGER NOT NULL DEFAULT 1 CHECK(catch_up IN (0, 1)),
    enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0, 1)),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  );
  CREATE TABLE mizwala_audio_items (
    schedule_id INTEGER NOT NULL,
    position INTEGER NOT NULL,
    media_id TEXT NOT NULL,
    PRIMARY KEY (schedule_id, position)
  );
  CREATE INDEX mizwala_audio_items_media ON mizwala_audio_items(media_id);
  CREATE TABLE mizwala_adzan (
    slot TEXT PRIMARY KEY CHECK(slot IN ('subuh', 'other')),
    media_id TEXT NOT NULL
  );`,
    },
    {
      // Ramadhan nights and qurban animals, and slides of two more types: the slides table is rebuilt again (see 0005).
      name: 'mizwala_0007_seasonal',
      sql: `CREATE TABLE mizwala_ramadhan_nights (
    night INTEGER PRIMARY KEY CHECK(night BETWEEN 1 AND 30),
    date TEXT NOT NULL UNIQUE,
    imam TEXT NOT NULL DEFAULT '' CHECK(length(imam) <= 60),
    bilal TEXT NOT NULL DEFAULT '' CHECK(length(bilal) <= 60),
    kultum TEXT NOT NULL DEFAULT '' CHECK(length(kultum) <= 60),
    takjil TEXT NOT NULL DEFAULT '' CHECK(length(takjil) <= 120)
  );
  CREATE TABLE mizwala_qurban (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL CHECK(kind IN ('group', 'cow', 'goat')),
    label TEXT NOT NULL CHECK(length(label) BETWEEN 1 AND 40),
    shares TEXT NOT NULL DEFAULT '[]',
    position INTEGER NOT NULL
  );
  CREATE TABLE mizwala_slides_new (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    position INTEGER NOT NULL,
    type TEXT NOT NULL CHECK(type IN ('image', 'video', 'text', 'youtube', 'web', 'quote', 'finance', 'kajian', 'officers', 'friday', 'ramadhan', 'qurban')),
    media_id TEXT REFERENCES mizwala_media(id),
    ref INTEGER,
    title TEXT NOT NULL DEFAULT '',
    body TEXT NOT NULL DEFAULT '',
    url TEXT NOT NULL DEFAULT '',
    duration_s INTEGER,
    exclusive INTEGER NOT NULL DEFAULT 0,
    fullscreen INTEGER NOT NULL DEFAULT 0,
    enabled INTEGER NOT NULL DEFAULT 1,
    schedule TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  );
  INSERT INTO mizwala_slides_new (id, position, type, media_id, ref, title, body, url, duration_s, exclusive, fullscreen, enabled, schedule, created_at)
    SELECT id, position, type, media_id, ref, title, body, url, duration_s, exclusive, fullscreen, enabled, schedule, created_at FROM mizwala_slides;
  DROP TABLE mizwala_slides;
  ALTER TABLE mizwala_slides_new RENAME TO mizwala_slides;
  CREATE INDEX mizwala_slides_media ON mizwala_slides(media_id);`,
    },
    {
      // Templates replace the layouts. A TV may have its own look (null: the general one). A mosque that already has a
      // screen keeps what it looks like today; the others get the new defaults.
      name: 'mizwala_0008_templates',
      sql: `ALTER TABLE mizwala_screens ADD COLUMN template TEXT;
  ALTER TABLE mizwala_screens ADD COLUMN palette TEXT;
  INSERT INTO settings (key, value, updated_at)
    SELECT 'mizwala.template', CASE WHEN EXISTS (SELECT 1 FROM settings WHERE key = 'mizwala.layout' AND value = '"bottom"') THEN '"panggung"' ELSE '"klasik"' END, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
    WHERE EXISTS (SELECT 1 FROM mizwala_screens);
  INSERT INTO settings (key, value, updated_at)
    SELECT 'mizwala.palette', '"zaitun"', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
    WHERE EXISTS (SELECT 1 FROM mizwala_screens) AND NOT EXISTS (SELECT 1 FROM settings WHERE key = 'mizwala.palette');
  DELETE FROM settings WHERE key = 'mizwala.layout';`,
    },
  ],
  rowlessTables: ['mizwala_pairings'],
  rpc: {
    mizwalaCalendar: read(({ sql }: RpcContext) => mizwala.calendar(sql)),
    mizwalaSetMonthStart: write(({ sql }: RpcContext, input: { year: number; month: number; start: string | null }) => mizwala.setMonthStart(sql, input)),
    mizwalaAddAgenda: write(({ sql }: RpcContext, input: { date: string; name: string }) => mizwala.addAgenda(sql, input)),
    mizwalaDeleteAgenda: write(({ sql }: RpcContext, id: number) => mizwala.deleteAgenda(sql, id)),
    mizwalaSchedule: read(({ sql }: RpcContext) => mizwala.schedule(sql)),
    mizwalaImportSchedule: write(({ sql }: RpcContext, csv: string) => mizwala.importSchedule(sql, csv)),
    mizwalaClearSchedule: write(({ sql }: RpcContext) => mizwala.clearSchedule(sql)),
    mizwalaRequestPairing: write(({ storage }: RpcContext, tokenHash: string, clientKey: string) => screens.requestPairing(storage, tokenHash, clientKey)),
    mizwalaScreenState: read(({ sql }: RpcContext, tokenHash: string) => screens.screenState(sql, tokenHash)),
    mizwalaScreenSnapshot: write(({ sql }: RpcContext, tokenHash: string, report: ScreenReport) => screens.screenSnapshot(sql, tokenHash, report)),
    mizwalaScreens: read(({ sql }: RpcContext) => screens.listScreens(sql)),
    mizwalaApproveScreen: write(({ sql }: RpcContext, input: { code: string; name: string }) => screens.approveScreen(sql, input)),
    mizwalaRenameScreen: write(({ sql }: RpcContext, id: number, name: string) => screens.renameScreen(sql, id, name)),
    mizwalaSetScreenLook: write(({ sql }: RpcContext, id: number, look: Look) => screens.setScreenLook(sql, id, look)),
    mizwalaRevokeScreen: write(({ sql }: RpcContext, id: number) => screens.revokeScreen(sql, id)),
    mizwalaDeleteScreen: write(({ sql }: RpcContext, id: number) => screens.deleteScreen(sql, id)),
    mizwalaTicker: read(({ sql }: RpcContext) => mizwala.ticker(sql)),
    mizwalaAddTicker: write(({ sql }: RpcContext, input: { label: string; text: string; enabled: boolean }) => mizwala.addTicker(sql, input)),
    mizwalaUpdateTicker: write(({ sql }: RpcContext, id: number, input: { label: string; text: string; enabled: boolean }) => mizwala.updateTicker(sql, id, input)),
    mizwalaMoveTicker: write(({ sql }: RpcContext, id: number, direction: -1 | 1) => mizwala.moveTicker(sql, id, direction)),
    mizwalaDeleteTicker: write(({ sql }: RpcContext, id: number) => mizwala.deleteTicker(sql, id)),
    mizwalaStartMedia: write(({ sql }: RpcContext, input: { name: string; mime: string; size: number; kind: MediaKind; durationS: number | null }) => media.startMedia(sql, input)),
    mizwalaSetUploadId: write(({ sql }: RpcContext, id: string, uploadId: string) => media.setUploadId(sql, id, uploadId)),
    mizwalaPendingUpload: read(({ sql }: RpcContext, id: string) => media.pendingUpload(sql, id)),
    mizwalaFinishMedia: write(({ sql }: RpcContext, id: string) => media.finishMedia(sql, id)),
    mizwalaMediaFile: read(({ sql }: RpcContext, id: string) => media.mediaFile(sql, id)),
    mizwalaScreenMediaFile: read(({ sql }: RpcContext, tokenHash: string, id: string) => screens.activeScreen(sql, tokenHash) ? media.mediaFile(sql, id) : null),
    mizwalaMedia: read(({ sql }: RpcContext) => media.listMedia(sql)),
    mizwalaDeleteMedia: write(({ sql }: RpcContext, id: string) => media.deleteMedia(sql, id)),
    mizwalaSlides: read(({ sql }: RpcContext) => media.listSlides(sql)),
    mizwalaAddSlide: write(({ sql }: RpcContext, input: SlideInput) => media.addSlide(sql, input)),
    mizwalaUpdateSlide: write(({ sql }: RpcContext, id: number, input: SlideInput) => media.updateSlide(sql, id, input)),
    mizwalaReorderSlides: write(({ sql }: RpcContext, ids: number[]) => media.reorderSlides(sql, ids)),
    mizwalaDeleteSlide: write(({ sql }: RpcContext, id: number) => media.deleteSlide(sql, id)),
    mizwalaScreenInfo: read(({ sql }: RpcContext) => info.screenInfo(sql)),
    mizwalaOfficers: read(({ sql }: RpcContext) => info.officers(sql)),
    mizwalaSaveDailyOfficers: write(({ sql }: RpcContext, rows: DailyOfficer[]) => info.saveDailyOfficers(sql, rows)),
    mizwalaSaveFriday: write(({ sql }: RpcContext, row: FridayOfficers) => info.saveFriday(sql, row)),
    mizwalaDeleteFriday: write(({ sql }: RpcContext, date: string) => info.deleteFriday(sql, date)),
    mizwalaImportOfficers: write(({ sql }: RpcContext, kind: 'daily' | 'friday', csv: string) => info.importOfficers(sql, kind, csv)),
    mizwalaBooks: read(({ sql }: RpcContext) => info.books(sql)),
    mizwalaBook: read(({ sql }: RpcContext, id: number) => info.book(sql, id)),
    mizwalaAddBook: write(({ sql }: RpcContext, input: BookInput) => info.addBook(sql, input)),
    mizwalaUpdateBook: write(({ sql }: RpcContext, id: number, input: BookInput) => info.updateBook(sql, id, input)),
    mizwalaDeleteBook: write(({ sql }: RpcContext, id: number) => info.deleteBook(sql, id)),
    mizwalaAddBookLine: write(({ sql }: RpcContext, bookId: number, input: LineInput) => info.addLine(sql, bookId, input)),
    mizwalaDeleteBookLine: write(({ sql }: RpcContext, id: number) => info.deleteLine(sql, id)),
    mizwalaKajian: read(({ sql }: RpcContext) => info.kajian(sql)),
    mizwalaAddKajian: write(({ sql }: RpcContext, input: KajianInput) => info.addKajian(sql, input)),
    mizwalaUpdateKajian: write(({ sql }: RpcContext, id: number, input: KajianInput) => info.updateKajian(sql, id, input)),
    mizwalaDeleteKajian: write(({ sql }: RpcContext, id: number) => info.deleteKajian(sql, id)),
    mizwalaQuotes: read(({ sql }: RpcContext) => info.quotes(sql)),
    mizwalaAddQuote: write(({ sql }: RpcContext, input: QuoteInput) => info.addQuote(sql, input)),
    mizwalaUpdateQuote: write(({ sql }: RpcContext, id: number, input: QuoteInput) => info.updateQuote(sql, id, input)),
    mizwalaDeleteQuote: write(({ sql }: RpcContext, id: number) => info.deleteQuote(sql, id)),
    mizwalaAudio: read(({ sql }: RpcContext) => audio.audioSettings(sql)),
    mizwalaAddAudioSchedule: write(({ sql }: RpcContext, input: AudioScheduleInput) => audio.addSchedule(sql, input)),
    mizwalaUpdateAudioSchedule: write(({ sql }: RpcContext, id: number, input: AudioScheduleInput) => audio.updateSchedule(sql, id, input)),
    mizwalaDeleteAudioSchedule: write(({ sql }: RpcContext, id: number) => audio.deleteSchedule(sql, id)),
    mizwalaSetAdzan: write(({ sql }: RpcContext, input: AdzanAudio) => audio.setAdzan(sql, input)),
    mizwalaRamadhan: read(({ sql }: RpcContext) => seasonal.ramadhan(sql)),
    mizwalaGenerateRamadhan: write(({ sql }: RpcContext, start: string) => seasonal.generateRamadhan(sql, start)),
    mizwalaSaveRamadhan: write(({ sql }: RpcContext, rows: RamadhanNames[]) => seasonal.saveRamadhanNames(sql, rows)),
    mizwalaImportRamadhan: write(({ sql }: RpcContext, csv: string) => seasonal.importRamadhan(sql, csv)),
    mizwalaClearRamadhan: write(({ sql }: RpcContext) => seasonal.clearRamadhan(sql)),
    mizwalaQurban: read(({ sql }: RpcContext) => seasonal.qurban(sql)),
    mizwalaAddQurban: write(({ sql }: RpcContext, input: QurbanInput) => seasonal.addQurban(sql, input)),
    mizwalaUpdateQurban: write(({ sql }: RpcContext, id: number, input: QurbanInput) => seasonal.updateQurban(sql, id, input)),
    mizwalaDeleteQurban: write(({ sql }: RpcContext, id: number) => seasonal.deleteQurban(sql, id)),
    mizwalaStopAudio: read(({ state }: RpcContext) => screens.stopAudio(state)),
    mizwalaTestPhase: read(({ state }: RpcContext, phase: string | null) => screens.sendTest(state, phase)),
  },
  init: ({ state }) => state.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong')),
  fetch: ({ state, sql }, request) => new URL(request.url).pathname === '/api/tv/live'
    ? screens.connect(state, sql, request.headers.get('X-Screen-Hash') ?? '')
    : null,
  webSocketClose: (_, socket, code) => socket.close(code === 1005 || code === 1006 ? 1000 : code),
  webSocketError: (_, socket) => socket.close(1011, 'Koneksi berakhir'),
  afterWrite: ({ state, sql }, method) => { if (changesScreens(method)) screens.notify(state, sql) },
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
