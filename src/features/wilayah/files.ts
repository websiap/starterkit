// Reads the static region files (public/api/v1) from the Worker, through the ASSETS binding, and keeps parsed files in
// the isolate's memory. Files never change within a deployment, so an entry never goes stale; the memory is bounded by
// entry count (the largest file, names.json, is 188 KB; most are a few KB).

export type ReadFile = (path: string) => Promise<string | null>

const MAX_ENTRIES = 400
const memory = new Map<string, unknown>()
let override: ReadFile | null = null

/**
 * Tests only: the Vitest pool calls the Worker without the asset layer, so tests hand in the files. `null` restores
 * the ASSETS binding. Clears the memory either way.
 */
export function useFileReader(read: ReadFile | null) {
  override = read
  memory.clear()
}

// Only the path matters to the binding on Cloudflare; the request's own origin is used because `vite dev` serves the
// assets itself and refuses an unknown host (403).
async function fromAssets(env: Cloudflare.Env, origin: string, path: string): Promise<string | null> {
  const response = await env.ASSETS.fetch(new Request(new URL(`/api/v1/${path}`, origin)))
  if (!response.ok) {
    await response.body?.cancel()
    return null
  }
  return response.text()
}

const identity = (text: string) => text

/** One file under public/api/v1 as text, or null when there is no such file. */
export const readText = (env: Cloudflare.Env, origin: string, path: string) => remember(env, origin, path, identity)

/** One file under public/api/v1, parsed, or null when there is no such file. */
export const readJson = <T>(env: Cloudflare.Env, origin: string, path: string) =>
  remember<T>(env, origin, path, text => JSON.parse(text) as T)

async function remember<T>(env: Cloudflare.Env, origin: string, path: string, parse: (text: string) => T): Promise<T | null> {
  const key = `${parse === identity ? 'text' : 'json'}:${path}`
  if (memory.has(key)) {
    const value = memory.get(key)
    memory.delete(key)
    memory.set(key, value)
    return value as T
  }
  const text = override ? await override(path) : await fromAssets(env, origin, path)
  if (text === null) return null
  const value = parse(text)
  memory.set(key, value)
  while (memory.size > MAX_ENTRIES) memory.delete(memory.keys().next().value!)
  return value
}

/** A reader bound to one request's environment, for the pure lookups (lookup.ts). */
export type Read = <T>(path: string) => Promise<T | null>
export const readerOf = (env: Cloudflare.Env, origin: string): Read => path => readJson(env, origin, path)
