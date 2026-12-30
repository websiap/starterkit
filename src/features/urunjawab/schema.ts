// The community's tables (docs/urunjawab/SPEC.md, section 3). Append only once a database may have applied one.
import type { Migration } from '@/server/migrations'

export const migrations: Migration[] = [
  {
    name: 'urunjawab_0001_core',
    sql: `CREATE TABLE uj_profiles (
    user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    handle TEXT NOT NULL UNIQUE CHECK(length(handle) BETWEEN 3 AND 60),
    bio TEXT NOT NULL DEFAULT '' CHECK(length(bio) <= 300),
    points INTEGER NOT NULL DEFAULT 0,
    approved_at TEXT,
    is_moderator INTEGER NOT NULL DEFAULT 0 CHECK(is_moderator IN (0, 1)),
    created_at TEXT NOT NULL
  );
  CREATE INDEX uj_profiles_moderators ON uj_profiles(user_id) WHERE is_moderator = 1;

  CREATE TABLE uj_posts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL CHECK(kind IN ('question', 'answer')),
    question_id INTEGER REFERENCES uj_posts(id) ON DELETE CASCADE,
    author_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    body TEXT NOT NULL CHECK(length(body) BETWEEN 20 AND 20000),
    status TEXT NOT NULL CHECK(status IN ('pending', 'published', 'rejected', 'deleted')),
    reject_reason TEXT NOT NULL DEFAULT '',
    vote_count INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    edited_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    CHECK((kind = 'answer') = (question_id IS NOT NULL))
  );
  CREATE INDEX uj_posts_question ON uj_posts(question_id, status) WHERE question_id IS NOT NULL;
  CREATE INDEX uj_posts_author ON uj_posts(author_id, created_at);
  CREATE INDEX uj_posts_editor ON uj_posts(edited_by) WHERE edited_by IS NOT NULL;
  CREATE INDEX uj_posts_waiting ON uj_posts(updated_at) WHERE status = 'pending';
  CREATE INDEX uj_posts_deleted ON uj_posts(updated_at) WHERE status = 'deleted';

  CREATE TABLE uj_questions (
    post_id INTEGER PRIMARY KEY REFERENCES uj_posts(id) ON DELETE CASCADE,
    title TEXT NOT NULL CHECK(length(title) BETWEEN 15 AND 150),
    slug TEXT NOT NULL,
    listed INTEGER NOT NULL DEFAULT 0 CHECK(listed IN (0, 1)),
    answer_count INTEGER NOT NULL DEFAULT 0,
    accepted_answer_id INTEGER REFERENCES uj_posts(id) ON DELETE SET NULL,
    closed_reason TEXT CHECK(closed_reason IN ('duplicate', 'off_topic', 'unclear')),
    duplicate_of INTEGER REFERENCES uj_posts(id) ON DELETE SET NULL,
    hot REAL NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );
  CREATE INDEX uj_questions_new ON uj_questions(created_at DESC, post_id DESC) WHERE listed = 1;
  CREATE INDEX uj_questions_hot ON uj_questions(hot DESC, post_id DESC) WHERE listed = 1;
  CREATE INDEX uj_questions_open ON uj_questions(created_at DESC, post_id DESC) WHERE listed = 1 AND answer_count = 0 AND closed_reason IS NULL;
  CREATE INDEX uj_questions_accepted ON uj_questions(accepted_answer_id) WHERE accepted_answer_id IS NOT NULL;
  CREATE INDEX uj_questions_duplicate ON uj_questions(duplicate_of) WHERE duplicate_of IS NOT NULL;

  CREATE TABLE uj_tags (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    slug TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL CHECK(length(name) BETWEEN 2 AND 35),
    description TEXT NOT NULL DEFAULT '' CHECK(length(description) <= 500),
    question_count INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE uj_question_tags (
    question_id INTEGER NOT NULL REFERENCES uj_questions(post_id) ON DELETE CASCADE,
    tag_id INTEGER NOT NULL REFERENCES uj_tags(id) ON DELETE CASCADE,
    PRIMARY KEY (question_id, tag_id)
  ) WITHOUT ROWID;
  CREATE INDEX uj_question_tags_tag ON uj_question_tags(tag_id, question_id);`,
  },
  {
    name: 'urunjawab_0002_votes_comments',
    sql: `CREATE TABLE uj_votes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    post_id INTEGER NOT NULL REFERENCES uj_posts(id) ON DELETE CASCADE,
    voter_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    value INTEGER NOT NULL CHECK(value IN (1, -1)),
    created_at TEXT NOT NULL,
    UNIQUE (post_id, voter_id)
  );
  CREATE INDEX uj_votes_voter ON uj_votes(voter_id);
  CREATE TABLE uj_comments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    post_id INTEGER NOT NULL REFERENCES uj_posts(id) ON DELETE CASCADE,
    author_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    body TEXT NOT NULL CHECK(length(body) BETWEEN 2 AND 600),
    created_at TEXT NOT NULL,
    deleted_at TEXT
  );
  CREATE INDEX uj_comments_post ON uj_comments(post_id, id);
  CREATE INDEX uj_comments_author ON uj_comments(author_id);`,
  },
  {
    name: 'urunjawab_0003_revisions',
    sql: `CREATE TABLE uj_revisions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    post_id INTEGER NOT NULL REFERENCES uj_posts(id) ON DELETE CASCADE,
    editor_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    title TEXT,
    body TEXT NOT NULL,
    tags TEXT,
    created_at TEXT NOT NULL
  );
  CREATE INDEX uj_revisions_post ON uj_revisions(post_id, id);
  CREATE INDEX uj_revisions_editor ON uj_revisions(editor_id);`,
  },
  {
    // Its own copy of the text (no \`content=\`), written in the same transaction as the post, so a backup restores it as it is.
    name: 'urunjawab_0004_search',
    sql: "CREATE VIRTUAL TABLE uj_search USING fts5(title, body, tokenize = 'trigram');",
  },
  {
    name: 'urunjawab_0005_notifications',
    sql: `CREATE TABLE uj_notifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK(kind IN ('answer', 'comment', 'mention', 'accepted', 'edited', 'approved', 'rejected')),
    post_id INTEGER NOT NULL REFERENCES uj_posts(id) ON DELETE CASCADE,
    comment_id INTEGER REFERENCES uj_comments(id) ON DELETE CASCADE,
    actor_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL,
    read_at TEXT
  );
  CREATE INDEX uj_notifications_user ON uj_notifications(user_id, id);
  CREATE INDEX uj_notifications_unread ON uj_notifications(user_id) WHERE read_at IS NULL;
  CREATE INDEX uj_notifications_actor ON uj_notifications(actor_id);
  CREATE INDEX uj_notifications_post ON uj_notifications(post_id);
  CREATE INDEX uj_notifications_comment ON uj_notifications(comment_id) WHERE comment_id IS NOT NULL;`,
  },
  {
    name: 'urunjawab_0006_reports',
    sql: `CREATE TABLE uj_reports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    post_id INTEGER REFERENCES uj_posts(id) ON DELETE CASCADE,
    comment_id INTEGER REFERENCES uj_comments(id) ON DELETE CASCADE,
    reporter_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    reason TEXT NOT NULL CHECK(reason IN ('spam', 'abusive', 'not_answer', 'duplicate', 'other')),
    note TEXT NOT NULL DEFAULT '' CHECK(length(note) <= 300),
    status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open', 'handled', 'dismissed')),
    handled_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL,
    handled_at TEXT,
    CHECK((post_id IS NULL) != (comment_id IS NULL))
  );
  CREATE INDEX uj_reports_open ON uj_reports(id) WHERE status = 'open';
  CREATE INDEX uj_reports_post ON uj_reports(post_id) WHERE post_id IS NOT NULL;
  CREATE INDEX uj_reports_comment ON uj_reports(comment_id) WHERE comment_id IS NOT NULL;
  CREATE INDEX uj_reports_reporter ON uj_reports(reporter_id);
  CREATE INDEX uj_reports_handler ON uj_reports(handled_by) WHERE handled_by IS NOT NULL;`,
  },
  {
    name: 'urunjawab_0007_rate',
    sql: `CREATE TABLE uj_rate (key TEXT PRIMARY KEY, count INTEGER NOT NULL, reset_at INTEGER NOT NULL) WITHOUT ROWID;
  CREATE INDEX uj_rate_reset ON uj_rate(reset_at);`,
  },
  {
    // A removed version keeps its row, without the text. The index is built again because words of replaced texts stayed
    // in its segments (`unindex` in posts.ts).
    name: 'urunjawab_0008_removed_versions',
    sql: `ALTER TABLE uj_revisions ADD COLUMN removed_by INTEGER REFERENCES users(id) ON DELETE SET NULL;
  ALTER TABLE uj_revisions ADD COLUMN removed_at TEXT;
  CREATE INDEX uj_revisions_remover ON uj_revisions(removed_by) WHERE removed_by IS NOT NULL;
  INSERT INTO uj_search(uj_search) VALUES ('rebuild');`,
  },
  {
    // What a deleted post was before, so that restoring it brings that back. Unknown (NULL) for posts deleted by 0.1.1.
    name: 'urunjawab_0009_deleted_from',
    sql: "ALTER TABLE uj_posts ADD COLUMN deleted_from TEXT CHECK(deleted_from IN ('pending', 'published', 'rejected'));",
  },
  {
    // An erased post or comment keeps its row, without the text, for what points at it and for who erased it and when.
    name: 'urunjawab_0010_erased',
    sql: `ALTER TABLE uj_posts ADD COLUMN erased_by INTEGER REFERENCES users(id) ON DELETE SET NULL;
  ALTER TABLE uj_posts ADD COLUMN erased_at TEXT;
  CREATE INDEX uj_posts_eraser ON uj_posts(erased_by) WHERE erased_by IS NOT NULL;
  ALTER TABLE uj_comments ADD COLUMN erased_by INTEGER REFERENCES users(id) ON DELETE SET NULL;
  ALTER TABLE uj_comments ADD COLUMN erased_at TEXT;
  CREATE INDEX uj_comments_eraser ON uj_comments(erased_by) WHERE erased_by IS NOT NULL;
  CREATE INDEX uj_comments_deleted ON uj_comments(deleted_at) WHERE deleted_at IS NOT NULL;`,
  },
]
