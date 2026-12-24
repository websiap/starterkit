// The tables of SPEC 3. One rule matters more than the rest: a save changes only `answers`, `flags`, `plays`, and
// `revision` of `ujian_attempts`, and no index mentions them, so one save writes one row.
const NOW = "(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))"

export const migrations = [{
  name: 'ujian_0001_schema',
  sql: `
CREATE TABLE ujian_groups (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL COLLATE NOCASE UNIQUE CHECK(length(name) BETWEEN 1 AND 60),
  created_at TEXT NOT NULL DEFAULT ${NOW}
);
CREATE TABLE ujian_participants (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  number TEXT NOT NULL COLLATE NOCASE UNIQUE CHECK(length(number) BETWEEN 1 AND 30),
  name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 100),
  pin TEXT NOT NULL CHECK(length(pin) = 6),
  group_id INTEGER REFERENCES ujian_groups(id) ON DELETE SET NULL,
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT ${NOW}
);
CREATE INDEX ujian_participants_group ON ujian_participants(group_id);

CREATE TABLE ujian_files (
  id TEXT PRIMARY KEY,
  key TEXT NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('image', 'audio')),
  type TEXT NOT NULL,
  size INTEGER NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  owner_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT ${NOW}
) WITHOUT ROWID;

CREATE TABLE ujian_banks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 100),
  subject TEXT NOT NULL DEFAULT '' CHECK(length(subject) <= 60),
  owner_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  shared INTEGER NOT NULL DEFAULT 0 CHECK(shared IN (0, 1)),
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT ${NOW}
);
CREATE TABLE ujian_passages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  bank_id INTEGER NOT NULL REFERENCES ujian_banks(id) ON DELETE CASCADE,
  title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 100),
  body TEXT NOT NULL CHECK(length(body) BETWEEN 1 AND 20000),
  updated_at TEXT NOT NULL DEFAULT ${NOW}
);
CREATE INDEX ujian_passages_bank ON ujian_passages(bank_id);
CREATE TABLE ujian_questions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  bank_id INTEGER NOT NULL REFERENCES ujian_banks(id) ON DELETE CASCADE,
  passage_id INTEGER REFERENCES ujian_passages(id) ON DELETE SET NULL,
  type TEXT NOT NULL,
  body TEXT NOT NULL CHECK(length(body) BETWEEN 1 AND 10000),
  content TEXT NOT NULL,
  explanation TEXT NOT NULL DEFAULT '' CHECK(length(explanation) <= 5000),
  points INTEGER NOT NULL DEFAULT 1 CHECK(points BETWEEN 1 AND 100),
  audio_id TEXT REFERENCES ujian_files(id),
  audio_plays INTEGER NOT NULL DEFAULT 0 CHECK(audio_plays BETWEEN 0 AND 5),
  tags TEXT NOT NULL DEFAULT '[]',
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0, 1)),
  position INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT ${NOW}
);
CREATE INDEX ujian_questions_bank ON ujian_questions(bank_id, position);

CREATE TABLE ujian_exams (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 120),
  subject TEXT NOT NULL DEFAULT '' CHECK(length(subject) <= 60),
  owner_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft', 'published', 'archived')),
  settings TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT ${NOW},
  published_at TEXT,
  released_at TEXT
);
-- The bank questions a draft will ask. Publishing copies them into ujian_exam_questions.
CREATE TABLE ujian_exam_picks (
  exam_id INTEGER NOT NULL REFERENCES ujian_exams(id) ON DELETE CASCADE,
  question_id INTEGER NOT NULL REFERENCES ujian_questions(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  PRIMARY KEY (exam_id, question_id)
) WITHOUT ROWID;
CREATE INDEX ujian_exam_picks_question ON ujian_exam_picks(question_id);
CREATE TABLE ujian_exam_passages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  exam_id INTEGER NOT NULL REFERENCES ujian_exams(id) ON DELETE CASCADE,
  body TEXT NOT NULL
);
CREATE INDEX ujian_exam_passages_exam ON ujian_exam_passages(exam_id);
CREATE TABLE ujian_exam_questions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  exam_id INTEGER NOT NULL REFERENCES ujian_exams(id) ON DELETE CASCADE,
  passage_id INTEGER REFERENCES ujian_exam_passages(id),
  source_id INTEGER REFERENCES ujian_questions(id) ON DELETE SET NULL,
  position INTEGER NOT NULL,
  type TEXT NOT NULL,
  body TEXT NOT NULL,
  content TEXT NOT NULL,
  explanation TEXT NOT NULL DEFAULT '',
  points INTEGER NOT NULL,
  audio_id TEXT REFERENCES ujian_files(id),
  audio_plays INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX ujian_exam_questions_exam ON ujian_exam_questions(exam_id, position);
CREATE INDEX ujian_exam_questions_source ON ujian_exam_questions(source_id);

CREATE TABLE ujian_sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  exam_id INTEGER NOT NULL REFERENCES ujian_exams(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 60),
  room TEXT NOT NULL DEFAULT '' CHECK(length(room) <= 60),
  entry TEXT NOT NULL CHECK(entry IN ('registered', 'open')),
  code TEXT NOT NULL UNIQUE,
  token TEXT,
  starts_at TEXT NOT NULL,
  ends_at TEXT NOT NULL CHECK(ends_at > starts_at),
  max_open INTEGER NOT NULL DEFAULT 300 CHECK(max_open BETWEEN 1 AND 1000),
  ask_group INTEGER NOT NULL DEFAULT 1 CHECK(ask_group IN (0, 1)),
  paused_at TEXT,
  paused_seconds REAL NOT NULL DEFAULT 0,
  closed_at TEXT,
  created_at TEXT NOT NULL DEFAULT ${NOW}
);
CREATE INDEX ujian_sessions_exam ON ujian_sessions(exam_id);
CREATE INDEX ujian_sessions_start ON ujian_sessions(starts_at);
CREATE TABLE ujian_session_groups (
  session_id INTEGER NOT NULL REFERENCES ujian_sessions(id) ON DELETE CASCADE,
  group_id INTEGER NOT NULL REFERENCES ujian_groups(id) ON DELETE CASCADE,
  PRIMARY KEY (session_id, group_id)
) WITHOUT ROWID;
CREATE INDEX ujian_session_groups_group ON ujian_session_groups(group_id);
CREATE TABLE ujian_session_participants (
  session_id INTEGER NOT NULL REFERENCES ujian_sessions(id) ON DELETE CASCADE,
  participant_id INTEGER NOT NULL REFERENCES ujian_participants(id) ON DELETE CASCADE,
  PRIMARY KEY (session_id, participant_id)
) WITHOUT ROWID;
CREATE INDEX ujian_session_participants_participant ON ujian_session_participants(participant_id);
CREATE TABLE ujian_session_proctors (
  session_id INTEGER NOT NULL REFERENCES ujian_sessions(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (session_id, user_id)
) WITHOUT ROWID;
CREATE INDEX ujian_session_proctors_user ON ujian_session_proctors(user_id);

CREATE TABLE ujian_attempts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id INTEGER NOT NULL REFERENCES ujian_sessions(id) ON DELETE CASCADE,
  exam_id INTEGER NOT NULL REFERENCES ujian_exams(id) ON DELETE CASCADE,
  participant_id INTEGER REFERENCES ujian_participants(id),
  name TEXT NOT NULL,
  group_name TEXT NOT NULL DEFAULT '',
  try INTEGER NOT NULL DEFAULT 1,
  seed TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'locked', 'submitted')),
  answers TEXT NOT NULL DEFAULT '{}',
  flags TEXT NOT NULL DEFAULT '{}',
  plays TEXT NOT NULL DEFAULT '{}',
  revision INTEGER NOT NULL DEFAULT 0,
  started_at TEXT NOT NULL,
  paused_before REAL NOT NULL DEFAULT 0,
  extra_seconds INTEGER NOT NULL DEFAULT 0,
  violations INTEGER NOT NULL DEFAULT 0,
  submitted_at TEXT,
  submitted_by TEXT CHECK(submitted_by IN ('participant', 'time', 'proctor')),
  scores TEXT,
  score REAL,
  device_hash TEXT,
  resume_code TEXT,
  -- Starts with the participant, so it also answers "has this participant any attempt".
  UNIQUE (participant_id, exam_id, try)
);
CREATE INDEX ujian_attempts_session ON ujian_attempts(session_id);
-- What the alarm has to watch.
CREATE INDEX ujian_attempts_running ON ujian_attempts(session_id) WHERE status <> 'submitted';
CREATE TABLE ujian_violations (
  attempt_id INTEGER NOT NULL REFERENCES ujian_attempts(id) ON DELETE CASCADE,
  n INTEGER NOT NULL CHECK(n BETWEEN 1 AND 50),
  kind TEXT NOT NULL CHECK(kind IN ('hidden', 'blur', 'fullscreen')),
  created_at TEXT NOT NULL,
  PRIMARY KEY (attempt_id, n)
) WITHOUT ROWID;
CREATE TABLE ujian_session_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id INTEGER NOT NULL REFERENCES ujian_sessions(id) ON DELETE CASCADE,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  attempt_id INTEGER REFERENCES ujian_attempts(id) ON DELETE CASCADE,
  action TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX ujian_session_log_session ON ujian_session_log(session_id);

CREATE TABLE ujian_logins (
  token_hash TEXT PRIMARY KEY,
  participant_id INTEGER NOT NULL REFERENCES ujian_participants(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
) WITHOUT ROWID;
CREATE TABLE ujian_login_failures (
  key TEXT PRIMARY KEY,
  failures INTEGER NOT NULL,
  reset_at INTEGER NOT NULL
) WITHOUT ROWID;`,
}, {
  // `seconds`: how long somebody worked, without pauses; written when they submit, because later pauses move the session's sum.
  name: 'ujian_0002_results',
  sql: `
ALTER TABLE ujian_attempts ADD COLUMN seconds INTEGER;
UPDATE ujian_attempts SET seconds = max(0, round((julianday(submitted_at) - julianday(started_at)) * 86400)) WHERE submitted_at IS NOT NULL;
CREATE INDEX ujian_attempts_waiting ON ujian_attempts(exam_id) WHERE status = 'submitted' AND score IS NULL;`,
}]
