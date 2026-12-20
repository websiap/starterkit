import { definePlugin, read, write, type RpcContext, type RpcOf } from '@/server/plugin'
import type {
  FolderInput,
  GroupInput,
  LibraryScope,
  OrgRole,
  PrincipalRef,
  RunStatus,
  StandaloneTaskInput,
  StartRunInput,
  UpdateRunValuesInput,
  WorkflowSaveInput,
} from './contract'
import * as alurkerja from './server'
import * as workflows from './workflows'
import * as runs from './runs'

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
  ],
  rpc: {
    // Phase 0: Org roles & groups
    alurkerjaGetMembership: read(({ sql }: RpcContext, userId: number) => alurkerja.getMembership(sql, userId)),
    alurkerjaListDirectory: read(({ sql }: RpcContext, actorId: number) => alurkerja.listDirectory(sql, actorId)),
    alurkerjaListMembers: read(({ sql }: RpcContext) => alurkerja.listMembers(sql)),
    alurkerjaSetMemberRole: write(({ sql }: RpcContext, targetUserId: number, orgRole: OrgRole) => alurkerja.setMemberRole(sql, targetUserId, orgRole)),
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
  },
  afterWrite: ({ sql }, method, result) => alurkerja.syncAfterWrite(sql, method, result),
})

export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
