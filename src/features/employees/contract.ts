import type { AuthRole } from '@/features/auth/contract'
import { isId, isIsoDate, plainObject, text } from '@/features/common/contract'

export type Employee = {
  /** Employee id (not the user id). */
  id: number
  user_id: number
  username: string
  /** Of the account: an employee may have been made an admin on the users page. */
  role: AuthRole
  name: string
  position: string
  phone: string
  address: string
  /** YYYY-MM-DD or null. */
  joined_on: string | null
  shift_id: number | null
  shift_name: string | null
  /** Whole rupiah. Visible to admins only; nothing computes with it. */
  base_salary: number | null
  location_ids: number[]
  /** Whether the employee has registered a face. The descriptor itself is never sent to any client. */
  face_enrolled: boolean
  active: boolean
  must_change_password: boolean
  created_at: string
}

export type EmployeeProfile = Pick<Employee, 'name' | 'position' | 'phone' | 'address' | 'joined_on' | 'shift_id' | 'base_salary' | 'location_ids'>
export type CreateEmployeeInput = { username: unknown; password: unknown; profile: EmployeeProfile }

export const EMPLOYEE_LIMITS = { name: 255, position: 100, phone: 20, address: 1000, salaryMax: 1_000_000_000_000, locations: 100 } as const

/** Validates the profile fields. Returns null when any field is missing or out of range. */
export function parseEmployeeProfile(value: unknown): EmployeeProfile | null {
  const input = plainObject(value)
  if (!input) return null
  const name = text(input.name, EMPLOYEE_LIMITS.name, true)
  const position = text(input.position, EMPLOYEE_LIMITS.position)
  const phone = text(input.phone, EMPLOYEE_LIMITS.phone)
  const address = text(input.address, EMPLOYEE_LIMITS.address)
  if (name === null || position === null || phone === null || address === null || !/^[0-9+()\- ]*$/.test(phone)) return null
  const { joined_on, shift_id, base_salary, location_ids } = input
  if (joined_on !== null && !isIsoDate(joined_on)) return null
  if (shift_id !== null && !isId(shift_id)) return null
  if (base_salary !== null && (typeof base_salary !== 'number' || !Number.isSafeInteger(base_salary) || base_salary < 0 || base_salary > EMPLOYEE_LIMITS.salaryMax)) return null
  if (!Array.isArray(location_ids) || location_ids.length > EMPLOYEE_LIMITS.locations || !location_ids.every(isId) || new Set(location_ids).size !== location_ids.length) return null
  return { name, position, phone, address, joined_on, shift_id, base_salary, location_ids }
}

/** Account fields are validated by the auth feature when the user is created; only their presence is checked here. */
export function parseCreateEmployee(value: unknown): CreateEmployeeInput | null {
  const input = plainObject(value)
  const profile = parseEmployeeProfile(value)
  if (!input || !profile || typeof input.username !== 'string' || typeof input.password !== 'string') return null
  return { username: input.username, password: input.password, profile }
}
