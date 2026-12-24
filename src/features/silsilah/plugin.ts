import { definePlugin, read, write, type RpcContext, type RpcOf } from '@/server/plugin'
import type { Actor } from './contract'
import * as silsilah from './server'

/** Open sockets of this plugin are accepted with this tag. */
const TAG = 'silsilah'

const plugin = definePlugin({
  name: 'silsilah',
  after: ['auth'],
  migrations: [
    {
      name: 'silsilah_0001_tree',
      sql: `CREATE TABLE silsilah_people (
    id TEXT PRIMARY KEY,
    display_name TEXT NOT NULL CHECK(length(display_name) BETWEEN 1 AND 200),
    gender TEXT NOT NULL DEFAULT 'unspecified' CHECK(gender IN ('female', 'male', 'unspecified')),
    birth_date TEXT,
    birth_date_precision TEXT NOT NULL DEFAULT 'exact' CHECK(birth_date_precision IN ('exact', 'month', 'year')),
    death_date TEXT,
    is_deceased INTEGER NOT NULL DEFAULT 0 CHECK(is_deceased IN (0, 1)),
    birth_order INTEGER CHECK(birth_order IS NULL OR birth_order >= 1),
    notes TEXT NOT NULL DEFAULT '' CHECK(length(notes) <= 20000),
    address_line TEXT NOT NULL DEFAULT '' CHECK(length(address_line) <= 200),
    city TEXT NOT NULL DEFAULT '' CHECK(length(city) <= 200),
    province TEXT NOT NULL DEFAULT '' CHECK(length(province) <= 200),
    country TEXT NOT NULL DEFAULT '' CHECK(length(country) <= 200),
    postal_code TEXT NOT NULL DEFAULT '' CHECK(length(postal_code) <= 200),
    photo_key TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    updated_by TEXT,
    version INTEGER NOT NULL DEFAULT 1
  );
  CREATE INDEX silsilah_people_name ON silsilah_people(display_name COLLATE NOCASE);
  CREATE INDEX silsilah_people_photo ON silsilah_people(photo_key) WHERE photo_key IS NOT NULL;
  CREATE TABLE silsilah_relationships (
    id TEXT PRIMARY KEY,
    from_person_id TEXT NOT NULL REFERENCES silsilah_people(id) ON DELETE CASCADE,
    to_person_id TEXT NOT NULL REFERENCES silsilah_people(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK(kind IN ('parent', 'partner', 'sibling')),
    subtype TEXT NOT NULL CHECK(subtype IN ('biologicalParent', 'adoptiveParent', 'fosterParent', 'guardian', 'stepParent',
      'partner', 'spouse', 'formerPartner', 'formerSpouse', 'sibling', 'halfSibling', 'adoptiveSibling', 'fosterSibling', 'stepSibling')),
    marriage_date TEXT,
    divorce_date TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    updated_by TEXT,
    version INTEGER NOT NULL DEFAULT 1,
    CHECK(from_person_id <> to_person_id)
  );
  CREATE UNIQUE INDEX silsilah_relationships_pair ON silsilah_relationships(
    kind,
    CASE WHEN kind = 'parent' THEN from_person_id ELSE min(from_person_id, to_person_id) END,
    CASE WHEN kind = 'parent' THEN to_person_id ELSE max(from_person_id, to_person_id) END);
  CREATE INDEX silsilah_relationships_from ON silsilah_relationships(from_person_id);
  CREATE INDEX silsilah_relationships_to ON silsilah_relationships(to_person_id);
  CREATE TABLE silsilah_access (
    user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    can_edit INTEGER NOT NULL DEFAULT 0 CHECK(can_edit IN (0, 1)),
    person_id TEXT UNIQUE REFERENCES silsilah_people(id) ON DELETE SET NULL
  );
  CREATE TABLE silsilah_changes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    at TEXT NOT NULL,
    user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    user_name TEXT NOT NULL,
    action TEXT NOT NULL CHECK(action IN ('create', 'update', 'delete', 'import')),
    entity TEXT NOT NULL CHECK(entity IN ('person', 'relationship', 'tree')),
    entity_id TEXT,
    summary TEXT NOT NULL
  );
  CREATE INDEX silsilah_changes_entity ON silsilah_changes(entity_id, id DESC);
  CREATE INDEX silsilah_changes_user ON silsilah_changes(user_id, id DESC);
  CREATE TABLE silsilah_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  INSERT INTO silsilah_meta (key, value) VALUES ('revision', '0');`,
    },
    {
      // Staging for an import in progress: chunks land here, and one write moves them into the tree. Not in backups.
      name: 'silsilah_0002_import',
      sql: `CREATE TABLE silsilah_import_state (
    id INTEGER PRIMARY KEY CHECK(id = 1),
    import_id TEXT NOT NULL,
    mode TEXT NOT NULL CHECK(mode IN ('fill', 'replace')),
    people INTEGER NOT NULL DEFAULT 0,
    relationships INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE silsilah_import_people (
    id TEXT PRIMARY KEY,
    display_name TEXT NOT NULL,
    gender TEXT NOT NULL,
    birth_date TEXT,
    birth_date_precision TEXT NOT NULL,
    death_date TEXT,
    is_deceased INTEGER NOT NULL,
    birth_order INTEGER,
    notes TEXT NOT NULL,
    address_line TEXT NOT NULL,
    city TEXT NOT NULL,
    province TEXT NOT NULL,
    country TEXT NOT NULL,
    postal_code TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE TABLE silsilah_import_relationships (
    id TEXT PRIMARY KEY,
    from_person_id TEXT NOT NULL,
    to_person_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    subtype TEXT NOT NULL,
    marriage_date TEXT,
    divorce_date TEXT,
    created_at TEXT NOT NULL,
    CHECK(from_person_id <> to_person_id)
  );
  CREATE UNIQUE INDEX silsilah_import_relationships_pair ON silsilah_import_relationships(
    kind,
    CASE WHEN kind = 'parent' THEN from_person_id ELSE min(from_person_id, to_person_id) END,
    CASE WHEN kind = 'parent' THEN to_person_id ELSE max(from_person_id, to_person_id) END);`,
    },
    {
      // Take-back data beside each history line; `batch` groups the lines of one action.
      name: 'silsilah_0003_undo',
      sql: `ALTER TABLE silsilah_changes ADD COLUMN batch TEXT;
  ALTER TABLE silsilah_changes ADD COLUMN undo TEXT;
  ALTER TABLE silsilah_changes ADD COLUMN undone INTEGER NOT NULL DEFAULT 0 CHECK(undone IN (0, 1));
  CREATE INDEX silsilah_changes_batch ON silsilah_changes(batch) WHERE batch IS NOT NULL;`,
    },
    {
      // Read-only share links: only the hash of the random token is kept.
      name: 'silsilah_0004_shares',
      sql: `CREATE TABLE silsilah_shares (
    id TEXT PRIMARY KEY,
    token_hash TEXT NOT NULL UNIQUE CHECK(length(token_hash) = 64),
    label TEXT NOT NULL DEFAULT '' CHECK(length(label) <= 80),
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    created_by TEXT NOT NULL,
    revoked INTEGER NOT NULL DEFAULT 0 CHECK(revoked IN (0, 1))
  );`,
    },
    {
      // Photos in the database. A history line names the photo it can give back, so the bytes stay while it may be undone.
      name: 'silsilah_0005_photos',
      sql: `CREATE TABLE silsilah_photos (
    key TEXT PRIMARY KEY,
    bytes BLOB NOT NULL CHECK(length(bytes) <= 65536)
  );
  ALTER TABLE silsilah_changes ADD COLUMN photo_key TEXT;
  CREATE INDEX silsilah_changes_photo ON silsilah_changes(photo_key) WHERE photo_key IS NOT NULL;`,
    },
    {
      // A link hides the names of living people unless its maker chose to show them; links made before are masked too.
      name: 'silsilah_0006_share_names',
      sql: 'ALTER TABLE silsilah_shares ADD COLUMN show_living INTEGER NOT NULL DEFAULT 0 CHECK(show_living IN (0, 1));',
    },
  ],
  rowlessTables: ['silsilah_import_state', 'silsilah_import_people', 'silsilah_import_relationships'],
  rpc: {
    silsilahTreeTag: read(({ sql }: RpcContext, actor: Actor) => silsilah.treeTag(sql, actor)),
    silsilahTree: read(({ sql }: RpcContext, actor: Actor) => silsilah.readTree(sql, actor)),
    silsilahPerson: read(({ sql }: RpcContext, actor: Actor, id: string) => silsilah.readPerson(sql, actor, id)),
    silsilahChanges: read(({ sql }: RpcContext, options: Parameters<typeof silsilah.listChanges>[1]) => silsilah.listChanges(sql, options)),
    silsilahListPeople: read(({ sql }: RpcContext, actor: Actor, search: string) => silsilah.listPeople(sql, actor, search)),
    silsilahPhoto: read(({ sql }: RpcContext, key: string) => silsilah.readPhoto(sql, key)),
    silsilahUndo: write(({ sql, storage }: RpcContext, actor: Actor) => silsilah.undoLast(sql, storage, actor)),
    silsilahImport: write(({ sql }: RpcContext, actor: Actor, body: unknown) => silsilah.importChunk(sql, actor, body)),
    silsilahExport: read(({ sql }: RpcContext, actor: Actor) => silsilah.exportAll(sql, actor)),
    silsilahDuplicates: read(({ sql }: RpcContext, actor: Actor) => silsilah.listDuplicates(sql, actor)),
    silsilahMerge: write(({ sql }: RpcContext, actor: Actor, body: unknown) => silsilah.mergePeople(sql, actor, body)),
    silsilahShares: read(({ sql }: RpcContext, actor: Actor) => silsilah.listShares(sql, actor)),
    silsilahShareCreate: write(({ sql }: RpcContext, actor: Actor, label: unknown, days: unknown, tokenHash: string, showLiving: unknown) => silsilah.createShare(sql, actor, label, days, tokenHash, showLiving)),
    silsilahShareRevoke: write(({ sql }: RpcContext, actor: Actor, id: string) => silsilah.revokeShare(sql, actor, id)),
    silsilahSharedIndex: read(({ sql }: RpcContext, tokenHash: string, query: string) => silsilah.sharedIndex(sql, tokenHash, query)),
    silsilahSharedPerson: read(({ sql }: RpcContext, tokenHash: string, id: string) => silsilah.sharedPerson(sql, tokenHash, id)),
    silsilahMyAccess: read(({ sql }: RpcContext, actor: Actor) => silsilah.myAccess(sql, actor)),
    silsilahListAccess: read(({ sql }: RpcContext, actor: Actor) => silsilah.listAccess(sql, actor)),
    silsilahCreatePerson: write(({ sql }: RpcContext, actor: Actor, body: unknown, relations?: unknown[]) => silsilah.createPerson(sql, actor, body, relations)),
    silsilahUpdatePerson: write(({ sql }: RpcContext, actor: Actor, id: string, version: unknown, body: unknown) => silsilah.updatePerson(sql, actor, id, version, body)),
    silsilahDeletePerson: write(({ sql }: RpcContext, actor: Actor, id: string, version: unknown) => silsilah.deletePerson(sql, actor, id, version)),
    silsilahSetPhoto: write(({ sql }: RpcContext, actor: Actor, id: string, photo: silsilah.Photo | null) => silsilah.setPhoto(sql, actor, id, photo)),
    silsilahCreateRelationship: write(({ sql }: RpcContext, actor: Actor, body: unknown) => silsilah.createRelationship(sql, actor, body)),
    silsilahUpdateRelationship: write(({ sql }: RpcContext, actor: Actor, id: string, version: unknown, body: unknown) => silsilah.updateRelationship(sql, actor, id, version, body)),
    silsilahDeleteRelationship: write(({ sql }: RpcContext, actor: Actor, id: string, version: unknown) => silsilah.deleteRelationship(sql, actor, id, version)),
    silsilahSetAccess: write(({ sql }: RpcContext, actor: Actor, userId: number, body: unknown) => silsilah.setAccess(sql, actor, userId, body)),
  },
  // Live updates: a socket per open page. A write sends `{ type: 'changed', revision }` (no content); the page refetches.
  init: ({ state }: RpcContext) => state.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong')),
  fetch: (ctx: RpcContext, request: Request) => {
    if (new URL(request.url).pathname !== '/api/silsilah/live' || request.headers.get('Upgrade') !== 'websocket') return null
    const pair = new WebSocketPair()
    ctx.state.acceptWebSocket(pair[1], [TAG])
    return new Response(null, { status: 101, webSocket: pair[0] })
  },
  afterWrite: ({ sql, state }: RpcContext, method: string, result: unknown) => {
    if (!method.startsWith('silsilah') || (typeof result === 'object' && result !== null && 'error' in result)) return
    const message = JSON.stringify({ type: 'changed', revision: silsilah.revision(sql) })
    for (const socket of state.getWebSockets(TAG)) {
      try { socket.send(message) } catch { /* a closing socket */ }
    }
  },
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
