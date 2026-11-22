import { definePlugin, read, write, type RpcContext, type RpcOf } from '@/server/plugin'
import type { Account, AliasInput, AliasPatch, Caller, EmailPatch, IncomingEmail, LabelInput, MailQuery } from './contract'
import { deletePrefix } from './files'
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
  ],
  rpc: {
    mailboxResolveRecipient: write(({ sql }: RpcContext, local: string, domain: string) => mailbox.resolveRecipient(sql, local, domain)),
    mailboxStoreEmail: write(({ storage }: RpcContext, email: IncomingEmail) => mailbox.storeEmail(storage, email)),
    mailboxListEmails: read(({ sql }: RpcContext, caller: Caller, query: MailQuery) => mailbox.listEmails(sql, caller, query)),
    // Opening an email marks it read for its owner, so it writes.
    mailboxOpenEmail: write(({ sql }: RpcContext, caller: Caller, id: string) => mailbox.openEmail(sql, caller, id)),
    mailboxUpdateEmail: write(({ sql }: RpcContext, caller: Caller, id: string, patch: EmailPatch) => mailbox.updateEmail(sql, caller, id, patch)),
    mailboxDeleteEmail: write(({ sql }: RpcContext, caller: Caller, id: string) => mailbox.deleteEmail(sql, caller, id)),
    mailboxBulkUpdate: write(({ sql }: RpcContext, caller: Caller, ids: string[], patch: EmailPatch) => mailbox.bulkUpdate(sql, caller, ids, patch)),
    mailboxBulkDelete: write(({ sql }: RpcContext, caller: Caller, ids: string[]) => mailbox.bulkDelete(sql, caller, ids)),
    mailboxBodyFiles: read(({ sql }: RpcContext, caller: Caller, id: string) => mailbox.bodyFiles(sql, caller, id)),
    mailboxRawFile: read(({ sql }: RpcContext, caller: Caller, id: string) => mailbox.rawFile(sql, caller, id)),
    mailboxAttachmentFile: read(({ sql }: RpcContext, caller: Caller, id: string) => mailbox.attachmentFile(sql, caller, id)),
    mailboxCounts: read(({ sql }: RpcContext, caller: Caller, account: Account) => mailbox.mailCounts(sql, caller, account)),
    mailboxListAliases: read(({ sql }: RpcContext, caller: Caller, account: Account) => mailbox.listAliases(sql, caller, account)),
    mailboxCreateAlias: write(({ sql }: RpcContext, caller: Caller, input: AliasInput) => mailbox.createAlias(sql, caller, input)),
    mailboxUpdateAlias: write(({ sql }: RpcContext, caller: Caller, id: string, patch: AliasPatch) => mailbox.updateAlias(sql, caller, id, patch)),
    mailboxDeleteAlias: write(({ sql }: RpcContext, caller: Caller, id: string) => mailbox.deleteAlias(sql, caller, id)),
    mailboxSetupStatus: read(({ sql }: RpcContext) => mailbox.setupStatus(sql)),
    mailboxListLabels: read(({ sql }: RpcContext, caller: Caller) => mailbox.listLabels(sql, caller)),
    mailboxCreateLabel: write(({ sql }: RpcContext, caller: Caller, input: LabelInput) => mailbox.createLabel(sql, caller, input)),
    mailboxUpdateLabel: write(({ sql }: RpcContext, caller: Caller, id: string, patch: Partial<LabelInput>) => mailbox.updateLabel(sql, caller, id, patch)),
    mailboxDeleteLabel: write(({ sql }: RpcContext, caller: Caller, id: string) => mailbox.deleteLabel(sql, caller, id)),
  },
  email: receive,
  init: ctx => { live.autoRespond(ctx); bookAlarm(ctx) },
  fetch: live.connect,
  afterWrite: live.afterWrite,
  alarm,
  // The account's rows went with it (ON DELETE CASCADE); its files are under its id.
  userDeleted: (env, userId) => deletePrefix(env.MAIL, `${userId}/`),
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
