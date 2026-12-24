/** @jsxImportSource react */
import { UserX } from 'lucide-react'
import { DropdownMenuItem } from '@/ui/components/dropdown-menu'
import type { AccountItemProps } from '@/ui/pages'

/** "Hapus akun saya" in the account menu of both areas; a full-page link, since /admin is another SPA. */
export default function DeleteItem(props: AccountItemProps) {
  const content = <><UserX className={props.variant === 'drawer' ? 'size-5 shrink-0' : undefined} />Hapus akun saya</>
  return props.variant === 'menu'
    ? <DropdownMenuItem asChild><a href="/app/hapus-akun">{content}</a></DropdownMenuItem>
    : <a href="/app/hapus-akun" className={props.className}>{content}</a>
}
