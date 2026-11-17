/** @jsxImportSource react */
import { createRoot } from 'react-dom/client'
import { ThemeMenu } from '@/ui/ThemeMenu'
import Installer from './app/Installer'

// The page at `/` and /oauth/callback (routes/public).
createRoot(document.getElementById('spa-root')!).render(<>
  <ThemeMenu className="fixed top-4 right-4" />
  <Installer />
</>)
