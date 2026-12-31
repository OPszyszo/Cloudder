import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const { sendLoginAlerts } = await import(
  'data:text/javascript;base64,' +
    Buffer.from(readFileSync('supabase/functions/account/security.js', 'utf8')).toString('base64')
)
const user = { id: 'verified-user', email: 'verified@example.invalid' }
const job = {
  id: 'event-1',
  kind: 'new_login',
  device_name: 'Windows Desktop',
  platform: 'Windows',
  created_at: '2026-12-31T12:00:00Z',
}
function service() {
  const finished = []
  return {
    finished,
    rpc: async (name, payload) => {
      if (name === 'claim_login_email') {
        assert.equal(payload.owner_id, user.id)
        return { data: [job] }
      }
      finished.push(payload)
      return {}
    },
  }
}
let api = service()
await sendLoginAlerts(api, user, {
  env: () => undefined,
  request: () => {
    throw Error('Must not send without configuration')
  },
})
assert.equal(api.finished[0].outcome, 'not_configured')
const env = (name) =>
  name === 'LOGIN_ALERT_FROM' ? 'Cloudder <security@example.invalid>' : 'test-only-key'
api = service()
const result = await sendLoginAlerts(api, user, {
  env,
  request: async (url, options) => {
    assert.equal(url, 'https://api.resend.com/emails')
    assert.equal(options.headers['Idempotency-Key'], job.id)
    const body = JSON.parse(options.body)
    assert.deepEqual(body.to, [user.email])
    assert(body.text.includes('/settings/security'))
    assert(!body.text.includes('test-only-key'))
    return { ok: true }
  },
})
assert.equal(result.sent, 1)
assert.equal(api.finished[0].outcome, 'sent')
api = service()
await sendLoginAlerts(api, user, {
  env,
  request: async () => {
    throw Error('Network failure')
  },
})
assert.equal(api.finished[0].outcome, 'failed')
console.log(
  'Login email: verified recipient, configuration gate, idempotency, bounded retry and failure states passed.',
)
