import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import assert from 'node:assert/strict'

const source = readFileSync('supabase/functions/account/index.js', 'utf8').replace(/^import .*\n/gm, '')
const caller = '11111111-1111-4111-8111-111111111111'
const target = '22222222-2222-4222-8222-222222222222'
async function request({
  isAdmin = false,
  confirmation = 'DELETE',
  id = target,
  authorized = true,
  prepareError = null,
  operation = 'admin_delete',
} = {}) {
  const events = []
  let handler
  const admin = {
    auth: {
      getUser: async () => ({ data: { user: { id: caller } } }),
      admin: {
        deleteUser: async (id) => {
          events.push(['delete', id])
          return {}
        },
      },
    },
    storage: {
      from: () => ({
        remove: async (paths) => {
          events.push(['media', paths])
          return {}
        },
      }),
    },
    rpc: async (name, args) => {
      events.push([name, args])
      if (name === 'deletion_authorized') return { data: authorized }
      if (name === 'pending_removal') return { data: [] }
      return { data: null }
    },
  }
  const client = {
    rpc: async (name) => (name === 'read_data' ? { data: { admin: isAdmin } } : { error: prepareError }),
  }
  let clients = 0
  runInNewContext(source, {
    createClient: () => (clients++ === 0 ? admin : client),
    imageSize: () => ({}),
    dispatchPush: async () => {},
    pushConfiguration: () => ({ browser: false, android: false }),
    Deno: {
      env: { get: () => 'local-test' },
      serve: (callback) => {
        handler = callback
      },
    },
    EdgeRuntime: { waitUntil() {} },
    Response,
    Request,
    File,
    Uint8Array,
    console,
  })
  const response = await handler(
    new Request('https://local.example/functions/v1/account', {
      method: 'POST',
      headers: { Authorization: 'Bearer local-test', 'Content-Type': 'application/json' },
      body: JSON.stringify({ operation, id, confirmation }),
    }),
  )
  return { status: response.status, body: await response.json(), events }
}
assert.equal((await request()).status, 403)
assert.deepEqual((await request()).events, [])
assert.equal((await request({ isAdmin: true, confirmation: 'wrong' })).status, 400)
assert.equal((await request({ isAdmin: true, id: caller })).status, 400)
assert.equal(
  (await request({ isAdmin: true, prepareError: { message: 'Protected account' } })).status,
  403,
)
const blocked = await request({ isAdmin: true, authorized: false })
assert.equal(blocked.status, 403)
assert(!blocked.events.some(([name]) => name === 'pending_removal' || name === 'delete'))
const deleted = await request({ isAdmin: true })
assert.equal(deleted.status, 200)
assert.equal(deleted.events.at(-1)[0], 'delete')
assert.equal(deleted.events.at(-1)[1], target)
assert.equal((await request({ operation: 'push_config' })).body.android, false)
console.log(
  'Account function denies unauthorized, self, protected, and unconfirmed deletion; authorized deletion targets only the confirmed account.',
)
