/** @jsxImportSource react */
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import ImageEditor from './ImageEditor'

if (typeof window !== 'undefined' && 'serviceWorker' in navigator && window.location.protocol === 'https:') {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sebarayat-sw.js').catch(() => {})
  })
}

createRoot(document.getElementById('spa-root')!).render(
  <StrictMode>
    <ImageEditor />
  </StrictMode>,
)
