# SheetAPI API-first implementation plan

Status: implemented and verified locally; not deployed. Release 0.2.2 (row matching, write order, number sorting) is ready to tag. [SPEC.md](SPEC.md) is the contract. [HANDOFF.md](HANDOFF.md) records checks, old local-state location, and the outstanding live Google smoke.

## 1. Data layer and connection onboarding

- [x] Added encrypted singleton Google settings and the API/usage schema. Preserved `sheetapi_0001_init`; appended `sheetapi_0002_apis` to remove the old account/token tables.
- [x] Reused OAuth and Sheets clients. Validated candidate credentials and read access; checked Drive Editor capability without a trial write.
- [x] Added typed, scoped RPCs, atomic registration and rotation, and a credential revision guard for changes that rely on a Google check.
- [x] Verified encryption, secret redaction, final schema, key hashes, usage expiry, and deletion cascade with Workerd tests.

## 2. Admin endpoints and v1 cutover

- [x] Replaced account/token management with connection settings, API registration, permissions, and key rotation. Verified admin access, Google recovery states, duplicate handling, and credential replacement races.
- [x] Cut over v1 to registered IDs and explicit operation permissions. Removed spreadsheet enumeration and the global docs bypass; retained operation payloads and CORS.
- [x] Counted successful requests asynchronously by their start date in UTC. Verified midnight handling and that counter failure does not affect the response.
- [x] Verified all permission groups, key transports, key isolation and rotation, public read, upstream errors, registered Markdown URLs, and existing Google payload assertions.

## 3. Dashboard and operator docs

- [x] Made the API list the main dashboard with Google onboarding and a separate admin Google settings screen. Removed legacy navigation and pages.
- [x] Added share-and-retry, one-time key display, and detail with **Ringkasan**, **Pengaturan**, and the 30-day usage chart.
- [x] Updated the README and project rules for the new onboarding and authorization contract.

## 4. Fresh-instance cutover and release gate

- [x] Passed project identity, typecheck, 28 focused Workerd tests (SheetAPI and backup locking), and the production build.
- [x] Archived the old `.wrangler/state`, started a clean local instance, recreated the admin through `/setup`, and verified the final SQLite schema and empty API list.
- [x] Exercised the desktop and mobile dashboard in Chromium with an isolated mocked Google instance; removed the fixture afterward.
- [x] Updated [HANDOFF.md](HANDOFF.md). No deployment was performed.
- [ ] Before deployment, smoke-test a disposable spreadsheet with a real Service Account as Viewer and Editor.
