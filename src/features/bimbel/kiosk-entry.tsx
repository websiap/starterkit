/** @jsxImportSource react */
import { createRoot } from 'react-dom/client'
import Kiosk from './app/Kiosk'

// The client bundle of /kiosk (routes/public/kiosk.tsx): a page outside the SPAs, with no login.
createRoot(document.getElementById('spa-root')!).render(<Kiosk />)
