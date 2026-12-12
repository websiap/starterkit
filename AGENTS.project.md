# Wilayah project notes

Read with `AGENTS.md`. Reading order: `docs/wilayah/HANDOFF.md`, `docs/wilayah/SPEC.md`, `docs/wilayah/PLAN.md`.

- A public, read-only API of Indonesian administrative regions and postal codes (Worker `wilayah`, class
  `WilayahDb`). Everything is one plugin, `src/features/wilayah/`: migrations `wilayah_*`, RPC methods `wilayah*`,
  tables `wilayah_*`.
- Terms: provinsi `province`, kabupaten/kota `regency`, kecamatan `district`, desa/kelurahan `village` (API names
  follow wilayah.id). The level comes from the code's shape (`35`, `35.78`, `35.78.01`, `35.78.01.1001`).
- The Free plan's DO quota (100,000 rows written, 5 million rows read per day) rules the storage: regions live in
  chunks, never one row per region; no query scans a table. Every import step's rows written is asserted in tests.
- The public API (`/api/v1`, the plugin's `serverApi`) is GET only, CORS `*`, cached by release id. Nothing about
  callers is stored.
- Data comes only from admin uploads of cahyadsn's files (MIT). Never commit or bundle the dataset into the Worker;
  keep the copyright notices on `/atribusi`, `/atribusi.txt`, and in API `attribution` fields.
- Other projects depend on the export and compat shapes (`usecase/shopkit`, `usecase/donations`): change them only
  with a new version path, and say so in HANDOFF.
