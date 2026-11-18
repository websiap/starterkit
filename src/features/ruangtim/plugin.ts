// Ruang Tim: a virtual office for one company (docs/ruangtim/SPEC.md). Phase 0: people, roles, invitations, rooms (HQ),
// and each person's settings. Phase 1: rooms, boards, lists, cards, checklists, comments, cheers, files, activity. Accounts sign in by email through the starter's login (src/project/config.ts); this
// plugin adds the email column and serves Anggota instead of the starter's users page (`replace`).
import { definePlugin, read, write, type RpcContext, type RpcOf } from '@/server/plugin'
import { APP_NAME } from '@/app.config'
import { sessionHash } from '@/features/auth/server'
import type { OverrideRole } from './access'
import type { CompanyInput, InvitationInput, MemberChange, PrefsChange, ProfileInput } from './contract'
import type { CardChange, CardCopy, CardInput, CardMove, ChecklistChange, CheerInput, CommentInput, FileTarget, ItemChange, LabelInput, ListChange, ListInput, RoomChange, RoomInput, TemplateId, WorkStyle } from './contract-tasks'
import type { DocChange, DocInput, FolderChange, FolderInput, MessageFileInput, MessageInput, MessageTaskInput, PostChange, PostInput } from './contract-comm'
import type { RichText } from './richtext'
import * as boards from './boards'
import * as cards from './cards'
import * as chat from './chat'
import * as checklists from './checklists'
import * as cheers from './cheers'
import * as comments from './comments'
import * as docs from './docs'
import * as files from './files'
import * as home from './home'
import * as invitations from './invitations'
import * as members from './members'
import * as notifications from './notifications'
import * as posts from './posts'
import * as realtime from './realtime'
import * as rooms from './rooms'

/** The WebSocket route (routes/api/ruangtim/live.ts), forwarded to `Db.fetch`. */
const LIVE_PATH = '/api/ruangtim/live'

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
    {
      // Phase 1: boards, lists, cards and everything on them, files, comments, cheers, read state, activity.
      name: 'ruangtim_0002_tasks',
      sql: `CREATE TABLE rt_boards (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    room_id INTEGER NOT NULL REFERENCES rt_rooms(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    archived_at INTEGER
  );
  CREATE INDEX rt_boards_room ON rt_boards(room_id);
  INSERT INTO rt_boards (room_id, name, created_at, updated_at) SELECT id, 'Tugas', created_at, created_at FROM rt_rooms;
  CREATE TABLE rt_lists (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    board_id INTEGER NOT NULL REFERENCES rt_boards(id) ON DELETE CASCADE,
    name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 80),
    complete_type TEXT NOT NULL DEFAULT 'todo' CHECK(complete_type IN ('todo', 'done', 'blocked')),
    complete_set_at INTEGER,
    position REAL NOT NULL,
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    archived_at INTEGER
  );
  CREATE INDEX rt_lists_board ON rt_lists(board_id, position);
  CREATE TABLE rt_cards (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    room_id INTEGER NOT NULL REFERENCES rt_rooms(id) ON DELETE CASCADE,
    board_id INTEGER NOT NULL REFERENCES rt_boards(id) ON DELETE CASCADE,
    list_id INTEGER NOT NULL REFERENCES rt_lists(id) ON DELETE CASCADE,
    name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 200),
    description TEXT,
    description_text TEXT NOT NULL DEFAULT '',
    cover_file_id INTEGER,
    start_at INTEGER,
    due_at INTEGER,
    position REAL NOT NULL,
    complete_type TEXT NOT NULL CHECK(complete_type IN ('todo', 'done', 'blocked')),
    complete_set_at INTEGER,
    secret INTEGER NOT NULL DEFAULT 0 CHECK(secret IN (0, 1)),
    workload_value REAL,
    workload_unit TEXT CHECK(workload_unit IS NULL OR workload_unit IN ('hour', 'day', 'point')),
    reminders_sent INTEGER NOT NULL DEFAULT 0,
    checklist_items_total INTEGER NOT NULL DEFAULT 0,
    checklist_items_completed INTEGER NOT NULL DEFAULT 0,
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    moved_at INTEGER,
    archived_at INTEGER,
    recurrence_id INTEGER,
    source_message_id INTEGER
  );
  CREATE INDEX rt_cards_list ON rt_cards(list_id, position);
  CREATE INDEX rt_cards_room ON rt_cards(room_id);
  CREATE INDEX rt_cards_due ON rt_cards(due_at) WHERE archived_at IS NULL AND due_at IS NOT NULL;
  CREATE TABLE rt_card_members (
    card_id INTEGER NOT NULL REFERENCES rt_cards(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    added_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    added_at INTEGER NOT NULL,
    PRIMARY KEY (card_id, user_id)
  ) WITHOUT ROWID;
  CREATE INDEX rt_card_members_user ON rt_card_members(user_id);
  CREATE TABLE rt_labels (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    board_id INTEGER NOT NULL REFERENCES rt_boards(id) ON DELETE CASCADE,
    name TEXT NOT NULL COLLATE NOCASE CHECK(length(name) BETWEEN 1 AND 40),
    color TEXT NOT NULL CHECK(color IN ('gray', 'red', 'orange', 'yellow', 'green', 'teal', 'blue', 'purple')),
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at INTEGER NOT NULL,
    UNIQUE (board_id, name)
  );
  CREATE TABLE rt_card_labels (
    card_id INTEGER NOT NULL REFERENCES rt_cards(id) ON DELETE CASCADE,
    label_id INTEGER NOT NULL REFERENCES rt_labels(id) ON DELETE CASCADE,
    PRIMARY KEY (card_id, label_id)
  ) WITHOUT ROWID;
  CREATE INDEX rt_card_labels_label ON rt_card_labels(label_id);
  CREATE TABLE rt_checklists (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    card_id INTEGER NOT NULL REFERENCES rt_cards(id) ON DELETE CASCADE,
    name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 120),
    position REAL NOT NULL,
    items_total INTEGER NOT NULL DEFAULT 0,
    items_completed INTEGER NOT NULL DEFAULT 0,
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX rt_checklists_card ON rt_checklists(card_id, position);
  CREATE TABLE rt_checklist_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    checklist_id INTEGER NOT NULL REFERENCES rt_checklists(id) ON DELETE CASCADE,
    card_id INTEGER NOT NULL REFERENCES rt_cards(id) ON DELETE CASCADE,
    name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 200),
    completed INTEGER NOT NULL DEFAULT 0 CHECK(completed IN (0, 1)),
    completed_at INTEGER,
    completed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    start_at INTEGER,
    due_at INTEGER,
    reminders_sent INTEGER NOT NULL DEFAULT 0,
    position REAL NOT NULL,
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX rt_checklist_items_checklist ON rt_checklist_items(checklist_id, position);
  CREATE INDEX rt_checklist_items_card ON rt_checklist_items(card_id);
  CREATE TABLE rt_checklist_item_members (
    item_id INTEGER NOT NULL REFERENCES rt_checklist_items(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    PRIMARY KEY (item_id, user_id)
  ) WITHOUT ROWID;
  CREATE INDEX rt_checklist_item_members_user ON rt_checklist_item_members(user_id);
  CREATE TABLE rt_card_moves (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    card_id INTEGER NOT NULL REFERENCES rt_cards(id) ON DELETE CASCADE,
    from_list_id INTEGER,
    to_list_id INTEGER NOT NULL,
    by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    at INTEGER NOT NULL
  );
  CREATE INDEX rt_card_moves_card ON rt_card_moves(card_id, at);
  CREATE TABLE rt_files (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    room_id INTEGER REFERENCES rt_rooms(id) ON DELETE SET NULL,
    key TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 200),
    kind TEXT NOT NULL CHECK(kind IN ('image', 'video', 'audio', 'pdf', 'document', 'archive', 'other')),
    mime_type TEXT NOT NULL,
    size INTEGER NOT NULL,
    target_type TEXT CHECK(target_type IS NULL OR target_type IN ('card', 'checklist_item', 'comment', 'message', 'post', 'event', 'checkin_answer', 'doc')),
    target_id INTEGER,
    folder_id INTEGER,
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    deleted_at INTEGER
  );
  CREATE INDEX rt_files_target ON rt_files(target_type, target_id);
  CREATE TABLE rt_comments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    room_id INTEGER NOT NULL REFERENCES rt_rooms(id) ON DELETE CASCADE,
    target_type TEXT NOT NULL CHECK(target_type IN ('card', 'post', 'event', 'checkin_answer', 'doc', 'file')),
    target_id INTEGER NOT NULL,
    occurrence_at INTEGER,
    parent_id INTEGER REFERENCES rt_comments(id) ON DELETE CASCADE,
    content TEXT NOT NULL,
    content_text TEXT NOT NULL,
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    deleted_at INTEGER
  );
  CREATE INDEX rt_comments_target ON rt_comments(target_type, target_id, id);
  CREATE INDEX rt_comments_parent ON rt_comments(parent_id) WHERE parent_id IS NOT NULL;
  CREATE TABLE rt_mentions (
    source_type TEXT NOT NULL CHECK(source_type IN ('comment', 'message', 'post', 'doc', 'checkin_answer', 'card')),
    source_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    PRIMARY KEY (source_type, source_id, user_id)
  ) WITHOUT ROWID;
  CREATE INDEX rt_mentions_user ON rt_mentions(user_id);
  CREATE TABLE rt_cheers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    room_id INTEGER REFERENCES rt_rooms(id) ON DELETE CASCADE,
    content TEXT NOT NULL CHECK(length(content) BETWEEN 1 AND 16),
    created_by INTEGER REFERENCES users(id) ON DELETE CASCADE,
    receiver_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    primary_type TEXT NOT NULL CHECK(primary_type IN ('card', 'comment', 'file', 'message', 'post', 'doc', 'checkin_answer')),
    primary_id INTEGER NOT NULL,
    secondary_type TEXT,
    secondary_id INTEGER,
    created_at INTEGER NOT NULL,
    UNIQUE (primary_type, primary_id, created_by, content)
  );
  CREATE TABLE rt_seen (
    target_type TEXT NOT NULL CHECK(target_type IN ('card', 'comment', 'file', 'post', 'doc')),
    target_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    seen_at INTEGER NOT NULL,
    PRIMARY KEY (target_type, target_id, user_id)
  ) WITHOUT ROWID;
  CREATE TABLE rt_activity (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    room_id INTEGER REFERENCES rt_rooms(id) ON DELETE CASCADE,
    actor_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    action TEXT NOT NULL,
    target_type TEXT NOT NULL,
    target_id INTEGER,
    summary TEXT NOT NULL DEFAULT '{}',
    created_at INTEGER NOT NULL
  );
  CREATE INDEX rt_activity_room ON rt_activity(room_id, id);
  CREATE INDEX rt_activity_created ON rt_activity(created_at);`,
    },
    {
      // Phase 2: chats (rooms and direct), announcements, documents and folders, notifications.
      name: 'ruangtim_0003_communication',
      sql: `CREATE TABLE rt_conversations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL CHECK(kind IN ('room', 'direct')),
    room_id INTEGER REFERENCES rt_rooms(id) ON DELETE CASCADE,
    user_a INTEGER REFERENCES users(id) ON DELETE SET NULL,
    user_b INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at INTEGER NOT NULL,
    last_message_at INTEGER,
    CHECK ((kind = 'room' AND room_id IS NOT NULL) OR (kind = 'direct' AND room_id IS NULL))
  );
  CREATE UNIQUE INDEX rt_conversations_room ON rt_conversations(room_id) WHERE kind = 'room';
  CREATE UNIQUE INDEX rt_conversations_pair ON rt_conversations(user_a, user_b) WHERE kind = 'direct';
  CREATE INDEX rt_conversations_b ON rt_conversations(user_b) WHERE kind = 'direct';
  INSERT INTO rt_conversations (kind, room_id, created_at) SELECT 'room', id, created_at FROM rt_rooms;
  CREATE TABLE rt_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    conversation_id INTEGER NOT NULL REFERENCES rt_conversations(id) ON DELETE CASCADE,
    author_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    kind TEXT NOT NULL CHECK(kind IN ('text', 'file', 'voice', 'system')),
    body_text TEXT NOT NULL DEFAULT '' CHECK(length(body_text) <= 4000),
    reply_to_id INTEGER REFERENCES rt_messages(id) ON DELETE SET NULL,
    file_id INTEGER,
    ref_type TEXT CHECK(ref_type IS NULL OR ref_type IN ('card', 'post')),
    ref_id INTEGER,
    created_at INTEGER NOT NULL,
    edited_at INTEGER,
    deleted_at INTEGER
  );
  CREATE INDEX rt_messages_conversation ON rt_messages(conversation_id, id);
  CREATE TABLE rt_reads (
    conversation_id INTEGER NOT NULL REFERENCES rt_conversations(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    last_read_message_id INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (conversation_id, user_id)
  ) WITHOUT ROWID;
  CREATE INDEX rt_reads_user ON rt_reads(user_id);
  CREATE TABLE rt_posts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    room_id INTEGER NOT NULL REFERENCES rt_rooms(id) ON DELETE CASCADE,
    title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 200),
    body TEXT,
    body_text TEXT NOT NULL DEFAULT '',
    closes_at INTEGER,
    closed_at INTEGER,
    secret INTEGER NOT NULL DEFAULT 0 CHECK(secret IN (0, 1)),
    source_message_id INTEGER,
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    archived_at INTEGER
  );
  CREATE INDEX rt_posts_room ON rt_posts(room_id, id);
  CREATE INDEX rt_posts_closes ON rt_posts(closes_at) WHERE closes_at IS NOT NULL AND closed_at IS NULL;
  CREATE TABLE rt_post_recipients (
    post_id INTEGER NOT NULL REFERENCES rt_posts(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    read_at INTEGER,
    PRIMARY KEY (post_id, user_id)
  ) WITHOUT ROWID;
  CREATE INDEX rt_post_recipients_user ON rt_post_recipients(user_id, read_at);
  CREATE TABLE rt_folders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    room_id INTEGER NOT NULL REFERENCES rt_rooms(id) ON DELETE CASCADE,
    parent_id INTEGER REFERENCES rt_folders(id) ON DELETE CASCADE,
    name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 120),
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    archived_at INTEGER
  );
  CREATE INDEX rt_folders_parent ON rt_folders(room_id, parent_id);
  CREATE TABLE rt_docs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    room_id INTEGER NOT NULL REFERENCES rt_rooms(id) ON DELETE CASCADE,
    folder_id INTEGER REFERENCES rt_folders(id) ON DELETE SET NULL,
    title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 200),
    body TEXT,
    body_text TEXT NOT NULL DEFAULT '',
    secret INTEGER NOT NULL DEFAULT 0 CHECK(secret IN (0, 1)),
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    archived_at INTEGER
  );
  CREATE INDEX rt_docs_folder ON rt_docs(room_id, folder_id);
  CREATE TABLE rt_doc_versions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    doc_id INTEGER NOT NULL REFERENCES rt_docs(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    body TEXT,
    saved_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    saved_at INTEGER NOT NULL
  );
  CREATE INDEX rt_doc_versions_doc ON rt_doc_versions(doc_id, id);
  CREATE INDEX rt_files_folder ON rt_files(room_id, folder_id) WHERE target_type IS NULL;
  CREATE TABLE rt_notifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    actor_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    target_type TEXT NOT NULL,
    target_id INTEGER NOT NULL,
    room_id INTEGER REFERENCES rt_rooms(id) ON DELETE CASCADE,
    link TEXT NOT NULL,
    summary TEXT NOT NULL DEFAULT '{}',
    created_at INTEGER NOT NULL,
    read_at INTEGER
  );
  CREATE INDEX rt_notifications_user ON rt_notifications(user_id, read_at, id);
  CREATE INDEX rt_notifications_created ON rt_notifications(created_at);`,
    },
  ],
  rpc: {
    // Me
    ruangtimMe: read(({ storage }: RpcContext, userId: number) => members.me(storage, userId, APP_NAME)),
    ruangtimUpdateProfile: write(({ storage }: RpcContext, userId: number, input: ProfileInput) => members.updateProfile(storage, userId, input)),
    ruangtimUpdatePrefs: write(({ storage }: RpcContext, userId: number, change: PrefsChange) => members.updatePrefs(storage, userId, change)),
    ruangtimPeople: read(({ storage }: RpcContext, userId: number) => members.people(storage, userId)),
    ruangtimSetupCompany: write(({ storage }: RpcContext, userId: number, input: CompanyInput) => members.setupCompany(storage, userId, input)),

    // Rooms
    ruangtimGetRoom: read(({ storage }: RpcContext, userId: number, roomId: number) => rooms.roomFor(storage, userId, roomId)),
    ruangtimListRooms: read(({ storage }: RpcContext, userId: number) => rooms.listRooms(storage, userId)),
    ruangtimCreateRoom: write(({ storage }: RpcContext, userId: number, input: RoomInput) => rooms.createRoom(storage, userId, input)),
    ruangtimChangeRoom: write(({ storage }: RpcContext, userId: number, roomId: number, change: RoomChange) => rooms.changeRoom(storage, userId, roomId, change)),
    ruangtimAddRoomMembers: write(({ storage }: RpcContext, userId: number, roomId: number, userIds: number[], role: OverrideRole | null) => rooms.addRoomMembers(storage, userId, roomId, userIds, role)),
    ruangtimChangeRoomMember: write(({ storage }: RpcContext, userId: number, roomId: number, targetId: number, role: OverrideRole | null) => rooms.changeRoomMember(storage, userId, roomId, targetId, role)),
    ruangtimRemoveRoomMember: write(({ storage }: RpcContext, userId: number, roomId: number, targetId: number) => rooms.removeRoomMember(storage, userId, roomId, targetId)),
    ruangtimApplyWorkStyles: write(({ storage }: RpcContext, userId: number, styles: WorkStyle[]) => rooms.applyWorkStyles(storage, userId, styles)),

    // Boards, lists, labels
    ruangtimGetBoard: read(({ storage }: RpcContext, userId: number, roomId: number) => boards.getBoard(storage, userId, roomId)),
    ruangtimApplyTemplate: write(({ storage }: RpcContext, userId: number, roomId: number, template: TemplateId) => boards.applyTemplate(storage, userId, roomId, template)),
    ruangtimCreateList: write(({ storage }: RpcContext, userId: number, roomId: number, input: ListInput) => boards.createList(storage, userId, roomId, input)),
    ruangtimChangeList: write(({ storage }: RpcContext, userId: number, listId: number, change: ListChange) => boards.changeList(storage, userId, listId, change)),
    ruangtimArchiveListCards: write(({ storage }: RpcContext, userId: number, listId: number) => boards.archiveListCards(storage, userId, listId)),
    ruangtimCreateLabel: write(({ storage }: RpcContext, userId: number, roomId: number, input: LabelInput) => boards.createLabel(storage, userId, roomId, input)),
    ruangtimChangeLabel: write(({ storage }: RpcContext, userId: number, labelId: number, input: LabelInput | null) => boards.changeLabel(storage, userId, labelId, input)),
    ruangtimArchivedCards: read(({ storage }: RpcContext, userId: number, roomId: number, q: string) => boards.archivedCards(storage, userId, roomId, q)),
    ruangtimArchivedLists: read(({ storage }: RpcContext, userId: number, roomId: number, q: string) => boards.archivedLists(storage, userId, roomId, q)),

    // Cards
    ruangtimCreateCard: write(({ storage }: RpcContext, userId: number, input: CardInput) => cards.createCard(storage, userId, input)),
    ruangtimCard: read(({ storage }: RpcContext, userId: number, cardId: number) => cards.cardDetail(storage, userId, cardId)),
    ruangtimMarkCardSeen: write(({ storage }: RpcContext, userId: number, cardId: number) => cards.markCardSeen(storage, userId, cardId)),
    ruangtimChangeCard: write(({ storage }: RpcContext, userId: number, cardId: number, change: CardChange) => cards.changeCard(storage, userId, cardId, change)),
    ruangtimPreviewMove: read(({ storage }: RpcContext, userId: number, cardId: number, listId: number) => cards.previewMove(storage, userId, cardId, listId)),
    ruangtimMoveCard: write(({ storage }: RpcContext, userId: number, cardId: number, move: CardMove) => cards.moveCard(storage, userId, cardId, move)),
    ruangtimCopyCard: write(({ storage }: RpcContext, userId: number, cardId: number, copy: CardCopy) => cards.copyCard(storage, userId, cardId, copy)),
    ruangtimToggleCheer: write(({ storage }: RpcContext, userId: number, input: CheerInput) => cheers.toggleCheer(storage, userId, input)),
    ruangtimMyWork: read(({ storage }: RpcContext, userId: number) => home.myWork(storage, userId)),

    // Checklists
    ruangtimCreateChecklist: write(({ storage }: RpcContext, userId: number, cardId: number, name: string) => checklists.createChecklist(storage, userId, cardId, name)),
    ruangtimChangeChecklist: write(({ storage }: RpcContext, userId: number, checklistId: number, change: ChecklistChange | null) => checklists.changeChecklist(storage, userId, checklistId, change)),
    ruangtimCopyChecklist: write(({ storage }: RpcContext, userId: number, checklistId: number) => checklists.copyChecklist(storage, userId, checklistId)),
    ruangtimCreateItem: write(({ storage }: RpcContext, userId: number, checklistId: number, name: string) => checklists.createItem(storage, userId, checklistId, name)),
    ruangtimChangeItem: write(({ storage }: RpcContext, userId: number, itemId: number, change: ItemChange) => checklists.changeItem(storage, userId, itemId, change)),
    ruangtimDeleteItem: write(({ storage }: RpcContext, userId: number, itemId: number) => checklists.deleteItem(storage, userId, itemId)),
    ruangtimCopyItem: write(({ storage }: RpcContext, userId: number, itemId: number) => checklists.copyItem(storage, userId, itemId)),

    // Comments
    ruangtimComments: read(({ storage }: RpcContext, userId: number, type: comments.CommentTarget, targetId: number) => comments.listComments(storage, userId, type, targetId)),
    ruangtimCreateComment: write(({ storage }: RpcContext, userId: number, type: comments.CommentTarget, targetId: number, input: CommentInput) => comments.createComment(storage, userId, type, targetId, input)),
    ruangtimChangeComment: write(({ storage }: RpcContext, userId: number, commentId: number, content: RichText | null) => comments.changeComment(storage, userId, commentId, content)),

    // Files
    ruangtimPrepareUpload: read(({ storage }: RpcContext, userId: number, target: { targetType: FileTarget; targetId: number }) => files.prepareUpload(storage, userId, target)),
    ruangtimAddFile: write(({ storage }: RpcContext, userId: number, target: { targetType: FileTarget; targetId: number }, object: files.StoredObject) => files.addFile(storage, userId, target, object)),
    ruangtimFile: read(({ storage }: RpcContext, userId: number, fileId: number) => files.fileForDownload(storage, userId, fileId)),
    ruangtimChangeFile: write(({ storage }: RpcContext, userId: number, fileId: number, name: string | null) => files.changeFile(storage, userId, fileId, name)),

    // Chats
    ruangtimConversations: read(({ storage }: RpcContext, userId: number) => chat.listConversations(storage, userId)),
    ruangtimOpenDirect: write(({ storage }: RpcContext, userId: number, otherId: number) => chat.openDirect(storage, userId, otherId)),
    ruangtimMessages: read(({ storage }: RpcContext, userId: number, conversationId: number, before: number | null) => chat.messagePage(storage, userId, conversationId, before)),
    ruangtimSendMessage: write(({ storage }: RpcContext, userId: number, conversationId: number, input: MessageInput) => chat.sendMessage(storage, userId, conversationId, input)),
    ruangtimPrepareMessageUpload: read(({ storage }: RpcContext, userId: number, conversationId: number) => chat.prepareMessageUpload(storage, userId, conversationId)),
    ruangtimSendFileMessage: write(({ storage }: RpcContext, userId: number, conversationId: number, input: MessageFileInput, object: chat.StoredMessageFile) => chat.sendFileMessage(storage, userId, conversationId, input, object)),
    ruangtimChangeMessage: write(({ storage }: RpcContext, userId: number, messageId: number, text: string | null) => chat.changeMessage(storage, userId, messageId, text)),
    ruangtimReadConversation: write(({ storage }: RpcContext, userId: number, conversationId: number, messageId: number) => chat.readConversation(storage, userId, conversationId, messageId)),
    ruangtimMessageToCard: write(({ storage }: RpcContext, userId: number, messageId: number, input: MessageTaskInput) => chat.messageToCard(storage, userId, messageId, input)),

    // Announcements
    ruangtimPosts: read(({ storage }: RpcContext, userId: number, roomId: number, archived: boolean) => posts.listPosts(storage, userId, roomId, archived)),
    ruangtimPost: read(({ storage }: RpcContext, userId: number, postId: number) => posts.postDetail(storage, userId, postId)),
    ruangtimReadPost: write(({ storage }: RpcContext, userId: number, postId: number) => posts.readPost(storage, userId, postId)),
    ruangtimCreatePost: write(({ storage }: RpcContext, userId: number, input: PostInput) => posts.createPost(storage, userId, input)),
    ruangtimChangePost: write(({ storage }: RpcContext, userId: number, postId: number, change: PostChange) => posts.changePost(storage, userId, postId, change)),

    // Documents and files
    ruangtimFolder: read(({ storage }: RpcContext, userId: number, roomId: number, folderId: number | null, archived: boolean) => docs.folderPage(storage, userId, roomId, folderId, archived)),
    ruangtimCreateFolder: write(({ storage }: RpcContext, userId: number, input: FolderInput) => docs.createFolder(storage, userId, input)),
    ruangtimChangeFolder: write(({ storage }: RpcContext, userId: number, folderId: number, change: FolderChange) => docs.changeFolder(storage, userId, folderId, change)),
    ruangtimCreateDoc: write(({ storage }: RpcContext, userId: number, input: DocInput) => docs.createDoc(storage, userId, input)),
    ruangtimDoc: read(({ storage }: RpcContext, userId: number, docId: number) => docs.docDetail(storage, userId, docId)),
    ruangtimMarkDocSeen: write(({ storage }: RpcContext, userId: number, docId: number) => docs.markDocSeen(storage, userId, docId)),
    ruangtimChangeDoc: write(({ storage }: RpcContext, userId: number, docId: number, change: DocChange) => docs.changeDoc(storage, userId, docId, change)),
    ruangtimDocVersions: read(({ storage }: RpcContext, userId: number, docId: number) => docs.docVersions(storage, userId, docId)),
    ruangtimDocVersion: read(({ storage }: RpcContext, userId: number, docId: number, versionId: number) => docs.docVersion(storage, userId, docId, versionId)),

    // Notifications and Beranda
    ruangtimNotifications: read(({ storage }: RpcContext, userId: number, unreadOnly: boolean, before: number | null) => notifications.listNotifications(storage, userId, unreadOnly, before)),
    ruangtimReadNotifications: write(({ storage }: RpcContext, userId: number, ids: number[] | 'all') => notifications.markNotificationsRead(storage, userId, ids)),
    ruangtimHome: read(({ storage }: RpcContext, userId: number) => home.homeFeed(storage, userId)),
    ruangtimHomeDone: write(({ storage }: RpcContext, userId: number) => home.homeDone(storage, userId)),
    ruangtimRoomOverview: read(({ storage }: RpcContext, userId: number, roomId: number) => home.roomOverview(storage, userId, roomId)),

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
  // Live updates: pings are answered by the runtime; the socket handlers only read (realtime.ts).
  init: ({ state }) => state.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong')),
  fetch: async ({ state, sql }, request) => new URL(request.url).pathname === LIVE_PATH
    ? realtime.connect(state, sql, await sessionHash(request.headers.get('X-Session-Token')))
    : null,
  webSocketMessage: ({ sql }, socket) => realtime.receive(sql, socket),
  webSocketClose: ({ state }, socket, code) => {
    realtime.disconnect(state, socket)
    socket.close(code === 1005 || code === 1006 ? 1000 : code)
  },
  webSocketError: ({ state }, socket) => {
    realtime.disconnect(state, socket)
    socket.close(1011, 'Koneksi berakhir')
  },
  // The first account (from /setup) becomes the Super User, in the same write lock as its creation. Then the changes
  // the write recorded go to the open sockets; other plugins' writes (sign out, password, settings) re-check sessions.
  afterWrite: ({ sql, state }, method, result) => {
    if (method === 'register') members.ensureOwner(sql, result)
    realtime.flush(state, sql, !method.startsWith('ruangtim'))
  },
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
