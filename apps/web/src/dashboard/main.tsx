import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './dashboard.css'
// The fonts the card pictures use most (the editor loads every weight).
import '@fontsource/fredoka-one/400.css'
import '@fontsource/roboto/400.css'
import '@fontsource/roboto/700.css'
import '@fontsource/source-sans-3/400.css'
import '@fontsource/source-sans-3/600.css'
import '@fontsource/source-sans-3/700.css'
import { startAuth } from '../store/authStore.ts'
import { Dashboard } from './Dashboard.tsx'

// The dashboard page (/projects): your projects, and ways to start a new one.
// Accounts are optional: startAuth does nothing without a Supabase project.
startAuth()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Dashboard />
  </StrictMode>,
)
