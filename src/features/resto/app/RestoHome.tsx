/** @jsxImportSource react */
import { Link } from 'react-router-dom'
import { Building2, Store, Users } from 'lucide-react'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/ui/components/card'
import { Skeleton } from '@/ui/components/skeleton'
import { ROLE_LABELS } from '../contract'
import { useMe } from './ActiveOutlet'
import { sessionUser } from './navState'
import SetupWizard, { savedProgress } from './SetupWizard'

/** Outlet selector: the user picks a company and outlet explicitly; nothing is chosen for them. */
export default function RestoHome() {
  const me = useMe()
  // A starter administrator without a company, or one halfway through setup, gets the wizard here (SPEC "Onboarding").
  const starterAdmin = sessionUser()?.role === 'admin'
  if (me.data && ((starterAdmin && !me.data.companies.length) || (savedProgress() && me.data.companies.some((c) => c.admin)) || me.data.companies.some((c) => c.admin && !c.outlets.length))) {
    return <SetupWizard me={me.data} />
  }
  return <div className="space-y-6">
    <div className="space-y-1">
      <h1 className="text-2xl font-semibold tracking-tight">Restoran</h1>
      <p className="text-sm text-muted-foreground">Pilih outlet untuk bekerja. Peran Anda mengikuti perusahaan dan outlet yang dipilih.</p>
    </div>
    {me.isPending && <Skeleton className="h-32 w-full" />}
    {me.isError && <Alert variant="destructive" role="alert"><AlertDescription>{me.error.message} <Button variant="link" className="h-auto p-0" onClick={() => void me.refetch()}>Coba lagi</Button></AlertDescription></Alert>}
    {me.data && !me.data.companies.length && <Alert><AlertDescription>Akun ini belum terdaftar di restoran mana pun. Minta pemilik restoran menambahkan akun Anda, lalu muat ulang halaman ini.</AlertDescription></Alert>}
    {me.data?.companies.map((company) => <Card key={company.id}>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
        <CardTitle className="flex items-center gap-2"><Building2 className="size-5" aria-hidden />{company.name}</CardTitle>
        {company.admin && <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline"><Link to={company.outlets[0] ? `/app/resto/o/${company.outlets[0].id}/config?tab=outlets` : `/app/resto/c/${company.id}/outlets`}><Store />Kelola outlet</Link></Button>
          <Button asChild variant="outline"><Link to={company.outlets[0] ? `/app/resto/o/${company.outlets[0].id}/config?tab=staff` : `/app/resto/c/${company.id}/members`}><Users />Kelola staf</Link></Button>
        </div>}
      </CardHeader>
      <CardContent>
        {!company.outlets.length && <p className="text-sm text-muted-foreground">{company.admin ? 'Belum ada outlet. Tambahkan lewat Kelola outlet.' : 'Belum ada outlet untuk Anda. Minta pemilik restoran menugaskan Anda ke sebuah outlet.'}</p>}
        <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {company.outlets.map((outlet) => <li key={outlet.id}>
            <Link to={`/app/resto/o/${outlet.id}`} className="flex items-center justify-between gap-3 rounded-lg border p-3 transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50">
              <span className="min-w-0"><span className="block truncate font-medium">{outlet.name}</span><span className="block text-xs text-muted-foreground">{outlet.code}{outlet.active ? '' : ' · Nonaktif'}</span></span>
              <Badge variant="secondary">{ROLE_LABELS[outlet.role]}</Badge>
            </Link>
          </li>)}
        </ul>
      </CardContent>
    </Card>)}
  </div>
}
