# Project notes: Armada

Rules for agents working on `armada`, on top of `AGENTS.md` (which comes from the starter and is never edited here). Keep this file short: domain terms, project rules, and decisions an agent would otherwise get wrong.

## Reading order

1. `docs/armada/HANDOFF.md`: where the work stands and what is next.
2. This file.
3. `docs/armada/SPEC.md`: what the app does. It wins over the prototypes and `spec-interactive.html`.
4. `docs/armada/PLAN.md`: build order, step status, and the log.

## Reference product

Armada follows an earlier private app for the same purpose. Only its behaviour was studied. Never put its code, text, data, settings, or the names, addresses, or organisation in it into this repository, which is public: SPEC already says what the app needs.

## Domain terms

One name per concept, in code and in the UI.

| Term (code) | UI (Indonesian) | Meaning |
|---|---|---|
| `car` | Mobil | A vehicle of the office |
| `booking` | Pesanan | One person's claim on one car for one time |
| `booker` | Pemesan | Whom the booking is for (`user_id`) |
| `purpose`: `dinas`, `pribadi` | Keperluan: Dinas, Pribadi | Office work or private use |
| `destination` | Tujuan | Where the trip goes and why; for the booker and admins only |
| `pending`, `approved`, `rejected`, `cancelled`, `finished` | Menunggu, Disetujui, Ditolak, Dibatalkan, Selesai | The five stored statuses |
| `expired` | Kedaluwarsa | Shown status only: `pending` past its end |
| hold, `held_until` | (none) | The time a booking keeps its car: `[starts_at, held_until)` |
| office zone | Zona waktu | The setting `armada.timezone` |

## Project rules

- Access is resolved inside the Durable Object (`server.ts`); a record the user may not see answers 404.
- The project's code is one plugin, `src/features/armada/`: `Db` methods start with `armada`, migrations and tables with `armada_`.
- One overlap rule, one SQL fragment (SPEC 6): the free-car list, saving, approving, reopening, and changing all use it. Never write a second one.
- Time never writes: "Selesai" by itself and "Kedaluwarsa" are worked out on read from `now` (SPEC 5). No alarm.
- Days and months are counted in the setting `armada.timezone`, never in UTC or the device's zone, in tests too. A test about days holds the clock still, also between 00.00 and 07.00 WIB.
- A rule that reads then writes runs inside one `write(...)`, with no `await` between the check and the write.
- Prototypes (`docs/armada/prototypes/`) and `spec-interactive.html` are in Indonesian, like the UI. They show intent; they are not the source of truth.
- Rewrite `docs/armada/HANDOFF.md` at the end of every session, in the same commit as the work.

## Development

- Starter changes arrive through `bun run sync-upstream` (or by themselves: a weekly pull request in the project's own repository, an automatic merge on a pushed `usecase/*` branch); never edit a starter file except those `AGENTS.md` allows.
- Serve the prototypes with `python3 -m http.server -d docs/armada/prototypes 8080`.
