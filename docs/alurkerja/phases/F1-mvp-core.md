# F1 MVP core: Library, Workflow Builder v1, Runs & Tugas Saya

Goal: Teams can organize folders & SOP workflows in Library, build and publish immutable workflow versions, execute checklists with Stop Tasks, role assignments, and timezone-aware dynamic due dates, and work through assigned and personal tasks in `Tugas Saya` (`/app`).

Status: done 2026-12-20 (`TC-02`–`TC-05` passing, Worker 291 KB gzipped, desktop 1280px & mobile 360px verified).

## Data

Migration `alurkerja_0002_workflows` (plugin `alurkerja`, `after: ['auth', 'settings']`):

```sql
CREATE TABLE ak_folders (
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
CREATE INDEX ak_standalone_tasks_owner ON ak_standalone_tasks(owner_id, status, due_at);
```

### `schema_json` / `draft_json` v1 contract

Stored as validated JSON (parsed and sanitized in pure TypeScript `contract.ts` — never importing TipTap/ProseMirror into server/Worker code):

```ts
type WorkflowSchemaV1 = {
  schemaVersion: 1
  roleSlots: Array<{
    key: string                 // immutable slug e.g. 'hr_pic'
    label: string
    defaultAssignee?: { type: 'user' | 'group'; id: number } | null
  }>
  runDueRule?: DueDateRule | null
  tasks: Array<{
    key: string                 // immutable id e.g. 't_1' or nanoid
    title: string
    kind: 'task' | 'approval'   // Phase 1 creates 'task'; 'approval' activated in Phase 2
    isStop: boolean
    roleSlotKey?: string | null
    defaultAssignees?: Array<{ type: 'user' | 'group'; id: number }>
    dueRule?: DueDateRule | null
    widgets: WorkflowWidgetV1[]
  }>
  rules: unknown[]              // reserved for Phase 2 Conditional Logic AST (empty array in Phase 1)
}

type DueDateRule = {
  anchor: 'run_start' | 'task_completed' | 'date_field'
  anchorKey?: string            // task_key or field_key when anchor !== 'run_start'
  offsetValue: number           // integer (-365..365)
  offsetUnit: 'hours' | 'days' | 'business_days'
}
```

Widgets in Phase 1 (5 content + 10 form fields):
- Content (`kind: 'content'`): `text` (TipTap JSON doc validated by pure-TS allowlist), `image` (`https://` URL + alt), `video` (`https://` URL), `subtasks` (array of `{ key, label }`), `embed` (HTTPS URL on allowlisted host list).
- Form fields (`kind: 'field'`): `short_text`, `long_text`, `email`, `website`, `date` (ISO `YYYY-MM-DD`), `numbers`, `dropdown` (static options; Data Set lookup added in Phase 3), `multi_choice`, `user`, `hidden`.
- Every form field has an immutable `key` matching `/^[a-z][a-z0-9_]{0,47}$/`, unique across the entire workflow.

## Rules

All access rules run in `server.ts` inside `AlurkerjaDb` (unpermitted records return `404`):

- **Visibility (`SPEC §2`):**
  - `admin` sees all `org` and `private` items and runs.
  - `builder` sees `org` library (active/draft/published), own `private` library, and runs they started or are assigned to (directly or via group in `ak_task_assignees`).
  - `user` sees `org` **published** workflows, own `private` library, and runs they started or are assigned to.
  - `guest` gets `404` on Library/Folder/Workflow endpoints and cannot start runs; sees only runs/task runs where they (or their group) appear in `ak_task_assignees`.
- **Folders (`SPEC §4.2`):**
  - Only `admin` / `builder` may create/edit/delete `org` folders; `builder` / `user` may manage their own `private` folders.
  - Subfolder must match parent's `scope` and (if `private`) `owner_id`.
  - Moving a folder into itself or a descendant fails with `400` `"Folder tidak dapat dipindahkan ke dalam dirinya sendiri."`.
  - Deleting a folder that still has child folders or workflows fails with `400` `"Folder masih berisi item. Pindahkan atau hapus isinya terlebih dahulu."`.
- **Workflow Builder & Publish (`SPEC §4.3`):**
  - Only `admin` / `builder` may edit/publish `org` workflows; owners may edit/publish their own `private` workflows.
  - Duplicate or invalid field key fails with `400` `"Kunci field duplikat atau tidak valid."`.
  - Publishing a workflow with zero tasks fails with `400` `"Tambahkan minimal satu tugas sebelum menerbitkan alur kerja."`.
  - Publish inserts an immutable `ak_workflow_versions` row (`version_no = max + 1`) and updates `ak_workflows.published_version_id`. Active runs keep their pinned `version_id`.
- **Runner, Stop Task, Reopen & Dynamic Due Dates (`SPEC §4.4`):**
  - Starting a run requires `published_version_id IS NOT NULL`, else `400` `"Terbitkan alur kerja terlebih dahulu sebelum dijalankan."`.
  - `guest` cannot start runs (`403` `"Tamu tidak dapat memulai eksekusi baru."`).
  - Completing a task below an incomplete visible Stop Task fails with `400` `"Selesaikan tugas penghenti di atas terlebih dahulu."`.
  - Missing required form fields on that task fails with `400` `"Isi semua field wajib sebelum menyelesaikan tugas."`.
  - When all visible tasks are `completed`/`approved`, set `ak_workflow_runs.status = 'completed'`, `completed_at = now`.
  - Reopening a completed task sets `task_run.status = 'pending'`, `completed_by = NULL`, `completed_at = NULL`, and if the run was `completed`, sets `ak_workflow_runs.status = 'active'`, `completed_at = NULL`.
  - Dynamic due dates (`hours`, `days`, `business_days`) evaluate weekend skipping (Saturday/Sunday) in `alurkerja.timezone`. Completing a task recalculates due dates of pending tasks anchored on `task_completed` for that `task_key`; updating a `date` field recalculates pending tasks anchored on `date_field` for that `field_key`.
- **Tugas Saya (`/app`, `SPEC §4.5`):**
  - Queries `ak_task_runs` joined via `ak_task_assignees` (for `userId` and user's `groupIds`) + `ak_standalone_tasks` owned by `userId`.
  - Groups items into buckets (`overdue`, `today`, `this_week`, `upcoming`, `no_due`) computed in `alurkerja.timezone`.

## Db methods

| Method | Kind | Does |
|---|---|---|
| `alurkerjaListLibrary` | read | List visible folders & workflows (`scope`, `folderId`, search) |
| `alurkerjaSaveFolder` | write | Create/update/move folder (validates scope, owner, no cycle) |
| `alurkerjaDeleteFolder` | write | Delete empty folder or reject if non-empty |
| `alurkerjaGetWorkflow` | read | Load workflow draft + latest published version metadata |
| `alurkerjaSaveWorkflow` | write | Create workflow or update metadata/draft JSON (validates `schemaVersion: 1` & field keys) |
| `alurkerjaArchiveWorkflow` | write | Archive/unarchive workflow |
| `alurkerjaPublishWorkflow` | write | Create immutable `ak_workflow_versions` snapshot & update `published_version_id` |
| `alurkerjaStartRun` | write | Start run pinned to `published_version_id`, materialize `ak_task_runs`, `ak_task_assignees`, initial due dates |
| `alurkerjaListRuns` | read | List visible runs (filter by status/workflow/mine) |
| `alurkerjaGetRun` | read | Load pinned version schema, run values, task runs, assignees |
| `alurkerjaUpdateRunValues` | write | Validate & merge form field values / subtask ticks; recalc `date_field` due dates |
| `alurkerjaCompleteTask` | write | Enforce Stop Task & required fields, complete task, recalc `task_completed` due dates, close run if done |
| `alurkerjaReopenTask` | write | Reopen completed task and revert completed run to `active` |
| `alurkerjaReassignTask` | write | Update `ak_task_assignees` for a task run |
| `alurkerjaMyWork` | read | Assigned pending task runs + personal standalone tasks for current user |
| `alurkerjaSaveStandaloneTask` | write | Create/update/toggle/delete personal ad-hoc task |

## Screens

- `/app` — `Tugas Saya` (replaces Phase 0 placeholder `Home.tsx`; reference: [`../prototypes/app-my-work.html`](../prototypes/app-my-work.html)).
- `/app/library` — `Pustaka` (folders + workflows + start run dialog; hidden from `guest`; reference: [`../prototypes/app-library.html`](../prototypes/app-library.html)).
- `/app/workflows/:id` — `Editor Alur Kerja` (task list, widgets/fields editor, role slots, due rules, Publish; hidden from `guest`; reference: [`../prototypes/app-builder.html`](../prototypes/app-builder.html)).
- `/app/runs` & `/app/runs/:id` — `Eksekusi` (checklist runner, Stop Task indicators, form fields, subtasks, due dates; reference: [`../prototypes/app-run.html`](../prototypes/app-run.html)).

## Steps

1. [x] Add migration `alurkerja_0002_workflows` in `plugin.ts` and `schemaVersion: 1` + pure-TS TipTap JSON validator + timezone due-date calculator in `contract.ts` / `dates.ts`.
2. [x] Implement Library & Folder RPC methods + routes (`/api/alurkerja/library`, `/api/alurkerja/folders/*`, `/api/alurkerja/workflows/*`) and tests (`TC-02`, `TC-03`).
3. [x] Implement Runner, Stop Task, Reopen, Role Assignments (`ak_task_assignees`), Dynamic Due Dates, and `Tugas Saya` RPC methods + routes (`/api/alurkerja/runs/*`, `/api/alurkerja/my-work`, `/api/alurkerja/tasks/*`) and tests (`TC-04`, `TC-05`).
4. [x] Install TipTap browser packages (client-only) and build `/app` (`Tugas Saya`), `/app/library`, `/app/workflows/:id`, `/app/runs`, `/app/runs/:id`, plus sidebar entries & `navVisible` updates in `client.ts`.
5. [x] Run `bun run init-project --check`, `bun run check`, `bun run test`, `bun run build` (verify Worker size < 3 MB gzipped), and browser check at desktop width and at 360 px.
