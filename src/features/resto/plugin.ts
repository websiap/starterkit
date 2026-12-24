// The restaurant POS (docs/resto): its migrations and its Durable Object RPC methods. Logic lives in the files
// imported below; each entry only delegates. Writes run inside the backup write lock (src/server/plugin.ts).
import { definePlugin, read, write, type RpcOf } from '@/server/plugin'
import * as restoScope from './scope'
import * as restoCompany from './company'
import * as restoOutlet from './outlet'
import * as restoMembers from './members'
import * as restoSetup from './setup'
import * as restoCatalog from './catalog'
import * as restoMenu from './menu'
import * as restoBills from './bills'
import * as restoItems from './items'
import * as restoFulfillment from './fulfillment'
import * as restoQueues from './queues'
import * as restoSplit from './split'
import * as restoDiscount from './discount'
import * as restoRefund from './refund'
import * as restoSettlement from './settlement'
import * as restoClosure from './closure'
import * as restoLive from './live'
import type { LiveKind } from './contract'
import * as restoReports from './reports'
import * as restoOrders from './orders'
import * as restoProducts from './products'
import * as restoWizard from './wizard'
import * as restoShifts from './shifts'
import * as restoScreens from './screens'
import * as restoCustomerDisplay from './customer-display'

/** What a change to lines makes stale, and what a change to a bill or its money alone does (no kitchen reload). */
const LINES: LiveKind[] = ['queue', 'bill', 'table']
const BILL: LiveKind[] = ['bill', 'table']
/** After a change to bills, lines, payments, or refunds: tell the outlet's sockets to reload. A refused request changed nothing. */
function done<T>(state: DurableObjectState, outletId: number | undefined, result: T, kinds: LiveKind[] = LINES): T {
  if (outletId !== undefined && !(result && typeof result === 'object' && 'error' in result)) restoLive.notifyOutlet(state, outletId, kinds)
  return result
}
/** The outlet of a paired screen, for the notice after its write. */
const screenOutlet = (sql: SqlStorage, tokenHash: string) => restoScreens.screenSocketInfo(sql, tokenHash)?.outletId
/** After a membership change: drop the member's sockets so they reconnect and are checked again. */
function revoked<T>(state: DurableObjectState, result: T, memberId: number): T {
  if (!(result && typeof result === 'object' && 'error' in result)) restoLive.closeUser(state, memberId)
  return result
}

const plugin = definePlugin({
  name: 'resto',
  after: ['auth'],
  migrations: [
    {
      name: 'resto_0001_company',
      sql: `CREATE TABLE resto_companies (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 100),
    created_by INTEGER NOT NULL REFERENCES users(id),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  );
  CREATE TABLE resto_outlets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    company_id INTEGER NOT NULL REFERENCES resto_companies(id),
    code TEXT NOT NULL CHECK(length(code) BETWEEN 2 AND 8 AND code NOT GLOB '*[^A-Z0-9]*'),
    name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 100),
    address TEXT NOT NULL DEFAULT '' CHECK(length(address) <= 300),
    timezone TEXT NOT NULL DEFAULT 'Asia/Jakarta' CHECK(length(timezone) BETWEEN 1 AND 64),
    active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0, 1)),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    UNIQUE (company_id, code),
    UNIQUE (id, company_id)
  );
  CREATE TABLE resto_members (
    company_id INTEGER NOT NULL REFERENCES resto_companies(id),
    user_id INTEGER NOT NULL REFERENCES users(id),
    is_admin INTEGER NOT NULL DEFAULT 0 CHECK(is_admin IN (0, 1)),
    active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0, 1)),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    PRIMARY KEY (company_id, user_id)
  );
  CREATE INDEX resto_members_user ON resto_members(user_id);
  CREATE TABLE resto_outlet_staff (
    outlet_id INTEGER NOT NULL,
    company_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    role TEXT NOT NULL CHECK(role IN ('supervisor', 'cashier', 'waiter', 'kitchen')),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    PRIMARY KEY (outlet_id, user_id),
    FOREIGN KEY (outlet_id, company_id) REFERENCES resto_outlets(id, company_id),
    FOREIGN KEY (company_id, user_id) REFERENCES resto_members(company_id, user_id)
  );
  CREATE INDEX resto_outlet_staff_user ON resto_outlet_staff(user_id);
  CREATE TABLE resto_audit (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    company_id INTEGER NOT NULL REFERENCES resto_companies(id),
    outlet_id INTEGER REFERENCES resto_outlets(id),
    actor_user_id INTEGER NOT NULL REFERENCES users(id),
    entity TEXT NOT NULL CHECK(length(entity) BETWEEN 1 AND 50),
    entity_id TEXT CHECK(entity_id IS NULL OR length(entity_id) <= 64),
    action TEXT NOT NULL CHECK(length(action) BETWEEN 1 AND 50),
    reason TEXT CHECK(reason IS NULL OR length(reason) <= 300),
    at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  );
  CREATE INDEX resto_audit_company ON resto_audit(company_id, id);
  CREATE INDEX resto_audit_outlet ON resto_audit(outlet_id, id);
  CREATE TRIGGER resto_audit_no_update BEFORE UPDATE ON resto_audit BEGIN SELECT RAISE(ABORT, 'audit is append-only'); END;
  CREATE TRIGGER resto_audit_no_delete BEFORE DELETE ON resto_audit BEGIN SELECT RAISE(ABORT, 'audit is append-only'); END;`,
    },
    {
      name: 'resto_0002_outlet_setup',
      sql: `ALTER TABLE resto_outlets ADD COLUMN receipt_header TEXT NOT NULL DEFAULT '' CHECK(length(receipt_header) <= 300);
  ALTER TABLE resto_outlets ADD COLUMN receipt_footer TEXT NOT NULL DEFAULT '' CHECK(length(receipt_footer) <= 300);
  ALTER TABLE resto_audit ADD COLUMN detail TEXT CHECK(detail IS NULL OR length(detail) <= 300);
  CREATE TABLE resto_stations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    outlet_id INTEGER NOT NULL REFERENCES resto_outlets(id),
    name TEXT NOT NULL COLLATE NOCASE CHECK(length(name) BETWEEN 1 AND 50),
    active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0, 1)),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    UNIQUE (outlet_id, name),
    UNIQUE (id, outlet_id)
  );
  CREATE TABLE resto_station_staff (
    station_id INTEGER NOT NULL,
    outlet_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    PRIMARY KEY (station_id, user_id),
    FOREIGN KEY (station_id, outlet_id) REFERENCES resto_stations(id, outlet_id),
    FOREIGN KEY (outlet_id, user_id) REFERENCES resto_outlet_staff(outlet_id, user_id) ON DELETE CASCADE
  );
  CREATE INDEX resto_station_staff_user ON resto_station_staff(outlet_id, user_id);
  CREATE TABLE resto_tables (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    outlet_id INTEGER NOT NULL REFERENCES resto_outlets(id),
    label TEXT NOT NULL COLLATE NOCASE CHECK(length(label) BETWEEN 1 AND 20),
    area TEXT NOT NULL DEFAULT '' CHECK(length(area) <= 50),
    capacity INTEGER CHECK(capacity IS NULL OR capacity BETWEEN 1 AND 500),
    active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0, 1)),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    UNIQUE (outlet_id, label),
    UNIQUE (id, outlet_id)
  );`,
    },
    {
      name: 'resto_0003_catalog_menu',
      sql: `CREATE TABLE resto_categories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    company_id INTEGER NOT NULL REFERENCES resto_companies(id),
    name TEXT NOT NULL COLLATE NOCASE CHECK(length(name) BETWEEN 1 AND 50),
    active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0, 1)),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    UNIQUE (company_id, name),
    UNIQUE (id, company_id)
  );
  CREATE TABLE resto_products (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    company_id INTEGER NOT NULL REFERENCES resto_companies(id),
    category_id INTEGER,
    name TEXT NOT NULL COLLATE NOCASE CHECK(length(name) BETWEEN 1 AND 100),
    description TEXT NOT NULL DEFAULT '' CHECK(length(description) <= 300),
    active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0, 1)),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    UNIQUE (company_id, name),
    UNIQUE (id, company_id),
    FOREIGN KEY (category_id, company_id) REFERENCES resto_categories(id, company_id)
  );
  CREATE TABLE resto_modifiers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    company_id INTEGER NOT NULL REFERENCES resto_companies(id),
    name TEXT NOT NULL COLLATE NOCASE CHECK(length(name) BETWEEN 1 AND 50),
    active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0, 1)),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    UNIQUE (company_id, name),
    UNIQUE (id, company_id)
  );
  CREATE TABLE resto_product_modifiers (
    product_id INTEGER NOT NULL,
    modifier_id INTEGER NOT NULL,
    company_id INTEGER NOT NULL,
    required INTEGER NOT NULL DEFAULT 0 CHECK(required IN (0, 1)),
    is_default INTEGER NOT NULL DEFAULT 0 CHECK(is_default IN (0, 1)),
    PRIMARY KEY (product_id, modifier_id),
    FOREIGN KEY (product_id, company_id) REFERENCES resto_products(id, company_id),
    FOREIGN KEY (modifier_id, company_id) REFERENCES resto_modifiers(id, company_id)
  );
  CREATE TABLE resto_menu_items (
    outlet_id INTEGER NOT NULL,
    product_id INTEGER NOT NULL,
    company_id INTEGER NOT NULL,
    price INTEGER NOT NULL CHECK(price BETWEEN 0 AND 10000000000),
    published INTEGER NOT NULL DEFAULT 0 CHECK(published IN (0, 1)),
    available INTEGER NOT NULL DEFAULT 1 CHECK(available IN (0, 1)),
    station_id INTEGER,
    skip_kitchen INTEGER NOT NULL DEFAULT 0 CHECK(skip_kitchen IN (0, 1)),
    PRIMARY KEY (outlet_id, product_id),
    FOREIGN KEY (outlet_id, company_id) REFERENCES resto_outlets(id, company_id),
    FOREIGN KEY (product_id, company_id) REFERENCES resto_products(id, company_id),
    FOREIGN KEY (station_id, outlet_id) REFERENCES resto_stations(id, outlet_id),
    CHECK (skip_kitchen = 0 OR station_id IS NULL),
    CHECK (published = 0 OR skip_kitchen = 1 OR station_id IS NOT NULL)
  );
  CREATE INDEX resto_menu_items_station ON resto_menu_items(station_id);
  CREATE TABLE resto_outlet_modifiers (
    outlet_id INTEGER NOT NULL,
    modifier_id INTEGER NOT NULL,
    company_id INTEGER NOT NULL,
    price INTEGER NOT NULL CHECK(price BETWEEN 0 AND 10000000000),
    available INTEGER NOT NULL DEFAULT 1 CHECK(available IN (0, 1)),
    PRIMARY KEY (outlet_id, modifier_id),
    FOREIGN KEY (outlet_id, company_id) REFERENCES resto_outlets(id, company_id),
    FOREIGN KEY (modifier_id, company_id) REFERENCES resto_modifiers(id, company_id)
  );`,
    },
    {
      name: 'resto_0004_bills',
      sql: `CREATE TABLE resto_bills (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    outlet_id INTEGER NOT NULL,
    company_id INTEGER NOT NULL,
    number TEXT NOT NULL CHECK(length(number) BETWEEN 1 AND 40),
    business_date TEXT NOT NULL CHECK(business_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
    seq INTEGER NOT NULL CHECK(seq >= 1),
    service_type TEXT NOT NULL CHECK(service_type IN ('DINE_IN', 'TAKEAWAY')),
    service_mode TEXT NOT NULL CHECK(service_mode IN ('PREPAID', 'POSTPAID')),
    status TEXT NOT NULL DEFAULT 'OPEN' CHECK(status IN ('OPEN', 'PAID', 'CANCELED')),
    table_id INTEGER,
    customer_name TEXT NOT NULL DEFAULT '' CHECK(length(customer_name) <= 100),
    notes TEXT NOT NULL DEFAULT '' CHECK(length(notes) <= 300),
    created_by INTEGER NOT NULL REFERENCES users(id),
    created_at TEXT NOT NULL,
    canceled_by INTEGER REFERENCES users(id),
    canceled_at TEXT,
    cancel_reason TEXT CHECK(cancel_reason IS NULL OR length(cancel_reason) <= 300),
    closed_by INTEGER REFERENCES users(id),
    closed_at TEXT,
    UNIQUE (outlet_id, number),
    UNIQUE (outlet_id, business_date, seq),
    UNIQUE (id, outlet_id),
    FOREIGN KEY (outlet_id, company_id) REFERENCES resto_outlets(id, company_id),
    FOREIGN KEY (table_id, outlet_id) REFERENCES resto_tables(id, outlet_id),
    CHECK (service_type = 'DINE_IN' OR table_id IS NULL)
  );
  CREATE INDEX resto_bills_active ON resto_bills(outlet_id, status, closed_at);
  CREATE INDEX resto_bills_table ON resto_bills(table_id);
  CREATE TABLE resto_bill_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    bill_id INTEGER NOT NULL,
    outlet_id INTEGER NOT NULL,
    company_id INTEGER NOT NULL,
    product_id INTEGER NOT NULL,
    product_name TEXT NOT NULL,
    unit_price INTEGER NOT NULL CHECK(unit_price BETWEEN 0 AND 10000000000),
    qty INTEGER NOT NULL CHECK(qty BETWEEN 1 AND 1000),
    note TEXT NOT NULL DEFAULT '' CHECK(length(note) <= 200),
    station_id INTEGER,
    station_name TEXT,
    skip_kitchen INTEGER NOT NULL DEFAULT 0 CHECK(skip_kitchen IN (0, 1)),
    status TEXT NOT NULL DEFAULT 'ADDED' CHECK(status IN ('ADDED', 'SENT', 'IN_PREP', 'READY', 'DELIVERED', 'CANCELED', 'VOID')),
    status_reason TEXT CHECK(status_reason IS NULL OR length(status_reason) <= 300),
    status_changed_by INTEGER REFERENCES users(id),
    status_changed_at TEXT,
    created_by INTEGER NOT NULL REFERENCES users(id),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    FOREIGN KEY (bill_id, outlet_id) REFERENCES resto_bills(id, outlet_id),
    FOREIGN KEY (product_id, company_id) REFERENCES resto_products(id, company_id),
    FOREIGN KEY (station_id, outlet_id) REFERENCES resto_stations(id, outlet_id)
  );
  CREATE INDEX resto_bill_items_bill ON resto_bill_items(bill_id);
  CREATE INDEX resto_bill_items_station ON resto_bill_items(station_id, status);
  CREATE TABLE resto_bill_item_modifiers (
    item_id INTEGER NOT NULL REFERENCES resto_bill_items(id),
    modifier_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    price INTEGER NOT NULL CHECK(price BETWEEN 0 AND 10000000000),
    PRIMARY KEY (item_id, modifier_id)
  );
  CREATE TABLE resto_bill_counters (
    outlet_id INTEGER NOT NULL REFERENCES resto_outlets(id),
    business_date TEXT NOT NULL,
    last_seq INTEGER NOT NULL,
    PRIMARY KEY (outlet_id, business_date)
  );
  CREATE TABLE resto_operations (
    outlet_id INTEGER NOT NULL REFERENCES resto_outlets(id),
    key TEXT NOT NULL CHECK(length(key) BETWEEN 8 AND 64),
    kind TEXT NOT NULL,
    payload TEXT NOT NULL,
    result TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    PRIMARY KEY (outlet_id, key)
  );`,
    },
    {
      name: 'resto_0005_fulfillment',
      sql: `ALTER TABLE resto_bill_items ADD COLUMN sent_at TEXT;
  CREATE INDEX resto_bill_items_outlet_status ON resto_bill_items(outlet_id, status);
  CREATE TABLE resto_item_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    item_id INTEGER NOT NULL REFERENCES resto_bill_items(id),
    from_status TEXT NOT NULL CHECK(from_status IN ('ADDED', 'SENT', 'IN_PREP', 'READY', 'DELIVERED', 'CANCELED', 'VOID')),
    to_status TEXT NOT NULL CHECK(to_status IN ('ADDED', 'SENT', 'IN_PREP', 'READY', 'DELIVERED', 'CANCELED', 'VOID')),
    actor_user_id INTEGER NOT NULL REFERENCES users(id),
    at TEXT NOT NULL,
    reason TEXT CHECK(reason IS NULL OR length(reason) <= 300),
    settled INTEGER NOT NULL CHECK(settled IN (0, 1))
  );
  CREATE INDEX resto_item_events_item ON resto_item_events(item_id, id);
  CREATE TRIGGER resto_item_events_no_update BEFORE UPDATE ON resto_item_events BEGIN SELECT RAISE(ABORT, 'item events are append-only'); END;
  CREATE TRIGGER resto_item_events_no_delete BEFORE DELETE ON resto_item_events BEGIN SELECT RAISE(ABORT, 'item events are append-only'); END;`,
    },
    {
      name: 'resto_0006_settlement',
      sql: `CREATE TABLE resto_settlements (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    bill_id INTEGER NOT NULL UNIQUE,
    outlet_id INTEGER NOT NULL,
    company_id INTEGER NOT NULL,
    business_date TEXT NOT NULL CHECK(business_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
    total INTEGER NOT NULL CHECK(typeof(total) = 'integer' AND total BETWEEN 0 AND 10000000000),
    cash_tendered INTEGER CHECK(cash_tendered IS NULL OR (typeof(cash_tendered) = 'integer' AND cash_tendered BETWEEN 0 AND 10000000000)),
    cash_change INTEGER CHECK(cash_change IS NULL OR (typeof(cash_change) = 'integer' AND cash_change BETWEEN 0 AND 10000000000)),
    settled_by INTEGER NOT NULL REFERENCES users(id),
    settled_at TEXT NOT NULL,
    UNIQUE (id, outlet_id),
    CHECK ((cash_tendered IS NULL) = (cash_change IS NULL)),
    FOREIGN KEY (bill_id, outlet_id) REFERENCES resto_bills(id, outlet_id),
    FOREIGN KEY (outlet_id, company_id) REFERENCES resto_outlets(id, company_id)
  );
  CREATE INDEX resto_settlements_day ON resto_settlements(outlet_id, business_date);
  CREATE TABLE resto_payments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    settlement_id INTEGER NOT NULL,
    bill_id INTEGER NOT NULL,
    outlet_id INTEGER NOT NULL,
    company_id INTEGER NOT NULL,
    method TEXT NOT NULL CHECK(method IN ('CASH', 'QRIS', 'TRANSFER', 'DEBIT', 'CREDIT', 'OTHER')),
    amount INTEGER NOT NULL CHECK(typeof(amount) = 'integer' AND amount BETWEEN 1 AND 10000000000),
    reference TEXT CHECK(reference IS NULL OR length(reference) <= 100),
    actor_user_id INTEGER NOT NULL REFERENCES users(id),
    at TEXT NOT NULL,
    FOREIGN KEY (settlement_id, outlet_id) REFERENCES resto_settlements(id, outlet_id),
    FOREIGN KEY (bill_id, outlet_id) REFERENCES resto_bills(id, outlet_id)
  );
  CREATE INDEX resto_payments_settlement ON resto_payments(settlement_id);
  CREATE TABLE resto_receipts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    bill_id INTEGER NOT NULL UNIQUE,
    settlement_id INTEGER NOT NULL UNIQUE,
    outlet_id INTEGER NOT NULL,
    snapshot TEXT NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (bill_id, outlet_id) REFERENCES resto_bills(id, outlet_id),
    FOREIGN KEY (settlement_id, outlet_id) REFERENCES resto_settlements(id, outlet_id)
  );
  CREATE TRIGGER resto_settlements_no_update BEFORE UPDATE ON resto_settlements BEGIN SELECT RAISE(ABORT, 'settlements are append-only'); END;
  CREATE TRIGGER resto_settlements_no_delete BEFORE DELETE ON resto_settlements BEGIN SELECT RAISE(ABORT, 'settlements are append-only'); END;
  CREATE TRIGGER resto_payments_no_update BEFORE UPDATE ON resto_payments BEGIN SELECT RAISE(ABORT, 'payments are append-only'); END;
  CREATE TRIGGER resto_payments_no_delete BEFORE DELETE ON resto_payments BEGIN SELECT RAISE(ABORT, 'payments are append-only'); END;
  CREATE TRIGGER resto_receipts_no_update BEFORE UPDATE ON resto_receipts BEGIN SELECT RAISE(ABORT, 'receipts are append-only'); END;
  CREATE TRIGGER resto_receipts_no_delete BEFORE DELETE ON resto_receipts BEGIN SELECT RAISE(ABORT, 'receipts are append-only'); END;`,
    },
    {
      name: 'resto_0007_live_events',
      sql: `CREATE TABLE resto_live_events (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    outlet_id INTEGER NOT NULL,
    kind TEXT NOT NULL CHECK(kind IN ('queue', 'bill', 'table'))
  );
  CREATE TRIGGER resto_live_bills_insert AFTER INSERT ON resto_bills BEGIN
    INSERT INTO resto_live_events (outlet_id, kind) VALUES (NEW.outlet_id, 'bill'), (NEW.outlet_id, 'table');
  END;
  CREATE TRIGGER resto_live_bills_update AFTER UPDATE ON resto_bills BEGIN
    INSERT INTO resto_live_events (outlet_id, kind) VALUES (NEW.outlet_id, 'bill'), (NEW.outlet_id, 'table');
  END;
  CREATE TRIGGER resto_live_items_insert AFTER INSERT ON resto_bill_items BEGIN
    INSERT INTO resto_live_events (outlet_id, kind) VALUES (NEW.outlet_id, 'queue'), (NEW.outlet_id, 'bill'), (NEW.outlet_id, 'table');
  END;
  CREATE TRIGGER resto_live_items_update AFTER UPDATE ON resto_bill_items BEGIN
    INSERT INTO resto_live_events (outlet_id, kind) VALUES (NEW.outlet_id, 'queue'), (NEW.outlet_id, 'bill'), (NEW.outlet_id, 'table');
  END;
  CREATE TRIGGER resto_live_payments_insert AFTER INSERT ON resto_payments BEGIN
    INSERT INTO resto_live_events (outlet_id, kind) VALUES (NEW.outlet_id, 'bill'), (NEW.outlet_id, 'table');
  END;`,
    },
    {
      // Outlets that exist keep the full flow they had (1, 1, 0); createOutlet writes the short flow for new ones.
      name: 'resto_0008_flow_options',
      sql: `ALTER TABLE resto_outlets ADD COLUMN two_step_kitchen INTEGER NOT NULL DEFAULT 1 CHECK(two_step_kitchen IN (0, 1));
  ALTER TABLE resto_outlets ADD COLUMN waiter_screen INTEGER NOT NULL DEFAULT 1 CHECK(waiter_screen IN (0, 1));
  ALTER TABLE resto_outlets ADD COLUMN auto_close INTEGER NOT NULL DEFAULT 0 CHECK(auto_close IN (0, 1));`,
    },
    {
      // Settlements from before shifts keep shift_id NULL; every new one records the settling account's open shift.
      name: 'resto_0009_shifts',
      sql: `CREATE TABLE resto_shift_counters (
    outlet_id INTEGER NOT NULL REFERENCES resto_outlets(id),
    business_date TEXT NOT NULL,
    last_seq INTEGER NOT NULL,
    PRIMARY KEY (outlet_id, business_date)
  );
  CREATE TABLE resto_shifts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    outlet_id INTEGER NOT NULL,
    company_id INTEGER NOT NULL,
    number TEXT NOT NULL,
    business_date TEXT NOT NULL CHECK(business_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
    user_id INTEGER NOT NULL REFERENCES users(id),
    opening_float INTEGER NOT NULL CHECK(typeof(opening_float) = 'integer' AND opening_float BETWEEN 0 AND 10000000000),
    opened_at TEXT NOT NULL,
    closed_at TEXT,
    closed_by INTEGER REFERENCES users(id),
    counted INTEGER CHECK(counted IS NULL OR (typeof(counted) = 'integer' AND counted BETWEEN 0 AND 10000000000)),
    expected INTEGER CHECK(expected IS NULL OR typeof(expected) = 'integer'),
    difference INTEGER CHECK(difference IS NULL OR typeof(difference) = 'integer'),
    note TEXT NOT NULL DEFAULT '' CHECK(length(note) <= 300),
    forced INTEGER NOT NULL DEFAULT 0 CHECK(forced IN (0, 1)),
    UNIQUE (outlet_id, number),
    UNIQUE (id, outlet_id),
    CHECK ((closed_at IS NULL) = (closed_by IS NULL) AND (closed_at IS NULL) = (counted IS NULL) AND (closed_at IS NULL) = (expected IS NULL) AND (closed_at IS NULL) = (difference IS NULL)),
    CHECK (difference IS NULL OR difference = counted - expected),
    CHECK (difference IS NULL OR difference = 0 OR length(note) > 0),
    FOREIGN KEY (outlet_id, company_id) REFERENCES resto_outlets(id, company_id)
  );
  CREATE UNIQUE INDEX resto_shifts_one_open ON resto_shifts(outlet_id, user_id) WHERE closed_at IS NULL;
  CREATE INDEX resto_shifts_outlet ON resto_shifts(outlet_id, id);
  CREATE TRIGGER resto_shifts_closed BEFORE UPDATE ON resto_shifts WHEN OLD.closed_at IS NOT NULL BEGIN SELECT RAISE(ABORT, 'a closed shift is immutable'); END;
  CREATE TRIGGER resto_shifts_no_delete BEFORE DELETE ON resto_shifts BEGIN SELECT RAISE(ABORT, 'shifts are never deleted'); END;
  CREATE TABLE resto_cash_movements (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    shift_id INTEGER NOT NULL,
    outlet_id INTEGER NOT NULL,
    kind TEXT NOT NULL CHECK(kind IN ('IN', 'OUT')),
    amount INTEGER NOT NULL CHECK(typeof(amount) = 'integer' AND amount BETWEEN 1 AND 10000000000),
    reason TEXT NOT NULL CHECK(length(reason) BETWEEN 1 AND 100),
    actor_user_id INTEGER NOT NULL REFERENCES users(id),
    at TEXT NOT NULL,
    FOREIGN KEY (shift_id, outlet_id) REFERENCES resto_shifts(id, outlet_id)
  );
  CREATE INDEX resto_cash_movements_shift ON resto_cash_movements(shift_id);
  CREATE TRIGGER resto_cash_movements_open BEFORE INSERT ON resto_cash_movements
    WHEN (SELECT closed_at FROM resto_shifts WHERE id = NEW.shift_id) IS NOT NULL BEGIN SELECT RAISE(ABORT, 'the shift is closed'); END;
  CREATE TRIGGER resto_cash_movements_no_update BEFORE UPDATE ON resto_cash_movements BEGIN SELECT RAISE(ABORT, 'cash movements are append-only'); END;
  CREATE TRIGGER resto_cash_movements_no_delete BEFORE DELETE ON resto_cash_movements BEGIN SELECT RAISE(ABORT, 'cash movements are append-only'); END;
  ALTER TABLE resto_settlements ADD COLUMN shift_id INTEGER REFERENCES resto_shifts(id);
  CREATE INDEX resto_settlements_shift ON resto_settlements(shift_id);
  CREATE TRIGGER resto_settlements_open_shift BEFORE INSERT ON resto_settlements
    WHEN NEW.shift_id IS NOT NULL AND (SELECT closed_at FROM resto_shifts WHERE id = NEW.shift_id AND outlet_id = NEW.outlet_id) IS NOT NULL
    BEGIN SELECT RAISE(ABORT, 'the shift is closed'); END;`,
    },
    {
      // Outlets made before every new outlet got a "Dapur" station get one now, once, if they have no station at all.
      name: 'resto_0010_default_station',
      sql: `INSERT INTO resto_stations (outlet_id, name) SELECT o.id, 'Dapur' FROM resto_outlets o WHERE NOT EXISTS (SELECT 1 FROM resto_stations s WHERE s.outlet_id = o.id);`,
    },
    {
      // Kiosk displays (kitchen display & customer display) paired via 6-digit code and httpOnly cookie.
      name: 'resto_0011_screens',
      sql: `CREATE TABLE resto_screen_pairings (
    code TEXT PRIMARY KEY CHECK(length(code) = 6 AND code NOT GLOB '*[^0-9]*'),
    token_hash TEXT NOT NULL UNIQUE CHECK(length(token_hash) = 64),
    expires_at TEXT NOT NULL
  );
  CREATE TABLE resto_screens (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    outlet_id INTEGER NOT NULL REFERENCES resto_outlets(id),
    kind TEXT NOT NULL CHECK(kind IN ('kitchen', 'customer')),
    name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 80),
    token_hash TEXT NOT NULL UNIQUE CHECK(length(token_hash) = 64),
    paired_by INTEGER NOT NULL REFERENCES users(id),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    last_seen_at TEXT,
    revoked_at TEXT,
    UNIQUE (id, outlet_id)
  );
  CREATE INDEX resto_screens_outlet ON resto_screens(outlet_id, revoked_at);
  CREATE TABLE resto_screen_stations (
    screen_id INTEGER NOT NULL,
    outlet_id INTEGER NOT NULL,
    station_id INTEGER NOT NULL,
    PRIMARY KEY (screen_id, station_id),
    FOREIGN KEY (screen_id, outlet_id) REFERENCES resto_screens(id, outlet_id) ON DELETE CASCADE,
    FOREIGN KEY (station_id, outlet_id) REFERENCES resto_stations(id, outlet_id) ON DELETE CASCADE
  );
  CREATE INDEX resto_screen_stations_outlet ON resto_screen_stations(outlet_id, screen_id);`,
    },
    {
      // Customer display settings, active cashier bill pointer, and promo slideshow images per outlet.
      name: 'resto_0012_customer_display',
      sql: `CREATE TABLE resto_customer_displays (
    outlet_id INTEGER PRIMARY KEY REFERENCES resto_outlets(id),
    enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0, 1)),
    theme TEXT NOT NULL DEFAULT 'light' CHECK(theme IN ('light', 'dark')),
    show_items INTEGER NOT NULL DEFAULT 1 CHECK(show_items IN (0, 1)),
    thank_you_seconds INTEGER NOT NULL DEFAULT 6 CHECK(thank_you_seconds BETWEEN 1 AND 60),
    slide_seconds INTEGER NOT NULL DEFAULT 8 CHECK(slide_seconds BETWEEN 3 AND 120),
    welcome_text TEXT NOT NULL DEFAULT 'Selamat datang! Terima kasih sudah berkunjung.' CHECK(length(welcome_text) <= 200),
    ticker_text TEXT NOT NULL DEFAULT '' CHECK(length(ticker_text) <= 500),
    active_bill_id INTEGER REFERENCES resto_bills(id),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  );
  CREATE TABLE resto_display_slides (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    outlet_id INTEGER NOT NULL REFERENCES resto_outlets(id),
    mime TEXT NOT NULL CHECK(mime IN ('image/jpeg', 'image/png', 'image/webp')),
    data BLOB NOT NULL,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  );
  CREATE INDEX resto_display_slides_outlet ON resto_display_slides(outlet_id, sort_order, id);`,
    },
    {
      // Allow 'waiter' as a third kiosk screen kind alongside 'kitchen' and 'customer'.
      name: 'resto_0013_waiter_screen',
      sql: `CREATE TABLE resto_screens_new (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    outlet_id INTEGER NOT NULL REFERENCES resto_outlets(id),
    kind TEXT NOT NULL CHECK(kind IN ('kitchen', 'waiter', 'customer')),
    name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 80),
    token_hash TEXT NOT NULL UNIQUE CHECK(length(token_hash) = 64),
    paired_by INTEGER NOT NULL REFERENCES users(id),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    last_seen_at TEXT,
    revoked_at TEXT,
    UNIQUE (id, outlet_id)
  );
  INSERT INTO resto_screens_new (id, outlet_id, kind, name, token_hash, paired_by, created_at, last_seen_at, revoked_at)
    SELECT id, outlet_id, kind, name, token_hash, paired_by, created_at, last_seen_at, revoked_at FROM resto_screens;
  CREATE TABLE resto_screen_stations_new (
    screen_id INTEGER NOT NULL,
    outlet_id INTEGER NOT NULL,
    station_id INTEGER NOT NULL,
    PRIMARY KEY (screen_id, station_id),
    FOREIGN KEY (screen_id, outlet_id) REFERENCES resto_screens_new(id, outlet_id) ON DELETE CASCADE,
    FOREIGN KEY (station_id, outlet_id) REFERENCES resto_stations(id, outlet_id) ON DELETE CASCADE
  );
  INSERT INTO resto_screen_stations_new (screen_id, outlet_id, station_id)
    SELECT screen_id, outlet_id, station_id FROM resto_screen_stations;
  DROP TABLE resto_screen_stations;
  DROP TABLE resto_screens;
  ALTER TABLE resto_screens_new RENAME TO resto_screens;
  ALTER TABLE resto_screen_stations_new RENAME TO resto_screen_stations;
  CREATE INDEX resto_screens_outlet ON resto_screens(outlet_id, revoked_at);
  CREATE INDEX resto_screen_stations_outlet ON resto_screen_stations(outlet_id, screen_id);`,
    },
    {
      // Service charge, PB1, rounding, and a bill discount. Settlements from before keep subtotal NULL: their total was the subtotal.
      name: 'resto_0014_charges',
      sql: `ALTER TABLE resto_outlets ADD COLUMN service_bps INTEGER NOT NULL DEFAULT 0 CHECK(service_bps BETWEEN 0 AND 10000);
  ALTER TABLE resto_outlets ADD COLUMN tax_bps INTEGER NOT NULL DEFAULT 0 CHECK(tax_bps BETWEEN 0 AND 10000);
  ALTER TABLE resto_outlets ADD COLUMN rounding INTEGER NOT NULL DEFAULT 0 CHECK(rounding IN (0, 100, 500));
  ALTER TABLE resto_outlets ADD COLUMN cashier_discount_pct INTEGER NOT NULL DEFAULT 0 CHECK(cashier_discount_pct BETWEEN 0 AND 100);
  ALTER TABLE resto_bills ADD COLUMN discount_kind TEXT CHECK(discount_kind IS NULL OR discount_kind IN ('PERCENT', 'AMOUNT'));
  ALTER TABLE resto_bills ADD COLUMN discount_value INTEGER CHECK(discount_value IS NULL OR (typeof(discount_value) = 'integer' AND discount_value BETWEEN 1 AND 10000000000));
  ALTER TABLE resto_bills ADD COLUMN discount_reason TEXT CHECK(discount_reason IS NULL OR length(discount_reason) BETWEEN 1 AND 300);
  ALTER TABLE resto_bills ADD COLUMN discount_limit INTEGER CHECK(discount_limit IS NULL OR discount_limit BETWEEN 0 AND 100);
  ALTER TABLE resto_settlements ADD COLUMN subtotal INTEGER;
  ALTER TABLE resto_settlements ADD COLUMN discount INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE resto_settlements ADD COLUMN service INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE resto_settlements ADD COLUMN tax INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE resto_settlements ADD COLUMN rounding INTEGER NOT NULL DEFAULT 0;`,
    },
    {
      // Full-bill refunds. The amounts are the settlement's, which never changes; `cash` is what left the named drawer.
      name: 'resto_0015_refunds',
      sql: `CREATE TABLE resto_refunds (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    bill_id INTEGER NOT NULL UNIQUE,
    settlement_id INTEGER NOT NULL UNIQUE,
    outlet_id INTEGER NOT NULL,
    company_id INTEGER NOT NULL,
    business_date TEXT NOT NULL CHECK(business_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
    total INTEGER NOT NULL CHECK(typeof(total) = 'integer' AND total BETWEEN 1 AND 10000000000),
    cash INTEGER NOT NULL CHECK(typeof(cash) = 'integer' AND cash BETWEEN 0 AND total),
    shift_id INTEGER,
    reason TEXT NOT NULL CHECK(length(reason) BETWEEN 1 AND 300),
    refunded_by INTEGER NOT NULL REFERENCES users(id),
    refunded_at TEXT NOT NULL,
    CHECK ((cash = 0) = (shift_id IS NULL)),
    FOREIGN KEY (bill_id, outlet_id) REFERENCES resto_bills(id, outlet_id),
    FOREIGN KEY (settlement_id, outlet_id) REFERENCES resto_settlements(id, outlet_id),
    FOREIGN KEY (shift_id, outlet_id) REFERENCES resto_shifts(id, outlet_id),
    FOREIGN KEY (outlet_id, company_id) REFERENCES resto_outlets(id, company_id)
  );
  CREATE INDEX resto_refunds_day ON resto_refunds(outlet_id, business_date);
  CREATE INDEX resto_refunds_shift ON resto_refunds(shift_id);
  CREATE TRIGGER resto_refunds_open_shift BEFORE INSERT ON resto_refunds
    WHEN NEW.shift_id IS NOT NULL AND (SELECT closed_at FROM resto_shifts WHERE id = NEW.shift_id) IS NOT NULL BEGIN SELECT RAISE(ABORT, 'the shift is closed'); END;
  CREATE TRIGGER resto_refunds_no_update BEFORE UPDATE ON resto_refunds BEGIN SELECT RAISE(ABORT, 'refunds are append-only'); END;
  CREATE TRIGGER resto_refunds_no_delete BEFORE DELETE ON resto_refunds BEGIN SELECT RAISE(ABORT, 'refunds are append-only'); END;
  CREATE TRIGGER resto_live_refunds_insert AFTER INSERT ON resto_refunds BEGIN
    INSERT INTO resto_live_events (outlet_id, kind) VALUES (NEW.outlet_id, 'bill'), (NEW.outlet_id, 'table');
  END;`,
    },
    {
      // Fewer rows written per order. Live notices are no longer queued in the database (live.ts), and the station
      // index cost a row on every line and status change for a check that the outlet index serves (blockers.ts).
      name: 'resto_0016_fewer_writes',
      sql: `DROP TRIGGER resto_live_bills_insert;
  DROP TRIGGER resto_live_bills_update;
  DROP TRIGGER resto_live_items_insert;
  DROP TRIGGER resto_live_items_update;
  DROP TRIGGER resto_live_payments_insert;
  DROP TRIGGER resto_live_refunds_insert;
  DROP TABLE resto_live_events;
  DROP INDEX resto_bill_items_station;`,
    },
    {
      // The steps of cooking and serving live on the line, which each of them rewrites anyway, so they cost no extra
      // row. Cancellations and voids stay in resto_item_events (append-only; reports and shifts read them). Events of
      // earlier steps stay there too.
      name: 'resto_0017_history_on_line',
      sql: `ALTER TABLE resto_bill_items ADD COLUMN history TEXT NOT NULL DEFAULT '[]';`,
    },
    {
      // A backup writes each value as one SQL literal, and Cloudflare's SQLite refuses statements over 100 KB: slides
      // are kept in pieces of 40,000 bytes (80 KB in hex).
      name: 'resto_0018_slide_chunks',
      sql: `CREATE TABLE resto_display_slide_chunks (
    slide_id INTEGER NOT NULL REFERENCES resto_display_slides(id) ON DELETE CASCADE,
    seq INTEGER NOT NULL,
    data BLOB NOT NULL,
    PRIMARY KEY (slide_id, seq)
  ) WITHOUT ROWID;
  INSERT INTO resto_display_slide_chunks (slide_id, seq, data)
    WITH RECURSIVE n(x) AS (SELECT 0 UNION ALL SELECT x + 1 FROM n WHERE x < 37)
    SELECT s.id, n.x, substr(s.data, n.x * 40000 + 1, 40000) FROM resto_display_slides s JOIN n ON n.x * 40000 < length(s.data);
  ALTER TABLE resto_display_slides DROP COLUMN data;`,
    },
    {
      // Which order a customer screen shows is kept per screen, so two cashiers each drive their own (the outlet-wide
      // column resto_customer_displays.active_bill_id is no longer read).
      name: 'resto_0019_screen_bill',
      sql: `ALTER TABLE resto_screens ADD COLUMN active_bill_id INTEGER REFERENCES resto_bills(id);
  UPDATE resto_screens SET active_bill_id = (SELECT d.active_bill_id FROM resto_customer_displays d WHERE d.outlet_id = resto_screens.outlet_id) WHERE kind = 'customer';`,
    },
  ],
  rowlessTables: ['resto_screen_pairings'],
  /** Pings are answered by the runtime, so an idle socket never wakes the object. */
  init: ({ state }) => restoLive.enableAutoPong(state),
  /** WebSocket upgrades built by routes/api/resto/outlets/[outletId]/live.ts, after it checked access. */
  fetch: ({ state }, request) => request.headers.get('Upgrade') === 'websocket' ? restoLive.accept(state, request) : null,
  rpc: {
    restoMe: read(({ sql }, userId: number) => restoScope.me(sql, userId)),
    restoCreateCompany: write(({ storage }, token: string | null, input: unknown) => restoCompany.createCompany(storage, token, input)),
    restoCompany: read(({ sql }, userId: number, companyId: number) => restoCompany.getCompany(sql, userId, companyId)),
    restoRenameCompany: write(({ storage }, userId: number, companyId: number, input: unknown) => restoCompany.renameCompany(storage, userId, companyId, input)),
    restoOutlets: read(({ sql }, userId: number, companyId: number) => restoOutlet.listOutlets(sql, userId, companyId)),
    restoCreateOutlet: write(({ storage }, userId: number, companyId: number, input: unknown) => restoOutlet.createOutlet(storage, userId, companyId, input)),
    restoUpdateOutlet: write(({ storage }, userId: number, companyId: number, outletId: number, input: unknown) => restoOutlet.updateOutlet(storage, userId, companyId, outletId, input)),
    restoMembers: read(({ sql }, userId: number, companyId: number) => restoMembers.listMembers(sql, userId, companyId)),
    restoAddMember: write(({ storage, env }, userId: number, companyId: number, input: unknown) => restoMembers.addMember(storage, env.AUTH_PEPPER, userId, companyId, input)),
    restoUpdateMember: write(({ storage, state }, userId: number, companyId: number, memberId: number, input: unknown) => revoked(state, restoMembers.updateMember(storage, userId, companyId, memberId, input), memberId)),
    restoSetStaffRole: write(({ storage, state }, userId: number, companyId: number, memberId: number, outletId: number, input: unknown) => revoked(state, restoMembers.setStaffRole(storage, userId, companyId, memberId, outletId, input), memberId)),
    restoOutlet: read(({ sql }, userId: number, outletId: number) => restoOutlet.getOutlet(sql, userId, outletId)),
    restoUpdateFlow: write(({ storage }, userId: number, outletId: number, input: unknown) => restoOutlet.updateFlow(storage, userId, outletId, input)),
    restoUpdateCharges: write(({ storage }, userId: number, outletId: number, input: unknown) => restoOutlet.updateCharges(storage, userId, outletId, input)),
    restoSetDiscount: write(({ storage, state }, userId: number, outletId: number, billId: number, input: unknown) => done(state, outletId, restoDiscount.setDiscount(storage, userId, outletId, billId, input), BILL)),
    restoRemoveDiscount: write(({ storage, state }, userId: number, outletId: number, billId: number) => done(state, outletId, restoDiscount.removeDiscount(storage, userId, outletId, billId), BILL)),
    restoUpdateReceipt: write(({ storage }, userId: number, outletId: number, input: unknown) => restoOutlet.updateReceipt(storage, userId, outletId, input)),
    restoStations: read(({ sql }, userId: number, outletId: number) => restoSetup.listStations(sql, userId, outletId)),
    restoCreateStation: write(({ storage }, userId: number, outletId: number, input: unknown) => restoSetup.createStation(storage, userId, outletId, input)),
    restoUpdateStation: write(({ storage }, userId: number, outletId: number, stationId: number, input: unknown) => restoSetup.updateStation(storage, userId, outletId, stationId, input)),
    restoTables: read(({ sql }, userId: number, outletId: number) => restoSetup.listTables(sql, userId, outletId)),
    restoCreateTable: write(({ storage }, userId: number, outletId: number, input: unknown) => restoSetup.createTable(storage, userId, outletId, input)),
    restoUpdateTable: write(({ storage }, userId: number, outletId: number, tableId: number, input: unknown) => restoSetup.updateTable(storage, userId, outletId, tableId, input)),
    restoStaff: read(({ sql }, userId: number, outletId: number) => restoSetup.listStaff(sql, userId, outletId)),
    restoSetStations: write(({ storage }, userId: number, outletId: number, staffUserId: number, input: unknown) => restoSetup.setStationAssignments(storage, userId, outletId, staffUserId, input)),
    restoCategories: read(({ sql }, userId: number, companyId: number) => restoCatalog.listCategories(sql, userId, companyId)),
    restoCreateCategory: write(({ storage }, userId: number, companyId: number, input: unknown) => restoCatalog.createCategory(storage, userId, companyId, input)),
    restoUpdateCategory: write(({ storage }, userId: number, companyId: number, id: number, input: unknown) => restoCatalog.updateCategory(storage, userId, companyId, id, input)),
    restoCatalogModifiers: read(({ sql }, userId: number, companyId: number) => restoCatalog.listModifiers(sql, userId, companyId)),
    restoCreateModifier: write(({ storage }, userId: number, companyId: number, input: unknown) => restoCatalog.createModifier(storage, userId, companyId, input)),
    restoUpdateModifier: write(({ storage }, userId: number, companyId: number, id: number, input: unknown) => restoCatalog.updateModifier(storage, userId, companyId, id, input)),
    restoProducts: read(({ sql }, userId: number, companyId: number) => restoCatalog.listProducts(sql, userId, companyId)),
    restoCreateProduct: write(({ storage }, userId: number, companyId: number, input: unknown) => restoCatalog.createProduct(storage, userId, companyId, input)),
    restoUpdateProduct: write(({ storage }, userId: number, companyId: number, productId: number, input: unknown) => restoCatalog.updateProduct(storage, userId, companyId, productId, input)),
    restoSetProductModifiers: write(({ storage }, userId: number, companyId: number, productId: number, input: unknown) => restoCatalog.setProductModifiers(storage, userId, companyId, productId, input)),
    restoStartCompany: write(({ storage }, token: string | null, input: unknown) => restoWizard.startCompany(storage, token, input)),
    restoQuickMenu: write(({ storage }, userId: number, outletId: number, input: unknown) => restoWizard.quickMenu(storage, userId, outletId, input)),
    restoBulkTables: write(({ storage }, userId: number, outletId: number, input: unknown) => restoWizard.bulkTables(storage, userId, outletId, input)),
    restoChecklist: read(({ sql }, userId: number, outletId: number) => restoWizard.checklist(sql, userId, outletId)),
    restoProductForm: read(({ sql }, userId: number, companyId: number, productId: number | null) => restoProducts.productForm(sql, userId, companyId, productId)),
    restoSaveProduct: write(({ storage }, userId: number, companyId: number, input: unknown) => restoProducts.saveProduct(storage, userId, companyId, input)),
    restoMenu: read(({ sql }, userId: number, outletId: number) => restoMenu.listMenu(sql, userId, outletId)),
    restoUpdateMenuEntry: write(({ storage }, userId: number, outletId: number, productId: number, input: unknown) => restoMenu.updateMenuEntry(storage, userId, outletId, productId, input)),
    restoOutletModifiers: read(({ sql }, userId: number, outletId: number) => restoMenu.listOutletModifiers(sql, userId, outletId)),
    restoUpdateOutletModifier: write(({ storage }, userId: number, outletId: number, modifierId: number, input: unknown) => restoMenu.updateOutletModifier(storage, userId, outletId, modifierId, input)),
    restoBills: read(({ sql }, userId: number, outletId: number) => restoBills.listBills(sql, userId, outletId)),
    restoCreateBill: write(({ storage, state }, userId: number, outletId: number, input: unknown) => done(state, outletId, restoBills.createBill(storage, userId, outletId, input), BILL)),
    restoBill: read(({ sql }, userId: number, outletId: number, billId: number) => restoBills.getBill(sql, userId, outletId, billId)),
    restoUpdateBill: write(({ storage, state }, userId: number, outletId: number, billId: number, input: unknown) => done(state, outletId, restoBills.updateBill(storage, userId, outletId, billId, input), BILL)),
    restoCancelBill: write(({ storage, state }, userId: number, outletId: number, billId: number, input: unknown) => done(state, outletId, restoBills.cancelBill(storage, userId, outletId, billId, input))),
    restoAddItem: write(({ storage, state }, userId: number, outletId: number, billId: number, input: unknown) => done(state, outletId, restoItems.addItem(storage, userId, outletId, billId, input))),
    restoEditItem: write(({ storage, state }, userId: number, outletId: number, billId: number, itemId: number, input: unknown) => done(state, outletId, restoItems.editItem(storage, userId, outletId, billId, itemId, input))),
    restoCancelItem: write(({ storage, state }, userId: number, outletId: number, billId: number, itemId: number, input: unknown) => done(state, outletId, restoItems.cancelItem(storage, userId, outletId, billId, itemId, input))),
    restoSubmitBill: write(({ storage, state }, userId: number, outletId: number, billId: number, input: unknown) => done(state, outletId, restoFulfillment.submitBill(storage, userId, outletId, billId, input))),
    restoSplitBill: write(({ storage, state }, userId: number, outletId: number, billId: number, input: unknown) => done(state, outletId, restoSplit.splitBill(storage, userId, outletId, billId, input))),
    restoAdvanceItems: write(({ storage, state }, userId: number, outletId: number, input: unknown) => done(state, outletId, restoFulfillment.advanceItems(storage, userId, outletId, input))),
    restoItemStatus: write(({ storage, state }, userId: number, outletId: number, itemId: number, input: unknown) => done(state, outletId, restoFulfillment.changeStatus(storage, userId, outletId, itemId, input))),
    restoKitchenQueue: read(({ sql }, userId: number, outletId: number, stationId: number | null) => restoQueues.kitchenQueue(sql, userId, outletId, stationId)),
    restoCompanyReport: read(({ sql }, userId: number, companyId: number, query: restoReports.ReportQuery) => restoReports.companyReport(sql, userId, companyId, query)),
    restoOutletReport: read(({ sql }, userId: number, outletId: number, query: restoReports.ReportQuery) => restoReports.outletReport(sql, userId, outletId, query)),
    restoOutletTransactions: read(({ sql }, userId: number, outletId: number, query: restoReports.ReportQuery) => restoReports.outletTransactions(sql, userId, outletId, query)),
    restoCompanyAudit: read(({ sql }, userId: number, companyId: number, query: { limit?: string; before?: string; outletId?: string }) => restoReports.companyAudit(sql, userId, companyId, query)),
    restoOutletAudit: read(({ sql }, userId: number, outletId: number, query: { limit?: string; before?: string }) => restoReports.outletAudit(sql, userId, outletId, query)),
    restoCanListen: read(({ sql }, userId: number, outletId: number) => restoLive.canListen(sql, userId, outletId)),
    restoReadyList: read(({ sql }, userId: number, outletId: number) => restoQueues.readyList(sql, userId, outletId)),
    restoSettleBill: write(({ storage, state }, userId: number, outletId: number, billId: number, input: unknown) => done(state, outletId, restoSettlement.settleBill(storage, userId, outletId, billId, input), BILL)),
    restoRefundBill: write(({ storage, state }, userId: number, outletId: number, billId: number, input: unknown) => done(state, outletId, restoRefund.refundBill(storage, userId, outletId, billId, input))),
    restoReceipt: read(({ sql }, userId: number, outletId: number, billId: number) => restoSettlement.getReceipt(sql, userId, outletId, billId)),
    restoOpenShift: write(({ storage }, userId: number, outletId: number, input: unknown) => restoShifts.openShift(storage, userId, outletId, input)),
    restoCurrentShift: read(({ sql }, userId: number, outletId: number) => restoShifts.currentShift(sql, userId, outletId)),
    restoShift: read(({ sql }, userId: number, outletId: number, shiftId: number) => restoShifts.getShift(sql, userId, outletId, shiftId)),
    restoShifts: read(({ sql }, userId: number, outletId: number, query: Record<string, string | undefined>) => restoShifts.listShifts(sql, userId, outletId, query)),
    restoShiftCash: write(({ storage }, userId: number, outletId: number, shiftId: number, input: unknown) => restoShifts.addCash(storage, userId, outletId, shiftId, input)),
    restoCloseShift: write(({ storage }, userId: number, outletId: number, shiftId: number, input: unknown, force: boolean) => restoShifts.closeShift(storage, userId, outletId, shiftId, input, force)),
    restoStartOrder: write(({ storage, state }, userId: number, outletId: number, input: unknown) => done(state, outletId, restoOrders.startOrder(storage, userId, outletId, input))),
    restoSaveOrder: write(({ storage, state }, userId: number, outletId: number, billId: number, input: unknown) => done(state, outletId, restoOrders.saveOrder(storage, userId, outletId, billId, input))),
    restoPayOrder: write(({ storage, state }, userId: number, outletId: number, billId: number, input: unknown) => done(state, outletId, restoOrders.payOrder(storage, userId, outletId, billId, input))),
    restoCloseBill: write(({ storage, state }, userId: number, outletId: number, billId: number, input: unknown) => done(state, outletId, restoClosure.closeBill(storage, userId, outletId, billId, input), BILL)),
    restoReleaseTable: write(({ storage, state }, userId: number, outletId: number, tableId: number, input: unknown) => done(state, outletId, restoClosure.releaseTable(storage, userId, outletId, tableId, input), BILL)),
    restoOccupiedTables: read(({ sql }, userId: number, outletId: number) => restoClosure.occupiedTables(sql, userId, outletId)),
    restoRequestPairing: write(({ storage }, tokenHash: string, clientKey: string) => restoScreens.requestPairing(storage, tokenHash, clientKey)),
    restoScreenState: read(({ sql }, tokenHash: string) => restoScreens.screenState(sql, tokenHash)),
    restoListScreens: read(({ sql }, userId: number, outletId: number) => restoScreens.listScreens(sql, userId, outletId)),
    restoApproveScreen: write(({ storage }, userId: number, outletId: number, input: unknown) => restoScreens.approveScreen(storage, userId, outletId, input)),
    restoUpdateScreen: write(({ storage, state }, userId: number, outletId: number, screenId: number, input: unknown) => restoScreens.updateScreen(storage, state, userId, outletId, screenId, input)),
    restoDeleteScreen: write(({ storage }, userId: number, outletId: number, screenId: number) => restoScreens.deleteScreen(storage, userId, outletId, screenId)),
    restoScreenSocket: read(({ sql }, tokenHash: string) => restoScreens.screenSocketInfo(sql, tokenHash)),
    restoScreenQueue: write(({ storage }, tokenHash: string) => restoScreens.screenKitchenQueue(storage, tokenHash)),
    restoScreenAdvance: write(({ storage, state }, tokenHash: string, input: unknown) => done(state, screenOutlet(storage.sql, tokenHash), restoScreens.screenKitchenAdvance(storage, tokenHash, input))),
    restoCustomerDisplay: read(({ sql }, userId: number, outletId: number) => restoCustomerDisplay.getCustomerDisplay(sql, userId, outletId)),
    restoUpdateCustomerDisplay: write(({ storage, state }, userId: number, outletId: number, input: unknown) => restoCustomerDisplay.updateCustomerDisplay(storage, state, userId, outletId, input)),
    restoSetActiveDisplayBill: write(({ storage, state }, userId: number, outletId: number, input: unknown) => restoCustomerDisplay.setActiveDisplayBill(storage, state, userId, outletId, input)),
    restoAddDisplaySlide: write(({ storage, state }, userId: number, outletId: number, bytes: Uint8Array) => restoCustomerDisplay.addDisplaySlide(storage, state, userId, outletId, bytes)),
    restoMoveDisplaySlide: write(({ storage, state }, userId: number, outletId: number, slideId: number, input: unknown) => restoCustomerDisplay.moveDisplaySlide(storage, state, userId, outletId, slideId, input)),
    restoDeleteDisplaySlide: write(({ storage, state }, userId: number, outletId: number, slideId: number) => restoCustomerDisplay.deleteDisplaySlide(storage, state, userId, outletId, slideId)),
    restoOutletSlideImage: read(({ sql }, userId: number, outletId: number, slideId: number) => restoCustomerDisplay.readOutletSlideImage(sql, userId, outletId, slideId)),
    restoScreenSlideImage: read(({ sql }, tokenHash: string, slideId: number) => restoCustomerDisplay.readScreenSlideImage(sql, tokenHash, slideId)),
    restoScreenCustomerView: write(({ storage }, tokenHash: string) => restoCustomerDisplay.screenCustomerView(storage, tokenHash)),
    restoScreenWaiterView: write(({ storage }, tokenHash: string) => restoScreens.screenWaiterView(storage, tokenHash)),
    restoScreenWaiterDeliver: write(({ storage, state }, tokenHash: string, input: unknown) => done(state, screenOutlet(storage.sql, tokenHash), restoScreens.screenWaiterDeliver(storage, tokenHash, input))),
    restoScreenWaiterReleaseTable: write(({ storage, state }, tokenHash: string, input: unknown) => done(state, screenOutlet(storage.sql, tokenHash), restoScreens.screenWaiterReleaseTable(storage, tokenHash, input), BILL)),
  },
})
export default plugin

declare module '@/server/db' { interface Db extends RpcOf<typeof plugin> {} }
