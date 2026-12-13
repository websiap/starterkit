import { definePlugin, read, write, type RpcContext, type RpcOf } from '@/server/plugin'
import type { LinkInput, LinkPatch } from './contract'
import * as links from './links'

// Short links, their QR codes, and visit statistics (docs/pintaslink/SPEC.md).
const plugin = definePlugin({
  name: 'pintaslink',
  migrations: [
    {
      name: 'pintaslink_0001_links',
      sql: `CREATE TABLE pintaslink_links (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT NOT NULL UNIQUE CHECK(length(code) BETWEEN 3 AND 50),
    destination TEXT NOT NULL,
    title TEXT NOT NULL,
    state TEXT NOT NULL DEFAULT 'active' CHECK(state IN ('active', 'archived', 'off')),
    qr_style TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
  );
  CREATE TABLE pintaslink_tags (
    link_id INTEGER NOT NULL REFERENCES pintaslink_links(id) ON DELETE CASCADE,
    tag TEXT NOT NULL CHECK(length(tag) BETWEEN 1 AND 30),
    PRIMARY KEY (link_id, tag)
  ) WITHOUT ROWID;`,
    },
  ],
  rpc: {
    pintaslinkList: read(({ sql }: RpcContext, search: string) => links.listLinks(sql, search)),
    pintaslinkTags: read(({ sql }: RpcContext) => links.listTags(sql)),
    pintaslinkGet: read(({ sql }: RpcContext, id: number) => links.getLink(sql, id)),
    pintaslinkResolve: read(({ sql }: RpcContext, code: string) => links.resolve(sql, code)),
    pintaslinkCreate: write(({ storage }: RpcContext, input: LinkInput, host: string) => links.createLink(storage, input, host)),
    pintaslinkUpdate: write(({ storage }: RpcContext, id: number, patch: LinkPatch, host: string) => links.updateLink(storage, id, patch, host)),
    pintaslinkDelete: write(({ storage }: RpcContext, id: number) => links.deleteLink(storage, id)),
  },
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
