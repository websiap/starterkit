// The FTS triggers also cover cascades, imports and edits that bypass a specific HTTP route.
const CORE = `CREATE TABLE mk_spaces (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    slug TEXT NOT NULL CHECK(length(slug) BETWEEN 1 AND 64),
    title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 120),
    description TEXT NOT NULL DEFAULT '' CHECK(length(description) <= 500),
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
    UNIQUE(user_id, slug)
  );
  CREATE TABLE mk_memories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    space_id INTEGER REFERENCES mk_spaces(id) ON DELETE SET NULL,
    content TEXT NOT NULL CHECK(length(content) BETWEEN 1 AND 10000),
    normalized_hash TEXT NOT NULL,
    memory_type TEXT NOT NULL CHECK(memory_type IN ('fact','decision','procedure','preference','note')),
    tags_json TEXT NOT NULL DEFAULT '[]', entities_json TEXT NOT NULL DEFAULT '[]',
    source TEXT NOT NULL DEFAULT '' CHECK(length(source) <= 300),
    author TEXT NOT NULL DEFAULT '' CHECK(length(author) <= 80),
    author_kind TEXT NOT NULL DEFAULT 'human' CHECK(author_kind IN ('human','agent')),
    importance REAL NOT NULL DEFAULT 0.5 CHECK(importance BETWEEN 0 AND 1),
    decay_score REAL NOT NULL DEFAULT 0.5,
    pinned INTEGER NOT NULL DEFAULT 0 CHECK(pinned IN (0,1)),
    access_count INTEGER NOT NULL DEFAULT 0, last_accessed_at TEXT,
    valid_from TEXT NOT NULL, valid_to TEXT,
    superseded_by INTEGER REFERENCES mk_memories(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL
  );
  CREATE INDEX mk_memories_valid ON mk_memories(user_id, valid_to, updated_at);
  CREATE INDEX mk_memories_space ON mk_memories(user_id, space_id);
  CREATE INDEX mk_memories_hash ON mk_memories(user_id, normalized_hash);
  CREATE INDEX mk_memories_successor ON mk_memories(superseded_by);
  CREATE VIRTUAL TABLE mk_memories_fts USING fts5(content, tags_text, entities_text, tokenize='unicode61');
  CREATE TABLE mk_tombstones (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    normalized_hash TEXT NOT NULL, preview TEXT NOT NULL CHECK(length(preview) <= 160),
    reason TEXT NOT NULL DEFAULT 'wrong' CHECK(length(reason) <= 200),
    created_at TEXT NOT NULL, UNIQUE(user_id, normalized_hash)
  );
  CREATE TABLE mk_vectors (
    vector_id TEXT PRIMARY KEY, user_id INTEGER NOT NULL, space_id INTEGER,
    entity_type TEXT NOT NULL CHECK(entity_type IN ('memory','chunk')),
    entity_id INTEGER NOT NULL, content_hash TEXT NOT NULL, indexed_at INTEGER NOT NULL
  );
  CREATE INDEX mk_vectors_owner ON mk_vectors(user_id);
  CREATE TABLE mk_vector_deletes (vector_id TEXT PRIMARY KEY, queued_at INTEGER NOT NULL, user_id INTEGER NOT NULL);
  CREATE TRIGGER mk_memory_insert AFTER INSERT ON mk_memories BEGIN
    INSERT INTO mk_memories_fts(rowid,content,tags_text,entities_text) VALUES(NEW.id,NEW.content,NEW.tags_json,NEW.entities_json);
  END;
  CREATE TRIGGER mk_memory_edit AFTER UPDATE OF content,tags_json,entities_json ON mk_memories
    WHEN NEW.content <> OLD.content OR NEW.tags_json <> OLD.tags_json OR NEW.entities_json <> OLD.entities_json BEGIN
    UPDATE mk_memories_fts SET content=NEW.content,tags_text=NEW.tags_json,entities_text=NEW.entities_json WHERE rowid=NEW.id;
  END;
  CREATE TRIGGER mk_memory_changed AFTER UPDATE OF content,space_id ON mk_memories
    WHEN NEW.content <> OLD.content OR NEW.space_id IS NOT OLD.space_id BEGIN
    DELETE FROM mk_vectors WHERE vector_id='m:'||OLD.id;
  END;
  CREATE TRIGGER mk_memory_delete AFTER DELETE ON mk_memories BEGIN
    DELETE FROM mk_memories_fts WHERE rowid=OLD.id;
    DELETE FROM mk_vectors WHERE vector_id='m:'||OLD.id;
    INSERT OR IGNORE INTO mk_vector_deletes VALUES('m:'||OLD.id,CAST(unixepoch('subsec')*1000 AS INTEGER),OLD.user_id);
  END;`

const DOCS = `CREATE TABLE mk_documents (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    space_id INTEGER REFERENCES mk_spaces(id) ON DELETE SET NULL,
    slug TEXT NOT NULL CHECK(length(slug) BETWEEN 1 AND 80),
    title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 160),
    content TEXT NOT NULL CHECK(length(content) <= 100000),
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE(user_id, slug)
  );
  CREATE INDEX mk_documents_space ON mk_documents(space_id);
  CREATE TABLE mk_doc_chunks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    doc_id INTEGER NOT NULL REFERENCES mk_documents(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    seq INTEGER NOT NULL, heading TEXT NOT NULL, content TEXT NOT NULL, created_at TEXT NOT NULL,
    UNIQUE(doc_id, seq)
  );
  CREATE INDEX mk_chunks_owner ON mk_doc_chunks(user_id);
  CREATE VIRTUAL TABLE mk_doc_chunks_fts USING fts5(heading,content,tokenize='unicode61');
  CREATE TABLE mk_doc_links (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    memory_id INTEGER NOT NULL REFERENCES mk_memories(id) ON DELETE CASCADE,
    doc_id INTEGER NOT NULL REFERENCES mk_documents(id) ON DELETE CASCADE,
    PRIMARY KEY(memory_id, doc_id)
  );
  CREATE INDEX mk_links_doc ON mk_doc_links(doc_id);
  CREATE TRIGGER mk_chunk_insert AFTER INSERT ON mk_doc_chunks BEGIN
    INSERT INTO mk_doc_chunks_fts(rowid,heading,content) VALUES(NEW.id,NEW.heading,NEW.content);
  END;
  CREATE TRIGGER mk_chunk_delete AFTER DELETE ON mk_doc_chunks BEGIN
    DELETE FROM mk_doc_chunks_fts WHERE rowid=OLD.id;
    DELETE FROM mk_vectors WHERE vector_id='c:'||OLD.id;
    INSERT OR IGNORE INTO mk_vector_deletes VALUES('c:'||OLD.id,CAST(unixepoch('subsec')*1000 AS INTEGER),OLD.user_id);
  END;
  CREATE TRIGGER mk_doc_move AFTER UPDATE OF space_id ON mk_documents WHEN NEW.space_id IS NOT OLD.space_id BEGIN
    DELETE FROM mk_vectors WHERE vector_id IN (SELECT 'c:'||id FROM mk_doc_chunks WHERE doc_id=NEW.id);
  END;`

const EDGES = `CREATE TABLE mk_edges (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    from_id INTEGER NOT NULL REFERENCES mk_memories(id) ON DELETE CASCADE,
    to_id INTEGER NOT NULL REFERENCES mk_memories(id) ON DELETE CASCADE,
    relation TEXT NOT NULL CHECK(relation IN ('supersedes','contradicts','references','similar_to')),
    weight REAL NOT NULL DEFAULT 1.0 CHECK(weight BETWEEN 0 AND 1), created_at TEXT NOT NULL,
    CHECK(from_id <> to_id), UNIQUE(user_id, from_id, to_id, relation)
  );
  CREATE INDEX mk_edges_target ON mk_edges(user_id, to_id);`

const OPS = `CREATE TABLE mk_api_keys (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 80), key_prefix TEXT NOT NULL, key_hash TEXT NOT NULL UNIQUE,
    scope TEXT NOT NULL CHECK(scope IN ('read','write')), last_used_at TEXT, revoked_at TEXT, created_at TEXT NOT NULL
  );
  CREATE INDEX mk_keys_owner ON mk_api_keys(user_id);
  CREATE TABLE mk_maintenance_runs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK(kind IN ('vector_sync','dream_cycle')),
    status TEXT NOT NULL CHECK(status IN ('ok','error')),
    summary_json TEXT NOT NULL, started_at TEXT NOT NULL, finished_at TEXT NOT NULL
  );
  CREATE INDEX mk_runs_owner ON mk_maintenance_runs(user_id, id);`

export const migrations = [
  { name: 'memokit_0001_core', sql: CORE },
  { name: 'memokit_0002_docs', sql: DOCS },
  { name: 'memokit_0003_edges', sql: EDGES },
  { name: 'memokit_0004_ops', sql: OPS },
]
