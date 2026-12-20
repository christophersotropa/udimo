import { createClient } from '@supabase/supabase-js'

// For tests only (projects.test.ts, versions.test.ts).
// The real Supabase client, but its web requests go to `fetch` below instead
// of the internet. Each test says what the "server" answers, then checks the
// request Udimo sent: which table, which filters, what data.
export function fakeServer(reply: {
  status?: number
  body: unknown
  headers?: Record<string, string>
}) {
  const requests: { method: string; url: URL; body: unknown }[] = []
  const fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    requests.push({
      method: init?.method ?? 'GET',
      url: new URL(String(input)),
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    })
    return new Response(
      reply.status === 204 ? null : JSON.stringify(reply.body),
      {
        status: reply.status ?? 200,
        headers: { 'Content-Type': 'application/json', ...reply.headers },
      },
    )
  }
  const client = createClient(
    'https://test.supabase.co',
    'sb_publishable_test',
    {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { fetch },
    },
  )
  return { client, requests }
}
