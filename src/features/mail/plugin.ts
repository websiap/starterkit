import { definePlugin, read, steps, type RpcContext, type RpcOf } from '@/server/plugin'
import * as mail from './server'

// Outgoing email over the SMTP server an admin sets in Pengaturan > Email (SMTP). Other plugins add mail with
// `enqueueMail` (server.ts) in their own transaction and deliver it with `mailDeliver`.
const plugin = definePlugin({
  name: 'mail',
  after: ['settings'],
  migrations: [
    {
      // Times are milliseconds since 1970. A sent or refused mail keeps only its metadata (the bodies are emptied).
      name: 'mail_0001_outbox',
      sql: `CREATE TABLE mail_outbox (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    to_address TEXT NOT NULL CHECK(length(to_address) BETWEEN 3 AND 254),
    subject TEXT NOT NULL CHECK(length(subject) BETWEEN 1 AND 300),
    text_body TEXT NOT NULL,
    html_body TEXT,
    ref TEXT,
    status TEXT NOT NULL CHECK(status IN ('pending', 'sending', 'sent', 'failed')),
    attempts INTEGER NOT NULL DEFAULT 0,
    last_error TEXT,
    next_attempt_at INTEGER NOT NULL,
    claimed_at INTEGER,
    created_at INTEGER NOT NULL,
    sent_at INTEGER
  );
  CREATE INDEX mail_outbox_due ON mail_outbox(status, next_attempt_at);
  CREATE INDEX mail_outbox_ref ON mail_outbox(ref) WHERE ref IS NOT NULL;`,
    },
  ],
  // Bodies can hold one-time links (invitations, password resets): kept out of backups. A restore drops unsent mail.
  rowlessTables: ['mail_outbox'],
  rpc: {
    // Claims and records under the lock, step by step; the SMTP conversation runs between the steps.
    mailDeliver: steps(({ storage, env, write }: RpcContext) => mail.deliverDue({ storage, env, write })),
    // Writes nothing: only reads the settings and talks to the server.
    mailSendTest: read(({ storage, env }: RpcContext, token: string | null, to: unknown) => mail.sendTestMail(storage, env, token, to)),
  },
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
