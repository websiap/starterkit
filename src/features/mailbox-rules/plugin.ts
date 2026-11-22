import { definePlugin, read, write, type RpcContext, type RpcOf } from '@/server/plugin'
import type { Envelope, RuleInput } from './contract'
import * as rules from './server'

// Routing rules (docs/mailbox/SPEC.md "Routing rules"): matched in order on recipient, sender, or subject, before a
// message is stored. The mailbox's email handler asks for a verdict (`mailboxRulesVerdict`) while this plugin is enabled.
const plugin = definePlugin({
  name: 'mailbox-rules',
  after: ['mailbox'],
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
