# cf-manager project notes

Read in this order: [docs/cf-manager/HANDOFF.md](docs/cf-manager/HANDOFF.md), [docs/cf-manager/SPEC.md](docs/cf-manager/SPEC.md), [docs/cf-manager/PLAN.md](docs/cf-manager/PLAN.md).

- One admin manages about 20 Cloudflare accounts (DNS, Tunnel, Workers read-only). No members, no ownership checks, no public pages. One combined menu (`areas: 'combined'`).
- Plugins: `cf` (tokens, accounts, Cloudflare client, sync engine and the one `alarm`, activity log), then one plugin per product: `cfdns`, `cftunnel`, `cfworkers`, `cfanalytics`. A new product is a new plugin; RPC methods and migrations start with the plugin's name.
- Cloudflare API tokens are encrypted with `CF_TOKEN_KEY` and decrypted only inside the Durable Object. Never return a plaintext token (or its `CF_TOKEN_KEY` ciphertext) to the browser, log it, or put one in a test fixture that looks real. The one explicit export path (`POST /api/admin/cf/tokens/export`) asks for the admin's password again, then re-encrypts tokens inside the Durable Object under an admin-chosen passphrase (`cfm1:...`) and logs the export event without any secret.
- Overview reads the snapshot; every write reads live from Cloudflare first and is recorded in the activity log. Ingress saves check the configuration `version`.
- Never leave a hostname without records on the way to a new one: replace DNS records in one `/dns_records/batch` call, never delete first and create after.
- Tests mock `api.cloudflare.com`; never call the real API from tests.
- Everything is in the admin area: pages `/admin/…`, API `/api/admin/cf…`. Never add a Cloudflare page or API outside it.
- A pasted token is checked with Cloudflare and sealed in the Worker (`checkToken`), then stored by a write RPC. Calls with a stored token run inside the Durable Object (`openToken`); a method that calls Cloudflare and then writes takes the lock per write (`ctx.write`) and must take it at least once, even when it fails early.
- A product plugin registers its sync with `registerProductSync` from its `plugin.ts`, keeps its snapshot tables `REFERENCES cf_accounts(account_id) ON DELETE CASCADE`, and logs every change it makes on Cloudflare with `logActivity`.
