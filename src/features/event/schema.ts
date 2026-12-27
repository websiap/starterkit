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
  {
    // What each order item paid per tax and fee, by name at the time (receipts, the Pajak report). Rules may change or
    // be deleted later; these rows keep what was charged.
    name: 'event_0006_item_charges',
    sql: `CREATE TABLE event_order_item_charges (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    order_item_id INTEGER NOT NULL REFERENCES event_order_items(id) ON DELETE CASCADE,
    tax_fee_id INTEGER,
    name TEXT NOT NULL,
    kind TEXT NOT NULL CHECK(kind IN ('tax', 'fee')),
    amount INTEGER NOT NULL CHECK(amount >= 0)
  );
  CREATE INDEX event_order_item_charges_item ON event_order_item_charges(order_item_id);`,
  },
  {
    // Kuota bersama: one capacity shared by several tickets on each date. Inactive groups only track.
    name: 'event_0007_capacity_groups',
    sql: `CREATE TABLE event_capacity_groups (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 80),
    capacity INTEGER NOT NULL CHECK(capacity >= 0),
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT ${NOW},
    updated_at TEXT NOT NULL DEFAULT ${NOW}
  );
  CREATE INDEX event_capacity_groups_event ON event_capacity_groups(event_id);

  CREATE TABLE event_capacity_group_tickets (
    group_id INTEGER NOT NULL REFERENCES event_capacity_groups(id) ON DELETE CASCADE,
    ticket_type_id INTEGER NOT NULL REFERENCES event_ticket_types(id) ON DELETE CASCADE,
    PRIMARY KEY (group_id, ticket_type_id)
  );`,
  },
  {
    // Kode promo: discounts and unlocking codes per event. Orders point to theirs with promo_code_id.
    name: 'event_0008_promo_codes',
    sql: `CREATE TABLE event_promo_codes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    code TEXT NOT NULL,
    discount_type TEXT NOT NULL CHECK(discount_type IN ('none', 'percent', 'fixed')),
    discount_scope TEXT NOT NULL DEFAULT 'per_ticket' CHECK(discount_scope IN ('per_ticket', 'per_order')),
    amount INTEGER NOT NULL DEFAULT 0 CHECK(amount >= 0),
    ticket_type_ids TEXT,
    max_uses INTEGER CHECK(max_uses IS NULL OR max_uses >= 1),
    expires_at TEXT,
    created_at TEXT NOT NULL DEFAULT ${NOW},
    updated_at TEXT NOT NULL DEFAULT ${NOW},
    UNIQUE (event_id, code)
  );
  CREATE INDEX event_orders_promo ON event_orders(promo_code_id);`,
  },
  {
    // Pertanyaan pendaftaran and their answers (per order, or per attendee), and whether a check-in list shows answers
    // to staff without an account.
    name: 'event_0009_questions',
    sql: `CREATE TABLE event_questions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    applies_to TEXT NOT NULL CHECK(applies_to IN ('order', 'attendee')),
    ticket_type_ids TEXT,
    type TEXT NOT NULL CHECK(type IN ('text', 'textarea', 'radio', 'checkbox', 'select', 'multi_select', 'date', 'phone', 'address')),
    title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 200),
    description TEXT NOT NULL DEFAULT '',
    options TEXT NOT NULL DEFAULT '[]',
    required INTEGER NOT NULL DEFAULT 0,
    hidden_at_checkout INTEGER NOT NULL DEFAULT 0,
    parent_id INTEGER REFERENCES event_questions(id) ON DELETE CASCADE,
    show_when TEXT NOT NULL DEFAULT '[]',
    blocking_values TEXT NOT NULL DEFAULT '[]',
    blocking_message TEXT NOT NULL DEFAULT '',
    sort INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT ${NOW},
    updated_at TEXT NOT NULL DEFAULT ${NOW}
  );
  CREATE INDEX event_questions_event ON event_questions(event_id, applies_to, sort);

  CREATE TABLE event_answers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    order_id INTEGER NOT NULL REFERENCES event_orders(id) ON DELETE CASCADE,
    attendee_id INTEGER REFERENCES event_attendees(id) ON DELETE CASCADE,
    question_id INTEGER NOT NULL REFERENCES event_questions(id) ON DELETE CASCADE,
    value TEXT NOT NULL
  );
  CREATE INDEX event_answers_order ON event_answers(order_id, attendee_id);
  CREATE INDEX event_answers_question ON event_answers(question_id);

  ALTER TABLE event_checkin_lists ADD COLUMN show_answers INTEGER NOT NULL DEFAULT 0;`,
  },
  {
    // The organizer page's look: logo and cover (R2 keys), accent, and whether past events show. One row.
    name: 'event_0010_organizer_design',
    sql: `CREATE TABLE event_organizer (
    id INTEGER PRIMARY KEY CHECK(id = 1),
    logo_key TEXT,
    cover_key TEXT,
    accent TEXT,
    show_past INTEGER NOT NULL DEFAULT 1,
    updated_at TEXT NOT NULL DEFAULT ${NOW}
  );
  INSERT INTO event_organizer (id) VALUES (1);`,
  },
  {
    // The site's address when the order was made, for the links in emails: an alarm or Duitku's callback has no page to
    // take it from. Empty on orders from before.
    name: 'event_0011_order_origin',
    sql: `ALTER TABLE event_orders ADD COLUMN origin TEXT NOT NULL DEFAULT '';`,
  },
  {
    // Email texts the organizer changed: for all events (event_id NULL) or for one. No row: the built-in text.
    name: 'event_0012_mail_templates',
    sql: `CREATE TABLE event_mail_templates (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    event_id INTEGER REFERENCES events(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 1,
    subject TEXT NOT NULL,
    heading TEXT NOT NULL,
    body TEXT NOT NULL,
    button TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT ${NOW}
  );
  CREATE UNIQUE INDEX event_mail_templates_scope ON event_mail_templates(COALESCE(event_id, 0), kind);`,
  },
  {
    // Nobody joins the team by signing up: src/project/settings.overrides.ts hides the setting, so it cannot be turned on
    // again, and this removes the value of an app where an admin had turned it on. Existing accounts stay.
    name: 'event_0013_close_signup',
    sql: `DELETE FROM settings WHERE key = 'auth.publicSignup';`,
  },
  {
    // Moving or cancelling a date that has orders (SPEC). `last_order_id`: later orders already saw the new date.
    // `mail_cursor`: the last order whose email was queued, until `mail_done`. `event_refund_targets` is where a buyer wants
    // the money; it is deleted once returned. `rule_starts_at`: the start the recurring rule gave a date that was moved.
    // `date_change_id`: the change that ended the order.
    name: 'event_0014_date_changes',
    sql: `CREATE TABLE event_date_changes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    date_id INTEGER NOT NULL REFERENCES event_dates(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK(kind IN ('moved', 'cancelled')),
    old_starts_at TEXT NOT NULL,
    old_ends_at TEXT NOT NULL,
    new_starts_at TEXT NOT NULL,
    new_ends_at TEXT NOT NULL,
    reason TEXT NOT NULL DEFAULT '',
    notify INTEGER NOT NULL DEFAULT 1,
    by_mail INTEGER NOT NULL DEFAULT 0,
    refund_until TEXT,
    last_order_id INTEGER NOT NULL,
    mail_cursor INTEGER NOT NULL DEFAULT 0,
    mail_done INTEGER NOT NULL DEFAULT 0,
    actor TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT ${NOW}
  );
  CREATE INDEX event_date_changes_date ON event_date_changes(date_id, id);
  CREATE INDEX event_date_changes_event ON event_date_changes(event_id, created_at);
  CREATE INDEX event_date_changes_mail ON event_date_changes(id) WHERE mail_done = 0;

  CREATE TABLE event_refund_targets (
    order_id INTEGER PRIMARY KEY REFERENCES event_orders(id) ON DELETE CASCADE,
    bank TEXT NOT NULL CHECK(length(bank) BETWEEN 1 AND 60),
    number TEXT NOT NULL CHECK(length(number) BETWEEN 5 AND 30),
    holder TEXT NOT NULL CHECK(length(holder) BETWEEN 1 AND 100),
    created_at TEXT NOT NULL DEFAULT ${NOW}
  );

  ALTER TABLE event_dates ADD COLUMN rule_starts_at TEXT;
  ALTER TABLE event_orders ADD COLUMN date_change_id INTEGER;`,
  },
  {
    name: 'event_0015_change_contacts',
    sql: `CREATE TABLE event_change_contacts (
    change_id INTEGER NOT NULL REFERENCES event_date_changes(id) ON DELETE CASCADE,
    order_id INTEGER NOT NULL REFERENCES event_orders(id) ON DELETE CASCADE,
    actor TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    PRIMARY KEY (change_id, order_id)
  ) WITHOUT ROWID;`,
  },
]
