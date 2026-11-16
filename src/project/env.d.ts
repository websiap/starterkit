// This project's own secrets, added to the Worker's environment type.
declare namespace Cloudflare {
  interface Env {
    /** Seals API secrets, callback secrets, and GoBiz tokens stored in the database. */
    DATA_KEY: string
  }
}
