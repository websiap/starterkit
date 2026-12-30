# Project notes: AlurKerja

Rules for agents working on `alurkerja`, on top of `AGENTS.md` (which comes from the starter and is never edited here). Keep this file short: domain terms, project rules, and decisions an agent would otherwise get wrong.

## Reading order

1. `docs/alurkerja/HANDOFF.md`: where the work stands and what is next.
2. This file.
3. `docs/alurkerja/SPEC.md`: what the app does. It wins over the prototypes and `spec-interactive.html`.
4. `docs/alurkerja/PLAN.md`: build order, step status, and the log.

## Reference product

Behaviour follows **Process Street** (SOPs, dynamic workflows/checklists, conditional logic, approvals, Pages, Data Sets, scheduling, webhooks, reports). Take behaviour and workflows only — never its code, text, or images.

## Domain terms

One name per concept, in code and in the UI.

| Term (code) | UI (Indonesian) | Meaning |
|---|---|---|
| `folder` | Folder | Hierarchical container in Library (`org` or `private`). |
| `workflow` | Alur Kerja | Reusable SOP/process template with `draft` and `published` versions. |
| `workflowVersion` | Versi | Immutable snapshot created on Publish; active runs stay pinned to it. |
| `task` | Tugas | One step inside a workflow template (or standalone ad-hoc task). |
| `widget` | Blok (content), Isian (form field) | Content/display block (`text`, `image`, `file`, `video`, `page`, `send_email`, `subtasks`, `embed`, `snippet`) or form field (12 types) inside a task. |
| `workflowRun` | Eksekusi | One running or completed instance of a published workflow. |
| `taskRun` | Tugas Eksekusi | One task inside a workflow run with status, assignees, due date, and form values. |
| `stopTask` | Tugas Penghenti | Enforces sequential completion: tasks below cannot complete until this task completes. |
| `approval` | Persetujuan | Approval gate (`single`, `sequential`, `parallel`) with approve/reject decision and audit trail. |
| `page` | Halaman SOP | Standalone versioned rich-text SOP/policy document (TipTap JSON) with review cycle. |
| `dataSet` | Data Set | Structured reference table usable for lookup/auto-fill across workflows. |
| `savedView` | Tampilan Tersimpan | Saved filter/column preset in Reports. |
| `orgRole` | Peran Organisasi: Admin, Penyusun, Anggota, Tamu | `admin`, `builder`, `user`, or `guest` (stored in plugin table; mapped to starter `admin`/`member`). |
| `group` | Grup | Named team of accounts for collective role/task assignment. |
| `job` | Job | Background task row in `ak_jobs` driven by the single Durable Object `alarm` hook. |
| `apiKey` | Kunci API | Bearer / `X-API-Key` secret (SHA-256 hash only) for `/api/v1/*`. |

## Project rules

- All AlurKerja code lives in `src/features/alurkerja/` (and `src/project/`); `Db` methods start with `alurkerja`, migrations start with `alurkerja_`, and tables start with `ak_`.
- Single-org app: one deployed Worker serves one organization. No multi-tenant SaaS billing/quotas.
- Access is resolved inside the Durable Object (`server.ts`); a record the user may not see answers 404.
- UI text and API errors are in plain Indonesian (`id-ID`) that a layperson understands: no "field", "widget", "draft", "TipTap", "R2", or a raw value of the code; block, field, and approval names come from the label maps at the end of `contract.ts`. Technical words stay only where the reader builds another system (`/admin/integrations`, incoming triggers, `/api/v1`). Code, comments, and docs are in English.
- Conditional logic uses a pure TypeScript JSON AST evaluator (never `eval()` or `new Function()`).
- External `fetch()` calls (webhooks, SMTP, AI/LLM, Google Sheets) never run inside `write(...)`; use `steps(...)` or the single `alarm` hook with `ctx.write(...)` per DB step.
- File uploads live in Cloudflare R2 (not DO SQLite), with `backupNote` and `userDeleted` cleanup.
- Rich text uses TipTap JSON validated against a node/mark allowlist on the server using pure TypeScript (never import TipTap/ProseMirror into Worker/server code, so the Worker stays under Cloudflare's 3 MB gzipped limit; no raw HTML stored or rendered).
- Task/run assignments live in `ak_task_assignees` (indexed by principal) and membership lookups are cached in DO memory (`WeakMap<SqlStorage, ...>`) with synchronous invalidation on writes.
- `guest` accounts have no MCP access (`/app/mcp` hidden via `navVisible`; all `alurkerja.*` MCP tools deny `guest` in `server.ts`).
- Prototypes (`docs/alurkerja/prototypes/`) and `spec-interactive.html` are in Indonesian, like the UI. They show intent; they are not the source of truth.
- Rewrite `docs/alurkerja/HANDOFF.md` at the end of every session, in the same commit as the work.

## Development

- Branch: `usecase/alurkerja` in the starter repository (worktree at `/Users/fadlee/Projects/websiap-starterkit-alurkerja`).
- Durable Object class name: `AlurkerjaDb` (exported only in `src/durable-objects.ts`; source stays `Db`).
- Starter changes arrive via `bun run sync-main` (or auto-merge on push to `main`); never edit a starter file except those `AGENTS.md` allows.
- Serve the prototypes with `python3 -m http.server -d docs/alurkerja/prototypes 8080`.
