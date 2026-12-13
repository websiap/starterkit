/** @jsxImportSource react */
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import VideoEditor from './VideoEditor'

createRoot(document.getElementById('spa-root')!).render(
  <StrictMode>
    <VideoEditor />
  </StrictMode>,
)
