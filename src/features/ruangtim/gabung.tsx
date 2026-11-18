/** @jsxImportSource react */
import { createRoot } from 'react-dom/client'
import { ThemeMenu } from '@/ui/ThemeMenu'
import Join from './app/Join'

// The client bundle of /gabung/<token> (routes/public/gabung/[token].tsx), outside the SPAs like the starter's
// account screens.
createRoot(document.getElementById('spa-root')!).render(<>
  <ThemeMenu className="fixed top-4 right-4" />
  <Join />
</>)
