import { isId, plainObject, text } from '@/features/common/contract'

export type Location = {
  id: number
  name: string
  latitude: number
  longitude: number
  /** Check-in is accepted within this distance of the point. */
  radius_m: number
  created_at: string
  employee_count: number
}

export type LocationInput = Pick<Location, 'name' | 'latitude' | 'longitude' | 'radius_m'>

export const LOCATION_LIMITS = { name: 255, radiusMin: 10, radiusMax: 5000 } as const

export function parseLocation(value: unknown): LocationInput | null {
  const input = plainObject(value)
  if (!input) return null
  const name = text(input.name, LOCATION_LIMITS.name, true)
  const { latitude, longitude, radius_m } = input
  if (!name || typeof latitude !== 'number' || typeof longitude !== 'number' || !Number.isFinite(latitude) || !Number.isFinite(longitude)) return null
  if (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) return null
  if (!isId(radius_m) || radius_m < LOCATION_LIMITS.radiusMin || radius_m > LOCATION_LIMITS.radiusMax) return null
  return { name, latitude, longitude, radius_m }
}
