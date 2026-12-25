// Additions to <head>: the page that opens the vault may run scripts and make requests only to this origin (SPEC
// "Pages' protection"). Only in the built app: Vite's dev server needs inline scripts and its own socket. A policy in a
// <meta> covers what comes after it, and cannot forbid framing: that needs a response header, so the starter.
const POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "connect-src 'self'",
  "style-src 'self' 'unsafe-inline'", // the UI library sets styles from script
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
].join('; ')

export default function Head({ spa }: { spa: boolean }) {
  if (!spa) return null
  return <>
    <meta name="referrer" content="no-referrer" />
    {!import.meta.env.DEV && <meta http-equiv="Content-Security-Policy" content={POLICY} />}
  </>
}
