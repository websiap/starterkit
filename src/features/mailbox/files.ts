// Deleting what the mailbox keeps in the MAIL bucket. Worker code (routes, hooks), never the Durable Object's server.ts.

/** R2 deletes at most 1000 keys per call. */
export async function deleteObjects(bucket: R2Bucket, keys: string[]) {
  for (let i = 0; i < keys.length; i += 1000) await bucket.delete(keys.slice(i, i + 1000))
}

/** Deletes every object under `prefix` (an account's `<user_id>/`). */
export async function deletePrefix(bucket: R2Bucket, prefix: string) {
  for (;;) {
    const { objects } = await bucket.list({ prefix, limit: 1000 })
    if (!objects.length) return
    await deleteObjects(bucket, objects.map(object => object.key))
  }
}
