# PintasLink project notes

Read with `AGENTS.md`. Reading order: `docs/pintaslink/HANDOFF.md`, `docs/pintaslink/SPEC.md`, `docs/pintaslink/PLAN.md`.

- A personal tool: one owner, one Worker (`pintaslink`, class `PintaslinkDb`). Everything is one plugin, `src/features/pintaslink/`: migrations and tables `pintaslink_*`, RPC methods `pintaslink*`. No link ownership or team features. Public signup is closed for good: `src/project/settings.overrides.ts` hides `auth.publicSignup`, so a value saved before does not count.
- A shared link or printed QR must keep working: codes never change, and a deleted code is never given out again.
- `routes/public/[code].tsx` calls `next()` for reserved and unknown codes; without it `/login`, `/app` and `/admin` disappear.
- Redirects are 302 with `no-store`, never 301 or 308. Resolving is a `read`; recording runs in `waitUntil` and can never fail a redirect.
- Never store an IP address or a full user agent.
- A recorded visit writes 2 rows. Adding an index, `AUTOINCREMENT`, or a table write to that path changes the capacity in SPEC 9: update it in the same change.
- UI words: Link, Kode, Klik, Scan QR, Kunjungan, Pengunjung harian. Never call daily visitors "pengunjung unik" over a longer range.
- Do not use Bitly's name, logo, text or styles in the product.
