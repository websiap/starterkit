// The project's bindings and variables (wrangler.jsonc), added to Cloudflare.Env.
declare namespace Cloudflare {
  interface Env {
    /** Media meant to be public (campaign images, the organization's logo), served by the Worker's media route. */
    PUBLIC_FILES: R2Bucket
    /** Proofs of transfer, identity/legal/payout documents, exports and migration archives. Never served directly. */
    PRIVATE_FILES: R2Bucket
    /**
     * `"true"` lets the job core call providers and send messages, together with the database's operations switch.
     * Anything else keeps every external effect off. Outside the restored SQL, so a restore cannot turn sends back on.
     */
    DONATIONS_EFFECTS_ENABLED: string
  }
}
