/** @jsxImportSource react */
import { Link } from 'react-router-dom'
import { connectorUpdate, type Site, type Snapshot } from '@/features/sites/contract'
import { CONNECTOR_ZIP } from './format'

/** The notice on a tab whose connector is too old for it. `what` is what it cannot do yet ("mengelola plugin dan tema"). */
export function OldConnector({ site, snapshot, what }: { site: Site; snapshot: Snapshot; what: string }) {
  return <p className="rounded-xl border border-warning/40 bg-warning/10 p-4 text-sm">
    Connector Jagawp di situs ini ({snapshot.connector}) belum bisa {what}. {connectorUpdate(snapshot) === 'self'
      ? <>Perbarui connector dulu lewat <Link className="font-medium text-primary underline underline-offset-4" to={`/app/pembaruan?sites=${site.id}`}>Pembaruan</Link>.</>
      : <>Perbarui sekali secara manual: <a className="font-medium text-primary underline underline-offset-4" href={CONNECTOR_ZIP} download>unduh connector</a>, lalu pasang lewat Plugin › Tambah Baru › Unggah Plugin (langkahnya ada di tab Pembaruan).</>}
  </p>
}
