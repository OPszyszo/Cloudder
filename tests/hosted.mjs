import assert from 'node:assert/strict'
import { loadEnvFile } from 'node:process'
import { existsSync } from 'node:fs'
const env = existsSync('github/.env.local') ? 'github/.env.local' : '.env.local'
if (existsSync(env)) loadEnvFile(env)
const { VITE_SUPABASE_URL: url, VITE_SUPABASE_PUBLISHABLE_KEY: apikey } = process.env
assert(url && apikey, 'Configure the Supabase URL and public key')
const request = (route, body) =>
  fetch(url + route, {
    method: body ? 'POST' : 'GET',
    headers: { apikey, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  })
const service = await request('/rest/v1/rpc/service_status', {})
assert.equal(service.status, 200)
const data = await service.json()
assert.deepEqual(Object.keys(data).sort(), [
  'active',
  'announcement',
  'ends_at',
  'starts_at',
  'updated_at',
])
console.log('Standalone public status is reachable. Maintenance active:', data.active)
const settings = await (await request('/auth/v1/settings')).json()
console.log('Auth configuration', {
  email: settings.external.email,
  confirmation: !settings.mailer_autoconfirm,
  google: settings.external.google,
  discord: settings.external.discord,
})
const account = await request('/functions/v1/account', { operation: 'cleanup' })
console.log('Signed-out function response', account.status, (await account.text()).slice(0, 140))
assert.equal(account.status, 401)
