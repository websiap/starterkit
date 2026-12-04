// The project's bindings (wrangler.jsonc), added to Cloudflare.Env.
declare namespace Cloudflare {
  interface Env {
    /** Proofs of transfer uploaded by guardians. Never served directly: only through `/api/schoolpay/requests/:id/proof`. */
    PRIVATE_FILES: R2Bucket
  }
}
