import { definePlugin, read, write, type RpcContext, type RpcOf } from '@/server/plugin'
import type { AliasInput, AliasPatch, Caller, EmailPatch, IncomingEmail, LabelInput, MailQuery } from './contract'
import { receive } from './ingest'
import * as live from './live'
import { alarm, bookAlarm } from './purge'
import * as mailbox from './server'

// The mailbox (docs/mailbox/SPEC.md): aliases, received mail, attachments, labels, and their search index. Mail
// arrives through the Worker's email handler (the `email` hook below); bodies and files live in the MAIL bucket.
const plugin = definePlugin({
  name: 'mailbox',
  after: ['auth'],
  migrations: [
    {
      name: 'mailbox_0001_mailbox',
      sql: `CREATE TABLE mailbox_aliases (
    id TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    local_part TEXT NOT NULL CHECK(length(local_part) BETWEEN 1 AND 64),
    domain TEXT NOT NULL CHECK(length(domain) BETWEEN 1 AND 253),
    label TEXT NOT NULL DEFAULT '' CHECK(length(label) <= 60),
    note TEXT NOT NULL DEFAULT '' CHECK(length(note) <= 300),
    is_enabled INTEGER NOT NULL DEFAULT 1 CHECK(is_enabled IN (0, 1)),
    is_auto INTEGER NOT NULL DEFAULT 0 CHECK(is_auto IN (0, 1)),
    created_at INTEGER NOT NULL,
    UNIQUE (local_part, domain)
  );
  CREATE INDEX mailbox_aliases_user ON mailbox_aliases(user_id);
  CREATE INDEX mailbox_aliases_auto ON mailbox_aliases(is_auto, created_at);

  CREATE TABLE mailbox_emails (
    id TEXT PRIMARY KEY,
    alias_id TEXT NOT NULL REFERENCES mailbox_aliases(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    message_id TEXT,
    from_address TEXT NOT NULL DEFAULT '',
    from_name TEXT NOT NULL DEFAULT '',
    to_address TEXT NOT NULL DEFAULT '',
    subject TEXT NOT NULL DEFAULT '',
    body_text TEXT NOT NULL DEFAULT '',
    snippet TEXT NOT NULL DEFAULT '',
    raw_key TEXT NOT NULL,
    html_key TEXT,
    is_read INTEGER NOT NULL DEFAULT 0 CHECK(is_read IN (0, 1)),
    is_starred INTEGER NOT NULL DEFAULT 0 CHECK(is_starred IN (0, 1)),
    is_archived INTEGER NOT NULL DEFAULT 0 CHECK(is_archived IN (0, 1)),
    is_trashed INTEGER NOT NULL DEFAULT 0 CHECK(is_trashed IN (0, 1)),
    trashed_at INTEGER,
    has_attachments INTEGER NOT NULL DEFAULT 0 CHECK(has_attachments IN (0, 1)),
    size_bytes INTEGER NOT NULL DEFAULT 0,
    received_at INTEGER NOT NULL,
    blocked_images INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX mailbox_emails_folder ON mailbox_emails(user_id, is_trashed, is_archived, received_at DESC);
  CREATE INDEX mailbox_emails_all ON mailbox_emails(is_trashed, is_archived, received_at DESC);
  CREATE INDEX mailbox_emails_starred ON mailbox_emails(user_id, is_starred, received_at DESC);
  CREATE INDEX mailbox_emails_alias ON mailbox_emails(alias_id, received_at DESC);
  CREATE INDEX mailbox_emails_trash ON mailbox_emails(is_trashed, trashed_at);

  CREATE TABLE mailbox_attachments (
    id TEXT PRIMARY KEY,
    email_id TEXT NOT NULL REFERENCES mailbox_emails(id) ON DELETE CASCADE,
    filename TEXT NOT NULL,
    content_type TEXT NOT NULL DEFAULT '',
    size_bytes INTEGER NOT NULL DEFAULT 0,
    r2_key TEXT NOT NULL,
    content_id TEXT NOT NULL DEFAULT ''
  );
  CREATE INDEX mailbox_attachments_email ON mailbox_attachments(email_id, content_id);

  CREATE TABLE mailbox_labels (
    id TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 40),
    color TEXT NOT NULL DEFAULT '#2563eb',
    created_at INTEGER NOT NULL,
    UNIQUE (user_id, name)
  );
  CREATE TABLE mailbox_email_labels (
    email_id TEXT NOT NULL REFERENCES mailbox_emails(id) ON DELETE CASCADE,
    label_id TEXT NOT NULL REFERENCES mailbox_labels(id) ON DELETE CASCADE,
    PRIMARY KEY (email_id, label_id)
  );
  CREATE INDEX mailbox_email_labels_label ON mailbox_email_labels(label_id);

  -- Full-text search, joined back to mailbox_emails by email_id and kept in step by triggers.
  CREATE VIRTUAL TABLE mailbox_emails_fts USING fts5(email_id UNINDEXED, from_address, from_name, subject, body_text, tokenize = 'unicode61');
  CREATE TRIGGER mailbox_emails_fts_insert AFTER INSERT ON mailbox_emails BEGIN
    INSERT INTO mailbox_emails_fts (email_id, from_address, from_name, subject, body_text) VALUES (new.id, new.from_address, new.from_name, new.subject, new.body_text);
  END;
  CREATE TRIGGER mailbox_emails_fts_delete AFTER DELETE ON mailbox_emails BEGIN
    DELETE FROM mailbox_emails_fts WHERE email_id = old.id;
  END;
  CREATE TRIGGER mailbox_emails_fts_update AFTER UPDATE OF from_address, from_name, subject, body_text ON mailbox_emails BEGIN
    DELETE FROM mailbox_emails_fts WHERE email_id = old.id;
    INSERT INTO mailbox_emails_fts (email_id, from_address, from_name, subject, body_text) VALUES (new.id, new.from_address, new.from_name, new.subject, new.body_text);
  END;`,
    },
    {
      // One shared inbox: mail, aliases, and labels no longer belong to an account, so deleting an account must not
      // delete them. The tables are rebuilt without `user_id` (children first when dropping, so no cascade runs);
      // the FTS table is untouched (it holds the email ids) and its triggers are recreated. An alias keeps who created it.
      // Labels of different accounts with the same name merge into one. Stored R2 keys are unchanged.
      name: 'mailbox_0002_shared_inbox',
      sql: `CREATE TABLE mailbox_aliases_new (
    id TEXT PRIMARY KEY,
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    local_part TEXT NOT NULL CHECK(length(local_part) BETWEEN 1 AND 64),
    domain TEXT NOT NULL CHECK(length(domain) BETWEEN 1 AND 253),
    label TEXT NOT NULL DEFAULT '' CHECK(length(label) <= 60),
    note TEXT NOT NULL DEFAULT '' CHECK(length(note) <= 300),
    is_enabled INTEGER NOT NULL DEFAULT 1 CHECK(is_enabled IN (0, 1)),
    is_auto INTEGER NOT NULL DEFAULT 0 CHECK(is_auto IN (0, 1)),
    created_at INTEGER NOT NULL,
    UNIQUE (local_part, domain)
  );
  INSERT INTO mailbox_aliases_new (id, created_by, local_part, domain, label, note, is_enabled, is_auto, created_at)
    SELECT id, CASE WHEN is_auto = 1 THEN NULL ELSE user_id END, local_part, domain, label, note, is_enabled, is_auto, created_at FROM mailbox_aliases;

  CREATE TABLE mailbox_emails_new (
    id TEXT PRIMARY KEY,
    alias_id TEXT NOT NULL REFERENCES mailbox_aliases_new(id) ON DELETE CASCADE,
    message_id TEXT,
    from_address TEXT NOT NULL DEFAULT '',
    from_name TEXT NOT NULL DEFAULT '',
    to_address TEXT NOT NULL DEFAULT '',
    subject TEXT NOT NULL DEFAULT '',
    body_text TEXT NOT NULL DEFAULT '',
    snippet TEXT NOT NULL DEFAULT '',
    raw_key TEXT NOT NULL,
    html_key TEXT,
    is_read INTEGER NOT NULL DEFAULT 0 CHECK(is_read IN (0, 1)),
    is_starred INTEGER NOT NULL DEFAULT 0 CHECK(is_starred IN (0, 1)),
    is_archived INTEGER NOT NULL DEFAULT 0 CHECK(is_archived IN (0, 1)),
    is_trashed INTEGER NOT NULL DEFAULT 0 CHECK(is_trashed IN (0, 1)),
    trashed_at INTEGER,
    has_attachments INTEGER NOT NULL DEFAULT 0 CHECK(has_attachments IN (0, 1)),
    size_bytes INTEGER NOT NULL DEFAULT 0,
    received_at INTEGER NOT NULL,
    blocked_images INTEGER NOT NULL DEFAULT 0
  );
  INSERT INTO mailbox_emails_new (id, alias_id, message_id, from_address, from_name, to_address, subject, body_text, snippet, raw_key, html_key,
      is_read, is_starred, is_archived, is_trashed, trashed_at, has_attachments, size_bytes, received_at, blocked_images)
    SELECT id, alias_id, message_id, from_address, from_name, to_address, subject, body_text, snippet, raw_key, html_key,
      is_read, is_starred, is_archived, is_trashed, trashed_at, has_attachments, size_bytes, received_at, blocked_images FROM mailbox_emails;

  CREATE TABLE mailbox_attachments_new (
    id TEXT PRIMARY KEY,
    email_id TEXT NOT NULL REFERENCES mailbox_emails_new(id) ON DELETE CASCADE,
    filename TEXT NOT NULL,
    content_type TEXT NOT NULL DEFAULT '',
    size_bytes INTEGER NOT NULL DEFAULT 0,
    r2_key TEXT NOT NULL,
    content_id TEXT NOT NULL DEFAULT ''
  );
  INSERT INTO mailbox_attachments_new (id, email_id, filename, content_type, size_bytes, r2_key, content_id)
    SELECT id, email_id, filename, content_type, size_bytes, r2_key, content_id FROM mailbox_attachments;

  CREATE TABLE mailbox_labels_new (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL COLLATE NOCASE UNIQUE CHECK(length(name) BETWEEN 1 AND 40),
    color TEXT NOT NULL DEFAULT '#2563eb',
    created_at INTEGER NOT NULL
  );
  INSERT INTO mailbox_labels_new (id, name, color, created_at)
    SELECT id, name, color, created_at FROM mailbox_labels WHERE id IN (SELECT min(id) FROM mailbox_labels GROUP BY lower(name));
  CREATE TABLE mailbox_email_labels_new (
    email_id TEXT NOT NULL REFERENCES mailbox_emails_new(id) ON DELETE CASCADE,
    label_id TEXT NOT NULL REFERENCES mailbox_labels_new(id) ON DELETE CASCADE,
    PRIMARY KEY (email_id, label_id)
  );
  INSERT OR IGNORE INTO mailbox_email_labels_new (email_id, label_id)
    SELECT el.email_id, (SELECT min(k.id) FROM mailbox_labels k WHERE lower(k.name) = lower(l.name))
    FROM mailbox_email_labels el JOIN mailbox_labels l ON l.id = el.label_id;

  DROP TABLE mailbox_email_labels;
  DROP TABLE mailbox_attachments;
  DROP TABLE mailbox_emails;
  DROP TABLE mailbox_labels;
  DROP TABLE mailbox_aliases;
  ALTER TABLE mailbox_aliases_new RENAME TO mailbox_aliases;
  ALTER TABLE mailbox_emails_new RENAME TO mailbox_emails;
  ALTER TABLE mailbox_attachments_new RENAME TO mailbox_attachments;
  ALTER TABLE mailbox_labels_new RENAME TO mailbox_labels;
  ALTER TABLE mailbox_email_labels_new RENAME TO mailbox_email_labels;

  CREATE INDEX mailbox_aliases_auto ON mailbox_aliases(is_auto, created_at);
  CREATE INDEX mailbox_emails_folder ON mailbox_emails(is_trashed, is_archived, received_at DESC);
  CREATE INDEX mailbox_emails_starred ON mailbox_emails(is_starred, received_at DESC);
  CREATE INDEX mailbox_emails_alias ON mailbox_emails(alias_id, received_at DESC);
  CREATE INDEX mailbox_emails_trash ON mailbox_emails(is_trashed, trashed_at);
  CREATE INDEX mailbox_attachments_email ON mailbox_attachments(email_id, content_id);
  CREATE INDEX mailbox_email_labels_label ON mailbox_email_labels(label_id);

  CREATE TRIGGER mailbox_emails_fts_insert AFTER INSERT ON mailbox_emails BEGIN
    INSERT INTO mailbox_emails_fts (email_id, from_address, from_name, subject, body_text) VALUES (new.id, new.from_address, new.from_name, new.subject, new.body_text);
  END;
  CREATE TRIGGER mailbox_emails_fts_delete AFTER DELETE ON mailbox_emails BEGIN
    DELETE FROM mailbox_emails_fts WHERE email_id = old.id;
  END;
  CREATE TRIGGER mailbox_emails_fts_update AFTER UPDATE OF from_address, from_name, subject, body_text ON mailbox_emails BEGIN
    DELETE FROM mailbox_emails_fts WHERE email_id = old.id;
    INSERT INTO mailbox_emails_fts (email_id, from_address, from_name, subject, body_text) VALUES (new.id, new.from_address, new.from_name, new.subject, new.body_text);
  END;`,
    },
  ],
  rpc: {
    mailboxResolveRecipient: write(({ sql }: RpcContext, local: string, domain: string) => mailbox.resolveRecipient(sql, local, domain)),
    mailboxStoreEmail: write(({ storage }: RpcContext, email: IncomingEmail) => mailbox.storeEmail(storage, email)),
    mailboxListEmails: read(({ sql }: RpcContext, query: MailQuery) => mailbox.listEmails(sql, query)),
    // Opening an email marks it read, so it writes.
    mailboxOpenEmail: write(({ sql }: RpcContext, id: string) => mailbox.openEmail(sql, id)),
    mailboxUpdateEmail: write(({ sql }: RpcContext, id: string, patch: EmailPatch) => mailbox.updateEmail(sql, id, patch)),
    mailboxDeleteEmail: write(({ sql }: RpcContext, id: string) => mailbox.deleteEmail(sql, id)),
    mailboxBulkUpdate: write(({ sql }: RpcContext, ids: string[], patch: EmailPatch) => mailbox.bulkUpdate(sql, ids, patch)),
    mailboxBulkDelete: write(({ sql }: RpcContext, ids: string[]) => mailbox.bulkDelete(sql, ids)),
    mailboxBodyFiles: read(({ sql }: RpcContext, id: string) => mailbox.bodyFiles(sql, id)),
    mailboxRawFile: read(({ sql }: RpcContext, id: string) => mailbox.rawFile(sql, id)),
    mailboxAttachmentFile: read(({ sql }: RpcContext, id: string) => mailbox.attachmentFile(sql, id)),
    mailboxCounts: read(({ sql }: RpcContext) => mailbox.mailCounts(sql)),
    mailboxListAliases: read(({ sql }: RpcContext) => mailbox.listAliases(sql)),
    mailboxCreateAlias: write(({ sql }: RpcContext, caller: Caller, input: AliasInput) => mailbox.createAlias(sql, caller, input)),
    mailboxUpdateAlias: write(({ sql }: RpcContext, caller: Caller, id: string, patch: AliasPatch) => mailbox.updateAlias(sql, caller, id, patch)),
    mailboxDeleteAlias: write(({ sql }: RpcContext, caller: Caller, id: string) => mailbox.deleteAlias(sql, caller, id)),
    mailboxSetupStatus: read(({ sql }: RpcContext) => mailbox.setupStatus(sql)),
    mailboxListLabels: read(({ sql }: RpcContext) => mailbox.listLabels(sql)),
    mailboxCreateLabel: write(({ sql }: RpcContext, input: LabelInput) => mailbox.createLabel(sql, input)),
    mailboxUpdateLabel: write(({ sql }: RpcContext, id: string, patch: Partial<LabelInput>) => mailbox.updateLabel(sql, id, patch)),
    mailboxDeleteLabel: write(({ sql }: RpcContext, id: string) => mailbox.deleteLabel(sql, id)),
  },
  email: receive,
  init: ctx => { live.autoRespond(ctx); bookAlarm(ctx) },
  fetch: live.connect,
  afterWrite: live.afterWrite,
  alarm,
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
