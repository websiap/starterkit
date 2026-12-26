import type { UserStats } from '@/features/auth/contract'

export interface Business {
  [key: string]: string | number | null
  id: string
  slug: string
  name: string
  google_review_url: string
  rating_threshold: number
  gating_enabled: number
  owner_id: number
  whatsapp_contact: string
  website: string | null
  qr_code: string | null
  created_at: string
}

export interface BusinessWithStats extends Business {
  scan_count: number
  last_scan: string | null
}

export interface CreateBusinessInput {
  name: string
  googleReviewUrl: string
  ratingThreshold?: number
  gatingEnabled?: boolean
  whatsappContact: string
  website?: string | null
  qrCode?: string | null
}

export interface UpdateBusinessInput {
  name?: string
  googleReviewUrl?: string
  ratingThreshold?: number
  gatingEnabled?: boolean
  whatsappContact?: string
  website?: string | null
}

export interface ScanStats {
  count: number
  lastScan: string | null
}

export type QrLookupResult =
  | { activated: false }
  | { activated: true; id: string; name: string }
  | { activated: true; authorized: false }

/** `value` when it is an http(s) address (never `javascript:` and the like), otherwise undefined. */
export function httpUrl(value: string): string | undefined {
  try {
    const { protocol } = new URL(value)
    return protocol === 'http:' || protocol === 'https:' ? value : undefined
  } catch {
    return undefined
  }
}

/** An account as the owners page lists it. Owners sign in with their email. */
export type Owner = {
  id: number
  email: string
  role: 'admin' | 'member'
  must_change_password: boolean
  active: boolean
  created_at: string
}

export type OwnersResult = { owners: Owner[] } | { error: string; status: number }
export type OwnerActionResult =
  | { owner: Owner; link: string }
  | { link: string }
  | { success: true }
  | { error: string; status: number }

/** Owners whose account is on. The starter counts every account; the one admin, who is reading this, is always active. */
export const activeOwners = (stats: UserStats) => stats.total - stats.inactive - stats.admins
