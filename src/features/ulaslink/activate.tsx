/** @jsxImportSource react */
import { createRoot } from 'react-dom/client'
import { ThemeMenu } from '@/ui/ThemeMenu'
import Activate from './app/Activate'

// The client bundle of /activate (routes/public/activate.tsx), outside the SPAs like the starter's account screens.
createRoot(document.getElementById('spa-root')!).render(<>
  <ThemeMenu className="fixed top-4 right-4" />
  <Activate />
</>)
