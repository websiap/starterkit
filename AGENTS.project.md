# Project notes: Pantaw

Rules for agents working on `pantaw`, on top of `AGENTS.md` (which comes from the starter and is never edited here). Keep this file short: domain terms, project rules, and decisions an agent would otherwise get wrong.

## Reading order

1. `docs/pantaw/HANDOFF.md`: where the work stands and what is next.
2. This file.
3. `docs/pantaw/SPEC.md`: what the app does. It wins over the prototypes and `spec-interactive.html`.
4. `docs/pantaw/PLAN.md`: build order, step status, and the log.

## Reference product

Beszel (MIT). Pantaw speaks its agent protocol and follows its behaviour; never copy its code, text, logo, or name. Protocol facts: `docs/pantaw/SPIKE.md`.

## Domain terms

One name per concept, in code and in the UI.

| Term (code) | UI (Indonesian) | Meaning |
|---|---|---|
| `system` | Server | A monitored machine running a Beszel agent. |
| `agent` | Agent | The unmodified `beszel-agent` program on a server. |
| `hub` | (not shown) | The side the agents connect to; `AgentHub` holds their sockets. |
| `bucket` | (not shown) | The 10-minute window of one history row. |
| `alert` | Peringatan | A Telegram message about a problem or its end. |

## Project rules

- The project's code lives in its own plugins under `src/features/`; `Db` methods, migrations, and tables start with the plugin's name.
- Access is resolved inside the Durable Object (`server.ts`); a record the user may not see answers 404.
- Money is an integer number of rupiah.
- A rule that reads then writes runs inside one `write(...)`, with no `await` between the check and the write.
- Prototypes (`docs/pantaw/prototypes/`) and `spec-interactive.html` are in Indonesian, like the UI. They show intent; they are not the source of truth.
- Rewrite `docs/pantaw/HANDOFF.md` at the end of every session, in the same commit as the work.

## Development

- Starter changes arrive through `bun run sync-upstream` (or by themselves: a weekly pull request in the project's own repository, an automatic merge on a pushed `usecase/*` branch); never edit a starter file except those `AGENTS.md` allows.
- Serve the prototypes with `python3 -m http.server -d docs/pantaw/prototypes 8080`.
