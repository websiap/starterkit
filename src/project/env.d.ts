// Bindings of this project. Keep in sync with wrangler.jsonc.
declare namespace Cloudflare {
  interface Env {
    /** Family photos, `photos/<sha256>.<ext>`. */
    PHOTOS: R2Bucket
  }
}
