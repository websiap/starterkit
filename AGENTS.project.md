# Mizwala project notes

Rules for this branch only. `AGENTS.md` (from `main`) still applies.

## Read first

1. [docs/mizwala/HANDOFF.md](docs/mizwala/HANDOFF.md): where the work stands.
2. [docs/mizwala/SPEC.md](docs/mizwala/SPEC.md): what Mizwala is.
3. [docs/mizwala/PLAN.md](docs/mizwala/PLAN.md): steps and log.

## Product rules

- One instance per mosque. Never add tenants, licences, or billing.
- The TV display must keep working offline. Any feature that needs the network on the TV (YouTube, web page slides, "test on TV", stop commands) degrades quietly when offline; it never blanks the screen or blocks the prayer display.
- Prayer times, phases, slide schedules, and audio schedules are computed on the TV from the snapshot and the clock, never fetched per minute from the server.
- A revoked or unreachable screen keeps showing its cached content.
- Mizwala is its own product: do not copy another product's name, text, themes, or assets.

## Domain terms

- **Layar** (screen): a paired TV, authenticated by a screen token.
- **Snapshot**: the whole TV content as one JSON document; its version is its SHA-256 (ETag).
- **Fase ibadah**: the worship phases (menjelang adzan, adzan, menjelang iqomah, sholat, khutbah Jumat, syuruq/dhuha).
- **Ihtiyat**: safety minutes added to computed prayer times.

## Code layout

- One plugin, `mizwala`: RPC methods `mizwala*`, migrations `mizwala_0001_*`.
- TV client under `src/features/mizwala/tv/` (browser code); its service worker is `public/tv-sw.js`.
- Optional APK under `android/` (phase 10).
