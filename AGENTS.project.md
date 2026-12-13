# Flowkit project notes

Read in this order: [docs/flowkit/HANDOFF.md](docs/flowkit/HANDOFF.md), [docs/flowkit/SPEC.md](docs/flowkit/SPEC.md), [docs/flowkit/PLAN.md](docs/flowkit/PLAN.md).

- **What it is**: Self-hosted workflow automation (Zapier / Automatisch style) running on Cloudflare Workers Free plan and Durable Object SQLite (`FlowkitDb`). No PostgreSQL, Redis, or BullMQ.
- **Plugin**: `flowkit` under `src/features/flowkit/`. RPC methods prefixed `flowkit…`, tables `flowkit_…`, migrations `flowkit_NNNN_…`, `serverApi: { prefix: '/api/hooks', cors: true }`, single DO `alarm` hook for the SQLite job queue.
- **Starter config (Phase 2)**: `src/project/config.ts` uses `areas: 'combined'`, disables `home` and `notes`, and keeps `auth`, `settings`, `backup`, `site`, `brand`, `mail`, and `mcp`.
- **Language**: Dashboard UI and `/api/flowkit/*` error messages are in Indonesian. External webhook responses (`/api/hooks/*`), code, comments, and docs are in English.
- **Execution & lock rules**:
  - Never run `fetch()` or external I/O inside a `write(...)` RPC method. Use `steps(...)` RPCs and the `alarm` hook, taking `ctx.write(...)` only for short DB reads/writes.
  - Chunk `alarm()` work (at most 3 jobs or 30 subrequests per tick) and re-schedule immediately when more due jobs remain, staying safely within Cloudflare Workers Free plan limits (10 ms CPU, 50 subrequests).
  - Never use `eval()`, `new Function()`, native Node addons (`isolated-vm`), or heavy Node SDKs (`langchain`, `pg`, `nodemailer`, `xmlrpc`). All connectors use Workers-native `fetch()`, WebCrypto, or `cloudflare:sockets`.
- **Security rules**:
  - Enforce per-user ownership in `server.ts`; return `404` for records owned by another user.
  - Encrypt `flowkit_connections.credentials_enc` and `flowkit_flows.hook_secret_enc` using `SETTINGS_KEY` (AES-GCM). Never return decrypted secrets in API responses or write them into `flowkit_execution_steps`.
  - Guard outbound HTTP requests (`http` app) against SSRF (block loopback, RFC1918 private ranges, link-local/metadata hosts) and enforce timeouts.
- **Sibling branch reuse references** (copy approach & tests; never import across branches):
  - `origin/usecase/sapabot`: `automation/runner.ts` + `jobs.ts` (DO `alarm` job queue), `channels/{telegram,whatsapp,gowa}.ts`, `agent/provider.ts` (direct OpenAI/Anthropic `fetch`), `admin/ChannelsPage.tsx`.
  - `origin/usecase/qris-bridge`: `bridge.ts` + `callbacks/` (polling + webhook retry/backoff + WebSocket `afterWrite`), `crypto.ts` (WebCrypto HMAC/SHA-256/randomId).
  - `origin/usecase/sheetapi`: `google-auth.ts` (Service Account JWT via WebCrypto) + Google Sheets API + mock tests.
  - `origin/usecase/mailbox`: `mailbox-rules/apply.ts` (filter/rule matcher), `mailbox/` (`email` hook + `postal-mime`).
  - `origin/usecase/server-manager`: `alerts/telegram.ts` + `test-kit.ts` (`stubTelegram`).
- **Testing**: Mock all external `fetch()` calls in Vitest/workerd tests; never hit live third-party APIs. Test `alarm()` directly against the DO instance as in sibling branches.
