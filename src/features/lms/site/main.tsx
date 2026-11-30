/** @jsxImportSource react */
// The public pages' React island. The server renders the page and an element `#lms-root` whose `data-page` says which
// screen mounts there, with its data in `#lms-data`. The HTML is the same for every visitor; the screens add the
// signed-in member's enrollment, progress and notes, read from the member API (401 when nobody is signed in).
import { createRoot } from 'react-dom/client'
import { Toaster } from 'sonner'
import { CourseBox } from './CourseBox'
import type { IslandData } from './island'
import { LessonBox } from './LessonBox'

const root = document.getElementById('lms-root')
if (root) {
  const data = JSON.parse(document.getElementById('lms-data')?.textContent || '{}') as IslandData
  const page = root.dataset.page
  createRoot(root).render(<>
    {page === 'course' && <CourseBox data={data} />}
    {page === 'lesson' && <LessonBox data={data} />}
    <Toaster position="top-center" richColors />
  </>)
}
