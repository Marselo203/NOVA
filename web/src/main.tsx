import { lazy, StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router'
import './index.css'

// Dos sitios en una SPA: la tienda pública en / y el panel del personal en /panel. Cada uno se descarga solo si se usa.
const enPanel = /^\/panel(\/|$)/.test(window.location.pathname)
const Sitio = lazy(() => (enPanel ? import('./App.tsx') : import('./tienda/Tienda.tsx')))

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter basename={enPanel ? '/panel' : '/'}>
      <Suspense>
        <Sitio />
      </Suspense>
    </BrowserRouter>
  </StrictMode>,
)
