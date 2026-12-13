// The project's bindings, added to Cloudflare.Env.
declare namespace Cloudflare {
  interface Env {
    /** Photos and voice recordings, read only through /api/posjaga/files/:id. */
    FILES: R2Bucket
  }
}
