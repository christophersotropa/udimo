import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  test: {
    // Tests never use your real Supabase project, even with a .env.local
    // file present: blank settings mean "no accounts" (lib/supabase.ts), the
    // same as in CI. Cloud code is tested with fakes instead.
    env: { VITE_SUPABASE_URL: '', VITE_SUPABASE_PUBLISHABLE_KEY: '' },
  },
})
