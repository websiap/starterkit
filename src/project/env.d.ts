// The project's bindings and secrets (wrangler.jsonc), added to Cloudflare.Env.
declare namespace Cloudflare {
  interface Env {
    /** Signs the blank QR codes (/q/:code) with HMAC-SHA256. */
    QR_SECRET: string
    /** Places Autocomplete, when the setting ulaslink.googleMapsApiKey is empty. Optional. */
    GOOGLE_MAPS_API_KEY?: string
  }
}
