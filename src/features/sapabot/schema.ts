// Database migrations for SapaBot (prefix `sapabot_`, tables `sb_*`). Append-only.
import type { Migration } from '@/server/migrations'

export const migrations: Migration[] = [
  {
    name: 'sapabot_0001_core',
    sql: `
      CREATE TABLE sb_conversations (
        id TEXT PRIMARY KEY,
        channel TEXT NOT NULL,
        channel_user_id TEXT NOT NULL,
        display_name TEXT,
        started_at INTEGER NOT NULL,
        last_message_at INTEGER NOT NULL,
        paused_until INTEGER,
        open_ticket_id TEXT,
        metadata_json TEXT
      );
      CREATE UNIQUE INDEX idx_sb_conv_channel_user ON sb_conversations(channel, channel_user_id);
      CREATE INDEX idx_sb_conv_last_msg ON sb_conversations(last_message_at DESC);

      CREATE TABLE sb_messages (
        id TEXT PRIMARY KEY,
        conversation_id TEXT NOT NULL REFERENCES sb_conversations(id) ON DELETE CASCADE,
        role TEXT NOT NULL,
        content TEXT NOT NULL,
        tool_calls_json TEXT,
        model_used TEXT,
        input_tokens INTEGER,
        output_tokens INTEGER,
        cached_input_tokens INTEGER,
        audio_seconds REAL,
        image_count INTEGER,
        cost_usd REAL DEFAULT 0,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX idx_sb_msg_conv_created ON sb_messages(conversation_id, created_at);
      CREATE INDEX idx_sb_msg_created ON sb_messages(created_at);

      CREATE TABLE sb_leads (
        id TEXT PRIMARY KEY,
        conversation_id TEXT REFERENCES sb_conversations(id) ON DELETE SET NULL,
        name TEXT,
        contact TEXT,
        channel_user_id TEXT,
        intent TEXT NOT NULL,
        notes TEXT,
        status TEXT NOT NULL DEFAULT 'new',
        metadata_json TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX idx_sb_leads_status ON sb_leads(status);
      CREATE INDEX idx_sb_leads_created ON sb_leads(created_at DESC);

      CREATE TABLE sb_tickets (
        id TEXT PRIMARY KEY,
        conversation_id TEXT REFERENCES sb_conversations(id) ON DELETE SET NULL,
        category TEXT NOT NULL DEFAULT 'other',
        summary TEXT NOT NULL,
        transcript TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'open',
        resolved_at INTEGER,
        resolved_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX idx_sb_tickets_status ON sb_tickets(status);

      CREATE TABLE sb_catalog (
        id TEXT PRIMARY KEY,
        sku TEXT,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        price INTEGER NOT NULL DEFAULT 0,
        currency TEXT NOT NULL DEFAULT 'IDR',
        active INTEGER NOT NULL DEFAULT 1,
        metadata_json TEXT,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX idx_sb_catalog_active ON sb_catalog(active, name);

      CREATE TABLE sb_ai_prices (
        model_id TEXT PRIMARY KEY,
        input_per_1m REAL NOT NULL,
        cached_per_1m REAL NOT NULL DEFAULT 0,
        output_per_1m REAL NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE sb_rate (
        key TEXT PRIMARY KEY,
        count INTEGER NOT NULL,
        reset_at INTEGER NOT NULL
      );
    `,
  },
  {
    name: 'sapabot_0002_kb',
    sql: `
      CREATE TABLE sb_kb_docs (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        content TEXT NOT NULL,
        source_type TEXT NOT NULL DEFAULT 'manual',
        source_url TEXT,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX idx_sb_kb_docs_updated ON sb_kb_docs(updated_at DESC);

      CREATE TABLE sb_kb_chunks (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        doc_id TEXT NOT NULL REFERENCES sb_kb_docs(id) ON DELETE CASCADE,
        heading TEXT NOT NULL,
        content TEXT NOT NULL,
        ord INTEGER NOT NULL
      );
      CREATE INDEX idx_sb_kb_chunks_doc ON sb_kb_chunks(doc_id, ord);

      CREATE VIRTUAL TABLE sb_kb_chunks_fts USING fts5(heading, content, tokenize='trigram');

      CREATE TABLE sb_chunk_vectors (
        chunk_id INTEGER PRIMARY KEY,
        indexed_at INTEGER NOT NULL
      );

      CREATE TABLE sb_vector_deletes (
        chunk_id INTEGER PRIMARY KEY
      );
    `,
  },
  {
    name: 'sapabot_0003_automation',
    sql: `
      CREATE TABLE sb_jobs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        kind TEXT NOT NULL,
        entity TEXT,
        payload_json TEXT,
        state TEXT NOT NULL DEFAULT 'pending',
        run_at INTEGER NOT NULL,
        lease_until INTEGER,
        attempts INTEGER NOT NULL DEFAULT 0,
        max_attempts INTEGER NOT NULL DEFAULT 3,
        last_error TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX idx_sb_jobs_due ON sb_jobs(state, run_at);

      CREATE TABLE sb_conversation_insights (
        conversation_id TEXT PRIMARY KEY REFERENCES sb_conversations(id) ON DELETE CASCADE,
        analyzed_at INTEGER NOT NULL,
        sentiment TEXT,
        resolution TEXT,
        bot_score INTEGER,
        topics_json TEXT,
        summary TEXT,
        missed_kb TEXT,
        sale_opportunity INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX idx_sb_insights_analyzed ON sb_conversation_insights(analyzed_at DESC);

      CREATE TABLE sb_customer_facts (
        conversation_id TEXT NOT NULL REFERENCES sb_conversations(id) ON DELETE CASCADE,
        fact TEXT NOT NULL,
        learned_at INTEGER NOT NULL,
        PRIMARY KEY (conversation_id, fact)
      );

      CREATE TABLE sb_improvement_suggestions (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL,
        fingerprint TEXT NOT NULL,
        title TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        evidence TEXT,
        status TEXT NOT NULL DEFAULT 'proposed',
        created_at INTEGER NOT NULL,
        applied_at INTEGER
      );
      CREATE INDEX idx_sb_sugg_status ON sb_improvement_suggestions(status, created_at DESC);
      CREATE UNIQUE INDEX idx_sb_sugg_fp ON sb_improvement_suggestions(kind, fingerprint);

      CREATE TABLE sb_followup_sends (
        conversation_id TEXT PRIMARY KEY REFERENCES sb_conversations(id) ON DELETE CASCADE,
        reason TEXT NOT NULL,
        sent_at INTEGER NOT NULL
      );
    `,
  },
  {
    name: 'sapabot_0004_campaigns',
    sql: `
      CREATE TABLE sb_tracked_links (
        code TEXT PRIMARY KEY,
        conversation_id TEXT NOT NULL,
        target TEXT NOT NULL,
        target_url TEXT NOT NULL,
        clicks INTEGER NOT NULL DEFAULT 0,
        last_click_at INTEGER,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX idx_sb_tracked_links_conv ON sb_tracked_links(conversation_id);

      CREATE TABLE sb_template_sends (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        campaign_key TEXT NOT NULL,
        conversation_id TEXT NOT NULL,
        kind TEXT NOT NULL,
        template_name TEXT,
        sent_at INTEGER NOT NULL,
        UNIQUE(campaign_key, conversation_id)
      );
      CREATE INDEX idx_sb_template_sends_time ON sb_template_sends(sent_at DESC);
    `,
  },
  {
    // `auto_ref` and `send_error` are for auto replies (SPEC 7.2). The index: the month's AI cost is summed on every
    // AI turn, and only paid answers count.
    name: 'sapabot_0005_inbound',
    sql: `
      ALTER TABLE sb_messages ADD COLUMN auto_ref TEXT;
      ALTER TABLE sb_messages ADD COLUMN send_error TEXT;
      CREATE INDEX idx_sb_msg_cost ON sb_messages(created_at, cost_usd) WHERE cost_usd > 0;
    `,
  },
  {
    // Ids are never used again (AUTOINCREMENT): buttons that customers got long ago carry them.
    name: 'sapabot_0006_auto_replies',
    sql: `
      CREATE TABLE sb_auto_replies (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        kind TEXT NOT NULL CHECK (kind IN ('reply', 'menu')),
        name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 60),
        body TEXT NOT NULL CHECK (length(body) BETWEEN 1 AND 3500),
        match_mode TEXT NOT NULL CHECK (match_mode IN ('word', 'exact', 'contains')),
        keywords_json TEXT NOT NULL,
        is_welcome INTEGER NOT NULL CHECK (is_welcome IN (0, 1)),
        position INTEGER NOT NULL,
        enabled INTEGER NOT NULL CHECK (enabled IN (0, 1)),
        hits INTEGER NOT NULL DEFAULT 0,
        last_hit_at INTEGER,
        updated_at INTEGER NOT NULL,
        updated_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL
      );
      CREATE UNIQUE INDEX idx_sb_auto_welcome ON sb_auto_replies(is_welcome) WHERE is_welcome = 1;

      CREATE TABLE sb_auto_options (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        menu_id INTEGER NOT NULL REFERENCES sb_auto_replies(id) ON DELETE CASCADE,
        position INTEGER NOT NULL,
        label TEXT NOT NULL CHECK (length(label) BETWEEN 1 AND 20),
        action TEXT NOT NULL CHECK (action IN ('open', 'ai', 'human')),
        target_id INTEGER REFERENCES sb_auto_replies(id),
        body TEXT,
        hits INTEGER NOT NULL DEFAULT 0,
        CHECK ((action = 'open') = (target_id IS NOT NULL) AND (action = 'open') = (body IS NULL))
      );
      CREATE INDEX idx_sb_auto_options_menu ON sb_auto_options(menu_id, position);
    `,
  },
  {
    // WhatsApp's own id of a customer (BSUID), which stays when they hide their phone number (SPEC section 5).
    name: 'sapabot_0007_wa_user_id',
    sql: `
      ALTER TABLE sb_conversations ADD COLUMN wa_user_id TEXT;
      CREATE UNIQUE INDEX idx_sb_conv_wa_user ON sb_conversations(wa_user_id) WHERE wa_user_id IS NOT NULL;
    `,
  },
  {
    // `media_ref`: Telegram's id of a customer's photo, to open it in the Inbox. The settings page saves the escalation
    // keywords with every change of its form, so an untouched list is one that still reads as the default up to v0.1.2.
    name: 'sapabot_0008_attachments',
    sql: `
      ALTER TABLE sb_messages ADD COLUMN media_ref TEXT;
      DELETE FROM settings WHERE key = 'sapabot.escalationKeywords'
        AND value = '"refund, komplain, bicara admin, hubungi manusia"';
    `,
  },
  {
    // `sb_ai_usage` takes over the month's cost from `sb_messages` (its index goes): one row a day for each purpose and
    // model. The answers of the last 95 days move there; older ones are in no report. `lesson_checked_at`: up to which
    // team message the AI looked for a lesson in this conversation and found none.
    name: 'sapabot_0009_ai_usage',
    sql: `
      CREATE TABLE sb_ai_usage (
        day TEXT NOT NULL,
        purpose TEXT NOT NULL,
        model TEXT NOT NULL,
        calls INTEGER NOT NULL,
        input_tokens INTEGER NOT NULL,
        cached_tokens INTEGER NOT NULL,
        output_tokens INTEGER NOT NULL,
        cost_usd REAL NOT NULL,
        PRIMARY KEY (day, purpose, model)
      ) WITHOUT ROWID;
      INSERT INTO sb_ai_usage
        SELECT date(created_at / 1000, 'unixepoch') AS day, 'answer', COALESCE(model_used, 'unknown') AS model, COUNT(*),
          COALESCE(SUM(input_tokens), 0), COALESCE(SUM(cached_input_tokens), 0), COALESCE(SUM(output_tokens), 0), COALESCE(SUM(cost_usd), 0)
        FROM sb_messages
        WHERE created_at >= (unixepoch('now') - 95 * 86400) * 1000 AND (cost_usd > 0 OR input_tokens > 0)
        GROUP BY 1, 3;
      DROP INDEX idx_sb_msg_cost;
      ALTER TABLE sb_conversations ADD COLUMN lesson_checked_at INTEGER;
      ALTER TABLE sb_conversations ADD COLUMN grade_failed_at INTEGER;
      ALTER TABLE sb_conversation_insights ADD COLUMN draft_failed INTEGER NOT NULL DEFAULT 0 CHECK (draft_failed IN (0, 1));
    `,
  },
  {
    // What became of a campaign message to one customer: `unknown` from the claim until the channel answered, and for good
    // when it did not (the message may have arrived). Only `failed` is sent again. Up to 0.1.3 nobody kept it, so the
    // rows of then stay as they counted: sent.
    name: 'sapabot_0010_campaign_status',
    sql: `
      ALTER TABLE sb_template_sends ADD COLUMN status TEXT NOT NULL DEFAULT 'sent' CHECK (status IN ('sent', 'failed', 'unknown'));
    `,
  },
  {
    // The same for follow-ups, with how often one was tried: a failed one is tried again, at most 3 times in all.
    name: 'sapabot_0011_followup_status',
    sql: `
      ALTER TABLE sb_followup_sends ADD COLUMN status TEXT NOT NULL DEFAULT 'sent' CHECK (status IN ('sent', 'failed', 'unknown'));
      ALTER TABLE sb_followup_sends ADD COLUMN attempts INTEGER NOT NULL DEFAULT 1;
    `,
  },
  {
    // The messages that WhatsApp Cloud API took and did not report as arrived, by Meta's id (delivery.ts). `error`: it
    // reported a failure. Without `message_id`: that report came before the id was kept. No foreign key: another try of a
    // campaign stores its message anew.
    name: 'sapabot_0012_wa_sent',
    sql: `
      CREATE TABLE sb_wa_sent (
        wa_id TEXT PRIMARY KEY,
        message_id TEXT,
        part INTEGER NOT NULL DEFAULT 1,
        parts INTEGER NOT NULL DEFAULT 1,
        error TEXT,
        at INTEGER NOT NULL
      ) WITHOUT ROWID;
    `,
  },
]
