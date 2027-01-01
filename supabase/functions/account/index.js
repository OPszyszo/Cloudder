import { createClient } from 'npm:@supabase/supabase-js@2.121.0'
import { imageSize } from 'npm:image-size@2.0.2'
import { dispatchPush, pushConfiguration } from './push.js'
import { checkRelease } from './releases.js'
import { sendLoginAlerts } from './security.js'

const headers = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Cache-Control': 'no-store',
}
const reply = (data, status = 200) => Response.json(data, { headers, status })
const fail = (error, status = 400) => reply({ error }, status)
const url = Deno.env.get('SUPABASE_URL')
const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'), {
  auth: { persistSession: false, autoRefreshToken: false },
})
const bucket = admin.storage.from('cloudder')

async function removeUnused(id, all) {
  do {
    const { data: paths, error } = await admin.rpc('pending_removal', {
      account_id: id,
      remove_account: all,
    })
    if (error) throw error
    if (!paths.length) return
    const removed = await bucket.remove(paths)
    if (removed.error) throw removed.error
    const discarded = await admin.rpc('discard_media', { paths })
    if (discarded.error) throw discarded.error
    if (paths.length < 100) return
  } while (all)
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers })
  if (req.method !== 'POST') return fail('Method not allowed', 405)
  const auth = req.headers.get('Authorization') || ''
  if (!auth.startsWith('Bearer ')) return fail('Sign in first.', 401)
  try {
    const jwt = auth.slice(7)
    const {
      data: { user },
      error,
    } = await admin.auth.getUser(jwt)
    if (error || !user) return fail('Sign in again.', 401)
    const client = createClient(url, Deno.env.get('SUPABASE_ANON_KEY'), {
      global: { headers: { Authorization: auth } },
      auth: { persistSession: false, autoRefreshToken: false },
    })
    if (req.headers.get('content-type')?.includes('application/json')) {
      if (Number(req.headers.get('content-length')) > 32768) return fail('Request is too large.', 413)
      const { operation, confirmation, id, platform, version } = await req.json()
      const me = await client.rpc('read_data', { section: 'me' })
      if (me.error) return fail('Account unavailable.', 403)
      if (operation === 'push_config') return reply(pushConfiguration())
      if (operation === 'login_alert') return reply(await sendLoginAlerts(admin, user))
      if (operation === 'check_release') {
        const release = await checkRelease(admin, user.id, platform, version)
        if (release?.id)
          EdgeRuntime.waitUntil(
            dispatchPush(user.id).catch((error) => console.error('Release push failed', error.name)),
          )
        return reply({ release })
      }
      if (operation === 'dispatch_push') {
        EdgeRuntime.waitUntil(
          dispatchPush(user.id).catch((error) => console.error('Push worker failed', error.name)),
        )
        return reply({ ok: true })
      }
      if (operation === 'admin_delete') {
        if (!me.data?.admin) return fail('Administrator permission required.', 403)
        if (confirmation !== 'DELETE') return fail('Type DELETE to confirm.')
        if (typeof id !== 'string' || !/^[0-9a-f-]{36}$/i.test(id) || id === user.id)
          return fail('Choose another account.', 400)
        const prepared = await client.rpc('perform_action', {
          kind: 'prepare_delete_account',
          payload: { id },
        })
        if (prepared.error) return fail(prepared.error.message, 403)
        const allowed = await admin.rpc('deletion_authorized', { caller: user.id, target: id })
        if (allowed.error || allowed.data !== true) return fail('Deletion is not permitted.', 403)
        await removeUnused(id, true)
        const deleted = await admin.auth.admin.deleteUser(id)
        if (deleted.error) throw deleted.error
        return reply({ ok: true })
      }
      if (operation === 'cleanup') {
        await removeUnused(user.id, false)
        return reply({ ok: true })
      }
      if (operation !== 'delete' || confirmation !== 'DELETE') return fail('Type DELETE to confirm.')
      if (me.data.admin)
        return fail('Have another administrator remove your admin role before deleting your account.')
      await removeUnused(user.id, true)
      const signout = await admin.auth.admin.signOut(jwt, 'global')
      if (signout.error) throw signout.error
      const deleted = await admin.auth.admin.deleteUser(user.id)
      if (deleted.error) throw deleted.error
      return reply({ ok: true })
    }
    if (
      !req.headers.get('content-type')?.includes('multipart/form-data') ||
      Number(req.headers.get('content-length')) > 10490000
    )
      return fail('Choose an image of up to 10 MB.')
    const form = await req.formData(),
      file = form.get('file'),
      type = form.get('purpose')
    if (!(file instanceof File) || !['avatar', 'badge', 'post'].includes(type))
      return fail('Choose a valid image.')
    const gate = await client.rpc('perform_action', { kind: 'upload', payload: { type } })
    if (gate.error || gate.data.error) return fail(gate.data?.error || 'Upload is not permitted.', 403)
    if (file.size > gate.data.max_mb * 1048576) return fail('Image exceeds the upload limit.')
    const bytes = new Uint8Array(await file.arrayBuffer())
    let size
    try {
      size = imageSize(bytes)
    } catch {
      return fail('Unreadable image.')
    }
    const mime = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' }[size.type]
    const max = type === 'post' ? 4096 : type === 'avatar' ? 1024 : 256
    if (
      !mime ||
      file.type !== mime ||
      !size.width ||
      !size.height ||
      Math.max(size.width, size.height) > max
    )
      return fail('Unsupported image format or dimensions.')
    const uploadId = form.get('upload_id')
    if (
      uploadId !== null &&
      (typeof uploadId !== 'string' ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(uploadId))
    )
      return fail('Invalid upload identifier.')
    const path = user.id + '/' + type + '/' + (uploadId || crypto.randomUUID()) + '.' + size.type
    const checksum = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (b) =>
      b.toString(16).padStart(2, '0'),
    ).join('')
    if (uploadId) {
      const existing = await admin.rpc('completed_upload', {
        owner_id: user.id,
        upload_path: path,
        checksum,
      })
      if (existing.error) throw existing.error
      if (existing.data === true) return reply({ path })
    }
    const uploaded = await bucket.upload(path, bytes, {
      contentType: mime,
      cacheControl: '0',
      upsert: false,
    })
    if (uploaded.error) throw uploaded.error
    const recorded = await admin.rpc('record_media', {
      owner_id: user.id,
      path,
      purpose: type,
      checksum,
    })
    if (recorded.error) {
      await bucket.remove([path])
      if (recorded.error.message === 'Duplicate image.')
        return fail('You already shared this image recently.')
      throw recorded.error
    }
    return reply({ path })
  } catch (e) {
    console.error('Account operation failed', e?.code || e?.name)
    return fail('Unable to finish this operation. Please try again.', 500)
  }
})
