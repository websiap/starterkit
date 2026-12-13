// SQLite schema for Flowkit (`flowkit_0001_init`). Append-only: never edit once deployed.

export const FLOWKIT_0001_INIT = `
CREATE TABLE flowkit_folders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 80),
  created_at INTEGER NOT NULL
);
CREATE INDEX flowkit_folders_user ON flowkit_folders(user_id);

CREATE TABLE flowkit_connections (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  app_key TEXT NOT NULL CHECK(length(app_key) BETWEEN 1 AND 64),
  name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 120),
  credentials_enc TEXT NOT NULL,
  meta_json TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX flowkit_connections_user ON flowkit_connections(user_id, app_key);

CREATE TABLE flowkit_flows (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  folder_id INTEGER REFERENCES flowkit_folders(id) ON DELETE SET NULL,
  name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 120),
  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft', 'active', 'paused')),
  hook_token TEXT NOT NULL UNIQUE,
  hook_secret_enc TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX flowkit_flows_user ON flowkit_flows(user_id, status);

CREATE TABLE flowkit_steps (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  flow_id INTEGER NOT NULL REFERENCES flowkit_flows(id) ON DELETE CASCADE,
  position INTEGER NOT NULL CHECK(position >= 0),
  type TEXT NOT NULL CHECK(type IN ('trigger', 'action')),
  app_key TEXT NOT NULL CHECK(length(app_key) BETWEEN 1 AND 64),
  action_key TEXT NOT NULL CHECK(length(action_key) BETWEEN 1 AND 64),
  name TEXT NOT NULL DEFAULT '',
  connection_id INTEGER REFERENCES flowkit_connections(id) ON DELETE SET NULL,
  parameters_json TEXT NOT NULL DEFAULT '{}',
  last_test_json TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX flowkit_steps_flow_pos ON flowkit_steps(flow_id, position);

CREATE TABLE flowkit_executions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  flow_id INTEGER NOT NULL REFERENCES flowkit_flows(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK(status IN ('queued', 'running', 'waiting', 'succeeded', 'filtered', 'failed')),
  trigger_source TEXT NOT NULL DEFAULT 'manual',
  started_at INTEGER NOT NULL,
  finished_at INTEGER,
  error TEXT
);
CREATE INDEX flowkit_executions_user ON flowkit_executions(user_id, started_at DESC);
CREATE INDEX flowkit_executions_flow ON flowkit_executions(flow_id, started_at DESC);

CREATE TABLE flowkit_execution_steps (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  execution_id INTEGER NOT NULL REFERENCES flowkit_executions(id) ON DELETE CASCADE,
  step_id INTEGER REFERENCES flowkit_steps(id) ON DELETE SET NULL,
  position INTEGER NOT NULL,
  app_key TEXT NOT NULL,
  action_key TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('running', 'succeeded', 'filtered', 'waiting', 'failed')),
  input_json TEXT,
  output_json TEXT,
  error TEXT,
  started_at INTEGER NOT NULL,
  finished_at INTEGER
);
CREATE INDEX flowkit_execution_steps_exec ON flowkit_execution_steps(execution_id, position);

CREATE TABLE flowkit_jobs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL CHECK(kind IN ('webhook_run', 'resume_flow', 'schedule_tick', 'poll_tick', 'prune_executions')),
  flow_id INTEGER REFERENCES flowkit_flows(id) ON DELETE CASCADE,
  execution_id INTEGER REFERENCES flowkit_executions(id) ON DELETE CASCADE,
  step_id INTEGER REFERENCES flowkit_steps(id) ON DELETE CASCADE,
  payload_json TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'running', 'done', 'failed')),
  attempts INTEGER NOT NULL DEFAULT 0,
  run_at INTEGER NOT NULL,
  claimed_at INTEGER,
  last_error TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX flowkit_jobs_due ON flowkit_jobs(status, run_at);
CREATE INDEX flowkit_jobs_flow_kind ON flowkit_jobs(flow_id, kind, status);

CREATE TABLE flowkit_poll_seen (
  step_id INTEGER NOT NULL REFERENCES flowkit_steps(id) ON DELETE CASCADE,
  item_key TEXT NOT NULL,
  seen_at INTEGER NOT NULL,
  PRIMARY KEY (step_id, item_key)
);

CREATE TABLE flowkit_datastore (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  key TEXT NOT NULL CHECK(length(key) BETWEEN 1 AND 120),
  value_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, key)
);
`
