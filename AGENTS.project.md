# Installer project notes

Read with `AGENTS.md`. Design: `docs/decisions/0002-web-installer.md` (on `main`).

- The installer is stateless: no tables, no stored tokens or secrets. A Cloudflare token lives only in the page's memory; app secrets go to Cloudflare once and into the recovery kit the user downloads.
- Every Cloudflare API call goes through the relay. A new call means a new entry in `RULES` (`src/features/installer/relay.ts`) and a test in `relay.test.ts`. The relay never gets a rule that deletes or that reaches outside the account's Workers, R2, and workers.dev settings.
- `src/features/installer/deploy/` is browser code (no Worker or Hono imports) and is tested in `deploy.test.ts` against an in-memory account (`fakeAccount`). Keep steps safe to repeat: a retry after a failure runs the whole install again with the same secrets.
- Install refuses a Worker name the account already uses, except one the same page uploaded (a retry). Upgrading an existing installation is step 4 of the decision (migration guard and backup warning), not done yet.
- A release the installer cannot set up (KV, D1, queues, AI, service bindings, ...) is refused by `unsupportedBindings` in `deploy/script.ts`; support one by mapping it there and creating the resource in `install.ts`.
- Not yet checked against a real account: the static assets upload session, `migration_tag` in the scripts list (used for a retry), creating a workers.dev subdomain for an account without one, the prefilled API token link, and the Workers rate limit binding on the free plan.
