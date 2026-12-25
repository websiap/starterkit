import { definePlugin, read, write, type RpcContext, type RpcOf } from '@/server/plugin'
import type { ImportInput, KnownRevision, NewSecret, Proof, SetupInput } from './contract'
import * as vault from './server'
import { ADOPT_SPIKE_VAULT } from './server'

// A Bitwarden-compatible server (spike). Official clients use `https://<host>` as their server URL, like Vaultwarden.
// Every path they call sits under this plugin's serverApi prefix `/api/bw`; `rootPaths` serves the same routes at the
// root (`/identity/...`, `/api/sync`), except paths another plugin uses. `https://<host>/api/bw` keeps
// working as a server URL.
const plugin = definePlugin({
  name: 'vaultkit',
  after: ['auth'],
  serverApi: {
    prefix: '/api/bw',
    rootPaths: [
      'identity', 'notifications', 'icons', 'attachments', 'config',
      // Every /api/<x> a Bitwarden client calls, served or not: an unknown one answers 404, never the starter's 401
      // (a client signs out on 401). `api/version` stays the starter's (the web installer reads it).
      ...['accounts', 'auth-requests', 'ciphers', 'collections', 'config', 'devices', 'emergency-access', 'folders',
        'organizations', 'plans', 'policies', 'sends', 'settings', 'sync', 'two-factor', 'webauthn'].map(name => `api/${name}`),
    ],
    // Bitwarden clients' own request headers (NodeWarden's list), so a browser extension's preflight passes.
    cors: {
      allowHeaders: ['Accept', 'Device-Type', 'Device-Identifier', 'Device-Name', 'Bitwarden-Client-Name',
        'Bitwarden-Client-Version', 'Bitwarden-Package-Type', 'Is-Prerelease', 'X-Request-Email', 'X-Device-Identifier',
        'X-Device-Name'],
    },
    error: c => c.json({ message: 'Terjadi kesalahan server.', object: 'error' }, 500),
  },
  rowlessTables: ['vaultkit_refresh_tokens'],
  migrations: [{
    name: 'vaultkit_0001_init',
    sql: `CREATE TABLE vaultkit_accounts (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE COLLATE NOCASE,
    name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    key TEXT NOT NULL,
    private_key TEXT NOT NULL,
    public_key TEXT NOT NULL,
    kdf INTEGER NOT NULL,
    kdf_iterations INTEGER NOT NULL,
    kdf_memory INTEGER,
    kdf_parallelism INTEGER,
    security_stamp TEXT NOT NULL,
    revision_date TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE TABLE vaultkit_refresh_tokens (
    token_hash TEXT PRIMARY KEY,
    account_id TEXT NOT NULL REFERENCES vaultkit_accounts(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
  );
  CREATE TABLE vaultkit_folders (
    id TEXT PRIMARY KEY,
    account_id TEXT NOT NULL REFERENCES vaultkit_accounts(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE vaultkit_ciphers (
    id TEXT PRIMARY KEY,
    account_id TEXT NOT NULL REFERENCES vaultkit_accounts(id) ON DELETE CASCADE,
    folder_id TEXT,
    data TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
  );
  CREATE INDEX vaultkit_ciphers_account ON vaultkit_ciphers(account_id);
  CREATE INDEX vaultkit_folders_account ON vaultkit_folders(account_id);`,
  }, {
    // The id clients give the user key (32 lowercase hex), set once after login.
    name: 'vaultkit_0002_user_key_id',
    sql: 'ALTER TABLE vaultkit_accounts ADD COLUMN user_key_id TEXT',
  }, {
    // Starter accounts sign in by email (src/project/config.ts), and a vault belongs to one account (SPEC). `user_id`
    // stays nullable (SQLite cannot add a NOT NULL reference to filled rows): a vault without one cannot log in.
    name: 'vaultkit_0003_accounts',
    sql: `ALTER TABLE users ADD COLUMN email TEXT COLLATE NOCASE;
  CREATE UNIQUE INDEX vaultkit_users_email ON users(email);
  ALTER TABLE vaultkit_accounts ADD COLUMN user_id INTEGER REFERENCES users(id) ON DELETE CASCADE;
  ALTER TABLE vaultkit_accounts ADD COLUMN disabled_at TEXT;
  CREATE UNIQUE INDEX vaultkit_accounts_user ON vaultkit_accounts(user_id) WHERE user_id IS NOT NULL;
  ${ADOPT_SPIKE_VAULT}`,
  }, {
    // Finds what the trash has kept for 30 days without reading every item (SPEC "Trash"). Only trashed items have an entry.
    name: 'vaultkit_0004_trash',
    sql: 'CREATE INDEX vaultkit_ciphers_trash ON vaultkit_ciphers(account_id, deleted_at) WHERE deleted_at IS NOT NULL',
  }],
  rpc: {
    vaultkitSetup: write(({ sql }: RpcContext, userId: number, input: SetupInput) => vault.setup(sql, userId, input)),
    vaultkitStatus: read(({ sql }: RpcContext, userId: number) => vault.status(sql, userId)),
    vaultkitLoginAttempt: write(({ storage }: RpcContext, email: string, client: string) => vault.loginAttempt(storage, email, client)),
    vaultkitLoginPassed: write(({ sql }: RpcContext, email: string, client: string) => vault.loginPassed(sql, email, client)),
    vaultkitAccountByEmail: read(({ sql }: RpcContext, email: string) => vault.accountByEmail(sql, email)),
    vaultkitAccount: read(({ sql }: RpcContext, id: string) => vault.accountById(sql, id)),
    vaultkitSaveRefreshToken: write(({ sql }: RpcContext, tokenHash: string, accountId: string, expiresAt: number, stamp: string) =>
      vault.saveRefreshToken(sql, tokenHash, accountId, expiresAt, stamp)),
    vaultkitRefreshTokenAccount: read(({ sql }: RpcContext, tokenHash: string) => vault.refreshTokenAccount(sql, tokenHash)),
    vaultkitSetUserKeyId: write(({ sql }: RpcContext, who: vault.Bearer, userKeyId: string) => vault.forBearer(sql, who, id => vault.setUserKeyId(sql, id, userKeyId))),
    vaultkitVault: read(({ sql }: RpcContext, accountId: string) => vault.vault(sql, accountId)),
    vaultkitCipher: read(({ sql }: RpcContext, accountId: string, id: string) => vault.cipher(sql, accountId, id)),
    vaultkitSaveCipher: write(({ sql }: RpcContext, who: vault.Bearer, id: string | null, folderId: string | null, data: string, known: KnownRevision | null) =>
      vault.forBearer(sql, who, account => vault.saveCipher(sql, account, id, folderId, data, known))),
    vaultkitTrashCipher: write(({ sql }: RpcContext, accountId: string, id: string, trashed: boolean) => vault.setTrashed(sql, accountId, id, trashed)),
    vaultkitDeleteCipher: write(({ sql }: RpcContext, accountId: string, id: string) => vault.deleteCipher(sql, accountId, id)),
    vaultkitSaveFolder: write(({ sql }: RpcContext, who: vault.Bearer, id: string | null, name: string) => vault.forBearer(sql, who, account => vault.saveFolder(sql, account, id, name))),
    vaultkitPartialCipher: write(({ sql }: RpcContext, accountId: string, id: string, change: { folderId?: string | null; favorite?: boolean }) => vault.setPartial(sql, accountId, id, change)),
    vaultkitBulk: write(({ storage }: RpcContext, accountId: string, ids: string[], change: vault.Bulk) => vault.bulk(storage, accountId, ids, change)),
    vaultkitImport: write(({ sql, storage }: RpcContext, who: vault.Bearer, input: ImportInput) => vault.forBearer(sql, who, account => vault.importVault(storage, account, input))),
    vaultkitSetName: write(({ sql }: RpcContext, accountId: string, name: string) => vault.setName(sql, accountId, name)),
    // Actions that ask for the master password: count the try, let the Worker check the hash, then change only what was checked.
    vaultkitProofAttempt: write(({ storage }: RpcContext, accountId: string) => vault.proofAttempt(storage, accountId)),
    vaultkitProofPassed: write(({ sql }: RpcContext, accountId: string) => vault.proofPassed(sql, accountId)),
    vaultkitChangeSecret: write(({ storage }: RpcContext, accountId: string, proof: Proof, next: NewSecret) => vault.changeSecret(storage, accountId, proof, next)),
    vaultkitChangeStamp: write(({ storage }: RpcContext, accountId: string, proof: Proof) => vault.changeStamp(storage, accountId, proof)),
    vaultkitRotateKeys: write(({ storage }: RpcContext, accountId: string, proof: Proof, next: vault.Rotation) => vault.rotateKeys(storage, accountId, proof, next)),
    vaultkitPurge: write(({ storage }: RpcContext, accountId: string, proof: Proof) => vault.purge(storage, accountId, proof)),
    vaultkitDeleteFolder: write(({ sql }: RpcContext, accountId: string, id: string) => vault.deleteFolder(sql, accountId, id)),
    // The web vault: the same operations for the vault of a signed-in starter account.
    vaultkitWebUnlockAttempt: write(({ storage }: RpcContext, userId: number) => vault.unlockAttempt(storage, userId)),
    vaultkitWebUnlockPassed: write(({ sql }: RpcContext, userId: number) => vault.unlockPassed(sql, userId)),
    vaultkitWebVault: read(({ sql }: RpcContext, userId: number) => vault.forUser(sql, userId, account => vault.vault(sql, account))),
    vaultkitWebSaveCipher: write(({ sql }: RpcContext, userId: number, stamp: string, id: string | null, folderId: string | null, data: string, known: KnownRevision | null) =>
      vault.forUser(sql, userId, account => vault.saveCipher(sql, account, id, folderId, data, known) ?? 'missing', stamp)),
    vaultkitWebImport: write(({ sql, storage }: RpcContext, userId: number, stamp: string, input: ImportInput) =>
      vault.forUser(sql, userId, account => vault.importVault(storage, account, input), stamp)),
    vaultkitWebChangeSecret: write(({ sql, storage }: RpcContext, userId: number, proof: Proof, next: NewSecret) =>
      vault.forUser(sql, userId, account => ({ stamp: vault.changeSecret(storage, account, proof, next) }), proof.stamp)),
    vaultkitWebTrashCipher: write(({ sql }: RpcContext, userId: number, id: string, trashed: boolean) =>
      vault.forUser(sql, userId, account => vault.setTrashed(sql, account, id, trashed) ?? 'missing')),
    vaultkitWebDeleteCipher: write(({ sql }: RpcContext, userId: number, id: string) => vault.forUser(sql, userId, account => vault.deleteCipher(sql, account, id, true))),
    vaultkitWebSaveFolder: write(({ sql }: RpcContext, userId: number, stamp: string, id: string | null, name: string) =>
      vault.forUser(sql, userId, account => vault.saveFolder(sql, account, id, name) ?? 'missing', stamp)),
    vaultkitWebDeleteFolder: write(({ sql }: RpcContext, userId: number, id: string) =>
      vault.forUser(sql, userId, account => vault.deleteFolder(sql, account, id) ? 'ok' as const : 'missing' as const)),
  },
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
