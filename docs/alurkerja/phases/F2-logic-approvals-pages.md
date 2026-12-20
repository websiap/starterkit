# F2 Conditional logic, Approvals & Pages (SOP docs)

Goal: Teams can branch SOP workflows deterministically with a pure-TS JSON AST rule engine, compare draft vs published changes before publishing, capture structured tables and interpolated snippets, enforce task permissions and multi-stage approvals with an append-only audit trail, and maintain versioned TipTap SOP Pages linked into workflow tasks.

Status: done 2026-12-20 (`TC-06`–`TC-08` passing, Worker 299 KB gzipped, desktop 1280px & mobile 360px verified).

## Data

Migration `alurkerja_0003_phase2` (append-only, plugin `alurkerja`):
- `ak_approvals`: append-only approval decision audit trail (`task_run_id`, `run_id`, `step_order`, `actor_id`, `decision`, `note`, `created_at`).
- `ak_pages`: versioned SOP documents (`folder_id`, `scope`, `owner_id`, `title`, `current_version_no`, `content_json`, `review_cycle_days`, `next_review_at`, `status`).
- `ak_page_revisions`: immutable revision snapshots per `(page_id, version_no)`.

## Rules

- Conditional Logic AST (`logic.ts`, zero `eval`): `AND`/`OR` groups over `is`, `is_not`, `contains`, `not_contains`, `is_empty`, `is_not_empty`, `gt`, `lt`, `in`; `show`-controlled targets start hidden until matched; `hide` takes precedence on conflict; hidden required fields and hidden Stop Tasks never block completion (`TC-06`).
- Task Permissions (`runs.ts`): `all`, `assignees_only` (403 for non-assignees), and `restricted` (hidden/denied for non-allowed principals; `admin` always allowed).
- Approvals (`runs.ts`): `single`, `sequential`, and `parallel` modes; unauthorized approver receives `403` `"Anda tidak memiliki akses untuk menyetujui tugas ini."`; reject requires non-empty reason (`400` `"Cantumkan alasan penolakan."`); records append-only row in `ak_approvals`; optionally reopens upstream `reopenTaskKey` and auto-resets approval when resubmitted (`TC-07`).
- SOP Pages (`pages.ts`): pure-TS TipTap JSON validation (`richtext.ts`, `"Format dokumen SOP tidak valid."`); private and unpublished org pages return `404` to unauthorized users; `guest` blocked (`404`); deleting a folder containing a page fails (`"Folder masih berisi item. Pindahkan atau hapus isinya terlebih dahulu."`) (`TC-08`).

## Db methods

| Method | Kind | Does |
|---|---|---|
| `alurkerjaDecideApproval` | write | Record approve/reject decision, append `ak_approvals`, advance steps or reopen upstream task |
| `alurkerjaResetApproval` | write | Reset a rejected approval task to `pending` while keeping append-only history |
| `alurkerjaListPages` | read | List visible SOP pages (`scope`, `archived`, `search`) |
| `alurkerjaGetPage` | read | Load single SOP page if permitted |
| `alurkerjaSavePage` | write | Create/update SOP page with TipTap JSON validation and automatic revision snapshot |
| `alurkerjaPublishPage` | write | Publish SOP page and update `next_review_at` |
| `alurkerjaArchivePage` | write | Archive/unarchive SOP page |
| `alurkerjaListPageRevisions` | read | List revision snapshots of a visible SOP page |
| `alurkerjaRestorePageRevision` | write | Restore a previous revision as a new version snapshot |

## Screens

- `/app/workflows/:id` — added **Bandingkan** diff dialog, **Logika** AST tab, Approval & Permissions config, and `table`/`snippet`/`page` editors.
- `/app/runs/:id` — live AST hide/show, starter `LineEditor` for `table`, live `snippet` interpolation, expandable SOP `page` preview, and Approval bar + append-only history.
- `/app/pages` & `/app/pages/:id` — SOP Pages two-pane manager with TipTap `RichEditor`, review cycle settings, and Revision History restore drawer.

## Steps

1. [x] Implement `logic.ts` (JSON AST + snippet interpolation), `diff.ts` (schema diff), and Phase 2 `contract.ts` types/parsers.
2. [x] Add migration `alurkerja_0003_phase2`, `pages.ts`, and integrate AST/permissions/approvals/linked pages into `runs.ts`, `workflows.ts`, and `plugin.ts`.
3. [x] Add Phase 2 API routes and `phase2.test.ts` (`TC-06`, `TC-07`, `TC-08`).
4. [x] Update `WorkflowBuilder.tsx`, `RunDetail.tsx` (reusing `LineEditor`), `MyWork.tsx`, `client.ts`, and add `Pages.tsx` + routes.
5. [x] Run `bun run init-project --check`, `bun run check`, `bun run test`, `bun run build`, and browser verification at 1280px and 360px.
