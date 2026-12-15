import { definePlugin, read, write, type RpcContext, type RpcOf } from '@/server/plugin'
import type { AppInput, InstallationRecord, TagInput, TagUpdateInput, Vault } from './contract'
import * as installer from './server'

// The web installer (docs/decisions/0002-web-installer.md): the landing page at `/`, the installer at /app/pasang,
// the Cloudflare API relay, the release catalog, the probe of an installed app, and each member's installations
// (metadata only: never a token or a secret the server can read; the token vault is encrypted in the browser).
const plugin = definePlugin({
  name: 'installer',
  after: ['auth'],
  migrations: [
    {
      name: 'installer_0001_installations',
      sql: `CREATE TABLE installer_installations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    account_id TEXT NOT NULL CHECK(length(account_id) = 32),
    account_name TEXT NOT NULL CHECK(length(account_name) <= 200),
    worker_name TEXT NOT NULL CHECK(length(worker_name) BETWEEN 1 AND 63),
    usecase TEXT NOT NULL CHECK(length(usecase) BETWEEN 1 AND 63),
    version TEXT NOT NULL CHECK(length(version) BETWEEN 5 AND 32),
    host TEXT NOT NULL CHECK(length(host) <= 253),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    UNIQUE (account_id, worker_name)
  );
  CREATE INDEX installer_installations_user ON installer_installations(user_id, updated_at DESC);`,
    },
    {
      name: 'installer_0002_releases',
      sql: `CREATE TABLE installer_apps (
    usecase TEXT PRIMARY KEY CHECK(length(usecase) BETWEEN 1 AND 63),
    visible INTEGER NOT NULL DEFAULT 0 CHECK(visible IN (0, 1)),
    offered_version TEXT CHECK(offered_version IS NULL OR length(offered_version) BETWEEN 5 AND 32),
    title TEXT CHECK(title IS NULL OR length(title) <= 80),
    description TEXT CHECK(description IS NULL OR length(description) <= 500),
    sort INTEGER NOT NULL DEFAULT 0,
    featured INTEGER NOT NULL DEFAULT 0 CHECK(featured IN (0, 1)),
    icon TEXT NOT NULL DEFAULT 'app-window' CHECK(length(icon) <= 40),
    screenshot_key TEXT CHECK(screenshot_key IS NULL OR length(screenshot_key) <= 200),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    CHECK(visible = 0 OR offered_version IS NOT NULL)
  );
  CREATE TABLE installer_release_notes (
    usecase TEXT NOT NULL CHECK(length(usecase) BETWEEN 1 AND 63),
    version TEXT NOT NULL CHECK(length(version) BETWEEN 5 AND 32),
    notes TEXT NOT NULL CHECK(length(notes) BETWEEN 1 AND 2000),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    PRIMARY KEY (usecase, version)
  );`,
    },
    {
      name: 'installer_0003_category',
      sql: `ALTER TABLE installer_apps ADD COLUMN category TEXT CHECK(category IS NULL OR length(category) <= 40);`,
    },
    {
      name: 'installer_0004_custom_domain',
      sql: `ALTER TABLE installer_installations ADD COLUMN custom_domain TEXT CHECK(length(custom_domain) BETWEEN 1 AND 253);`,
    },
    {
      name: 'installer_0005_follow_latest',
      sql: `ALTER TABLE installer_apps ADD COLUMN follow_latest INTEGER NOT NULL DEFAULT 0 CHECK(follow_latest IN (0, 1));`,
    },
    {
      // Each member's remembered Cloudflare tokens, encrypted in their browser (contract.ts, Vault): never readable here.
      name: 'installer_0006_vaults',
      sql: `CREATE TABLE installer_vaults (
    user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    salt TEXT NOT NULL CHECK(length(salt) = 24),
    iterations INTEGER NOT NULL CHECK(iterations > 0),
    data TEXT NOT NULL CHECK(length(data) <= 65536),
    version INTEGER NOT NULL CHECK(version > 0),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  );`,
    },
    {
      // Flexible admin-managed tags replacing the fixed 5-value category column. Seeds the 5 legacy categories as pinned
      // filter tags and migrates existing installer_apps.category values into installer_app_tags.
      name: 'installer_0007_tags',
      sql: `CREATE TABLE installer_tags (
    slug TEXT PRIMARY KEY CHECK(length(slug) BETWEEN 1 AND 40),
    name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 40),
    icon TEXT NOT NULL DEFAULT 'tag' CHECK(length(icon) <= 40),
    sort INTEGER NOT NULL DEFAULT 0,
    pinned INTEGER NOT NULL DEFAULT 0 CHECK(pinned IN (0, 1)),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  );
  CREATE TABLE installer_app_tags (
    usecase TEXT NOT NULL REFERENCES installer_apps(usecase) ON DELETE CASCADE,
    tag_slug TEXT NOT NULL REFERENCES installer_tags(slug) ON DELETE CASCADE,
    sort INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (usecase, tag_slug)
  );
  CREATE INDEX installer_app_tags_tag ON installer_app_tags(tag_slug, usecase);
  INSERT INTO installer_tags (slug, name, icon, sort, pinned) VALUES
    ('keluarga', 'Keluarga', 'house', 10, 1),
    ('pribadi', 'Pribadi', 'user', 20, 1),
    ('usaha', 'Usaha', 'store', 30, 1),
    ('komunitas', 'Komunitas', 'users', 40, 1),
    ('pendidikan', 'Pendidikan', 'graduation-cap', 50, 1);
  INSERT OR IGNORE INTO installer_app_tags (usecase, tag_slug, sort)
  SELECT usecase, category, 0 FROM installer_apps
  WHERE category IS NOT NULL AND category IN ('keluarga', 'pribadi', 'usaha', 'komunitas', 'pendidikan');`,
    },
  ],
  rpc: {
    installerRecordInstallation: write(({ sql }: RpcContext, userId: number, record: InstallationRecord) => installer.recordInstallation(sql, userId, record)),
    installerListInstallations: read(({ sql }: RpcContext, userId: number) => installer.listInstallations(sql, userId)),
    installerSetCustomDomain: write(({ sql }: RpcContext, userId: number, accountId: string, workerName: string, domains: string[]) => installer.setCustomDomain(sql, userId, accountId, workerName, domains)),
    installerForgetInstallation: write(({ sql }: RpcContext, userId: number, id: number) => installer.forgetInstallation(sql, userId, id)),
    installerAllInstallations: read(({ sql }: RpcContext, limit: number) => installer.allInstallations(sql, limit)),
    installerListApps: read(({ sql }: RpcContext) => installer.listApps(sql)),
    installerGetApp: read(({ sql }: RpcContext, usecase: string) => installer.getApp(sql, usecase)),
    installerSaveApp: write(({ sql }: RpcContext, usecase: string, input: AppInput) => installer.saveApp(sql, usecase, input)),
    installerSetScreenshot: write(({ sql }: RpcContext, usecase: string, key: string | null) => installer.setScreenshot(sql, usecase, key)),
    installerAllNotes: read(({ sql }: RpcContext) => installer.allNotes(sql)),
    installerCatalogState: read(({ sql }: RpcContext, includeNotes = false) => installer.catalogState(sql, includeNotes)),
    installerListTags: read(({ sql }: RpcContext) => installer.listTags(sql)),
    installerCreateTag: write(({ sql }: RpcContext, input: TagInput) => installer.createTag(sql, input)),
    installerUpdateTag: write(({ sql }: RpcContext, slug: string, input: TagUpdateInput) => installer.updateTag(sql, slug, input)),
    installerDeleteTag: write(({ sql }: RpcContext, slug: string) => installer.deleteTag(sql, slug)),
    installerGetVault: read(({ sql }: RpcContext, userId: number) => installer.getVault(sql, userId)),
    installerPutVault: write(({ sql }: RpcContext, userId: number, input: Vault) => installer.putVault(sql, userId, input)),
    installerDeleteVault: write(({ sql }: RpcContext, userId: number) => installer.deleteVault(sql, userId)),
    installerSaveNotes: write(({ sql }: RpcContext, usecase: string, version: string, notes: string) => installer.saveNotes(sql, usecase, version, notes)),
  },
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
