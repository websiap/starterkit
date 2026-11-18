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
]
