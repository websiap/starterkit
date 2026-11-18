// The plugin's migrations, in order. Append only: never edit one a database may have applied (AGENTS.md).

const NOW = `(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`

export const migrations = [
  {
    name: 'event_0001_events_dates_tickets',
    sql: `CREATE TABLE event_locations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 120),
    address TEXT NOT NULL DEFAULT '',
    maps_url TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT ${NOW},
    updated_at TEXT NOT NULL DEFAULT ${NOW}
  );

  CREATE TABLE events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    slug TEXT NOT NULL UNIQUE,
    title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 150),
    description TEXT NOT NULL DEFAULT '',
    category TEXT NOT NULL DEFAULT '',
    kind TEXT NOT NULL CHECK(kind IN ('single', 'recurring')),
    status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft', 'live', 'archived')),
    timezone TEXT NOT NULL DEFAULT 'Asia/Jakarta',
    location_type TEXT NOT NULL DEFAULT 'venue' CHECK(location_type IN ('venue', 'online')),
    venue_name TEXT NOT NULL DEFAULT '',
    venue_address TEXT NOT NULL DEFAULT '',
    maps_url TEXT NOT NULL DEFAULT '',
    online_url TEXT NOT NULL DEFAULT '',
    online_note TEXT NOT NULL DEFAULT '',
    cover_key TEXT,
    design TEXT NOT NULL DEFAULT '{}',
    recurrence TEXT,
    settings TEXT NOT NULL DEFAULT '{}',
    setup_dismissed INTEGER NOT NULL DEFAULT 0,
    published_at TEXT,
    created_at TEXT NOT NULL DEFAULT ${NOW},
    updated_at TEXT NOT NULL DEFAULT ${NOW}
  );
  CREATE INDEX events_status ON events(status);

  CREATE TABLE event_dates (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    starts_at TEXT NOT NULL,
    ends_at TEXT NOT NULL,
    label TEXT,
    capacity INTEGER CHECK(capacity IS NULL OR capacity >= 0),
    status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'cancelled')),
    generated INTEGER NOT NULL DEFAULT 0,
    customized INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT ${NOW},
    updated_at TEXT NOT NULL DEFAULT ${NOW},
    CHECK(ends_at > starts_at)
  );
  CREATE INDEX event_dates_event ON event_dates(event_id, starts_at);

  CREATE TABLE event_ticket_categories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 80),
    description TEXT NOT NULL DEFAULT '',
    hidden INTEGER NOT NULL DEFAULT 0,
    sort INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX event_ticket_categories_event ON event_ticket_categories(event_id, sort);

  CREATE TABLE event_ticket_types (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    category_id INTEGER NOT NULL REFERENCES event_ticket_categories(id),
    name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 100),
    description TEXT NOT NULL DEFAULT '',
    kind TEXT NOT NULL DEFAULT 'ticket' CHECK(kind IN ('ticket', 'product')),
    price_type TEXT NOT NULL DEFAULT 'paid' CHECK(price_type IN ('paid', 'free', 'donation', 'tiered')),
    price INTEGER NOT NULL DEFAULT 0 CHECK(price >= 0),
    min_donation INTEGER NOT NULL DEFAULT 0 CHECK(min_donation >= 0),
    quantity INTEGER CHECK(quantity IS NULL OR quantity >= 0),
    quantity_scope TEXT NOT NULL DEFAULT 'per_date' CHECK(quantity_scope IN ('per_date', 'total')),
    min_per_order INTEGER NOT NULL DEFAULT 1 CHECK(min_per_order >= 1),
    max_per_order INTEGER NOT NULL DEFAULT 10 CHECK(max_per_order >= min_per_order),
    sale_starts_at TEXT,
    sale_ends_at TEXT,
    hide_before_sale INTEGER NOT NULL DEFAULT 0,
    hide_after_sale INTEGER NOT NULL DEFAULT 0,
    hide_when_sold_out INTEGER NOT NULL DEFAULT 0,
    show_remaining INTEGER NOT NULL DEFAULT 0,
    collapsed INTEGER NOT NULL DEFAULT 0,
    highlighted INTEGER NOT NULL DEFAULT 0,
    highlight_note TEXT NOT NULL DEFAULT '',
    hidden INTEGER NOT NULL DEFAULT 0,
    requires_promo INTEGER NOT NULL DEFAULT 0,
    paused INTEGER NOT NULL DEFAULT 0,
    release_tiers_in_order INTEGER NOT NULL DEFAULT 0,
    sort INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT ${NOW},
    updated_at TEXT NOT NULL DEFAULT ${NOW}
  );
  CREATE INDEX event_ticket_types_event ON event_ticket_types(event_id, category_id, sort);

  CREATE TABLE event_ticket_tiers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ticket_type_id INTEGER NOT NULL REFERENCES event_ticket_types(id) ON DELETE CASCADE,
    name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 80),
    price INTEGER NOT NULL CHECK(price >= 0),
    quantity INTEGER CHECK(quantity IS NULL OR quantity >= 0),
    hidden INTEGER NOT NULL DEFAULT 0,
    sort INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX event_ticket_tiers_type ON event_ticket_tiers(ticket_type_id, sort);

  CREATE TABLE event_date_tickets (
    date_id INTEGER NOT NULL REFERENCES event_dates(id) ON DELETE CASCADE,
    ticket_type_id INTEGER NOT NULL REFERENCES event_ticket_types(id) ON DELETE CASCADE,
    hidden INTEGER NOT NULL DEFAULT 0,
    price INTEGER CHECK(price IS NULL OR price >= 0),
    quantity INTEGER CHECK(quantity IS NULL OR quantity >= 0),
    PRIMARY KEY (date_id, ticket_type_id)
  );

  CREATE TABLE event_taxes_fees (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 60),
    description TEXT NOT NULL DEFAULT '',
    kind TEXT NOT NULL CHECK(kind IN ('tax', 'fee')),
    calculation TEXT NOT NULL CHECK(calculation IN ('percent', 'fixed')),
    rate REAL NOT NULL CHECK(rate >= 0),
    auto_add INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT ${NOW}
  );

  CREATE TABLE event_ticket_taxes_fees (
    ticket_type_id INTEGER NOT NULL REFERENCES event_ticket_types(id) ON DELETE CASCADE,
    tax_fee_id INTEGER NOT NULL REFERENCES event_taxes_fees(id) ON DELETE CASCADE,
    PRIMARY KEY (ticket_type_id, tax_fee_id)
  );`,
  },
  {
    name: 'event_0002_orders',
    sql: `CREATE TABLE event_orders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT NOT NULL UNIQUE,
    token TEXT NOT NULL,
    event_id INTEGER NOT NULL REFERENCES events(id),
    date_id INTEGER NOT NULL REFERENCES event_dates(id),
    status TEXT NOT NULL CHECK(status IN ('reserved', 'awaiting_payment', 'awaiting_transfer', 'completed', 'cancelled', 'expired', 'needs_refund')),
    name TEXT NOT NULL DEFAULT '',
    email TEXT NOT NULL DEFAULT '',
    phone TEXT NOT NULL DEFAULT '',
    subtotal INTEGER NOT NULL DEFAULT 0,
    discount INTEGER NOT NULL DEFAULT 0,
    tax INTEGER NOT NULL DEFAULT 0,
    fee INTEGER NOT NULL DEFAULT 0,
    total INTEGER NOT NULL DEFAULT 0,
    refunded INTEGER NOT NULL DEFAULT 0,
    promo_code_id INTEGER,
    reserved_until TEXT,
    payment_method TEXT CHECK(payment_method IS NULL OR payment_method IN ('duitku', 'transfer', 'cash', 'free')),
    payment_ref TEXT,
    paid_at TEXT,
    payment_reported_at TEXT,
    source TEXT NOT NULL DEFAULT 'online' CHECK(source IN ('online', 'manual')),
    notes TEXT NOT NULL DEFAULT '',
    completed_at TEXT,
    created_at TEXT NOT NULL DEFAULT ${NOW},
    updated_at TEXT NOT NULL DEFAULT ${NOW}
  );
  CREATE INDEX event_orders_event ON event_orders(event_id, created_at);
  CREATE INDEX event_orders_date ON event_orders(date_id, status);
  CREATE INDEX event_orders_hold ON event_orders(status, reserved_until);

  CREATE TABLE event_order_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    order_id INTEGER NOT NULL REFERENCES event_orders(id) ON DELETE CASCADE,
    ticket_type_id INTEGER NOT NULL REFERENCES event_ticket_types(id),
    tier_id INTEGER REFERENCES event_ticket_tiers(id) ON DELETE SET NULL,
    kind TEXT NOT NULL CHECK(kind IN ('ticket', 'product')),
    name TEXT NOT NULL,
    unit_price INTEGER NOT NULL CHECK(unit_price >= 0),
    quantity INTEGER NOT NULL CHECK(quantity > 0),
    discount INTEGER NOT NULL DEFAULT 0,
    tax INTEGER NOT NULL DEFAULT 0,
    fee INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX event_order_items_order ON event_order_items(order_id);
  CREATE INDEX event_order_items_ticket ON event_order_items(ticket_type_id);

  CREATE TABLE event_attendees (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT NOT NULL UNIQUE,
    order_id INTEGER NOT NULL REFERENCES event_orders(id) ON DELETE CASCADE,
    order_item_id INTEGER NOT NULL REFERENCES event_order_items(id) ON DELETE CASCADE,
    event_id INTEGER NOT NULL REFERENCES events(id),
    date_id INTEGER NOT NULL REFERENCES event_dates(id),
    ticket_type_id INTEGER NOT NULL REFERENCES event_ticket_types(id),
    name TEXT NOT NULL DEFAULT '',
    email TEXT NOT NULL DEFAULT '',
    phone TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'cancelled')),
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT ${NOW}
  );
  CREATE INDEX event_attendees_order ON event_attendees(order_id);
  CREATE INDEX event_attendees_event ON event_attendees(event_id, date_id);

  CREATE TABLE event_order_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    order_id INTEGER NOT NULL REFERENCES event_orders(id) ON DELETE CASCADE,
    action TEXT NOT NULL,
    actor TEXT NOT NULL DEFAULT '',
    detail TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT ${NOW}
  );
  CREATE INDEX event_order_log_order ON event_order_log(order_id, id);

  CREATE TABLE event_rate (
    key TEXT PRIMARY KEY,
    count INTEGER NOT NULL,
    reset_at INTEGER NOT NULL
  );`,
  },
  {
    name: 'event_0003_payments',
    sql: `CREATE TABLE event_payments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    order_id INTEGER NOT NULL REFERENCES event_orders(id) ON DELETE CASCADE,
    merchant_order_id TEXT NOT NULL UNIQUE,
    method TEXT NOT NULL CHECK(method IN ('qris', 'pop')),
    amount INTEGER NOT NULL CHECK(amount > 0),
    status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'paid', 'failed', 'expired')),
    reference TEXT NOT NULL DEFAULT '',
    qr_string TEXT NOT NULL DEFAULT '',
    expires_at TEXT NOT NULL,
    paid_at TEXT,
    checked_at TEXT,
    created_at TEXT NOT NULL DEFAULT ${NOW}
  );
  CREATE INDEX event_payments_order ON event_payments(order_id, id);
  CREATE INDEX event_payments_pending ON event_payments(status, expires_at);`,
  },
  {
    // An attendee cancelled on its own gives its unit back: items count `quantity - cancelled` units.
    name: 'event_0004_cancelled_units',
    sql: `ALTER TABLE event_order_items ADD COLUMN cancelled INTEGER NOT NULL DEFAULT 0;`,
  },
  {
    // Check-in lists (who may enter, on which date, through which link) and every check-in and check-out. Every event
    // gets one list for all its tickets; staff without an account open the list's link with its access code and get a
    // session (event_checkin_sessions, short-lived, left out of backups).
    name: 'event_0005_checkin',
    sql: `CREATE TABLE event_checkin_lists (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 100),
    description TEXT NOT NULL DEFAULT '',
    ticket_type_ids TEXT,
    date_id INTEGER REFERENCES event_dates(id) ON DELETE CASCADE,
    opens_at TEXT,
    closes_at TEXT,
    code TEXT NOT NULL UNIQUE,
    access_code TEXT NOT NULL,
    show_order INTEGER NOT NULL DEFAULT 1,
    show_notes INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT ${NOW},
    updated_at TEXT NOT NULL DEFAULT ${NOW}
  );
  CREATE INDEX event_checkin_lists_event ON event_checkin_lists(event_id);

  CREATE TABLE event_checkins (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    list_id INTEGER NOT NULL REFERENCES event_checkin_lists(id) ON DELETE CASCADE,
    attendee_id INTEGER NOT NULL REFERENCES event_attendees(id) ON DELETE CASCADE,
    action TEXT NOT NULL CHECK(action IN ('in', 'out')),
    actor TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT ${NOW}
  );
  CREATE INDEX event_checkins_list ON event_checkins(list_id, attendee_id, id);
  CREATE INDEX event_checkins_attendee ON event_checkins(attendee_id, id);
  CREATE INDEX event_checkins_time ON event_checkins(list_id, created_at);

  CREATE TABLE event_checkin_sessions (
    token TEXT PRIMARY KEY,
    list_id INTEGER NOT NULL REFERENCES event_checkin_lists(id) ON DELETE CASCADE,
    actor TEXT NOT NULL DEFAULT '',
    expires_at TEXT NOT NULL
  );

  INSERT INTO event_checkin_lists (event_id, name, code, access_code)
    SELECT id, 'Check-in utama', upper(hex(randomblob(6))), printf('%06d', abs(random()) % 1000000) FROM events;`,
  },
]
