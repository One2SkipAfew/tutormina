import { StrictMode, Suspense, lazy } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { schoolsBasename } from './schools/lib/host'

// Recover cleanly when a new production deployment invalidates an older tab's lazy chunk hashes.
const CHUNK_RELOAD_KEY = 'tutormina-chunk-reload-ts'
window.addEventListener('vite:preloadError', (event) => {
  const lastReload = Number(window.sessionStorage.getItem(CHUNK_RELOAD_KEY) || '0')
  const now = Date.now()
  if (now - lastReload > 15000) {
    event.preventDefault()
    window.sessionStorage.setItem(CHUNK_RELOAD_KEY, String(now))
    window.location.reload()
  }
})

// TutorMina Schools shares this bundle and Netlify site. It is chosen by hostname
// (schools.tutormina.africa) or the /schools path, and loaded lazily so TutorMina visitors
// never download it.
// eslint-disable-next-line react-refresh/only-export-components
const SchoolsApp = lazy(() => import('./schools/SchoolsApp'))
const schoolsBase = schoolsBasename()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {schoolsBase === null ? <App /> : (
      <Suspense fallback={null}>
        <SchoolsApp basename={schoolsBase} />
      </Suspense>
    )}
  </StrictMode>,
)
