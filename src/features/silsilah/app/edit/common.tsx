/** @jsxImportSource react */
import type { ReactNode } from 'react'
import { toast } from 'sonner'
import { Label } from '@/ui/components/label'
import { RequestError, queryClient } from '@/ui/shared'

export const selectClass = 'h-9 w-full rounded-md border bg-background px-3 text-sm'

export function Field({ label, htmlFor, hint, children }: { label: string; htmlFor?: string; hint?: string; children: ReactNode }) {
  return <div className="space-y-1.5">
    <Label htmlFor={htmlFor}>{label}</Label>
    {children}
    {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
  </div>
}

export const SUBTYPE_LABELS = {
  biologicalParent: 'Orang tua kandung', adoptiveParent: 'Orang tua angkat', fosterParent: 'Orang tua asuh', guardian: 'Wali', stepParent: 'Orang tua tiri',
  partner: 'Pasangan', spouse: 'Suami/istri', formerPartner: 'Mantan pasangan', formerSpouse: 'Mantan suami/istri',
  sibling: 'Saudara kandung', halfSibling: 'Saudara tiri (satu orang tua)', adoptiveSibling: 'Saudara angkat', fosterSibling: 'Saudara asuh', stepSibling: 'Saudara tiri',
} as const

/**
 * Tells the user why a write failed. A 409 means someone changed the record first: the toast says who, and every query
 * is refetched so the page shows their change. The dialog stays open with what the user typed.
 */
export function reportFailure(error: unknown): 'conflict' | 'failed' {
  if (error instanceof RequestError) {
    toast.error(error.message)
    if (error.status === 409) {
      void queryClient.invalidateQueries()
      return 'conflict'
    }
    return 'failed'
  }
  toast.error('Gagal menyimpan. Periksa sambungan, lalu coba lagi.')
  return 'failed'
}
