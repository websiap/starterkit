import { definePlugin, read, write, type RpcContext, type RpcOf } from '@/server/plugin'
import { sessionHash } from '@/features/auth/server'
import type { ListState } from '@/features/list/contract'
import type {
  ApprovalDecisionInput,
  CommentEntityType,
  CommentInput,
  DataSetInput,
  FileUploadTarget,
  FolderInput,
  GroupInput,
  LibraryScope,
  OrgRole,
  PageSaveInput,
  PrincipalRef,
  RunStatus,
  SavedViewInput,
  StandaloneTaskInput,
  StartRunInput,
  UpdateRunValuesInput,
  WorkflowSaveInput,
} from './contract'
import * as alurkerja from './server'
import { accountKeptReason } from './accounts'
import * as workflows from './workflows'
import * as runs from './runs'
import * as pages from './pages'
import * as files from './files'
import * as datasets from './datasets'
import * as collab from './collab'
import * as reports from './reports'
import * as activity from './activity'
import * as realtime from './realtime'
import * as schedules from './schedules'
import * as links from './links'
import * as batch from './batch'
import * as apiKeys from './apikeys'
import * as telegram from './telegram'
import * as webhooks from './webhooks'
import { scheduleAlarm } from './jobs'
import { runAlarm } from './scheduler'
import type { ApiKeyInput, BatchInput, LinkInput, ScheduleInput, WebhookInput } from './contract-automation'
import { deleteUserR2Files } from './uploads'

const plugin = definePlugin({
  name: 'alurkerja',
  after: ['auth', 'settings'],
  migrations: [
    {
      name: 'alurkerja_0001_org',
      sql: `CREATE TABLE ak_memberships (
    user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    org_role TEXT NOT NULL DEFAULT 'user' CHECK(org_role IN ('admin', 'builder', 'user', 'guest')),
    updated_at INTEGER NOT NULL
  );
  CREATE TABLE ak_groups (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL COLLATE NOCASE UNIQUE CHECK(length(name) BETWEEN 1 AND 80),
    description TEXT NOT NULL DEFAULT '' CHECK(length(description) <= 300),
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE TABLE ak_group_members (
    group_id INTEGER NOT NULL REFERENCES ak_groups(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    PRIMARY KEY (group_id, user_id)
  );
  CREATE INDEX ak_group_members_user ON ak_group_members(user_id);`,
    },
    {
      name: 'alurkerja_0002_workflows',
      sql: `CREATE TABLE ak_folders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    parent_id INTEGER REFERENCES ak_folders(id) ON DELETE RESTRICT,
    scope TEXT NOT NULL CHECK(scope IN ('org', 'private')),
    owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 120),
    position INTEGER NOT NULL DEFAULT 0,
    archived_at INTEGER,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX ak_folders_parent ON ak_folders(parent_id, position);
  CREATE INDEX ak_folders_scope_owner ON ak_folders(scope, owner_id, archived_at);

  CREATE TABLE ak_workflows (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    folder_id INTEGER REFERENCES ak_folders(id) ON DELETE RESTRICT,
    scope TEXT NOT NULL CHECK(scope IN ('org', 'private')),
    owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 160),
    emoji TEXT NOT NULL DEFAULT '' CHECK(length(emoji) <= 16),
    description TEXT NOT NULL DEFAULT '' CHECK(length(description) <= 1000),
    published_version_id INTEGER,
    draft_json TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'archived')),
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX ak_workflows_folder ON ak_workflows(folder_id, status);
  CREATE INDEX ak_workflows_scope_owner ON ak_workflows(scope, owner_id, status);

  CREATE TABLE ak_workflow_versions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    workflow_id INTEGER NOT NULL REFERENCES ak_workflows(id) ON DELETE CASCADE,
    version_no INTEGER NOT NULL CHECK(version_no >= 1),
    schema_json TEXT NOT NULL,
    published_by INTEGER NOT NULL REFERENCES users(id),
    published_at INTEGER NOT NULL,
    UNIQUE(workflow_id, version_no)
  );

  CREATE TABLE ak_workflow_runs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    workflow_id INTEGER NOT NULL REFERENCES ak_workflows(id),
    version_id INTEGER NOT NULL REFERENCES ak_workflow_versions(id),
    title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 200),
    status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'completed', 'archived')),
    started_by INTEGER NOT NULL REFERENCES users(id),
    due_at INTEGER,
    completed_at INTEGER,
    values_json TEXT NOT NULL DEFAULT '{}',
    role_map_json TEXT NOT NULL DEFAULT '{}',
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX ak_workflow_runs_status_due ON ak_workflow_runs(status, due_at, created_at);
  CREATE INDEX ak_workflow_runs_workflow ON ak_workflow_runs(workflow_id, status);

  CREATE TABLE ak_task_runs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    run_id INTEGER NOT NULL REFERENCES ak_workflow_runs(id) ON DELETE CASCADE,
    task_key TEXT NOT NULL CHECK(length(task_key) BETWEEN 1 AND 64),
    position INTEGER NOT NULL,
    title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 200),
    kind TEXT NOT NULL DEFAULT 'task' CHECK(kind IN ('task', 'approval')),
    is_stop INTEGER NOT NULL DEFAULT 0 CHECK(is_stop IN (0, 1)),
    is_hidden INTEGER NOT NULL DEFAULT 0 CHECK(is_hidden IN (0, 1)),
    status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'completed', 'approved', 'rejected')),
    due_at INTEGER,
    snoozed_until INTEGER,
    subtasks_done_json TEXT NOT NULL DEFAULT '[]',
    completed_by INTEGER REFERENCES users(id),
    completed_at INTEGER,
    approval_json TEXT,
    UNIQUE(run_id, task_key)
  );
  CREATE INDEX ak_task_runs_run_pos ON ak_task_runs(run_id, position);
  CREATE INDEX ak_task_runs_status_due ON ak_task_runs(status, due_at);

  CREATE TABLE ak_task_assignees (
    task_run_id INTEGER NOT NULL REFERENCES ak_task_runs(id) ON DELETE CASCADE,
    principal_type TEXT NOT NULL CHECK(principal_type IN ('user', 'group')),
    principal_id INTEGER NOT NULL,
    PRIMARY KEY (task_run_id, principal_type, principal_id)
  );
  CREATE INDEX ak_task_assignees_lookup ON ak_task_assignees(principal_type, principal_id, task_run_id);

  CREATE TABLE ak_standalone_tasks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 200),
    body_json TEXT,
    due_at INTEGER,
    snoozed_until INTEGER,
    status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'completed')),
    created_at INTEGER NOT NULL,
    completed_at INTEGER
  );
  CREATE INDEX ak_standalone_tasks_owner ON ak_standalone_tasks(owner_id, status, due_at);`,
    },
    {
      name: 'alurkerja_0003_phase2',
      sql: `CREATE TABLE ak_approvals (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    task_run_id INTEGER NOT NULL REFERENCES ak_task_runs(id) ON DELETE CASCADE,
    run_id INTEGER NOT NULL REFERENCES ak_workflow_runs(id) ON DELETE CASCADE,
    step_order INTEGER NOT NULL CHECK(step_order >= 1),
    actor_id INTEGER NOT NULL REFERENCES users(id),
    decision TEXT NOT NULL CHECK(decision IN ('approved', 'rejected')),
    note TEXT NOT NULL DEFAULT '' CHECK(length(note) <= 2000),
    created_at INTEGER NOT NULL
  );
  CREATE INDEX ak_approvals_task ON ak_approvals(task_run_id, created_at);
  CREATE INDEX ak_approvals_run ON ak_approvals(run_id, created_at);

  CREATE TABLE ak_pages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    folder_id INTEGER REFERENCES ak_folders(id) ON DELETE RESTRICT,
    scope TEXT NOT NULL CHECK(scope IN ('org', 'private')),
    owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 160),
    current_version_no INTEGER NOT NULL DEFAULT 1 CHECK(current_version_no >= 1),
    content_json TEXT NOT NULL,
    review_cycle_days INTEGER CHECK(review_cycle_days IS NULL OR (review_cycle_days BETWEEN 7 AND 3650)),
    next_review_at INTEGER,
    status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft', 'published', 'archived')),
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX ak_pages_folder ON ak_pages(folder_id, status);
  CREATE INDEX ak_pages_scope_owner ON ak_pages(scope, owner_id, status);

  CREATE TABLE ak_page_revisions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    page_id INTEGER NOT NULL REFERENCES ak_pages(id) ON DELETE CASCADE,
    version_no INTEGER NOT NULL CHECK(version_no >= 1),
    title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 160),
    content_json TEXT NOT NULL,
    note TEXT NOT NULL DEFAULT '' CHECK(length(note) <= 300),
    created_by INTEGER NOT NULL REFERENCES users(id),
    created_at INTEGER NOT NULL,
    UNIQUE(page_id, version_no)
  );`,
    },
    {
      name: 'alurkerja_0004_phase3',
      sql: `CREATE TABLE ak_files (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    r2_key TEXT NOT NULL UNIQUE CHECK(length(r2_key) BETWEEN 1 AND 300),
    owner_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    workflow_id INTEGER REFERENCES ak_workflows(id) ON DELETE CASCADE,
    run_id INTEGER REFERENCES ak_workflow_runs(id) ON DELETE CASCADE,
    task_key TEXT CHECK(task_key IS NULL OR length(task_key) BETWEEN 1 AND 64),
    widget_key TEXT CHECK(widget_key IS NULL OR length(widget_key) BETWEEN 1 AND 64),
    filename TEXT NOT NULL CHECK(length(filename) BETWEEN 1 AND 200),
    content_type TEXT NOT NULL CHECK(length(content_type) BETWEEN 1 AND 120),
    size_bytes INTEGER NOT NULL CHECK(size_bytes >= 1),
    created_at INTEGER NOT NULL
  );
  CREATE INDEX ak_files_run ON ak_files(run_id, widget_key);
  CREATE INDEX ak_files_workflow ON ak_files(workflow_id, widget_key);
  CREATE INDEX ak_files_owner ON ak_files(owner_id);

  CREATE TABLE ak_data_sets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL COLLATE NOCASE UNIQUE CHECK(length(name) BETWEEN 1 AND 120),
    description TEXT NOT NULL DEFAULT '' CHECK(length(description) <= 500),
    columns_json TEXT NOT NULL,
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );

  CREATE TABLE ak_data_set_rows (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    data_set_id INTEGER NOT NULL REFERENCES ak_data_sets(id) ON DELETE CASCADE,
    data_json TEXT NOT NULL,
    search_text TEXT NOT NULL DEFAULT '',
    position INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX ak_data_set_rows_ds ON ak_data_set_rows(data_set_id, position, id);

  CREATE TABLE ak_comments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    entity_type TEXT NOT NULL CHECK(entity_type IN ('run', 'task_run', 'page')),
    entity_id INTEGER NOT NULL,
    author_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    body TEXT NOT NULL CHECK(length(body) BETWEEN 1 AND 4000),
    created_at INTEGER NOT NULL,
    deleted_at INTEGER
  );
  CREATE INDEX ak_comments_entity ON ak_comments(entity_type, entity_id, created_at);

  CREATE TABLE ak_notifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK(length(kind) BETWEEN 1 AND 40),
    title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 240),
    href TEXT NOT NULL DEFAULT '' CHECK(length(href) <= 300),
    read_at INTEGER,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX ak_notifications_user ON ak_notifications(user_id, read_at, created_at DESC);

  CREATE TABLE ak_saved_views (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    scope TEXT NOT NULL CHECK(scope IN ('org', 'private')),
    name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 120),
    query_string TEXT NOT NULL DEFAULT '' CHECK(length(query_string) <= 2000),
    columns_json TEXT NOT NULL DEFAULT '[]',
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX ak_saved_views_scope ON ak_saved_views(scope, owner_id);

  CREATE TABLE ak_activity_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    actor_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    actor_label TEXT NOT NULL CHECK(length(actor_label) BETWEEN 1 AND 160),
    action TEXT NOT NULL CHECK(length(action) BETWEEN 1 AND 80),
    entity_type TEXT NOT NULL CHECK(length(entity_type) BETWEEN 1 AND 40),
    entity_id INTEGER,
    summary TEXT NOT NULL CHECK(length(summary) BETWEEN 1 AND 400),
    meta_json TEXT NOT NULL DEFAULT '{}',
    created_at INTEGER NOT NULL
  );
  CREATE INDEX ak_activity_log_created ON ak_activity_log(created_at DESC, id DESC);
  CREATE INDEX ak_activity_log_entity ON ak_activity_log(entity_type, entity_id);
  CREATE INDEX ak_activity_log_action ON ak_activity_log(action);`,
    },
    {
      name: 'alurkerja_0005_phase5',
      sql: `CREATE TABLE ak_jobs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL CHECK(length(kind) BETWEEN 1 AND 40),
    ref_id INTEGER NOT NULL DEFAULT 0,
    payload_json TEXT NOT NULL DEFAULT '{}',
    run_at INTEGER NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    last_error TEXT,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX ak_jobs_due ON ak_jobs(run_at);
  CREATE UNIQUE INDEX ak_jobs_ref ON ak_jobs(kind, ref_id) WHERE ref_id > 0;

  CREATE TABLE ak_schedules (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    workflow_id INTEGER NOT NULL REFERENCES ak_workflows(id) ON DELETE CASCADE,
    owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title TEXT NOT NULL DEFAULT '' CHECK(length(title) <= 160),
    role_map_json TEXT NOT NULL DEFAULT '{}',
    rule_json TEXT NOT NULL,
    active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0, 1)),
    last_run_at INTEGER,
    last_run_id INTEGER REFERENCES ak_workflow_runs(id) ON DELETE SET NULL,
    last_error TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX ak_schedules_workflow ON ak_schedules(workflow_id);

  CREATE TABLE ak_share_links (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL CHECK(kind IN ('form', 'hook', 'task')),
    label TEXT NOT NULL DEFAULT '' CHECK(length(label) <= 120),
    workflow_id INTEGER NOT NULL REFERENCES ak_workflows(id) ON DELETE CASCADE,
    run_id INTEGER REFERENCES ak_workflow_runs(id) ON DELETE CASCADE,
    task_key TEXT CHECK(task_key IS NULL OR length(task_key) BETWEEN 1 AND 64),
    token_hash TEXT NOT NULL UNIQUE CHECK(length(token_hash) = 64),
    created_by INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL,
    expires_at INTEGER,
    revoked_at INTEGER,
    use_count INTEGER NOT NULL DEFAULT 0,
    last_used_at INTEGER,
    CHECK((kind = 'task') = (run_id IS NOT NULL AND task_key IS NOT NULL))
  );
  CREATE INDEX ak_share_links_workflow ON ak_share_links(workflow_id, kind);
  CREATE INDEX ak_share_links_run ON ak_share_links(run_id) WHERE run_id IS NOT NULL;

  CREATE TABLE ak_rate_limits (
    key TEXT PRIMARY KEY,
    count INTEGER NOT NULL,
    reset_at INTEGER NOT NULL
  );
  CREATE INDEX ak_rate_limits_reset ON ak_rate_limits(reset_at);

  CREATE TABLE ak_api_keys (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 80),
    key_hash TEXT NOT NULL UNIQUE CHECK(length(key_hash) = 64),
    prefix TEXT NOT NULL,
    scopes TEXT NOT NULL CHECK(scopes IN ('read', 'read write')),
    created_by INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL,
    last_used_at INTEGER,
    revoked_at INTEGER
  );

  CREATE TABLE ak_webhooks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 80),
    url TEXT NOT NULL CHECK(length(url) BETWEEN 1 AND 2000),
    secret_enc TEXT NOT NULL,
    events_json TEXT NOT NULL,
    active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0, 1)),
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE TABLE ak_webhook_deliveries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    webhook_id INTEGER NOT NULL REFERENCES ak_webhooks(id) ON DELETE CASCADE,
    event TEXT NOT NULL CHECK(length(event) BETWEEN 1 AND 40),
    body TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'sent', 'failed')),
    attempts INTEGER NOT NULL DEFAULT 0,
    response_status INTEGER,
    last_error TEXT,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX ak_webhook_deliveries_webhook ON ak_webhook_deliveries(webhook_id, id);
  CREATE INDEX ak_webhook_deliveries_created ON ak_webhook_deliveries(created_at);

  -- The date a notice was sent for. What was already due before this version is not told again.
  ALTER TABLE ak_task_runs ADD COLUMN soon_notified_due INTEGER;
  ALTER TABLE ak_task_runs ADD COLUMN overdue_notified_due INTEGER;
  ALTER TABLE ak_standalone_tasks ADD COLUMN soon_notified_due INTEGER;
  ALTER TABLE ak_standalone_tasks ADD COLUMN overdue_notified_due INTEGER;
  ALTER TABLE ak_pages ADD COLUMN review_notified_for INTEGER;
  UPDATE ak_task_runs SET soon_notified_due = due_at, overdue_notified_due = due_at WHERE due_at <= unixepoch() * 1000;
  UPDATE ak_standalone_tasks SET soon_notified_due = due_at, overdue_notified_due = due_at WHERE due_at <= unixepoch() * 1000;
  UPDATE ak_pages SET review_notified_for = next_review_at WHERE next_review_at <= unixepoch() * 1000;

  -- Only rows still to be told about: the next reminder is the first row of each index (reminders.ts).
  CREATE INDEX ak_task_runs_soon ON ak_task_runs(due_at)
    WHERE status = 'pending' AND is_hidden = 0 AND due_at IS NOT NULL AND soon_notified_due IS NOT due_at;
  CREATE INDEX ak_task_runs_overdue ON ak_task_runs(due_at)
    WHERE status = 'pending' AND is_hidden = 0 AND due_at IS NOT NULL AND overdue_notified_due IS NOT due_at;
  CREATE INDEX ak_task_runs_snoozed ON ak_task_runs(snoozed_until) WHERE snoozed_until IS NOT NULL;
  CREATE INDEX ak_standalone_tasks_soon ON ak_standalone_tasks(due_at)
    WHERE status = 'pending' AND due_at IS NOT NULL AND soon_notified_due IS NOT due_at;
  CREATE INDEX ak_standalone_tasks_overdue ON ak_standalone_tasks(due_at)
    WHERE status = 'pending' AND due_at IS NOT NULL AND overdue_notified_due IS NOT due_at;
  CREATE INDEX ak_standalone_tasks_snoozed ON ak_standalone_tasks(snoozed_until) WHERE snoozed_until IS NOT NULL;
  CREATE INDEX ak_pages_review ON ak_pages(next_review_at)
    WHERE status = 'published' AND next_review_at IS NOT NULL AND review_notified_for IS NOT next_review_at;`,
    },
    {
      name: 'alurkerja_0006_telegram',
      sql: `CREATE TABLE ak_telegram_bot (
    id INTEGER PRIMARY KEY CHECK(id = 1),
    bot_id TEXT NOT NULL,
    username TEXT NOT NULL,
    token_enc TEXT NOT NULL,
    origin TEXT NOT NULL,
    last_error TEXT,
    last_error_at INTEGER,
    updated_at INTEGER NOT NULL
  );
  CREATE TABLE ak_telegram_links (
    user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    chat_id TEXT NOT NULL,
    name TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE ak_telegram_codes (
    user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    code_hash TEXT NOT NULL UNIQUE CHECK(length(code_hash) = 64),
    expires_at INTEGER NOT NULL
  );`,
    },
    {
      // An account that made something for the organization cannot be deleted, only deactivated: the cascades above would
      // take its workflows, pages, comments, schedules, and links along. A trigger instead of new foreign keys, because
      // that needs these tables rebuilt, and dropping the old ones would itself cascade. The message is what the starter
      // looks for (`removeAccount`, features/auth/server.ts). Still deleted with an account: its notifications, Telegram
      // chat, API keys, group memberships, personal tasks, and private report views.
      name: 'alurkerja_0007_keep_work',
      sql: `CREATE TRIGGER ak_users_keep_work BEFORE DELETE ON users
  WHEN EXISTS (SELECT 1 FROM ak_folders WHERE owner_id = OLD.id)
    OR EXISTS (SELECT 1 FROM ak_workflows WHERE owner_id = OLD.id)
    OR EXISTS (SELECT 1 FROM ak_pages WHERE owner_id = OLD.id)
    OR EXISTS (SELECT 1 FROM ak_comments WHERE author_id = OLD.id)
    OR EXISTS (SELECT 1 FROM ak_schedules WHERE owner_id = OLD.id)
    OR EXISTS (SELECT 1 FROM ak_share_links WHERE created_by = OLD.id)
    OR EXISTS (SELECT 1 FROM ak_saved_views WHERE owner_id = OLD.id AND scope = 'org')
    OR EXISTS (SELECT 1 FROM ak_files WHERE owner_id = OLD.id)
    OR EXISTS (SELECT 1 FROM ak_data_sets WHERE created_by = OLD.id)
  BEGIN
    SELECT RAISE(ABORT, 'FOREIGN KEY constraint failed: the account has work in AlurKerja');
  END;`,
    },
  ],
  rowlessTables: ['ak_rate_limits', 'ak_telegram_codes'],
  // The REST API: routes/api/v1 check an API key, the token of an incoming trigger, or Telegram's secret
  // instead of a session.
  serverApi: { prefix: '/api/v1', error: (c) => c.json({ error: 'Terjadi kesalahan di server.' }, 500) },
  rpc: {
    // Phase 0: Org roles & groups
    alurkerjaGetMembership: read(({ sql }: RpcContext, userId: number) => alurkerja.getMembership(sql, userId)),
    alurkerjaAccountKeptReason: read(({ sql }: RpcContext, userId: number) => accountKeptReason(sql, userId)),
    alurkerjaListDirectory: read(({ sql }: RpcContext, actorId: number) => alurkerja.listDirectory(sql, actorId)),
    alurkerjaListMembers: read(({ sql }: RpcContext) => alurkerja.listMembers(sql)),
    alurkerjaSetMemberRole: write(({ storage, env }: RpcContext, token: string | null, targetUserId: number, orgRole: OrgRole, password?: unknown) => alurkerja.setMemberRole(storage, env.AUTH_PEPPER, token, targetUserId, orgRole, password)),
    alurkerjaListGroups: read(({ sql }: RpcContext) => alurkerja.listGroups(sql)),
    alurkerjaSaveGroup: write(({ sql }: RpcContext, input: GroupInput, id?: number) => alurkerja.saveGroup(sql, input, id)),
    alurkerjaDeleteGroup: write(({ sql }: RpcContext, id: number) => alurkerja.deleteGroup(sql, id)),

    // Phase 1: Library, Folders & Workflows
    alurkerjaListLibrary: read(({ sql }: RpcContext, actorId: number, options?: { scope?: LibraryScope; includeArchived?: boolean; search?: string }) =>
      workflows.listLibrary(sql, actorId, options)),
    alurkerjaSaveFolder: write(({ sql }: RpcContext, actorId: number, input: FolderInput, id?: number) =>
      workflows.saveFolder(sql, actorId, input, id)),
    alurkerjaDeleteFolder: write(({ sql }: RpcContext, actorId: number, id: number) =>
      workflows.deleteFolder(sql, actorId, id)),
    alurkerjaGetWorkflow: read(({ sql }: RpcContext, actorId: number, id: number) =>
      workflows.getWorkflow(sql, actorId, id)),
    alurkerjaSaveWorkflow: write(({ sql }: RpcContext, actorId: number, input: WorkflowSaveInput, id?: number) =>
      workflows.saveWorkflow(sql, actorId, input, id)),
    alurkerjaArchiveWorkflow: write(({ sql }: RpcContext, actorId: number, id: number, archived: boolean) =>
      workflows.archiveWorkflow(sql, actorId, id, archived)),
    alurkerjaPublishWorkflow: write(({ sql }: RpcContext, actorId: number, id: number) =>
      workflows.publishWorkflow(sql, actorId, id)),

    // Phase 1: Runs, Task Runs & My Work
    alurkerjaStartRun: write(({ sql }: RpcContext, actorId: number, input: StartRunInput, now?: number) =>
      runs.startRun(sql, actorId, input, now)),
    alurkerjaListRuns: read(({ sql }: RpcContext, actorId: number, options?: { status?: RunStatus; workflowId?: number; mine?: boolean }) =>
      runs.listRuns(sql, actorId, options)),
    alurkerjaGetRun: read(({ sql }: RpcContext, actorId: number, runId: number) =>
      runs.getRun(sql, actorId, runId)),
    alurkerjaUpdateRunValues: write(({ sql }: RpcContext, actorId: number, runId: number, input: UpdateRunValuesInput, now?: number) =>
      runs.updateRunValues(sql, actorId, runId, input, now)),
    alurkerjaCompleteTask: write(({ sql }: RpcContext, actorId: number, runId: number, taskKey: string, now?: number) =>
      runs.completeTask(sql, actorId, runId, taskKey, now)),
    alurkerjaReopenTask: write(({ sql }: RpcContext, actorId: number, runId: number, taskKey: string, now?: number) =>
      runs.reopenTask(sql, actorId, runId, taskKey, now)),
    alurkerjaReassignTask: write(({ sql }: RpcContext, actorId: number, runId: number, taskKey: string, assignees: PrincipalRef[], now?: number) =>
      runs.reassignTask(sql, actorId, runId, taskKey, assignees, now)),
    alurkerjaMyWork: read(({ sql }: RpcContext, actorId: number, options?: { workflowId?: number }, now?: number) =>
      runs.myWork(sql, actorId, options, now)),
    alurkerjaSaveStandaloneTask: write(({ sql }: RpcContext, actorId: number, input: StandaloneTaskInput, id?: number, now?: number) =>
      runs.saveStandaloneTask(sql, actorId, input, id, now)),
    alurkerjaDeleteStandaloneTask: write(({ sql }: RpcContext, actorId: number, id: number) =>
      runs.deleteStandaloneTask(sql, actorId, id)),

    alurkerjaSnoozeTask: write(({ sql }: RpcContext, actorId: number, runId: number, taskKey: string, date: string | null, now?: number) =>
      runs.snoozeTask(sql, actorId, runId, taskKey, date, now)),

    // Phase 2: Approvals & SOP Pages
    alurkerjaDecideApproval: write(({ sql }: RpcContext, actorId: number, runId: number, taskKey: string, input: ApprovalDecisionInput, now?: number) =>
      runs.decideApproval(sql, actorId, runId, taskKey, input, now)),
    alurkerjaResetApproval: write(({ sql }: RpcContext, actorId: number, runId: number, taskKey: string, now?: number) =>
      runs.resetApproval(sql, actorId, runId, taskKey, now)),
    alurkerjaListPages: read(({ sql }: RpcContext, actorId: number, options?: { scope?: LibraryScope; includeArchived?: boolean; search?: string }) =>
      pages.listPages(sql, actorId, options)),
    alurkerjaGetPage: read(({ sql }: RpcContext, actorId: number, id: number) =>
      pages.getPage(sql, actorId, id)),
    alurkerjaSavePage: write(({ sql }: RpcContext, actorId: number, input: PageSaveInput, id?: number, now?: number) =>
      pages.savePage(sql, actorId, input, id, now)),
    alurkerjaPublishPage: write(({ sql }: RpcContext, actorId: number, id: number, now?: number) =>
      pages.publishPage(sql, actorId, id, now)),
    alurkerjaArchivePage: write(({ sql }: RpcContext, actorId: number, id: number, archived: boolean, now?: number) =>
      pages.archivePage(sql, actorId, id, archived, now)),
    alurkerjaListPageRevisions: read(({ sql }: RpcContext, actorId: number, pageId: number) =>
      pages.listPageRevisions(sql, actorId, pageId)),
    alurkerjaRestorePageRevision: write(({ sql }: RpcContext, actorId: number, pageId: number, versionNo: number, now?: number) =>
      pages.restorePageRevision(sql, actorId, pageId, versionNo, now)),

    // Phase 3: Files (R2 metadata & access)
    alurkerjaPrepareFileUpload: read(({ sql }: RpcContext, actorId: number, target: FileUploadTarget) =>
      files.prepareFileUpload(sql, actorId, target)),
    alurkerjaRecordUploadedFile: write(({ sql }: RpcContext, actorId: number, target: FileUploadTarget, meta: { r2Key: string; filename: string; contentType: string; sizeBytes: number }, now?: number) =>
      files.recordUploadedFile(sql, actorId, target, meta, now)),
    alurkerjaGetFileAccess: read(({ sql }: RpcContext, actorId: number, fileId: number) =>
      files.getFileAccess(sql, actorId, fileId)),
    alurkerjaDeleteFile: write(({ sql }: RpcContext, actorId: number, fileId: number, field?: { runId: number; widgetKey: string }) =>
      files.deleteFile(sql, actorId, fileId, field)),
    alurkerjaCleanupDeletedUserFiles: write(({ sql }: RpcContext, userId: number) =>
      files.cleanupDeletedUserFiles(sql, userId)),

    // Phase 3: Data Sets
    alurkerjaListDataSets: read(({ sql }: RpcContext, actorId: number) =>
      datasets.listDataSets(sql, actorId)),
    alurkerjaGetDataSet: read(({ sql }: RpcContext, actorId: number, id: number, options?: { search?: string; limit?: number }) =>
      datasets.getDataSet(sql, actorId, id, options)),
    alurkerjaSaveDataSet: write(({ sql }: RpcContext, actorId: number, input: DataSetInput, id?: number, now?: number) =>
      datasets.saveDataSet(sql, actorId, input, id, now)),
    alurkerjaDeleteDataSet: write(({ sql }: RpcContext, actorId: number, id: number, now?: number) =>
      datasets.deleteDataSet(sql, actorId, id, now)),
    alurkerjaSaveDataSetRow: write(({ sql }: RpcContext, actorId: number, dataSetId: number, rawData: Record<string, unknown>, rowId?: number, now?: number) =>
      datasets.saveDataSetRow(sql, actorId, dataSetId, rawData, rowId, now)),
    alurkerjaDeleteDataSetRow: write(({ sql }: RpcContext, actorId: number, dataSetId: number, rowId: number, now?: number) =>
      datasets.deleteDataSetRow(sql, actorId, dataSetId, rowId, now)),
    alurkerjaPreviewDataSetImport: read(({ sql }: RpcContext, actorId: number, dataSetId: number, records: Record<string, unknown>[]) =>
      datasets.previewDataSetImport(sql, actorId, dataSetId, records)),
    alurkerjaCommitDataSetImport: write(({ sql }: RpcContext, actorId: number, dataSetId: number, records: Record<string, unknown>[], now?: number) =>
      datasets.commitDataSetImport(sql, actorId, dataSetId, records, now)),

    // Phase 3: Comments, Notifications & Global Search
    alurkerjaListComments: read(({ sql }: RpcContext, actorId: number, entityType: CommentEntityType, entityId: number) =>
      collab.listComments(sql, actorId, entityType, entityId)),
    alurkerjaAddComment: write(({ sql }: RpcContext, actorId: number, input: CommentInput, now?: number) =>
      collab.addComment(sql, actorId, input, now)),
    alurkerjaDeleteComment: write(({ sql }: RpcContext, actorId: number, commentId: number, now?: number) =>
      collab.deleteComment(sql, actorId, commentId, now)),
    alurkerjaListNotifications: read(({ sql }: RpcContext, actorId: number) =>
      collab.listNotifications(sql, actorId)),
    alurkerjaMarkNotificationsRead: write(({ sql }: RpcContext, actorId: number, notificationId?: number, now?: number) =>
      collab.markNotificationsRead(sql, actorId, notificationId, now)),
    alurkerjaGlobalSearch: read(({ sql }: RpcContext, actorId: number, query: string) =>
      collab.globalSearch(sql, actorId, query)),

    // Phase 3: Reports, Saved Views & Activity Log
    alurkerjaListReportRuns: read(({ sql }: RpcContext, actorId: number, state: ListState, extra: reports.ReportExtra, now?: number) =>
      reports.listReportRuns(sql, actorId, state, extra, now)),
    alurkerjaExportReportRuns: read(({ sql }: RpcContext, actorId: number, state: ListState, extra: reports.ReportExtra, now?: number) =>
      reports.exportReportRuns(sql, actorId, state, extra, now)),
    alurkerjaGetWorkflowReportFields: read(({ sql }: RpcContext, actorId: number, workflowId: number) =>
      reports.getWorkflowReportFields(sql, actorId, workflowId)),
    alurkerjaListSavedViews: read(({ sql }: RpcContext, actorId: number) =>
      reports.listSavedViews(sql, actorId)),
    alurkerjaSaveSavedView: write(({ sql }: RpcContext, actorId: number, input: SavedViewInput, id?: number, now?: number) =>
      reports.saveSavedView(sql, actorId, input, id, now)),
    alurkerjaDeleteSavedView: write(({ sql }: RpcContext, actorId: number, id: number, now?: number) =>
      reports.deleteSavedView(sql, actorId, id, now)),
    alurkerjaListActivityLog: read(({ sql }: RpcContext, state: ListState) =>
      activity.listActivityLog(sql, state)),

    // Phase 4: MCP (tools.ts)
    alurkerjaMcpAccess: read(({ sql }: RpcContext, actorId: number) => alurkerja.checkMcpAccess(sql, actorId)),

    // Phase 5: Schedules, Run Multiple, public links & email
    alurkerjaListSchedules: read(({ sql }: RpcContext, actorId: number) => schedules.listSchedules(sql, actorId)),
    alurkerjaSaveSchedule: write(({ sql }: RpcContext, actorId: number, input: ScheduleInput, id: number | null, now = Date.now()) =>
      schedules.saveSchedule(sql, actorId, input, id, now)),
    alurkerjaDeleteSchedule: write(({ sql }: RpcContext, actorId: number, id: number, now = Date.now()) =>
      schedules.deleteSchedule(sql, actorId, id, now)),
    alurkerjaPreviewBatch: read(({ sql }: RpcContext, actorId: number, input: BatchInput) => batch.previewBatch(sql, actorId, input)),
    alurkerjaStartBatch: write(({ sql }: RpcContext, actorId: number, input: BatchInput, now = Date.now()) =>
      batch.startBatch(sql, actorId, input, now)),
    alurkerjaListLinks: read(({ sql }: RpcContext, actorId: number, runId: number | null) => links.listLinks(sql, actorId, runId)),
    alurkerjaCreateLink: write(({ sql }: RpcContext, actorId: number, input: LinkInput, tokenHash: string, now = Date.now()) =>
      links.createLink(sql, actorId, input, tokenHash, now)),
    alurkerjaRevokeLink: write(({ sql }: RpcContext, actorId: number, id: number, now = Date.now()) => links.revokeLink(sql, actorId, id, now)),
    alurkerjaReadPublicForm: read(({ sql }: RpcContext, tokenHash: string, now = Date.now()) => links.readPublicForm(sql, tokenHash, now)),
    alurkerjaSubmitPublicForm: write(({ storage }: RpcContext, tokenHash: string, input: links.Submission, now = Date.now()) =>
      links.submitPublicForm(storage, tokenHash, input, now)),
    alurkerjaRunHook: write(({ sql }: RpcContext, tokenHash: string, body: Record<string, unknown>, now = Date.now()) =>
      links.runHook(sql, tokenHash, body, now)),
    alurkerjaSendTaskEmail: write(({ sql }: RpcContext, actorId: number, runId: number, taskKey: string, widgetKey: string, now = Date.now()) =>
      runs.sendTaskEmail(sql, actorId, runId, taskKey, widgetKey, now)),

    // Phase 5: API keys & webhooks (admin routes)
    alurkerjaListApiKeys: read(({ sql }: RpcContext) => apiKeys.listApiKeys(sql)),
    alurkerjaCreateApiKey: write(({ sql }: RpcContext, actorId: number, input: ApiKeyInput, secret: { hash: string; prefix: string }, now = Date.now()) =>
      apiKeys.createApiKey(sql, actorId, input, secret, now)),
    alurkerjaRevokeApiKey: write(({ sql }: RpcContext, actorId: number, id: number, now = Date.now()) => apiKeys.revokeApiKey(sql, actorId, id, now)),
    alurkerjaCheckApiKey: read(({ sql }: RpcContext, hash: string, now = Date.now()) => apiKeys.checkApiKey(sql, hash, now)),
    alurkerjaTouchApiKey: write(({ sql }: RpcContext, id: number, now = Date.now()) => apiKeys.touchApiKey(sql, id, now)),
    alurkerjaListWebhooks: read(({ sql }: RpcContext) => webhooks.listWebhooks(sql)),
    alurkerjaSaveWebhook: write(({ sql }: RpcContext, actorId: number, input: WebhookInput, target: { id: number } | { secret: string }, now = Date.now()) =>
      webhooks.saveWebhook(sql, actorId, input, target, now)),
    alurkerjaDeleteWebhook: write(({ sql }: RpcContext, actorId: number, id: number, now = Date.now()) => webhooks.deleteWebhook(sql, actorId, id, now)),
    alurkerjaPingWebhook: write(({ sql }: RpcContext, id: number, now = Date.now()) => webhooks.pingWebhook(sql, id, now)),
    alurkerjaListDeliveries: read(({ sql }: RpcContext, webhookId: number) => webhooks.listDeliveries(sql, webhookId)),

    // Phase 6: Telegram
    alurkerjaGetTelegramBot: read(({ sql }: RpcContext) => telegram.getBot(sql)),
    alurkerjaSaveTelegramBot: write(({ sql }: RpcContext, actorId: number, input: telegram.BotInput, now = Date.now()) => telegram.saveBot(sql, actorId, input, now)),
    alurkerjaDeleteTelegramBot: write(({ sql }: RpcContext, actorId: number, now = Date.now()) => telegram.deleteBot(sql, actorId, now)),
    alurkerjaStartTelegramLink: write(({ sql }: RpcContext, actorId: number, codeHash: string, now = Date.now()) => telegram.startLink(sql, actorId, codeHash, now)),
    alurkerjaFinishTelegramLink: write(({ sql }: RpcContext, codeHash: string, chat: { id: string; name: string }, now = Date.now()) =>
      telegram.finishLink(sql, codeHash, chat, now)),
    alurkerjaUnlinkTelegram: write(({ sql }: RpcContext, actorId: number) => telegram.unlinkUser(sql, actorId)),
    alurkerjaUnlinkTelegramChat: write(({ sql }: RpcContext, chatId: string) => telegram.unlinkChat(sql, chatId)),
  },
  // WebSocket Hibernation hooks: auto-respond to 'ping' and never write inside socket handlers.
  init: ({ state }) => state.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong')),
  fetch: async ({ state, sql }, request) => {
    if (!request?.url || new URL(request.url).pathname !== realtime.LIVE_PATH) return null
    return realtime.connect(state, sql, await sessionHash(request.headers.get('X-Session-Token')))
  },
  webSocketMessage: ({ sql }, socket) => realtime.receive(sql, socket),
  webSocketClose: (_ctx, socket, code) => {
    try {
      socket.close(code === 1005 || code === 1006 ? 1000 : code)
    } catch {
      // ignore
    }
  },
  webSocketError: (_ctx, socket) => {
    try {
      socket.close(1011, 'Koneksi berakhir')
    } catch {
      // ignore
    }
  },
  alarm: (ctx) => runAlarm(ctx),
  afterWrite: ({ sql, state, storage }, method, result) => {
    alurkerja.syncAfterWrite(sql, method, result)
    if (method === 'saveSettings') schedules.rescheduleAll(sql, Date.now())
    scheduleAlarm(storage)
    realtime.flush(state, sql, !method.startsWith('alurkerja'))
  },
  userDeleted: (env, userId) => deleteUserR2Files(env, userId),
})

export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
