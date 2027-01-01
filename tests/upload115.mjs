import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { webcrypto, randomUUID } from 'node:crypto'

const imageSource = readFileSync(
  (existsSync('github/package.json') ? 'github/' : '') + 'src/services/images.js',
  'utf8',
)
  .replace(/^import .*\n/gm, '')
  .replace(/^export /gm, '')
let mode = 'success',
  requests = [],
  credentials = 0
class XHR {
  upload = {}
  headers = {}
  open(method, url) {
    this.method = method
    this.url = url
  }
  setRequestHeader(key, value) {
    this.headers[key] = value
  }
  send(data) {
    this.form = data
    requests.push(this)
    if (mode === 'hold') return
    queueMicrotask(() => {
      if (mode === 'network') return this.onerror()
      if (mode === 'timeout') return this.ontimeout()
      this.upload.onprogress({ lengthComputable: true, loaded: 25, total: 100 })
      this.upload.onprogress({ lengthComputable: true, loaded: 100, total: 100 })
      this.status = mode === 'server' ? 400 : 200
      this.responseText = JSON.stringify(
        mode === 'server' ? { error: 'Invalid image.' } : { path: 'account/post/stable.webp' },
      )
      this.onload()
    })
  }
  abort() {
    this.onabort?.()
  }
}
const context = {
  FormData,
  Blob,
  DOMException,
  XMLHttpRequest: XHR,
  uploadCredentials: async () => {
    credentials++
    return {
      url: 'https://example.invalid/functions/v1/account',
      headers: { apikey: 'test', Authorization: 'Bearer fixture' },
    }
  },
  edge: async () => ({ path: 'legacy-upload.webp' }),
}
runInNewContext(imageSource + '\nglobalThis.uploadForTest=upload', context)
const blob = new Blob(['image data'], { type: 'image/webp' }),
  id = randomUUID(),
  progress = []
assert.equal(
  await context.uploadForTest(blob, 'post', { id, onProgress: (n) => progress.push(n) }),
  'account/post/stable.webp',
)
assert.deepEqual(progress, [25, 100])
assert.equal(credentials, 1)
assert.equal(requests[0].form.get('upload_id'), id)
assert.equal(requests[0].headers.Authorization, 'Bearer fixture')
assert.equal(await context.uploadForTest(blob, 'avatar'), 'legacy-upload.webp')
for (const [scenario, message] of [
  ['network', /interrupted/],
  ['timeout', /timed out/],
  ['server', /Invalid image/],
]) {
  mode = scenario
  await assert.rejects(context.uploadForTest(blob, 'post', { id, onProgress() {} }), message)
}
mode = 'hold'
const controller = new AbortController(),
  cancelled = context.uploadForTest(blob, 'post', { id, signal: controller.signal, onProgress() {} })
await new Promise((resolve) => setImmediate(resolve))
controller.abort()
await assert.rejects(cancelled, /cancelled/)
mode = 'success'
await context.uploadForTest(blob, 'post', { id, onProgress() {} })
assert.equal(requests.at(-1).form.get('upload_id'), id)
const before = requests.length,
  alreadyAborted = new AbortController()
alreadyAborted.abort()
await assert.rejects(
  context.uploadForTest(blob, 'post', { id, signal: alreadyAborted.signal, onProgress() {} }),
  /cancelled/,
)
assert.equal(requests.length, before)

// Run the actual Edge handler twice, simulating a response lost after the
// first successful upload. The stable path/checksum must prevent a second copy.
const accountSource = readFileSync('supabase/functions/account/index.js', 'utf8').replace(
  /^import .*\n/gm,
  '',
)
const owner = randomUUID(),
  media = new Map(),
  objects = new Map()
let handler,
  clients = 0,
  uploaded = 0,
  gate = true
const admin = {
  auth: { getUser: async () => ({ data: { user: { id: owner } } }) },
  storage: {
    from: () => ({
      upload: async (path, bytes) => {
        uploaded++
        if (objects.has(path)) return { error: Error('exists') }
        objects.set(path, bytes)
        return {}
      },
      remove: async (paths) => {
        for (const path of paths) objects.delete(path)
        return {}
      },
    }),
  },
  rpc: async (name, args) => {
    if (name === 'completed_upload')
      return {
        data: media.get(args.upload_path)?.checksum === args.checksum && objects.has(args.upload_path),
      }
    if (name === 'record_media') {
      media.set(args.path, args)
      return {}
    }
    throw Error('Unexpected RPC ' + name)
  },
}
const client = {
  rpc: async () => (gate ? { data: { max_mb: 10 } } : { data: { error: 'Upload forbidden.' } }),
}
runInNewContext(accountSource, {
  createClient: () => (clients++ === 0 ? admin : client),
  imageSize: () => ({ type: 'webp', width: 100, height: 100 }),
  Deno: {
    env: { get: () => 'fixture' },
    serve: (fn) => {
      handler = fn
    },
  },
  crypto: webcrypto,
  Response,
  Request,
  File,
  Uint8Array,
  console: { error() {} },
})
async function send(uploadId, content = 'image data') {
  const data = new FormData()
  data.append('purpose', 'post')
  data.append('file', new Blob([content], { type: 'image/webp' }), 'image.webp')
  if (uploadId !== undefined) data.append('upload_id', uploadId)
  const response = await handler(
    new Request('https://example.invalid/functions/v1/account', {
      method: 'POST',
      headers: { Authorization: 'Bearer test' },
      body: data,
    }),
  )
  return { status: response.status, body: await response.json() }
}
const first = await send(id)
assert.equal(first.status, 200)
const second = await send(id)
assert.equal(second.status, 200)
assert.equal(second.body.path, first.body.path)
assert.equal(uploaded, 1)
assert.equal(media.size, 1)
assert.equal(objects.size, 1)
assert.equal((await send('../another-user/path')).status, 400)
assert.equal((await send(id, 'different bytes')).status, 500)
assert.equal(objects.size, 1)
gate = false
assert.equal((await send(randomUUID())).status, 403)
console.log(
  'Upload progress, network failure, timeout, cancellation, retry IDs, server authorization and lost-response idempotency passed.',
)
