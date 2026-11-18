// Ruang Tim: a virtual office for one company (docs/ruangtim/SPEC.md). Phase 0: people, roles, invitations, rooms (HQ),
// and each person's settings. Accounts sign in by email through the starter's login (src/project/config.ts); this
// plugin adds the email column and serves Anggota instead of the starter's users page (`replace`).
import { definePlugin, read, write, type RpcContext, type RpcOf } from '@/server/plugin'
import { APP_NAME } from '@/app.config'
import type { CompanyInput, InvitationInput, MemberChange, PrefsChange, ProfileInput } from './contract'
import * as invitations from './invitations'
import * as members from './members'
import * as rooms from './rooms'

const ALL_FEATURES = '["summary","tasks","chat","posts","events","checkins","docs"]'

const plugin = definePlugin({
  name: 'ruangtim',
  after: ['auth', 'settings'],
  migrations: [
    {
      name: 'ruangtim_0001_accounts',
      sql: `ALTER TABLE users ADD COLUMN email TEXT COLLATE NOCASE;
  CREATE UNIQUE INDEX ruangtim_users_email ON users(email);
  CREATE TABLE rt_members (
    user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    full_name TEXT NOT NULL CHECK(length(full_name) BETWEEN 1 AND 80),
    photo_file_id INTEGER,
    bio TEXT NOT NULL DEFAULT '' CHECK(length(bio) <= 500),
    status TEXT NOT NULL DEFAULT '' CHECK(length(status) <= 120),
    role TEXT NOT NULL CHECK(role IN ('owner', 'admin', 'manager', 'contributor', 'member')),
    joined_at INTEGER NOT NULL,
    last_active_at INTEGER
  );
  CREATE UNIQUE INDEX rt_members_single_owner ON rt_members(role) WHERE role = 'owner';
  CREATE TABLE rt_rooms (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL CHECK(kind IN ('hq', 'team', 'project')),
    name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 80),
    description TEXT NOT NULL DEFAULT '' CHECK(length(description) <= 500),
    color TEXT NOT NULL DEFAULT 'green',
    features TEXT NOT NULL,
    default_tab TEXT NOT NULL DEFAULT 'tasks' CHECK(default_tab IN ('summary', 'tasks', 'chat', 'posts')),
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    archived_at INTEGER,
    sort REAL NOT NULL DEFAULT 0
  );
  CREATE UNIQUE INDEX rt_rooms_single_hq ON rt_rooms(kind) WHERE kind = 'hq';
  INSERT INTO rt_rooms (kind, name, description, features, default_tab, created_at, updated_at)
    VALUES ('hq', 'HQ', 'Ruang seluruh perusahaan: pengumuman dan obrolan untuk semua orang.', '${ALL_FEATURES}', 'posts',
      CAST(strftime('%s', 'now') AS INTEGER) * 1000, CAST(strftime('%s', 'now') AS INTEGER) * 1000);
  CREATE TABLE rt_room_members (
    room_id INTEGER NOT NULL REFERENCES rt_rooms(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role TEXT CHECK(role IS NULL OR role IN ('manager', 'contributor', 'member')),
    added_at INTEGER NOT NULL,
    PRIMARY KEY (room_id, user_id)
  ) WITHOUT ROWID;
  CREATE INDEX rt_room_members_user ON rt_room_members(user_id);
  CREATE TABLE rt_invitations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    token_hash TEXT NOT NULL UNIQUE CHECK(length(token_hash) = 64),
    email TEXT NOT NULL COLLATE NOCASE,
    full_name TEXT NOT NULL DEFAULT '',
    role TEXT NOT NULL CHECK(role IN ('admin', 'manager', 'contributor', 'member')),
    room_ids TEXT NOT NULL DEFAULT '[]',
    invited_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    accepted_at INTEGER,
    accepted_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    revoked_at INTEGER
  );
  CREATE INDEX rt_invitations_email ON rt_invitations(email);
  CREATE TABLE rt_user_prefs (
    user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    prefs TEXT NOT NULL DEFAULT '{}'
  );`,
    },
  ],
  rpc: {
    // Me
    ruangtimMe: read(({ storage }: RpcContext, userId: number) => members.me(storage, userId, APP_NAME)),
    ruangtimUpdateProfile: write(({ storage }: RpcContext, userId: number, input: ProfileInput) => members.updateProfile(storage, userId, input)),
    ruangtimUpdatePrefs: write(({ storage }: RpcContext, userId: number, change: PrefsChange) => members.updatePrefs(storage, userId, change)),
    ruangtimSetupCompany: write(({ storage }: RpcContext, userId: number, input: CompanyInput) => members.setupCompany(storage, userId, input)),

    // Rooms
    ruangtimGetRoom: read(({ storage }: RpcContext, userId: number, roomId: number) => rooms.roomFor(storage, userId, roomId)),

    // Anggota
    ruangtimListMembers: read(({ storage }: RpcContext, userId: number, search: string) => members.listMembers(storage, userId, search)),
    ruangtimChangeMember: write(({ storage }: RpcContext, userId: number, targetId: number, change: MemberChange) => members.changeMember(storage, userId, targetId, change)),
    ruangtimRemoveMember: write(({ storage }: RpcContext, userId: number, targetId: number) => members.removeMember(storage, userId, targetId)),
    ruangtimResetPassword: write(({ storage, env }: RpcContext, userId: number, targetId: number) => members.resetPassword(storage, env.AUTH_PEPPER, userId, targetId)),
    ruangtimTransferOwner: write(({ storage }: RpcContext, userId: number, targetId: number) => members.transferOwner(storage, userId, targetId)),

    // Invitations
    ruangtimListInvitations: read(({ storage }: RpcContext, userId: number) => invitations.listInvitations(storage, userId)),
    ruangtimCreateInvitations: write(({ storage }: RpcContext, userId: number, origin: string, input: InvitationInput) => invitations.createInvitations(storage, userId, origin, input)),
    ruangtimRevokeInvitation: write(({ storage }: RpcContext, userId: number, id: number) => invitations.revokeInvitation(storage, userId, id)),
    ruangtimResendInvitation: write(({ storage }: RpcContext, userId: number, origin: string, id: number) => invitations.resendInvitation(storage, userId, origin, id)),
    ruangtimPreviewInvitation: read(({ storage }: RpcContext, token: string) => invitations.previewInvitation(storage, token, APP_NAME)),
    ruangtimAcceptInvitation: write(({ storage, env }: RpcContext, token: string, fullName: unknown, password: unknown) => invitations.acceptInvitation(storage, env.AUTH_PEPPER, token, fullName, password)),
  },
  // The first account (from /setup) becomes the Super User, in the same write lock as its creation.
  afterWrite: ({ sql }, method, result) => {
    if (method === 'register') members.ensureOwner(sql, result)
  },
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
