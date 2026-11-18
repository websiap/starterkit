// The project's bindings and secrets (wrangler.jsonc), added to Cloudflare.Env.
declare namespace Cloudflare {
  interface Env {
    /** Images: event covers and galleries, the organizer's logo and cover (served at /media/:key). */
    FILES: R2Bucket
  }
}
