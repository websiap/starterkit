// UlasLink: businesses with a Google review link, their QR codes and NFC tags, the public review pages (/r/:slug,
// /q/:code), scan counts, and owners' accounts (added by the super admin, activated through a link). Accounts sign in
// by email (src/project/config.ts); this plugin adds the email column and serves the users page and its API instead
// of the starter's (`replace`).
import { definePlugin, read, write, type RpcContext, type RpcOf } from '@/server/plugin'
import * as accounts from './accounts'
import * as ulaslink from './server'
import type { CreateBusinessInput, UpdateBusinessInput } from './contract'

const plugin = definePlugin({
  name: 'ulaslink',
  after: ['auth'],
  migrations: [
    {
      name: 'ulaslink_0001_accounts',
      sql: `ALTER TABLE users ADD COLUMN email TEXT COLLATE NOCASE;
  CREATE UNIQUE INDEX ulaslink_users_email ON users(email);
  CREATE UNIQUE INDEX ulaslink_single_admin ON users(role) WHERE role = 'admin';
  CREATE TABLE auth_tokens (
    id TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash TEXT UNIQUE NOT NULL,
    purpose TEXT NOT NULL CHECK(purpose IN ('activation', 'reset')),
    expires_at INTEGER NOT NULL,
    used_at INTEGER,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX auth_tokens_user ON auth_tokens(user_id);
  CREATE INDEX auth_tokens_user_purpose ON auth_tokens(user_id, purpose);`,
    },
    {
      name: 'ulaslink_0002_businesses',
      sql: `CREATE TABLE businesses (
    id TEXT PRIMARY KEY,
    slug TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    google_review_url TEXT NOT NULL,
    rating_threshold INTEGER NOT NULL DEFAULT 4 CHECK(rating_threshold BETWEEN 1 AND 5),
    gating_enabled INTEGER NOT NULL DEFAULT 0 CHECK(gating_enabled IN (0, 1)),
    owner_id INTEGER NOT NULL REFERENCES users(id),
    whatsapp_contact TEXT NOT NULL,
    website TEXT,
    qr_code TEXT UNIQUE,
    created_at TEXT NOT NULL
  );
  CREATE INDEX businesses_owner ON businesses(owner_id);
  CREATE INDEX businesses_slug ON businesses(slug);
  CREATE TABLE scan_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL
  );
  CREATE INDEX scan_events_business ON scan_events(business_id, created_at DESC);`,
    },
  ],
  rpc: {
    ulaslinkActivateAccount: write(({ storage, env }: RpcContext, token: unknown, password: unknown) => accounts.activateAccount(storage, env.AUTH_PEPPER, token, password)),
    ulaslinkListOwners: read(({ storage }: RpcContext, token: string | null) => accounts.listOwners(storage, token)),
    ulaslinkOwnerAction: write(({ storage, env }: RpcContext, token: string | null, origin: string, body: unknown) => accounts.ownerAction(storage, env.AUTH_PEPPER, token, origin, body)),

    ulaslinkListBusinesses: read(({ storage }: RpcContext, token: string | null) => ulaslink.listAuthorizedBusinesses(storage, token)),
    ulaslinkGetBusiness: read(({ storage }: RpcContext, token: string | null, id: string) => ulaslink.getAuthorizedBusiness(storage, token, id)),
    ulaslinkCreateBusiness: write(({ storage }: RpcContext, token: string | null, input: CreateBusinessInput) => ulaslink.createBusiness(storage, token, input)),
    ulaslinkUpdateBusiness: write(({ storage }: RpcContext, token: string | null, id: string, input: UpdateBusinessInput) => ulaslink.updateAuthorizedBusiness(storage, token, id, input)),
    ulaslinkDeleteBusiness: write(({ storage }: RpcContext, token: string | null, id: string) => ulaslink.deleteAuthorizedBusiness(storage, token, id)),
    ulaslinkLookupQrCode: read(({ storage, env }: RpcContext, token: string | null, code: string) => ulaslink.lookupQrCode(storage, env.QR_SECRET, token, code)),
    ulaslinkGetBusinessByQrCode: read(({ storage }: RpcContext, qrCode: string) => ulaslink.getBusinessByQrCode(storage, qrCode)),
    ulaslinkGetBusinessBySlug: read(({ storage }: RpcContext, slug: string) => ulaslink.getBusinessBySlug(storage, slug)),
    /** A public page view (the QR or NFC tag was opened). */
    ulaslinkRecordScan: write(({ storage }: RpcContext, businessId: string) => ulaslink.recordScan(storage, businessId)),
  },
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
