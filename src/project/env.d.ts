// The project's bindings and secrets (wrangler.jsonc), added to Cloudflare.Env.
declare namespace Cloudflare {
  interface Env {
    /** Slide images, videos, and audio (docs/mizwala/SPEC.md, "Media storage"). */
    MEDIA: R2Bucket
  }
}
