/** @jsxImportSource react */
// The participant's pages: `/`, `/u/<code>`, and `/kerjakan?id=<attempt>`. Apart from the staff app, and small on purpose.
import { createRoot } from 'react-dom/client'
import { Front, Link } from './Enter'
import { useAddress } from './frame'
import { sweepKept } from './kept'
import { Work } from './Work'

function Exam() {
  const address = new URL(useAddress(), location.origin), code = /^\/u\/([^/]+)$/.exec(address.pathname)?.[1], id = Number(address.searchParams.get('id'))
  if (code) return <Link key={code} code={decodeURIComponent(code)} />
  if (address.pathname === '/kerjakan' && Number.isSafeInteger(id) && id > 0) return <Work key={id} id={id} />
  return <Front />
}
sweepKept()
createRoot(document.getElementById('spa-root')!).render(<Exam />)
