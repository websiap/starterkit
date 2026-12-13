/** @jsxImportSource react */
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import ImageEditor from './ImageEditor'

createRoot(document.getElementById('spa-root')!).render(
  <StrictMode>
    <ImageEditor />
  </StrictMode>,
)
