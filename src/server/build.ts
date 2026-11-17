// The identity of this build, injected at build time (scripts/lib/build-info.ts). Answered by GET /api/version.
declare const __APP_BUILD__: { usecase: string | null; version: string; commit: string }

export const BUILD = __APP_BUILD__
