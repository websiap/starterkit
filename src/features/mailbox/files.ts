// Deleting what the mailbox keeps in the MAIL bucket. Worker code (routes, hooks), never the Durable Object's server.ts.

/** R2 deletes at most 1000 keys per call. */
export async function deleteObjects(bucket: R2Bucket, keys: string[]) {
  for (let i = 0; i < keys.length; i += 1000) await bucket.delete(keys.slice(i, i + 1000))
}

/**
 * Which of an email's files (name to key) are gone from the bucket. One `list` for all of them: they share the folder
 * of the raw message, in old keys too. When the bucket cannot tell, none is called gone: the email still opens.
 */
export async function lostFiles(bucket: R2Bucket, keys: Record<string, string>): Promise<string[]> {
  const raw = keys.raw!
  try {
    const { objects, truncated } = await bucket.list({ prefix: raw.slice(0, raw.lastIndexOf('/') + 1) })
    if (truncated) return []
    const present = new Set(objects.map(object => object.key))
    return Object.keys(keys).filter(name => !present.has(keys[name]!))
  } catch (error) {
    console.error('mailbox: could not list the files of an email', error)
    return []
  }
}
