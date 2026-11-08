// Shared by client and server.

export type GobizStatus = 'active' | 'expired'

export type GobizOutlet = { id: string; name: string }

/** The merchant's GoBiz connection as the dashboard shows it. Tokens never leave the server. */
export type GobizConnection = {
  email: string
  status: GobizStatus
  outlets: GobizOutlet[]
  last_error: string | null
  last_polled_at: number | null
  connected_at: number
}

export type GobizLogin = { email: string; password: string }

/** Validates the login form. The password is passed to GoBiz once and never stored. */
export function parseGobizLogin(value: unknown): GobizLogin | { error: string } {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { error: 'Data login tidak valid.' }
  const { email, password } = value as Record<string, unknown>
  if (typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) || email.length > 200) return { error: 'Isi email akun GoBiz yang valid.' }
  if (typeof password !== 'string' || !password || password.length > 200) return { error: 'Isi password akun GoBiz.' }
  return { email: email.trim().toLowerCase(), password }
}
