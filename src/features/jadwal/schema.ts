// The tables of SPEC 3. All placements of a draft are one JSON value, so saving the board writes one row.
const NOW = "(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))"

export const migrations = [{
  name: 'jadwal_0001_schema',
  sql: `
CREATE TABLE jadwal_terms (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL COLLATE NOCASE UNIQUE CHECK(length(name) BETWEEN 1 AND 60),
  active INTEGER NOT NULL DEFAULT 0 CHECK(active IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT ${NOW}
);
CREATE UNIQUE INDEX jadwal_terms_active ON jadwal_terms(active) WHERE active = 1;

CREATE TABLE jadwal_bells (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL COLLATE NOCASE UNIQUE CHECK(length(name) BETWEEN 1 AND 60),
  days TEXT NOT NULL CHECK(json_valid(days)),
  updated_at TEXT NOT NULL DEFAULT ${NOW}
);

CREATE TABLE jadwal_teachers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL COLLATE NOCASE UNIQUE CHECK(length(name) BETWEEN 1 AND 100),
  code TEXT NOT NULL COLLATE NOCASE UNIQUE CHECK(length(code) BETWEEN 1 AND 12),
  max_per_day INTEGER CHECK(max_per_day BETWEEN 1 AND 16),
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT ${NOW}
);
CREATE TABLE jadwal_subjects (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL COLLATE NOCASE UNIQUE CHECK(length(name) BETWEEN 1 AND 100),
  code TEXT NOT NULL COLLATE NOCASE UNIQUE CHECK(length(code) BETWEEN 1 AND 12),
  color INTEGER NOT NULL DEFAULT 0 CHECK(color BETWEEN 0 AND 11),
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT ${NOW}
);
CREATE TABLE jadwal_rooms (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL COLLATE NOCASE UNIQUE CHECK(length(name) BETWEEN 1 AND 100),
  code TEXT NOT NULL COLLATE NOCASE UNIQUE CHECK(length(code) BETWEEN 1 AND 12),
  capacity INTEGER NOT NULL DEFAULT 1 CHECK(capacity BETWEEN 1 AND 20),
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT ${NOW}
);
CREATE TABLE jadwal_classes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL COLLATE NOCASE UNIQUE CHECK(length(name) BETWEEN 1 AND 100),
  code TEXT NOT NULL COLLATE NOCASE UNIQUE CHECK(length(code) BETWEEN 1 AND 12),
  level TEXT NOT NULL DEFAULT '' CHECK(length(level) <= 30),
  bell_id INTEGER NOT NULL REFERENCES jadwal_bells(id),
  room_id INTEGER REFERENCES jadwal_rooms(id) ON DELETE SET NULL,
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT ${NOW}
);
CREATE INDEX jadwal_classes_bell ON jadwal_classes(bell_id);
CREATE INDEX jadwal_classes_room ON jadwal_classes(room_id);

CREATE TABLE jadwal_times (
  term_id INTEGER NOT NULL REFERENCES jadwal_terms(id) ON DELETE CASCADE,
  owner_kind TEXT NOT NULL CHECK(owner_kind IN ('teacher', 'class', 'subject', 'room')),
  owner_id INTEGER NOT NULL,
  marks TEXT NOT NULL CHECK(json_valid(marks)),
  PRIMARY KEY (term_id, owner_kind, owner_id)
) WITHOUT ROWID;

CREATE TABLE jadwal_lessons (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  term_id INTEGER NOT NULL REFERENCES jadwal_terms(id) ON DELETE CASCADE,
  subject_id INTEGER NOT NULL REFERENCES jadwal_subjects(id),
  blocks TEXT NOT NULL CHECK(json_valid(blocks)),
  across_break INTEGER NOT NULL DEFAULT 0 CHECK(across_break IN (0, 1)),
  note TEXT NOT NULL DEFAULT '' CHECK(length(note) <= 200),
  updated_at TEXT NOT NULL DEFAULT ${NOW}
);
CREATE INDEX jadwal_lessons_term ON jadwal_lessons(term_id);
CREATE INDEX jadwal_lessons_subject ON jadwal_lessons(subject_id);
CREATE TABLE jadwal_lesson_teachers (
  lesson_id INTEGER NOT NULL REFERENCES jadwal_lessons(id) ON DELETE CASCADE,
  teacher_id INTEGER NOT NULL REFERENCES jadwal_teachers(id),
  PRIMARY KEY (lesson_id, teacher_id)
) WITHOUT ROWID;
CREATE INDEX jadwal_lesson_teachers_teacher ON jadwal_lesson_teachers(teacher_id);
CREATE TABLE jadwal_lesson_classes (
  lesson_id INTEGER NOT NULL REFERENCES jadwal_lessons(id) ON DELETE CASCADE,
  class_id INTEGER NOT NULL REFERENCES jadwal_classes(id),
  PRIMARY KEY (lesson_id, class_id)
) WITHOUT ROWID;
CREATE INDEX jadwal_lesson_classes_class ON jadwal_lesson_classes(class_id);
CREATE TABLE jadwal_lesson_rooms (
  lesson_id INTEGER NOT NULL REFERENCES jadwal_lessons(id) ON DELETE CASCADE,
  room_id INTEGER NOT NULL REFERENCES jadwal_rooms(id),
  PRIMARY KEY (lesson_id, room_id)
) WITHOUT ROWID;
CREATE INDEX jadwal_lesson_rooms_room ON jadwal_lesson_rooms(room_id);

CREATE TABLE jadwal_drafts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  term_id INTEGER NOT NULL REFERENCES jadwal_terms(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 60),
  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft', 'published', 'archived')),
  placements TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(placements)),
  snapshot TEXT CHECK(snapshot IS NULL OR json_valid(snapshot)),
  revision INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT ${NOW},
  updated_at TEXT NOT NULL DEFAULT ${NOW},
  published_at TEXT,
  CHECK((status = 'draft') = (snapshot IS NULL))
);
CREATE INDEX jadwal_drafts_term ON jadwal_drafts(term_id);
CREATE UNIQUE INDEX jadwal_drafts_published ON jadwal_drafts(term_id) WHERE status = 'published';

CREATE TABLE jadwal_link (
  id INTEGER PRIMARY KEY CHECK(id = 1),
  code TEXT NOT NULL CHECK(length(code) = 16),
  enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0, 1))
);`,
}, {
  name: 'jadwal_0002_guided_page',
  sql: `
CREATE TABLE jadwal_sites (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL COLLATE NOCASE UNIQUE CHECK(length(name) BETWEEN 1 AND 60)
);
ALTER TABLE jadwal_teachers ADD COLUMN load INTEGER CHECK(load BETWEEN 1 AND 60);
CREATE TABLE jadwal_teacher_subjects (
  teacher_id INTEGER NOT NULL REFERENCES jadwal_teachers(id) ON DELETE CASCADE,
  subject_id INTEGER NOT NULL REFERENCES jadwal_subjects(id) ON DELETE CASCADE,
  PRIMARY KEY (teacher_id, subject_id)
) WITHOUT ROWID;
CREATE INDEX jadwal_teacher_subjects_subject ON jadwal_teacher_subjects(subject_id);
ALTER TABLE jadwal_subjects ADD COLUMN teaching TEXT NOT NULL DEFAULT 'teacher' CHECK(teaching IN ('teacher', 'class_teacher', 'none'));
ALTER TABLE jadwal_subjects ADD COLUMN rooms TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(rooms));
ALTER TABLE jadwal_rooms ADD COLUMN site_id INTEGER REFERENCES jadwal_sites(id);
ALTER TABLE jadwal_classes ADD COLUMN teacher_id INTEGER REFERENCES jadwal_teachers(id) ON DELETE SET NULL;
ALTER TABLE jadwal_classes ADD COLUMN site_id INTEGER REFERENCES jadwal_sites(id);
ALTER TABLE jadwal_lessons ADD COLUMN all_rooms INTEGER NOT NULL DEFAULT 0 CHECK(all_rooms IN (0, 1));
ALTER TABLE jadwal_lessons ADD COLUMN fixed TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(fixed));`,
}, {
  // The lessons of a term as one JSON value (`FullLesson[]`), written with every change of them. Reading them from their
  // four tables takes 6,000 rows at 40 classes, on every page and every save of the board; the Free Plan has 5 million a
  // day. The tables stay the truth: null means read them.
  name: 'jadwal_0003_lessons_in_one_row',
  sql: 'ALTER TABLE jadwal_terms ADD COLUMN lessons TEXT CHECK(lessons IS NULL OR json_valid(lessons));',
}, {
  // SPEC 13: `rule` is a `SchoolRule` without its id.
  name: 'jadwal_0004_rules',
  sql: `
CREATE TABLE jadwal_rules (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  term_id INTEGER NOT NULL REFERENCES jadwal_terms(id) ON DELETE CASCADE,
  rule TEXT NOT NULL CHECK(json_valid(rule))
);
CREATE INDEX jadwal_rules_term ON jadwal_rules(term_id);`,
}]
