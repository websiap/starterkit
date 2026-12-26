// The plugin's migrations, in order. Append only: never edit, rename or reorder one a database may have applied
// (AGENTS.md). Times the job core compares with `Date.now()` are integer milliseconds.

export const migrations = [
  {
    name: 'donations_0001_jobs',
    sql: `CREATE TABLE donations_jobs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL,
    dedupe_key TEXT NOT NULL UNIQUE,
    effect TEXT NOT NULL CHECK(effect IN ('internal', 'destructive', 'external')),
    repeatable INTEGER NOT NULL CHECK(repeatable IN (0, 1)),
    entity TEXT,
    entity_version INTEGER,
    payload TEXT NOT NULL DEFAULT '{}',
    state TEXT NOT NULL DEFAULT 'pending' CHECK(state IN ('pending', 'leased', 'succeeded', 'failed', 'unknown', 'cancelled')),
    due_at INTEGER NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    max_attempts INTEGER NOT NULL,
    lease_token TEXT,
    lease_until INTEGER,
    last_error TEXT,
    provider_ref TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    finished_at INTEGER
  );
  CREATE INDEX donations_jobs_due ON donations_jobs(state, due_at);
  CREATE INDEX donations_jobs_lease ON donations_jobs(lease_until) WHERE state = 'leased';

  CREATE TABLE donations_dispatch (
    id INTEGER PRIMARY KEY CHECK(id = 1),
    paused INTEGER NOT NULL CHECK(paused IN (0, 1)),
    changed_at INTEGER,
    changed_by INTEGER REFERENCES users(id) ON DELETE SET NULL
  );
  INSERT INTO donations_dispatch (id, paused) VALUES (1, 0);`,
  },
  {
    // The retained person or organization behind a login (DESIGN §2). Deleting the login keeps the party.
    name: 'donations_0002_parties',
    sql: `CREATE TABLE donations_parties (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER UNIQUE REFERENCES users(id) ON DELETE SET NULL,
    kind TEXT NOT NULL DEFAULT 'person' CHECK(kind IN ('person', 'organization')),
    name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 120),
    salutation TEXT NOT NULL DEFAULT '' CHECK(length(salutation) <= 20),
    whatsapp TEXT CHECK(whatsapp IS NULL OR (whatsapp NOT GLOB '*[^0-9]*' AND length(whatsapp) BETWEEN 8 AND 15)),
    whatsapp_verified_at INTEGER,
    email TEXT NOT NULL DEFAULT '' CHECK(length(email) <= 254),
    bio TEXT NOT NULL DEFAULT '' CHECK(length(bio) <= 1000),
    address TEXT NOT NULL DEFAULT '' CHECK(length(address) <= 500),
    bank_name TEXT NOT NULL DEFAULT '' CHECK(length(bank_name) <= 60),
    bank_account TEXT NOT NULL DEFAULT '' CHECK(length(bank_account) <= 40),
    bank_holder TEXT NOT NULL DEFAULT '' CHECK(length(bank_holder) <= 120),
    bank_changed_at INTEGER,
    consent_at INTEGER,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX donations_parties_whatsapp ON donations_parties(whatsapp);`,
  },
  {
    // CS: a member given operational access (DESIGN §2). Never an admin; goes with the login.
    name: 'donations_0003_staff',
    sql: `CREATE TABLE donations_staff (
    user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    can_mark_paid INTEGER NOT NULL DEFAULT 0 CHECK(can_mark_paid IN (0, 1)),
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    changed_by INTEGER REFERENCES users(id) ON DELETE SET NULL
  ) STRICT;`,
  },
  {
    // Files in R2 (DESIGN §6) and personal identity verification, required before a fundraiser's payout (DESIGN §2,
    // user decision 2026-11-22: no organization verification). A replaced document stays as an
    // asset (`detached`): retention and deletion come with the operational backup work (phase 10).
    name: 'donations_0004_assets_verification',
    sql: `CREATE TABLE donations_assets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    bucket TEXT NOT NULL CHECK(bucket IN ('public', 'private')),
    object_key TEXT NOT NULL UNIQUE,
    purpose TEXT NOT NULL,
    content_type TEXT NOT NULL CHECK(content_type IN ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')),
    size INTEGER NOT NULL CHECK(size > 0),
    sha256 TEXT NOT NULL CHECK(length(sha256) = 64),
    state TEXT NOT NULL CHECK(state IN ('attached', 'detached')),
    party_id INTEGER REFERENCES donations_parties(id),
    uploaded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at INTEGER NOT NULL
  ) STRICT;

  CREATE TABLE donations_verifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    party_id INTEGER NOT NULL UNIQUE REFERENCES donations_parties(id),
    status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft', 'review', 'verified', 'rejected', 'banned')),
    details TEXT NOT NULL DEFAULT '{}',
    reason TEXT NOT NULL DEFAULT '',
    submitted_at INTEGER,
    decided_at INTEGER,
    decided_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    updated_at INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX donations_verifications_status ON donations_verifications(status, submitted_at);

  CREATE TABLE donations_verification_documents (
    verification_id INTEGER NOT NULL REFERENCES donations_verifications(id),
    slot TEXT NOT NULL,
    asset_id INTEGER NOT NULL REFERENCES donations_assets(id),
    PRIMARY KEY (verification_id, slot)
  ) STRICT;

  CREATE TABLE donations_verification_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    verification_id INTEGER NOT NULL REFERENCES donations_verifications(id),
    at INTEGER NOT NULL,
    actor_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    actor_name TEXT NOT NULL,
    action TEXT NOT NULL,
    note TEXT NOT NULL DEFAULT ''
  ) STRICT;
  CREATE INDEX donations_verification_log_by ON donations_verification_log(verification_id, at);`,
  },
  {
    // Reverse WhatsApp number verification (DESIGN §2): a short-lived code the member sends from their own WhatsApp to
    // the organization's number; CS records the match. The code is stored only as a keyed hash. `verify` proves the
    // number the login already uses; `change` proves a new number, which then becomes the login. A used or replaced
    // code cannot come back (one row per code; matching consumes it).
    name: 'donations_0005_codes_resets',
    sql: `CREATE TABLE donations_contact_codes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    party_id INTEGER NOT NULL REFERENCES donations_parties(id),
    purpose TEXT NOT NULL CHECK(purpose IN ('verify', 'change')),
    number TEXT NOT NULL CHECK(number NOT GLOB '*[^0-9]*' AND length(number) BETWEEN 8 AND 15),
    code_hash TEXT NOT NULL UNIQUE CHECK(length(code_hash) = 64),
    expires_at INTEGER NOT NULL,
    used_at INTEGER,
    used_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX donations_contact_codes_party ON donations_contact_codes(party_id, purpose);
  CREATE INDEX donations_contact_codes_open ON donations_contact_codes(party_id) WHERE used_at IS NULL;

  CREATE TABLE donations_reset_requests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    status TEXT NOT NULL DEFAULT 'requested' CHECK(status IN ('requested', 'completed', 'cancelled')),
    note TEXT NOT NULL DEFAULT '' CHECK(length(note) <= 500),
    requested_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    requested_at INTEGER NOT NULL,
    completed_at INTEGER,
    completed_by INTEGER REFERENCES users(id) ON DELETE SET NULL
  ) STRICT;
  CREATE INDEX donations_reset_requests_open ON donations_reset_requests(status, requested_at);`,
  },
  {
    // The structured part of an address, from the wilayah.id reference data (INVENTORY 9.9): code and name per level,
    // as one JSON object, so a later data revision cannot break a saved profile. The free-text address stays.
    name: 'donations_0006_region',
    sql: `ALTER TABLE donations_parties ADD COLUMN region TEXT;`,
  },
  {
    // Campaigns and their categories (DESIGN §3, INVENTORY 2.1–2.12). Lifecycle (`status`) and visibility (`listed`)
    // are two columns: a published campaign can stay out of the public listing. `target` is money in the campaign's
    // currency (DESIGN §3, money.ts), null for an unlimited campaign; `deadline` is a calendar date, so a timezone
    // change cannot move it. An old slug stays an alias, so a shared link keeps working after the address is renamed.
    name: 'donations_0007_campaigns',
    sql: `CREATE TABLE donations_categories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL COLLATE NOCASE UNIQUE CHECK(length(name) BETWEEN 1 AND 60),
    slug TEXT NOT NULL UNIQUE CHECK(slug NOT GLOB '*[^a-z0-9-]*' AND length(slug) BETWEEN 1 AND 60),
    private INTEGER NOT NULL DEFAULT 0 CHECK(private IN (0, 1)),
    position INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  ) STRICT;

  CREATE TABLE donations_campaigns (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    slug TEXT NOT NULL UNIQUE CHECK(slug NOT GLOB '*[^a-z0-9-]*' AND length(slug) BETWEEN 1 AND 60),
    title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 160),
    category_id INTEGER NOT NULL REFERENCES donations_categories(id),
    status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft', 'review', 'published', 'archived')),
    listed INTEGER NOT NULL DEFAULT 1 CHECK(listed IN (0, 1)),
    currency TEXT NOT NULL CHECK(currency IN ('IDR', 'MYR')),
    target INTEGER CHECK(target IS NULL OR target > 0),
    deadline TEXT CHECK(deadline IS NULL OR (length(deadline) = 10 AND deadline GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]')),
    location TEXT NOT NULL DEFAULT '' CHECK(length(location) <= 160),
    location_url TEXT NOT NULL DEFAULT '' CHECK(length(location_url) <= 500),
    published_at INTEGER,
    archived_at INTEGER,
    created_at INTEGER NOT NULL,
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    updated_at INTEGER NOT NULL,
    updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL
  ) STRICT;
  CREATE INDEX donations_campaigns_category ON donations_campaigns(category_id);
  CREATE INDEX donations_campaigns_status ON donations_campaigns(status, updated_at);

  CREATE TABLE donations_campaign_slugs (
    slug TEXT PRIMARY KEY CHECK(slug NOT GLOB '*[^a-z0-9-]*' AND length(slug) BETWEEN 1 AND 60),
    campaign_id INTEGER NOT NULL REFERENCES donations_campaigns(id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX donations_campaign_slugs_campaign ON donations_campaign_slugs(campaign_id);

  -- The first category, so the campaign form has something to choose. The team renames it or adds its own.
  INSERT INTO donations_categories (name, slug, private, position, created_at, updated_at)
    VALUES ('Umum', 'umum', 0, 0, strftime('%s', 'now') * 1000, strftime('%s', 'now') * 1000);`,
  },
  {
    // The campaign's content and CS team (DESIGN §3, §6; INVENTORY 2.5, 2.9). `story` holds constrained rich text,
    // already sanitized on save (sanitize.ts): the CHECK is a backstop, the real limit is refused in the server
    // before the write, because escaping can grow text past any bound computed from the raw input. Updates are the
    // campaign's "kabar": each shows on its own date (`shown_at`, a calendar date the team may set into the past),
    // newest first. `donations_campaign_cs` is the weighted CS team of a campaign (DESIGN §3): one row per campaign
    // and CS member, a positive weight, and how many donations were assigned so far (the counter grows in the
    // donation transaction, phase 3; the deterministic pick uses it as its sequence).
    name: 'donations_0008_story_cs',
    sql: `ALTER TABLE donations_campaigns ADD COLUMN story TEXT NOT NULL DEFAULT '' CHECK(length(story) <= 500000);

  CREATE TABLE donations_campaign_updates (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    campaign_id INTEGER NOT NULL REFERENCES donations_campaigns(id) ON DELETE CASCADE,
    title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 160),
    body TEXT NOT NULL CHECK(length(body) <= 500000),
    shown_at TEXT NOT NULL CHECK(length(shown_at) = 10 AND shown_at GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
    created_at INTEGER NOT NULL,
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    updated_at INTEGER NOT NULL,
    updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL
  ) STRICT;
  CREATE INDEX donations_campaign_updates_campaign ON donations_campaign_updates(campaign_id, shown_at);

  CREATE TABLE donations_campaign_cs (
    campaign_id INTEGER NOT NULL REFERENCES donations_campaigns(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    weight INTEGER NOT NULL CHECK(weight BETWEEN 1 AND 1000),
    assigned INTEGER NOT NULL DEFAULT 0 CHECK(assigned >= 0),
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (campaign_id, user_id)
  ) STRICT;
  CREATE INDEX donations_campaign_cs_user ON donations_campaign_cs(user_id);`,
  },
  {
    // Per-campaign page options (INVENTORY 2.25): how the campaign page arranges its sections (tab or stacked) and
    // whether a long story is cut with a "Baca selengkapnya" expander. NULL follows the institution-wide defaults
    // (settings `donations.campaignMenuType` and `donations.campaignReadmore`); a value here overrides them. The
    // allowed values are the whole schema — a fixed allowlist, never free-form settings (DESIGN §6).
    name: 'donations_0009_page_options',
    sql: `ALTER TABLE donations_campaigns ADD COLUMN menu_type TEXT CHECK(menu_type IS NULL OR menu_type IN ('tab', 'list'));
  ALTER TABLE donations_campaigns ADD COLUMN readmore INTEGER CHECK(readmore IS NULL OR readmore IN (0, 1));`,
  },
  {
    // The asset lifecycle (DESIGN §6): staged immutable uploads, attach and delete claims, and deferred cleanup. The
    // `state` CHECK cannot be changed without rebuilding the table (its rows are referenced by foreign keys), so the
    // lifecycle extends it with timestamps instead of new states. Reading a row's real state:
    //   staged            state 'detached' AND attached_at IS NULL AND deletion_claimed_at IS NULL — uploaded, registered,
    //                     not yet referenced (a story image waiting for its save); a new reference may attach it.
    //   attached          state 'attached' — referenced by live content (cover, story, profile photo, document).
    //   detached          state 'detached' AND attached_at IS NOT NULL — was attached, kept for retention (a replaced
    //                     verification document); never cleaned up automatically (phase 10 decides).
    //   deletion-claimed  deletion_claimed_at IS NOT NULL — no live reference remains; its bytes are deleted by the
    //                     `asset.cleanup` job after a grace window. A new reference may NOT attach it.
    //   deleted           deleted_at IS NOT NULL — the bytes are gone; the row stays as a tombstone for manifests.
    name: 'donations_0010_asset_lifecycle',
    sql: `ALTER TABLE donations_assets ADD COLUMN attached_at INTEGER;
  ALTER TABLE donations_assets ADD COLUMN deletion_claimed_at INTEGER;
  ALTER TABLE donations_assets ADD COLUMN deleted_at INTEGER;
  UPDATE donations_assets SET attached_at = created_at WHERE state = 'attached';
  ALTER TABLE donations_campaigns ADD COLUMN cover_asset_id INTEGER REFERENCES donations_assets(id);
  ALTER TABLE donations_parties ADD COLUMN photo_asset_id INTEGER REFERENCES donations_assets(id);`,
  },
  {
    // The donation form (INVENTORY 3.1–3.11, the prototype's "Formulir donasi"): a versioned, validated
    // configuration, never free-form settings (DESIGN §6). The campaign points at its current version; every save
    // that changes anything writes a new immutable row in `donations_form_versions`, so a donation (phase 3) keeps
    // the form it was made under. The JSON itself is validated against a per-type allowlist in forms.ts before it
    // is stored; the CHECK here is defense in depth on the type column only.
    name: 'donations_0011_form',
    sql: `ALTER TABLE donations_campaigns ADD COLUMN form_type TEXT CHECK(form_type IS NULL OR form_type IN
    ('preset-card', 'preset-list', 'bebas', 'paket', 'multi', 'qurban', 'zakat', 'fitrah'));
  ALTER TABLE donations_campaigns ADD COLUMN form_config TEXT;
  ALTER TABLE donations_campaigns ADD COLUMN form_version INTEGER NOT NULL DEFAULT 1;
  ALTER TABLE donations_campaigns ADD COLUMN form_since INTEGER;
  CREATE TABLE donations_form_versions (
    id INTEGER PRIMARY KEY,
    campaign_id INTEGER NOT NULL REFERENCES donations_campaigns(id) ON DELETE CASCADE,
    version INTEGER NOT NULL,
    type TEXT NOT NULL,
    config TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    UNIQUE(campaign_id, version)
  ) STRICT;`,
  },
  {
    // Checkout (DESIGN §3–§4, INVENTORY 4.1/4.2/4.5, 6.1): manual-transfer bank accounts, the donation and its
    // immutable item/pricing snapshots, the transactional unique-code allocations, the private invoice capability
    // the checkout creates, and the per-campaign unique-code setting (INVENTORY 2.15). Money is stored units as
    // text (money.ts); the donation snapshots the bank account it asked for, so deleting the account later cannot
    // rewrite history.
    name: 'donations_0012_checkout',
    sql: `CREATE TABLE donations_payment_accounts (
    id INTEGER PRIMARY KEY,
    label TEXT NOT NULL CHECK(length(label) BETWEEN 1 AND 60),
    number TEXT NOT NULL CHECK(length(number) BETWEEN 1 AND 40),
    holder TEXT NOT NULL CHECK(length(holder) BETWEEN 1 AND 120),
    active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0, 1)),
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  ) STRICT;
  CREATE TABLE donations_donations (
    id INTEGER PRIMARY KEY,
    invoice TEXT NOT NULL UNIQUE,
    campaign_id INTEGER NOT NULL REFERENCES donations_campaigns(id) ON DELETE RESTRICT,
    form_type TEXT NOT NULL,
    form_version INTEGER NOT NULL,
    party_id INTEGER REFERENCES donations_parties(id) ON DELETE SET NULL,
    user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    salutation TEXT NOT NULL DEFAULT '' CHECK(length(salutation) <= 20),
    name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 120),
    whatsapp TEXT NOT NULL CHECK(whatsapp NOT GLOB '*[^0-9]*' AND length(whatsapp) BETWEEN 8 AND 15),
    email TEXT NOT NULL DEFAULT '' CHECK(length(email) <= 254),
    anonim INTEGER NOT NULL CHECK(anonim IN (0, 1)),
    prayer TEXT NOT NULL DEFAULT '' CHECK(length(prayer) <= 280),
    currency TEXT NOT NULL CHECK(currency IN ('IDR', 'MYR')),
    principal TEXT NOT NULL,
    unique_code INTEGER CHECK(unique_code IS NULL OR (unique_code >= 1 AND unique_code <= 999)),
    fee TEXT NOT NULL DEFAULT '0',
    payable TEXT NOT NULL,
    bank_label TEXT,
    bank_number TEXT,
    bank_holder TEXT,
    method TEXT NOT NULL CHECK(method IN ('manual-transfer')),
    status TEXT NOT NULL CHECK(status IN ('pending', 'expired', 'paid', 'reversed')),
    assigned_cs INTEGER REFERENCES users(id) ON DELETE SET NULL,
    device_ip TEXT NOT NULL DEFAULT '' CHECK(length(device_ip) <= 45),
    device_os TEXT NOT NULL DEFAULT '' CHECK(length(device_os) <= 40),
    device_browser TEXT NOT NULL DEFAULT '' CHECK(length(device_browser) <= 40),
    device_kind TEXT NOT NULL DEFAULT '' CHECK(device_kind IN ('', 'mobile', 'desktop')),
    referral_code TEXT NOT NULL DEFAULT '' CHECK(length(referral_code) <= 64),
    idempotency_key TEXT NOT NULL UNIQUE,
    intent TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    paid_at INTEGER,
    trashed_at INTEGER
  ) STRICT;
  CREATE INDEX donations_donations_campaign ON donations_donations (campaign_id, status, created_at);
  CREATE INDEX donations_donations_party ON donations_donations (party_id, created_at);
  CREATE INDEX donations_donations_cs ON donations_donations (assigned_cs, status, created_at);
  CREATE TABLE donations_donation_items (
    id INTEGER PRIMARY KEY,
    donation_id INTEGER NOT NULL REFERENCES donations_donations(id) ON DELETE CASCADE,
    label TEXT NOT NULL CHECK(length(label) BETWEEN 1 AND 160),
    qty INTEGER NOT NULL CHECK(qty > 0),
    unit TEXT NOT NULL,
    total TEXT NOT NULL
  ) STRICT;
  CREATE TABLE donations_donation_answers (
    donation_id INTEGER NOT NULL REFERENCES donations_donations(id) ON DELETE CASCADE,
    key TEXT NOT NULL CHECK(length(key) BETWEEN 1 AND 60),
    value TEXT NOT NULL CHECK(length(value) <= 280),
    PRIMARY KEY (donation_id, key)
  ) STRICT;
  CREATE TABLE donations_donation_beneficiaries (
    id INTEGER PRIMARY KEY,
    donation_id INTEGER NOT NULL REFERENCES donations_donations(id) ON DELETE CASCADE,
    name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 120),
    share TEXT CHECK(share IS NULL OR length(share) <= 8)
  ) STRICT;
  CREATE TABLE donations_unique_allocations (
    id INTEGER PRIMARY KEY,
    donation_id INTEGER REFERENCES donations_donations(id) ON DELETE SET NULL,
    bank_account_id INTEGER NOT NULL REFERENCES donations_payment_accounts(id) ON DELETE CASCADE,
    currency TEXT NOT NULL CHECK(currency IN ('IDR', 'MYR')),
    code INTEGER NOT NULL CHECK(code >= 1),
    payable TEXT NOT NULL,
    expires_at INTEGER NOT NULL,
    released_at INTEGER
  ) STRICT;
  CREATE UNIQUE INDEX donations_unique_allocations_active
    ON donations_unique_allocations (bank_account_id, currency, payable) WHERE released_at IS NULL;
  CREATE INDEX donations_unique_allocations_due
    ON donations_unique_allocations (expires_at) WHERE released_at IS NULL;
  CREATE TABLE donations_invoice_capabilities (
    id INTEGER PRIMARY KEY,
    donation_id INTEGER NOT NULL REFERENCES donations_donations(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL UNIQUE,
    expires_at INTEGER,
    revoked_at INTEGER,
    created_at INTEGER NOT NULL
  ) STRICT;
  ALTER TABLE donations_campaigns ADD COLUMN unique_code_mode TEXT NOT NULL DEFAULT 'off' CHECK(unique_code_mode IN ('off', 'fixed', 'random'));
  ALTER TABLE donations_campaigns ADD COLUMN unique_code_fixed INTEGER CHECK(unique_code_fixed IS NULL OR (unique_code_fixed >= 1 AND unique_code_fixed <= 999));
  ALTER TABLE donations_campaigns ADD COLUMN unique_code_min INTEGER CHECK(unique_code_min IS NULL OR (unique_code_min >= 1 AND unique_code_min <= 999));
  ALTER TABLE donations_campaigns ADD COLUMN unique_code_max INTEGER CHECK(unique_code_max IS NULL OR (unique_code_max >= 1 AND unique_code_max <= 999));`,
  },
  {
    // The private invoice page's donor evidence (DESIGN §4.6, §6): a transfer proof the donor uploads (a private
    // asset, registered only after its bytes were checked) or a plain "sudah transfer" report. Neither ever changes
    // the donation's payment status — only the settlement function (the next slice) can. `source` records who
    // reported; the donor's rows come through the invoice capability or their own session.
    name: 'donations_0013_invoice_proofs',
    sql: `CREATE TABLE donations_donation_proofs (
    id INTEGER PRIMARY KEY,
    donation_id INTEGER NOT NULL REFERENCES donations_donations(id) ON DELETE CASCADE,
    asset_id INTEGER REFERENCES donations_assets(id),
    note TEXT NOT NULL DEFAULT '' CHECK(length(note) <= 500),
    source TEXT NOT NULL CHECK(source IN ('donor', 'cs')),
    reported_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX donations_donation_proofs_donation ON donations_donation_proofs(donation_id, created_at);`,
  },
  {
    // The money events (DESIGN §4.5, §7) and the audit log. A donation's payment status is derived from these
    // events and never edited directly: a receipt marks it paid, a reversal marks it reversed — each with its
    // actor, source and (for a reversal) an explicit reason. Two genuine receipts for one invoice are both kept;
    // the second is an overpayment question for review, not a duplicate delivery. `donations_audit` records the
    // actions that moved no money (a duplicate confirmation ignored, a bank change) so the trail stays complete.
    name: 'donations_0014_settlement',
    sql: `CREATE TABLE donations_money_events (
    id INTEGER PRIMARY KEY,
    donation_id INTEGER NOT NULL REFERENCES donations_donations(id) ON DELETE RESTRICT,
    kind TEXT NOT NULL CHECK(kind IN ('receipt', 'reversal')),
    currency TEXT NOT NULL CHECK(currency IN ('IDR', 'MYR')),
    amount TEXT NOT NULL,
    reference TEXT NOT NULL DEFAULT '' CHECK(length(reference) <= 120),
    reason TEXT NOT NULL DEFAULT '' CHECK(length(reason) <= 500),
    source TEXT NOT NULL CHECK(source IN ('manual')),
    actor_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    actor_name TEXT NOT NULL CHECK(length(actor_name) BETWEEN 1 AND 120),
    created_at INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX donations_money_events_donation ON donations_money_events(donation_id, created_at);

  CREATE TABLE donations_audit (
    id INTEGER PRIMARY KEY,
    at INTEGER NOT NULL,
    actor_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    actor_name TEXT NOT NULL CHECK(length(actor_name) BETWEEN 1 AND 120),
    action TEXT NOT NULL CHECK(length(action) BETWEEN 1 AND 60),
    subject TEXT NOT NULL CHECK(length(subject) <= 120),
    note TEXT NOT NULL DEFAULT '' CHECK(length(note) <= 500)
  ) STRICT;
  CREATE INDEX donations_audit_subject ON donations_audit(subject, at);`,
  },
  {
    // Contacts and groups (DESIGN §5, INVENTORY 8.1–8.2): the recipients of CS messages and scheduled
    // broadcasts. One WhatsApp number is one contact; `opted_out_at` holds scheduled/group messages back
    // (the donor's own tasks still go), `blocked_at` never contacts them again. Membership is a pair.
    name: 'donations_0015_contacts',
    sql: `CREATE TABLE donations_contacts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    whatsapp TEXT NOT NULL UNIQUE CHECK(whatsapp NOT GLOB '*[^0-9]*' AND length(whatsapp) BETWEEN 10 AND 15),
    name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 120),
    salutation TEXT NOT NULL DEFAULT '' CHECK(length(salutation) <= 40),
    source TEXT NOT NULL CHECK(source IN ('donation', 'manual', 'import', 'migration')),
    user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    opted_out_at INTEGER,
    opt_out_note TEXT NOT NULL DEFAULT '' CHECK(length(opt_out_note) <= 200),
    blocked_at INTEGER,
    blocked_note TEXT NOT NULL DEFAULT '' CHECK(length(blocked_note) <= 200),
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  ) STRICT;

  CREATE TABLE donations_contact_groups (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE CHECK(length(name) BETWEEN 1 AND 80),
    cs_visible INTEGER NOT NULL CHECK(cs_visible IN (0, 1)),
    created_at INTEGER NOT NULL
  ) STRICT;

  CREATE TABLE donations_contact_members (
    group_id INTEGER NOT NULL REFERENCES donations_contact_groups(id) ON DELETE CASCADE,
    contact_id INTEGER NOT NULL REFERENCES donations_contacts(id) ON DELETE CASCADE,
    added_at INTEGER NOT NULL,
    PRIMARY KEY (group_id, contact_id)
  ) STRICT;
  CREATE INDEX donations_contact_member_contact ON donations_contact_members(contact_id);`,
  },
  {
    // Tasks, templates and schedules (DESIGN §5, INVENTORY 7). A task holds the rendered message CS sends from
    // their own WhatsApp: opening the wa.me link records nothing — marking sent/skipped does, and the task list
    // rechecks eligibility when shown and again when marked. An occurrence of a schedule creates a batch of
    // tasks, never a send. Schedules and their occurrences are built here so slice 3 only adds rules.
    name: 'donations_0016_tasks',
    sql: `CREATE TABLE donations_task_templates (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL CHECK(kind IN ('new_donation', 'proof', 'success', 'receipt_link', 'followup', 'broadcast')),
    stage INTEGER CHECK(stage IS NULL OR stage BETWEEN 1 AND 5),
    name TEXT NOT NULL UNIQUE CHECK(length(name) BETWEEN 1 AND 80),
    body TEXT NOT NULL CHECK(length(body) BETWEEN 1 AND 2000),
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  ) STRICT;

  INSERT INTO donations_task_templates (kind, stage, name, body, created_at, updated_at) VALUES
    ('new_donation', NULL, 'Donasi baru', 'Assalamu''alaikum {sapaan} {nama},\n\nTerima kasih sudah berniat berdonasi untuk *{kampanye}*. Donasi Anda {invoice} sebesar *{jumlah}* menunggu pembayaran.\n\nTransfer ke {bank}{kode_unik}.\n\nTautan donasi: {tautan_invoice}\nAbaikan pesan ini bila sudah membayar. Jazakallah khair.\n\nSalam, {cs}', 0, 0),
    ('proof', NULL, 'Bukti transfer masuk', 'Bukti transfer untuk donasi {invoice} ({nama}, {jumlah}) sudah diunggah donatur. Periksa sebelum menandai lunas.', 0, 0),
    ('success', NULL, 'Terima kasih', 'Assalamu''alaikum {sapaan} {nama},\n\nDonasi Anda {invoice} sebesar *{jumlah}* untuk *{kampanye}* sudah kami terima. Semoga Allah membalas dengan kebaikan yang berlipat.\n\nKwitansi: {tautan_kuitansi}\n\nSalam, {cs}', 0, 0),
    ('receipt_link', NULL, 'Tautan invoice', 'Assalamu''alaikum {sapaan} {nama},\n\nBerikut tautan untuk melihat donasi {invoice}:\n{tautan_invoice}\n\nTautan ini pribadi, mohon tidak dibagikan.\n\nSalam, {cs}', 0, 0);

  CREATE TABLE donations_schedules (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 80),
    group_id INTEGER NOT NULL REFERENCES donations_contact_groups(id) ON DELETE CASCADE,
    template_id INTEGER NOT NULL REFERENCES donations_task_templates(id),
    rule TEXT NOT NULL CHECK(rule IN ('once', 'daily', 'weekly', 'monthly')),
    weekday INTEGER CHECK(weekday IS NULL OR weekday BETWEEN 0 AND 6),
    monthday INTEGER CHECK(monthday IS NULL OR monthday BETWEEN 1 AND 31),
    time TEXT NOT NULL CHECK(time GLOB '[0-2][0-9]:[0-5][0-9]'),
    timezone TEXT NOT NULL DEFAULT 'Asia/Jakarta' CHECK(length(timezone) BETWEEN 1 AND 40),
    start_at TEXT NOT NULL CHECK(start_at GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
    batch_size INTEGER NOT NULL DEFAULT 50 CHECK(batch_size BETWEEN 1 AND 500),
    batch_delay_minutes INTEGER NOT NULL DEFAULT 0 CHECK(batch_delay_minutes BETWEEN 0 AND 1440),
    assignee INTEGER REFERENCES users(id) ON DELETE SET NULL,
    paused INTEGER NOT NULL DEFAULT 0 CHECK(paused IN (0, 1)),
    version INTEGER NOT NULL DEFAULT 1,
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  ) STRICT;

  CREATE TABLE donations_schedule_occurrences (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    schedule_id INTEGER NOT NULL REFERENCES donations_schedules(id) ON DELETE CASCADE,
    occurrence_key TEXT NOT NULL CHECK(occurrence_key GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
    version INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    UNIQUE (schedule_id, occurrence_key)
  ) STRICT;

  CREATE TABLE donations_tasks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL CHECK(kind IN ('new_donation', 'proof', 'success', 'receipt_link', 'followup', 'broadcast')),
    donation_id INTEGER REFERENCES donations_donations(id) ON DELETE SET NULL,
    contact_id INTEGER NOT NULL REFERENCES donations_contacts(id),
    schedule_id INTEGER REFERENCES donations_schedules(id) ON DELETE SET NULL,
    occurrence_id INTEGER REFERENCES donations_schedule_occurrences(id) ON DELETE SET NULL,
    stage INTEGER CHECK(stage IS NULL OR stage BETWEEN 1 AND 5),
    template_id INTEGER REFERENCES donations_task_templates(id) ON DELETE SET NULL,
    template_name TEXT NOT NULL DEFAULT '' CHECK(length(template_name) <= 80),
    message TEXT NOT NULL CHECK(length(message) BETWEEN 1 AND 3000),
    assignee INTEGER REFERENCES users(id) ON DELETE SET NULL,
    state TEXT NOT NULL DEFAULT 'open' CHECK(state IN ('open', 'sent', 'skipped', 'dropped', 'cancelled')),
    result_note TEXT NOT NULL DEFAULT '' CHECK(length(result_note) <= 300),
    final_message TEXT CHECK(final_message IS NULL OR length(final_message) BETWEEN 1 AND 3000),
    acted_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    acted_at INTEGER,
    appear_at INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX donations_tasks_open ON donations_tasks(state, appear_at);
  CREATE INDEX donations_tasks_donor ON donations_tasks(donation_id);
  CREATE UNIQUE INDEX donations_tasks_stage ON donations_tasks(donation_id, stage) WHERE stage IS NOT NULL;
  CREATE UNIQUE INDEX donations_tasks_own ON donations_tasks(donation_id, kind) WHERE donation_id IS NOT NULL AND kind IN ('new_donation', 'success');
  CREATE UNIQUE INDEX donations_tasks_proof_open ON donations_tasks(donation_id) WHERE kind = 'proof' AND state = 'open';
  CREATE UNIQUE INDEX donations_tasks_recipient ON donations_tasks(occurrence_id, contact_id) WHERE occurrence_id IS NOT NULL;`,
  },
  {
    // The five follow-up stages and the per-campaign switch (DESIGN §5, INVENTORY 7.1). A stage pairs a delay with
    // a followup template; the scan job creates each pending donation's next stage task when its delay has passed.
    // The five stage texts are seeded here (the tasks migration seeds none) so the stages reference real rows.
    name: 'donations_0017_followup',
    sql: `ALTER TABLE donations_campaigns ADD COLUMN followup INTEGER NOT NULL DEFAULT 1 CHECK(followup IN (0, 1));

  CREATE TABLE donations_followup_stages (
    stage INTEGER PRIMARY KEY CHECK(stage BETWEEN 1 AND 5),
    delay_hours INTEGER NOT NULL CHECK(delay_hours BETWEEN 1 AND 8760),
    template_id INTEGER NOT NULL REFERENCES donations_task_templates(id),
    enabled INTEGER NOT NULL CHECK(enabled IN (0, 1))
  ) STRICT;

  INSERT INTO donations_task_templates (kind, stage, name, body, created_at, updated_at) VALUES
    ('followup', 1, 'Pengingat tahap 1', 'Assalamu''alaikum {sapaan} {nama},\n\nSekadar mengingatkan: donasi Anda {invoice} sebesar *{jumlah}* untuk *{kampanye}* masih menunggu pembayaran.\n\nTransfer ke {bank}{kode_unik}.\n\nTautan donasi: {tautan_invoice}\n\nSalam, {cs}', 0, 0),
    ('followup', 2, 'Pengingat tahap 2', 'Assalamu''alaikum {sapaan} {nama},\n\nApakah ada kendala saat pembayaran donasi {invoice}? Kami siap membantu.\n\nTransfer ke {bank}{kode_unik} atau buka lagi: {tautan_invoice}\n\nSalam, {cs}', 0, 0),
    ('followup', 3, 'Pengingat tahap 3', 'Assalamu''alaikum {sapaan} {nama},\n\nDonasi {invoice} untuk *{kampanye}* masih kami tunggu. Bila niatnya sudah berubah, abaikan pesan ini ya.\n\nTautan donasi: {tautan_invoice}\n\nSalam, {cs}', 0, 0),
    ('followup', 4, 'Pengingat tahap 4', 'Assalamu''alaikum {sapaan} {nama},\n\nIni pengingat terakhir untuk donasi {invoice} sebesar *{jumlah}*. Sebelum jatuh tempo, masih bisa dibayar lewat:\n\n{bank}{kode_unik}\n\nSalam, {cs}', 0, 0),
    ('followup', 5, 'Pengingat tahap 5', 'Assalamu''alaikum {sapaan} {nama},\n\nBatas waktu pembayaran donasi {invoice} sebesar *{jumlah}* sudah sangat dekat. Mohon selesaikan transfernya hari ini:\n\n{bank}{kode_unik}\n\nSalam, {cs}', 0, 0);

  INSERT INTO donations_followup_stages (stage, delay_hours, template_id, enabled) VALUES
    (1, 6, (SELECT id FROM donations_task_templates WHERE name = 'Pengingat tahap 1'), 1),
    (2, 24, (SELECT id FROM donations_task_templates WHERE name = 'Pengingat tahap 2'), 1),
    (3, 40, (SELECT id FROM donations_task_templates WHERE name = 'Pengingat tahap 3'), 1),
    (4, 46, (SELECT id FROM donations_task_templates WHERE name = 'Pengingat tahap 4'), 1),
    (5, 47, (SELECT id FROM donations_task_templates WHERE name = 'Pengingat tahap 5'), 1);`,
  },
  {
    // The six UTM fields (DESIGN §7, INVENTORY 4.6), captured at submission: the landing page's parameters are
    // carried into the checkout and stored with the gift, so attribution survives a visit without parameters and
    // the report can group submissions by source/medium/campaign. Visits are not stored, so every UTM number is
    // explicitly submission-based. Length-limited; empty means the parameter was absent.
    name: 'donations_0018_utm',
    sql: `ALTER TABLE donations_donations ADD COLUMN utm_source TEXT NOT NULL DEFAULT '' CHECK(length(utm_source) <= 100);
  ALTER TABLE donations_donations ADD COLUMN utm_medium TEXT NOT NULL DEFAULT '' CHECK(length(utm_medium) <= 100);
  ALTER TABLE donations_donations ADD COLUMN utm_campaign TEXT NOT NULL DEFAULT '' CHECK(length(utm_campaign) <= 100);
  ALTER TABLE donations_donations ADD COLUMN utm_term TEXT NOT NULL DEFAULT '' CHECK(length(utm_term) <= 100);
  ALTER TABLE donations_donations ADD COLUMN utm_content TEXT NOT NULL DEFAULT '' CHECK(length(utm_content) <= 100);
  ALTER TABLE donations_donations ADD COLUMN utm_id TEXT NOT NULL DEFAULT '' CHECK(length(utm_id) <= 100);
  CREATE INDEX donations_donations_utm ON donations_donations (utm_source, utm_medium, utm_campaign);`,
  },
  {
    // Imports by paste (DESIGN §8, PLAN phase 7): one row per saved paste, keyed by the idempotency key the sheet
    // carries, so a retried save replays its result instead of inserting the rows twice. Rows already imported stay
    // historical: they create no tasks, messages or commissions.
    name: 'donations_0019_imports',
    sql: `CREATE TABLE donations_imports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    idempotency_key TEXT NOT NULL UNIQUE CHECK(length(idempotency_key) BETWEEN 16 AND 128),
    kind TEXT NOT NULL CHECK(kind IN ('donations', 'contacts')),
    target_id INTEGER NOT NULL,
    rows_saved INTEGER NOT NULL CHECK(rows_saved >= 0),
    created_at INTEGER NOT NULL,
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL
  ) STRICT;
  CREATE INDEX donations_imports_created ON donations_imports (created_at);`,
  },
  {
    // Stored listing definitions (DESIGN §6, INVENTORY 13.1–13.2): the listing the team configures once and then
    // embeds. A style (grid/list/slider/expandable), the source (a category, or a hand-picked ordered set), the
    // initial and load-more limits and the column counts are all allowlisted columns, never free-form settings. The
    // public address is an opaque key, so a listing can be deleted and made again without inheriting an old snippet.
    name: 'donations_0020_listings',
    sql: `CREATE TABLE donations_listings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    public_key TEXT NOT NULL UNIQUE CHECK(length(public_key) = 16),
    name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 80),
    style TEXT NOT NULL DEFAULT 'grid' CHECK(style IN ('grid', 'list', 'slider', 'expandable')),
    source TEXT NOT NULL DEFAULT 'category' CHECK(source IN ('category', 'campaigns')),
    category_id INTEGER REFERENCES donations_categories(id) ON DELETE SET NULL,
    initial_limit INTEGER NOT NULL DEFAULT 6 CHECK(initial_limit BETWEEN 1 AND 48),
    load_more INTEGER NOT NULL DEFAULT 1 CHECK(load_more IN (0, 1)),
    columns INTEGER NOT NULL DEFAULT 3 CHECK(columns BETWEEN 1 AND 4),
    mobile_columns INTEGER NOT NULL DEFAULT 1 CHECK(mobile_columns IN (1, 2)),
    cta INTEGER NOT NULL DEFAULT 1 CHECK(cta IN (0, 1)),
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  ) STRICT;

  CREATE TABLE donations_listing_campaigns (
    listing_id INTEGER NOT NULL REFERENCES donations_listings(id) ON DELETE CASCADE,
    campaign_id INTEGER NOT NULL REFERENCES donations_campaigns(id) ON DELETE CASCADE,
    position INTEGER NOT NULL CHECK(position >= 0),
    PRIMARY KEY (listing_id, campaign_id)
  ) STRICT;`,
  },
  {
    // Per-campaign distribution choices (INVENTORY 2.18, 2.24; PLAN phase 8 item 3): the social proof of this page, its
    // text and position, the call-to-action mode, and the generic external link button that replaces the legacy
    // hard-coded zakat referral. Every column is an allowlisted value or a bounded string; null follows the
    // institution-wide default, and the empty string means "not set" — never arbitrary settings or markup.
    name: 'donations_0021_distribution',
    sql: `ALTER TABLE donations_campaigns ADD COLUMN proof_enabled INTEGER CHECK(proof_enabled IN (0, 1));
  ALTER TABLE donations_campaigns ADD COLUMN proof_text TEXT NOT NULL DEFAULT '' CHECK(length(proof_text) <= 200);
  ALTER TABLE donations_campaigns ADD COLUMN proof_position TEXT CHECK(proof_position IN ('bottom-left', 'bottom-right', 'top-left', 'top-right'));
  ALTER TABLE donations_campaigns ADD COLUMN cta_mode TEXT CHECK(cta_mode IN ('fixed', 'inline', 'popup'));
  ALTER TABLE donations_campaigns ADD COLUMN cta_external_label TEXT NOT NULL DEFAULT '' CHECK(length(cta_external_label) <= 40);
  ALTER TABLE donations_campaigns ADD COLUMN cta_external_url TEXT NOT NULL DEFAULT '' CHECK(length(cta_external_url) <= 300);`,
  },
  {
    // Tracking (INVENTORY 2.17, 14.1-14.3; PLAN phase 8 item 4): an optional, consent-aware pixel per campaign, as an
    // allowlisted version of the legacy `metapixel_*`/`tiktok_*`/`gtm_*` settings. A campaign's ids are its override of
    // the institution's, `tracking_enabled` is the tri-state switch (null follows the institution), and `event_id` on a
    // donation is the id the browser made when the donor started the checkout: the server's conversion event reuses it,
    // so a browser and a server event for one donation dedupe instead of counting twice. Never a free-form script.
    name: 'donations_0022_tracking',
    sql: `ALTER TABLE donations_campaigns ADD COLUMN meta_pixel_id TEXT NOT NULL DEFAULT '' CHECK(length(meta_pixel_id) <= 32);
  ALTER TABLE donations_campaigns ADD COLUMN tiktok_pixel_id TEXT NOT NULL DEFAULT '' CHECK(length(tiktok_pixel_id) <= 32);
  ALTER TABLE donations_campaigns ADD COLUMN gtm_id TEXT NOT NULL DEFAULT '' CHECK(length(gtm_id) <= 32);
  ALTER TABLE donations_campaigns ADD COLUMN tracking_enabled INTEGER CHECK(tracking_enabled IN (0, 1));
  ALTER TABLE donations_donations ADD COLUMN event_id TEXT NOT NULL DEFAULT '' CHECK(length(event_id) <= 64);`,
  },
  {
    // The doors of the donation form (INVENTORY 16.1–16.3; PLAN phase 8 item 5): the IP and WhatsApp allow/block lists.
    // One row per address or number — normalized to `62…` — with the rule it answers and the reason an operator typed,
    // so a refusal can say why. `rule` is a closed vocabulary: a list entry can only block or allow, never act.
    name: 'donations_0023_access',
    sql: `CREATE TABLE donations_access_rules (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL CHECK(kind IN ('ip', 'number')),
    rule TEXT NOT NULL CHECK(rule IN ('block', 'allow')),
    value TEXT NOT NULL CHECK(length(value) BETWEEN 3 AND 45),
    note TEXT NOT NULL DEFAULT '' CHECK(length(note) <= 120),
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    created_by INTEGER,
    UNIQUE (kind, value)
  ) STRICT;
  CREATE INDEX donations_access_rules_lookup ON donations_access_rules(kind, value);`,
  },
  {
    // The profile's name becomes the account's display name (accounts.ts `syncDisplayName`); accounts whose profile was
    // filled before that keep showing their login number in the sidebar until this copies the name over once.
    name: 'donations_0024_display_names',
    sql: `UPDATE users SET display_name = substr(p.name, 1, 200), display_name_custom = 1
  FROM donations_parties AS p WHERE p.user_id = users.id AND p.name <> '' AND users.display_name = '';`,
  },
  {
    // Scope reset (user decision 2026-11-23): no donor accounts, no CRM. Contacts and groups, follow-up tasks and
    // schedules, identity and number verification, CS reset requests, CS staff and per-campaign assignment, imports,
    // listing embeds and the access lists are gone with their code, so their tables go too. `donations_parties` stays:
    // donations and assets still reference it (its rows simply stop growing). The jobs of the removed kinds would fail
    // as unknown kinds, so they are deleted here.
    name: 'donations_0025_scope',
    sql: `DROP TABLE donations_tasks;
  DROP TABLE donations_schedule_occurrences;
  DROP TABLE donations_schedules;
  DROP TABLE donations_followup_stages;
  DROP TABLE donations_task_templates;
  DROP TABLE donations_contact_members;
  DROP TABLE donations_contact_groups;
  DROP TABLE donations_contacts;
  DROP TABLE donations_verification_documents;
  DROP TABLE donations_verification_log;
  DROP TABLE donations_verifications;
  DROP TABLE donations_contact_codes;
  DROP TABLE donations_reset_requests;
  DROP TABLE donations_imports;
  DROP TABLE donations_listing_campaigns;
  DROP TABLE donations_listings;
  DROP TABLE donations_access_rules;
  DROP TABLE donations_campaign_cs;
  DROP TABLE donations_staff;
  DELETE FROM donations_jobs WHERE kind IN ('followup.scan', 'schedule.scan', 'tracking.conversion');`,
  },
  {
    // A campaign the team features (the listing's "Pilihan" strip, like the benchmark's highlighted row). Only a
    // published, listed campaign in a public category shows there; the flag alone never makes a campaign public.
    name: 'donations_0026_featured',
    sql: `ALTER TABLE donations_campaigns ADD COLUMN featured INTEGER NOT NULL DEFAULT 0 CHECK(featured IN (0, 1));`,
  },
  {
    // Nobody joins the team by signing up: src/project/settings.overrides.ts hides the setting, so it cannot be turned on
    // again, and this removes the value of an app where an admin had turned it on. Existing accounts stay.
    name: 'donations_0027_close_signup',
    sql: `DELETE FROM settings WHERE key = 'auth.publicSignup';`,
  },
]
