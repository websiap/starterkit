/** @jsxImportSource react */
import type { ReactNode } from 'react'
import { Navigate } from 'react-router-dom'
import { useCounts } from './session'

/** The server refuses anyone else anyway; this sends them to a page they can use. */
export function ForModerators({ children }: { children: ReactNode }) {
  return useCounts()?.moderation === null ? <Navigate to="/app" replace /> : children
}
