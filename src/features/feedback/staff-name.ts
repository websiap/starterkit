// The name of a team member under what they wrote. Runs inside the Durable Object.

/** The account of an author, joined from `users`: nulls when it was deleted (or nobody of the team wrote the row). */
export type StaffAccount = { username: string | null; display_name: string | null }

/**
 * Staff see who it was: the display name, else the sign-in name. A visitor never gets the sign-in name: `forVisitorsOf`
 * (the product's name) stands in when the account has no display name, or one that only repeats the sign-in name (the
 * profile form starts with it filled in). Pages mark both with "Tim".
 */
export function staffName({ username, display_name }: StaffAccount, forVisitorsOf: string | null): string {
  if (username === null) return 'Mantan anggota tim'
  const name = display_name?.trim() ?? ''
  if (forVisitorsOf === null) return name || username
  return name && name !== username ? name : forVisitorsOf
}
