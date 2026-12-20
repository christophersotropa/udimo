import { resolve } from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    rollupOptions: {
      // Three pages, each built with only the code it uses: the landing
      // page (index.html, at /), the editor (edit.html, at /edit) and the
      // dashboard (projects.html, at /projects).
      input: {
        landing: resolve(import.meta.dirname, 'index.html'),
        edit: resolve(import.meta.dirname, 'edit.html'),
        projects: resolve(import.meta.dirname, 'projects.html'),
      },
    },
  },
  test: {
    // Tests never use your real Supabase project, even with a .env.local
    // file present: blank settings mean "no accounts" (lib/supabase.ts), the
    // same as in CI. Cloud code is tested with fakes instead.
    env: { VITE_SUPABASE_URL: '', VITE_SUPABASE_PUBLISHABLE_KEY: '' },
  },
})
