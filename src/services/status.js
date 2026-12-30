export async function status() {
  const url = import.meta.env.VITE_SUPABASE_URL
  const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || import.meta.env.VITE_SUPABASE_ANON_KEY
  if (!url || !key)
    throw Error('Missing Supabase configuration. Set the project URL and publishable key.')
  const res = await fetch(url + '/rest/v1/rpc/service_status', {
    method: 'POST',
    headers: { apikey: key, 'Content-Type': 'application/json' },
    body: '{}',
    cache: 'no-store',
    signal: AbortSignal.timeout(10000),
  })
  if (!res.ok) throw Error('Unable to check Cloudder’s status.')
  const data = await res.json()
  if (typeof data?.active !== 'boolean') throw Error('Unavailable')
  return data
}
