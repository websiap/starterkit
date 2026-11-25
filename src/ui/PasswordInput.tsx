/** @jsxImportSource react */
// A password field with a show/hide toggle, so a long password typed on a phone can be checked before it is sent.
import { useEffect, useState, type ComponentProps } from 'react'
import { Eye, EyeOff, Lock } from 'lucide-react'
import { Input } from '@/ui/components/input'

/** `reveal`: show the text when it turns true (a password the app just generated); the toggle still works. */
export function PasswordInput({ className, reveal = false, ...props }: Omit<ComponentProps<'input'>, 'type'> & { reveal?: boolean }) {
  const [shown, setShown] = useState(reveal)
  useEffect(() => { if (reveal) setShown(true) }, [reveal])
  return <div className="relative">
    <Lock className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
    <Input {...props} type={shown ? 'text' : 'password'} autoCapitalize="none" autoCorrect="off" spellCheck={false} className={`pr-11 pl-9 ${className ?? ''}`} />
    <button type="button" onClick={() => setShown((value) => !value)} aria-label={shown ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'} aria-pressed={shown}
      className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r-md text-muted-foreground outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50">
      {shown ? <EyeOff className="size-4" aria-hidden /> : <Eye className="size-4" aria-hidden />}
    </button>
  </div>
}
