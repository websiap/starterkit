/**
 * Whether the Worker really binds an R2 bucket, under any name (an app installed without its bucket has none).
 * By class name: the runtime has no global `R2Bucket` for `instanceof`, and a service binding seems to have any method.
 */
export const hasBucket = (env: object) => Object.values(env).some(binding => binding?.constructor?.name === 'R2Bucket')
