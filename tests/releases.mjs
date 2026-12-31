import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import assert from 'node:assert/strict'
const source =
  readFileSync('supabase/functions/account/releases.js', 'utf8').replaceAll('export ', '') +
  '\nthis.normalizeRelease=normalizeRelease;this.checkRelease=checkRelease'
let response = {
  id: 123,
  tag_name: 'v1.2.0',
  name: 'Cloudder 1.2',
  html_url: 'https://github.com/OPszyszo/Cloudder/releases/tag/v1.2.0',
}
let requests = 0,
  claim = true,
  cached,
  calls = []
const scope = {
  console,
  AbortSignal,
  fetch: async (url) => {
    assert.equal(url, 'https://api.github.com/repos/OPszyszo/Cloudder/releases/latest')
    requests++
    return { ok: true, json: async () => response }
  },
}
runInNewContext(source, scope)
assert.equal(scope.normalizeRelease({ ...response, prerelease: true }), null)
assert.equal(scope.normalizeRelease({ ...response, draft: true }), null)
assert.equal(scope.normalizeRelease({ ...response, html_url: 'https://example.invalid/evil' }), null)
assert.equal(scope.normalizeRelease({ ...response, tag_name: 'v1.2.3-beta' }), null)
assert.equal(scope.normalizeRelease({ ...response, tag_name: 'v1.2' }).version, '1.2.0')
const admin = {
  rpc: async (name, args) => {
    calls.push([name, args])
    if (name === 'claim_release_check') return { data: claim }
    if (name === 'cache_github_release') {
      cached = args.item
      return {}
    }
    return { data: { id: 'test-notice' } }
  },
}
await scope.checkRelease(admin, 'self', 'windows', '1.1.0')
assert.equal(requests, 1)
assert.equal(cached.version, '1.2.0')
assert.equal(calls.at(-1)[1].recipient_id, 'self')
claim = false
await scope.checkRelease(admin, 'self', 'android', '1.1.0')
assert.equal(requests, 1, 'A cached release must not fetch GitHub again')
await assert.rejects(() => scope.checkRelease(admin, 'self', 'browser', '1.1.0'))
console.log(
  'Release checks accept stable GitHub versions, reject external links, cache requests, and target only the signed-in native user.',
)
