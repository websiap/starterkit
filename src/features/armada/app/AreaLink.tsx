/** @jsxImportSource react */
import { Link, useLocation, type LinkProps } from 'react-router-dom'

const areaOf = (path: string) => path.split(/[/?#]/)[1]

/** Every link of this plugin. /app and /admin are two bundles, so a link into the other one loads the page anew; inside one, the router knows only its own pages. */
export function AreaLink({ to, ...props }: Omit<LinkProps, 'to'> & { to: string }) {
  const { pathname } = useLocation()
  return <Link to={to} reloadDocument={areaOf(to) !== areaOf(pathname)} {...props} />
}
