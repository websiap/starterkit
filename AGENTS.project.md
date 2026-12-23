# Project notes: Jagawp

Rules for agents working on `jagawp`, on top of `AGENTS.md` (which comes from the starter and is never edited here).

## Reading order

1. `docs/jagawp/HANDOFF.md`: where the work stands and what is next.
2. This file.
3. `docs/jagawp/SPEC.md`: what the app does.
4. `docs/jagawp/PLAN.md`: build order, step status, and the log.
5. `docs/jagawp/prototypes/`: the screens, in Indonesian. They show intent; SPEC wins. Serve with `python3 -m http.server -d docs/jagawp/prototypes 8080`.

## Reference product

ManageWP (Orion) and its Worker plugin: behaviour only, never code, text, or images.

## Domain terms

| Term (code) | UI (Indonesian) | Meaning |
|---|---|---|
| `site` | Situs | A WordPress site managed by Jagawp |
| `connector` | Connector Jagawp | Our WordPress plugin, `wordpress/jagawp-connector/` |
| `connection code` | Kode koneksi | One-time code that connects a site |
| `command` | (not shown) | A signed request from the dashboard to a connector |
| `sync`, `snapshot` | Sinkronkan | Reading a site's state, and the stored result |
| `component` | Komponen | A plugin, theme, translation, or WordPress core |
| `job`, `batch` | Tugas | One piece of work on one site, and the jobs started together |
| `activity` | Aktivitas | The log of who did what |
| `incident` | Gangguan | A period in which a site was down |
| `client` | Klien | The person or organisation a site belongs to |
| `post` | Pos, Halaman | A post or page on a WordPress site, read from the site while the page is open, never stored (SPEC section 14) |
| `article` | Tulisan | A text written in Jagawp, before and after it is sent (SPEC section 15, planned) |
| `publication` | Kiriman | One article on one site, with its result (SPEC section 15, planned) |

## Project rules

- A command can take over a customer's site. Treat every route, grant, and signature check as guarding administrator access.
- Never add a connector action that runs code or writes an arbitrary file. One exception: restore writes files into `wp-content` and imports SQL, but only content listed in a backup the site signed itself with its own HMAC key (or, on a site reinstalled from zero, after a WordPress administrator allowed it on the connector's page), each piece checked by SHA-256 first (user, 2026-12-21). The featured image planned for 0.7 (SPEC decision 15, proposed) is meant to stay inside the rule: WordPress's media library takes it, and only as a JPEG with the SHA-256 the signed command carries.
- Never store, log, or return a private key, token, or login link, except in the one answer that creates it. One exception: a client report's read-only link is stored and shown to admins again, so it can be copied and emailed (user, 2026-12-21). Backups: the S3 keys stay in the dashboard's settings; the connector gets only short-lived presigned URLs, which are never stored or logged.
- A job that changes a site is never repeated automatically.
- Only the `sites` plugin has the `alarm` hook; other plugins' background work goes through its queue.
- The content of an existing post is edited in WordPress, never from Jagawp (user, 2026-12-23). A change of its title or status must leave the content byte for byte as it was, although WordPress saves and filters the whole post again (SPEC section 14).
- Protocol changes touch the dashboard and the connector in one commit, with the shared test vectors. Old connectors stay in use: keep accepting the previous protocol version.
- Never try a changing command on a live site without the user's yes.
