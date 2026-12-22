/** What a Durable Object method answers when it cannot do what was asked; trpc.ts (`ok`) turns it into a tRPC error. */
export type Failure = { error: 'BAD_GATEWAY' | 'BAD_REQUEST' | 'FORBIDDEN' | 'NOT_FOUND' | 'TOO_MANY_REQUESTS' | 'UNAUTHORIZED'; message?: string }

/** Also the answer for a record of another user: whether it exists is not told. */
export const notFound = (what: string): Failure => ({ error: 'NOT_FOUND', message: `${what} not found` })
