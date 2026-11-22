import { definePlugin, read, write, type RpcContext, type RpcOf } from '@/server/plugin'
import type { Envelope, RuleInput } from './contract'
import * as rules from './server'

// Routing rules (docs/mailbox/SPEC.md "Routing rules"): matched in order on recipient, sender, or subject, before a
// message is stored. The mailbox's email handler asks for a verdict (`mailboxRulesVerdict`) while this plugin is enabled.
const plugin = definePlugin({
  name: 'mailbox-rules',
  after: ['mailbox', 'settings'],
  migrations: [
    {
      name: 'mailbox-rules_0001_rules',
      sql: `CREATE TABLE mailbox_rules (
    id TEXT PRIMARY KEY,
    position INTEGER NOT NULL,
    name TEXT NOT NULL DEFAULT '' CHECK(length(name) <= 60),
    field TEXT NOT NULL CHECK(field IN ('to', 'from', 'subject')),
    match TEXT NOT NULL CHECK(match IN ('contains', 'equals', 'starts', 'ends')),
    value TEXT NOT NULL CHECK(length(value) BETWEEN 1 AND 200),
    action TEXT NOT NULL CHECK(action IN ('store', 'forward', 'reject', 'drop')),
    forward_to TEXT NOT NULL DEFAULT '',
    keep_copy INTEGER NOT NULL DEFAULT 0 CHECK(keep_copy IN (0, 1)),
    is_enabled INTEGER NOT NULL DEFAULT 1 CHECK(is_enabled IN (0, 1)),
    hits INTEGER NOT NULL DEFAULT 0,
    last_hit_at INTEGER,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX mailbox_rules_position ON mailbox_rules(position);`,
    },
    {
      // Telegram is chosen per rule (asked by the user, 2026-11-23), and a condition `any` matches every message.
      // SQLite cannot change a CHECK, so the table is rebuilt. While Telegram forwarding was on, it sent every stored
      // message; a last rule "every message: store and send" keeps that.
      name: 'mailbox-rules_0002_telegram',
      sql: `CREATE TABLE mailbox_rules_new (
    id TEXT PRIMARY KEY,
    position INTEGER NOT NULL,
    name TEXT NOT NULL DEFAULT '' CHECK(length(name) <= 60),
    field TEXT NOT NULL CHECK(field IN ('any', 'to', 'from', 'subject')),
    match TEXT NOT NULL CHECK(match IN ('contains', 'equals', 'starts', 'ends')),
    value TEXT NOT NULL CHECK((field = 'any' AND value = '') OR (field <> 'any' AND length(value) BETWEEN 1 AND 200)),
    action TEXT NOT NULL CHECK(action IN ('store', 'forward', 'reject', 'drop')),
    forward_to TEXT NOT NULL DEFAULT '',
    keep_copy INTEGER NOT NULL DEFAULT 0 CHECK(keep_copy IN (0, 1)),
    telegram INTEGER NOT NULL DEFAULT 0 CHECK(telegram IN (0, 1)),
    telegram_format TEXT NOT NULL DEFAULT 'full' CHECK(telegram_format IN ('full', 'short', 'notify')),
    telegram_rich INTEGER NOT NULL DEFAULT 0 CHECK(telegram_rich IN (0, 1)),
    is_enabled INTEGER NOT NULL DEFAULT 1 CHECK(is_enabled IN (0, 1)),
    hits INTEGER NOT NULL DEFAULT 0,
    last_hit_at INTEGER,
    created_at INTEGER NOT NULL
  );
  INSERT INTO mailbox_rules_new (id, position, name, field, match, value, action, forward_to, keep_copy, is_enabled, hits, last_hit_at, created_at)
    SELECT id, position, name, field, match, value, action, forward_to, keep_copy, is_enabled, hits, last_hit_at, created_at FROM mailbox_rules;
  DROP TABLE mailbox_rules;
  ALTER TABLE mailbox_rules_new RENAME TO mailbox_rules;
  CREATE INDEX mailbox_rules_position ON mailbox_rules(position);
  INSERT INTO mailbox_rules (id, position, name, field, match, value, action, telegram, created_at)
    SELECT lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)), 2) || '-' || substr('89ab', 1 + abs(random()) % 4, 1) || substr(hex(randomblob(2)), 2) || '-' || hex(randomblob(6))),
      coalesce((SELECT max(position) FROM mailbox_rules), 0) + 1, 'Semua surat ke Telegram', 'any', 'contains', '', 'store', 1, unixepoch()
    WHERE EXISTS (SELECT 1 FROM settings WHERE key = 'telegram.enabled' AND value = 'true');`,
    },
  ],
  rpc: {
    mailboxRulesList: read(({ sql }: RpcContext) => rules.listRules(sql)),
    mailboxRulesCreate: write(({ sql }: RpcContext, input: RuleInput) => rules.createRule(sql, input)),
    mailboxRulesUpdate: write(({ sql }: RpcContext, id: string, input: RuleInput) => rules.updateRule(sql, id, input)),
    mailboxRulesDelete: write(({ sql }: RpcContext, id: string) => rules.deleteRule(sql, id)),
    mailboxRulesMove: write(({ sql }: RpcContext, id: string, direction: 'up' | 'down') => rules.moveRule(sql, id, direction)),
    // It counts the hit, so it writes.
    mailboxRulesVerdict: write(({ sql }: RpcContext, envelope: Envelope) => rules.verdict(sql, envelope)),
  },
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
