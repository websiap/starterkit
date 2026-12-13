// The signed-in staff account's access in the browser, loaded by the client's `session` hook before the first page.
// It only hides what the API would refuse (permissions.ts).
import { can, type Access, type Permission } from './permissions'

let access: Access = { full: false, permissions: [] }

export async function loadAccess() {
  // On a failure the last known access stays: the server checks every request anyway.
  const response = await fetch('/api/admin/shopkit/access').catch(() => null)
  if (response?.ok) access = await response.json() as Access
}
export const currentAccess = () => access
/** Whether the signed-in staff account has one of these permissions. */
export const allowed = (...any: Permission[]) => can(access, ...any)
