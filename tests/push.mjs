import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import assert from 'node:assert/strict'
import { webRoot } from './web.mjs'

const listeners = {},
  shown = [],
  navigations = []
const self = {
  location: { origin: 'https://cloudder.example' },
  addEventListener: (type, handler) => {
    listeners[type] = handler
  },
  registration: { showNotification: async (title, payload) => shown.push({ title, ...payload }) },
  clients: {
    matchAll: async () => [
      {
        url: 'https://cloudder.example/home',
        navigate: async (url) => navigations.push(url),
        focus: async () => {},
      },
    ],
    openWindow: async (url) => navigations.push(url),
  },
}
runInNewContext(readFileSync(webRoot + '/public/sw.js', 'utf8'), { self, URL })
let done
listeners.push({
  data: {
    json: () => ({ id: 'event-one', body: 'private post content', url: 'https://untrusted.example' }),
  },
  waitUntil: (promise) => {
    done = promise
  },
})
await done
assert.equal(shown[0].title, 'Cloudder')
assert.equal(shown[0].tag, 'event-one')
assert(!JSON.stringify(shown).includes('private post content'))
assert(!JSON.stringify(shown).includes('untrusted.example'))
listeners.notificationclick({
  notification: { close() {} },
  waitUntil: (promise) => {
    done = promise
  },
})
await done
assert.deepEqual(navigations, ['/notifications'])
console.log('Push payload privacy, event tags, and notification navigation passed.')
