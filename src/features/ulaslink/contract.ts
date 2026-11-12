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
