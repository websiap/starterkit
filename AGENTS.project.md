# Project notes: UrunJawab

Rules for agents working on `urunjawab`, on top of `AGENTS.md` (which comes from the starter and is never edited here). Keep this file short: domain terms, project rules, and decisions an agent would otherwise get wrong.

## Reading order

1. `docs/urunjawab/HANDOFF.md`: where the work stands and what is next.
2. This file.
3. `docs/urunjawab/SPEC.md`: what the app does. It wins over the prototypes and `spec-interactive.html`.
4. `docs/urunjawab/PLAN.md`: build order, step status, and the log.

## Reference product

Apache Answer (github.com/apache/answer, Apache-2.0). Take behaviour only: never its code, text, or images, and never its name or logo in the product. The SPEC lists where we differ on purpose.

## Domain terms

One name per concept, in code and in the UI.

| Term (code) | UI (Indonesian) | Meaning |
|---|---|---|
| `question` | Pertanyaan | A post with a title and tags. |
| `answer` | Jawaban | A post under a question. |
| `post` | Tulisan | A question or an answer. |
| `comment` | Komentar | A short remark on a post. |
| `vote` | Suara (naik, turun) | One person's up or down on a post. |
| `accepted` | Diterima | The answer the asker chose. |
| `approved` | Disetujui | An account whose posts no longer wait for review. |
| `points`, level | Poin, Tingkat | Reputation; an admin can turn it off. |
| `moderator` | Moderator | A member who reviews; a flag of this plugin, not a starter role. |
| `closed` | Ditutup | A question that takes no new answers. |
| `handle` | Nama tautan | The public name in `/u/<handle>`. |

## Project rules

- The project's code lives in its own plugins under `src/features/`; `Db` methods, migrations, and tables start with the plugin's name.
- Access is resolved inside the Durable Object (`server.ts`); a record the user may not see answers 404.
- Never show the starter `username` or the email in public: for a Google account the username comes from the email. Use `uj_profiles.handle` and the display name.
- A page view never writes to the database.
- A rule that reads then writes runs inside one `write(...)`, with no `await` between the check and the write.
- Prototypes (`docs/urunjawab/prototypes/`) and `spec-interactive.html` are in Indonesian, like the UI. They show intent; they are not the source of truth.
- Rewrite `docs/urunjawab/HANDOFF.md` at the end of every session, in the same commit as the work.

## Development

- Starter changes arrive through `bun run sync-upstream` (or by themselves: a weekly pull request in the project's own repository, an automatic merge on a pushed `usecase/*` branch); never edit a starter file except those `AGENTS.md` allows.
- Serve the prototypes with `python3 -m http.server -d docs/urunjawab/prototypes 8080`.
