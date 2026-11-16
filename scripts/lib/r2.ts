// R2 bucket handling for `bun run deploy`: it creates the buckets declared in wrangler.jsonc that do not exist yet. Kept apart from deploy.mjs so it can be tested with a fake `wrangler`.

export type Run = (args: string[]) => Promise<{ out: string; err: string; code: number }>

/** Bucket names declared under `r2_buckets` in wrangler.jsonc, without blanks or repeats. */
export function bucketNames(config: { r2_buckets?: { bucket_name?: unknown }[] }): string[] {
  const names = (config.r2_buckets ?? []).map((bucket) => bucket.bucket_name).filter((name): name is string => typeof name === 'string' && name !== '')
  return [...new Set(names)]
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Whether `name` appears as a whole word in the output of `wrangler r2 bucket list`. Works for any output layout, text or JSON. */
export const isListed = (listing: string, name: string) => new RegExp(`(^|[^A-Za-z0-9._-])${escape(name)}($|[^A-Za-z0-9._-])`).test(listing)

export const alreadyExists = (text: string) => /already exists|\[code: 10004\]/i.test(text)
export const r2NotEnabled = (text: string) => /enable r2|\[code: 10042\]/i.test(text)

const NOT_ENABLED = 'R2 is not enabled on this Cloudflare account. Enable it in the dashboard (R2 Object Storage, free tier), then run `bun run deploy` again.'

/**
 * Makes sure every declared bucket exists, creating the missing ones. It lists first, so a normal deploy makes no write, and
 * falls back to trying `create` if the listing fails or does not show the bucket: "already exists" counts as success, so the
 * deploy never depends on the exact format of the listing. Throws an Error with a message for the person running the deploy.
 */
export async function ensureBuckets(names: string[], run: Run, log: (message: string) => void = console.log): Promise<void> {
  if (!names.length) return
  const listed = await run(['r2', 'bucket', 'list'])
  if (listed.code !== 0 && r2NotEnabled(listed.out + listed.err)) throw new Error(NOT_ENABLED)
  const listing = listed.code === 0 ? listed.out : ''
  for (const name of names) {
    if (isListed(listing, name)) { log(`R2 bucket present: ${name}`); continue }
    log(`Creating R2 bucket "${name}"…`)
    const created = await run(['r2', 'bucket', 'create', name])
    const text = created.out + created.err
    if (created.code === 0) log(`Created R2 bucket "${name}".`)
    else if (alreadyExists(text)) log(`R2 bucket present: ${name}`)
    else throw new Error(r2NotEnabled(text) ? NOT_ENABLED : `Could not create the R2 bucket "${name}". Run \`bunx wrangler login\` if you are not signed in.\n${text.trim()}`)
  }
}
