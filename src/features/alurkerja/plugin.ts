import { definePlugin, read, write, type RpcContext, type RpcOf } from '@/server/plugin'
import type { GroupInput, OrgRole } from './contract'
import * as alurkerja from './server'

const plugin = definePlugin({
  name: 'alurkerja',
  after: ['auth', 'settings'],
  migrations: [
    {
      name: 'alurkerja_0001_org',
      sql: `CREATE TABLE ak_memberships (
    user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    org_role TEXT NOT NULL DEFAULT 'user' CHECK(org_role IN ('admin', 'builder', 'user', 'guest')),
    updated_at INTEGER NOT NULL
  );
  CREATE TABLE ak_groups (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL COLLATE NOCASE UNIQUE CHECK(length(name) BETWEEN 1 AND 80),
    description TEXT NOT NULL DEFAULT '' CHECK(length(description) <= 300),
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE TABLE ak_group_members (
    group_id INTEGER NOT NULL REFERENCES ak_groups(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    PRIMARY KEY (group_id, user_id)
  );
  CREATE INDEX ak_group_members_user ON ak_group_members(user_id);`,
    },
  ],
  rpc: {
    alurkerjaGetMembership: read(({ sql }: RpcContext, userId: number) => alurkerja.getMembership(sql, userId)),
    alurkerjaListMembers: read(({ sql }: RpcContext) => alurkerja.listMembers(sql)),
    alurkerjaSetMemberRole: write(({ sql }: RpcContext, targetUserId: number, orgRole: OrgRole) => alurkerja.setMemberRole(sql, targetUserId, orgRole)),
    alurkerjaListGroups: read(({ sql }: RpcContext) => alurkerja.listGroups(sql)),
    alurkerjaSaveGroup: write(({ sql }: RpcContext, input: GroupInput, id?: number) => alurkerja.saveGroup(sql, input, id)),
    alurkerjaDeleteGroup: write(({ sql }: RpcContext, id: number) => alurkerja.deleteGroup(sql, id)),
  },
  afterWrite: ({ sql }, method, result) => alurkerja.syncAfterWrite(sql, method, result),
})

export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
