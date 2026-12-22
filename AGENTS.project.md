# Project notes: BukuWarga

Rules for agents working on `bukuwarga`, on top of `AGENTS.md` (which comes from the starter and is never edited here). Keep this file short: domain terms, project rules, and decisions an agent would otherwise get wrong.

## Reading order

1. `docs/bukuwarga/HANDOFF.md`: where the work stands and what is next.
2. This file.
3. `docs/bukuwarga/SPEC.md`: what the app does. It wins over the prototypes and `spec-interactive.html`.
4. `docs/bukuwarga/PLAN.md`: build order, step status, and the log.

## Reference product

Guyub (guyubmu.my.id). Behaviour only: never its code, text, announcement templates, images, or name.

## Domain terms

One name per concept, in code and in the UI.

| Term (code) | UI (Indonesian) | Meaning |
|---|---|---|
| `house` | Rumah | The unit that is charged dues; one house, one phone number, one code |
| `resident` | Warga | A person living in a house |
| `staff` | Pengurus | An account with a role: ketua, bendahara, sekretaris, pengawas |
| `dues_type` | Jenis iuran | One kind of dues, monthly or one-time |
| `rate` | Tarif | What a kind of dues costs from a given month |
| `exemption` | Keringanan | A lower or zero amount for one house over some months |
| `payment` | Pembayaran | Money received from a house, split over months |
| `entry` | Catatan kas | One income or expense in the cash book |
| arrears | Tunggakan | Unpaid dues up to the current month |
| `opening_arrears` | Tunggakan awal | What a house owed before the app was used |
| `billed_from` | Mulai ditagih | The first month a house is charged |
| `void` | Batalkan | Cancel a payment or entry with a reason; nothing is deleted |
| `closing` | Tutup bulan | Lock a month's entries and payments |
| `proof` | Bukti transfer | A resident's photo waiting for the bendahara |
| `letter` | Surat pengantar | A cover letter approved by the ketua |
| `link` | Tautan warga | The page shared in the group |
| `code` | Kode rumah | Opens one house's own data from the link |
| `ronda` | Ronda | The night watch |

## Project rules

- The project's code lives in its own plugins under `src/features/`; `Db` methods, migrations, and tables start with the plugin's name.
- Access is resolved inside the Durable Object (`server.ts`); a record the user may not see answers 404.
- Money is an integer number of rupiah.
- A rule that reads then writes runs inside one `write(...)`, with no `await` between the check and the write.
- Prototypes (`docs/bukuwarga/prototypes/`) and `spec-interactive.html` are in Indonesian, like the UI. They show intent; they are not the source of truth.
- Rewrite `docs/bukuwarga/HANDOFF.md` at the end of every session, in the same commit as the work.

## Development

- Starter changes arrive through `bun run sync-upstream` (or by themselves: a weekly pull request in the project's own repository, an automatic merge on a pushed `usecase/*` branch); never edit a starter file except those `AGENTS.md` allows.
- Serve the prototypes with `python3 -m http.server -d docs/bukuwarga/prototypes 8080`.
