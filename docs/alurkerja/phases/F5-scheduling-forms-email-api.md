# F5 Scheduling, Public Forms, Outbound Email & Automations

Goal: Work that starts or continues without a person clicking in the app: recurring runs, reminders and snooze, public forms, bulk starts, email from a task, a REST API with keys, incoming triggers, and signed outgoing webhooks, all driven by the one Durable Object alarm.

Status: complete (2026-12-23).

## Data

Migration `alurkerja_0005_phase5` (append-only, plugin `alurkerja`):
- `ak_jobs`: the queue of the alarm: `kind` (`schedule`, `run_batch`, `webhook`), `ref_id`, `payload_json`, `run_at`, `attempts`, `last_error`. One row per schedule and per delivery (`UNIQUE(kind, ref_id)`); a finished job is deleted.
- `ak_schedules`: a recurring start of one workflow (`rule_json`, `title`, `role_map_json`, `owner_id`, `active`, result of the last run). Its next time is only in `ak_jobs`.
- `ak_share_links`: `form` (starts a run), `hook` (incoming trigger), `task` (one task of one run). Only the SHA-256 of the token.
- `ak_rate_limits` (`rowlessTables`), `ak_api_keys`, `ak_webhooks`, `ak_webhook_deliveries`.
- Reminder marks: `soon_notified_due` and `overdue_notified_due` on `ak_task_runs` and `ak_standalone_tasks`, `review_notified_for` on `ak_pages`. Each holds the date the notice was sent for, so a new date is notified again without any code at the places that change dates. Partial indexes hold only rows still to be notified: asking for the next reminder reads one row.

## Rules

- **Alarm (`jobs.ts`, `scheduler.ts`)**: `afterWrite` points the alarm at the earliest of the next job, reminder, delivery to prune, and `nextMailDue`. Each job runs in its own locked step and transaction. A job that throws is retried after 1, 5, and 30 minutes; a schedule then goes on at its next time.
- **Schedules (`schedules.ts`)**: managed by `admin` and `builder` for workflows they may open. Every day, week (chosen weekdays), or month at a time in the organization's timezone; a day the month does not have means its last day. Whoever saves a schedule becomes its owner; its runs start as the owner, with the version published at that time. A time missed while the object slept runs once. A refused start (workflow no longer published, inactive owner) is recorded on the schedule and told to the owner, or to the admins when the owner's account is inactive.
- **Reminders and snooze (`reminders.ts`)**: assignees who may see the task get an in-app notice `alurkerja.reminderHours` before it is due (default 24, 0 turns this one off) and one when it is overdue; the owner of a published page gets one when its review is due. Snoozing holds both notices until the chosen day at 08:00, then notifies. `snoozed_until` belongs to the task, not to a person: the task stays listed under "Ditunda" for everyone it is assigned to.
- **Public links (`links.ts`)**: page `/f/:token`, server-rendered without JavaScript. A `form` link shows the fields of the first task that is visible at the start, is not `restricted`, and has fields a stranger can fill (not `hidden`, `user`, `table`, `file_upload`); sending it starts a run as the link's creator and completes that task when nothing required is missing. A `task` link does the same for one task of a run and works until the task is completed. Tasks finished this way have no `completed_by`. A link dies with its creator's access. Conditional Logic is evaluated on the server at each send; fields that appear are asked for on the next page.
- **Rate limits**: 20 sends per address and link in 10 minutes, 300 per link in an hour, 60 calls per trigger in a minute: 429 `"Terlalu banyak permintaan. Coba lagi beberapa saat."`.
- **Run Multiple (`batch.ts`)**: up to 200 pasted rows, all checked before anything is saved; the job starts 10 runs per step and notifies the starter at the end.
- **Send Email (`emails.ts`)**: content widget `send_email` (to, subject, body with `{{field}}`; sent by hand or when the task is completed), through the `mail` plugin's outbox, at most 10 recipients. A value the sender may not see is never put in a mail. A failed automatic mail never blocks the task: it is recorded in the Activity Log and shown on the widget.
- **REST API (`/api/v1/*`)**: keys are made by an admin, shown once, stored as SHA-256; a key acts as the admin who made it, with scope `read` or `read` + `write`, and stops working when that account is inactive or a guest. No approvals through the API: a decision belongs to a person.
- **Webhooks (`webhooks.ts`)**: https only, no private hosts, no redirects, 10 s timeout. `X-AlurKerja-Signature: sha256=<hex>` is HMAC-SHA256 of `<X-AlurKerja-Timestamp>.<body>`. First try at once, then at most 3 retries (1, 5, 30 minutes). The body names the run, task, and actor, never field values: the receiver reads those with an API key. Deliveries are kept 30 days.

## Screens

- `/app/automations`: Jadwal, Formulir publik, Pemicu masuk (admin, builder).
- `/admin/integrations`: Kunci API, Webhook and its deliveries (admin).
- `/app/library`: "Jalankan banyak". `/app` (Tugas Saya): snooze. `/app/runs/:id`: snooze, task link, email widget. Builder: email widget. `/f/:token`: public form.

## Steps

1. [x] Contract, migration, jobs, scheduler, alarm.
2. [x] Schedules, reminders, snooze.
3. [x] Public links, incoming triggers, rate limits, batch.
4. [x] Email widget.
5. [x] API keys, `/api/v1`, webhooks.
6. [x] Screens.
7. [x] Tests `TC-14`, `TC-15`, browser check at 1280 and 360 px, docs.
