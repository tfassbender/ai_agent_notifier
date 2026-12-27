declare namespace Cloudflare {
  interface Env {
    DB: D1Database;
    IP_LIMITER: RateLimit;
    DEVICE_LIMITER: RateLimit;
    /** Content of the service account's JSON key file. */
    FIREBASE_SERVICE_ACCOUNT: string;
  }
}
interface Env extends Cloudflare.Env {}
