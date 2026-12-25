/** @jsxImportSource react */
import { LockKeyhole } from 'lucide-react'
import { Button } from '@/ui/components/button'
import { lock, useVault } from './session'

/** "Kunci" in the top bar of every page, while the vault is open. */
export function LockButton() {
  const { vault } = useVault()
  return vault && <Button type="button" variant="outline" size="sm" onClick={lock}><LockKeyhole /> Kunci</Button>
}
