import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './dashboard.css'
import { startAuth } from '../store/authStore.ts'
import { Dashboard } from './Dashboard.tsx'

// The dashboard page (/projects): your projects, and a new blank one.
// Accounts are optional: startAuth does nothing without a Supabase project.
startAuth()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Dashboard />
  </StrictMode>,
)
