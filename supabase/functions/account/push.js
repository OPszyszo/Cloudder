import { createClient } from 'npm:@supabase/supabase-js@2.121.0'

export function pushConfiguration() {
  return {
    browser: !!(Deno.env.get('VAPID_PUBLIC_KEY') && Deno.env.get('VAPID_PRIVATE_KEY') && Deno.env.get('VAPID_SUBJECT')),
    android: !!Deno.env.get('FIREBASE_SERVICE_ACCOUNT'),
    publicKey: Deno.env.get('VAPID_PUBLIC_KEY') || null,
  }
}
let googleToken, googleExpiry = 0
async function firebaseToken(account) {
  if (googleToken && googleExpiry > Date.now() + 60000) return googleToken
  const { importPKCS8, SignJWT } = await import('npm:jose@6.1.3')
  const key = await importPKCS8(account.private_key, 'RS256')
  const assertion = await new SignJWT({ scope: 'https://www.googleapis.com/auth/firebase.messaging' })
    .setProtectedHeader({ alg: 'RS256' }).setIssuer(account.client_email)
    .setAudience('https://oauth2.googleapis.com/token').setIssuedAt().setExpirationTime('1h').sign(key)
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
    signal: AbortSignal.timeout(10000),
  })
  if (!response.ok) throw Error('Firebase authorization failed')
  const body = await response.json()
  googleToken = body.access_token; googleExpiry = Date.now() + body.expires_in * 1000
  return googleToken
}
export async function dispatchPush(sender) {
  const configured = pushConfiguration()
  if (!configured.browser && !configured.android) return
  const admin = createClient(Deno.env.get('SUPABASE_URL'), Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false, autoRefreshToken: false } })
  const { data: jobs, error } = await admin.rpc('claim_push_jobs', { sender })
  if (error) throw error
  const webpush = configured.browser ? (await import('npm:web-push@4.0.0')).default : null
  if (webpush) webpush.setVapidDetails(Deno.env.get('VAPID_SUBJECT'), Deno.env.get('VAPID_PUBLIC_KEY'), Deno.env.get('VAPID_PRIVATE_KEY'))
  for (const job of jobs || []) {
    let expired = false
    try {
      if (job.platform === 'android' && configured.android) {
        const account = JSON.parse(Deno.env.get('FIREBASE_SERVICE_ACCOUNT'))
        if (!/^[a-z0-9-]+$/.test(account.project_id)) throw Error('Invalid Firebase project')
        const response = await fetch('https://fcm.googleapis.com/v1/projects/' + account.project_id + '/messages:send', {
          method: 'POST', headers: { Authorization: 'Bearer ' + await firebaseToken(account), 'Content-Type': 'application/json' },
          body: JSON.stringify({ message: { token: job.subscription.token,
            notification: { title: 'Cloudder', body: 'You have new activity. Open Cloudder to view it.' },
            data: { url: '/notifications', event_id: job.id },
            android: { ttl: '3600s', collapse_key: job.id, notification: { channel_id: 'cloudder_activity', tag: job.id } },
          } }), signal: AbortSignal.timeout(10000),
        })
        if (!response.ok) {
          const body = await response.json().catch(() => ({}))
          expired = body.error?.details?.some((detail) => detail.errorCode === 'UNREGISTERED') || false
          if (!expired) throw Error('Firebase delivery failed')
        }
      } else if (job.platform === 'browser' && webpush) {
        const endpoint = new URL(job.subscription.endpoint)
        if (endpoint.protocol !== 'https:' || !/^(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9.-]+\.notify\.windows\.com)$/.test(endpoint.hostname)) throw Error('Unsupported push endpoint')
        await webpush.sendNotification(job.subscription, JSON.stringify({ id: job.id }), { TTL: 3600, timeout: 10000 })
      }
    } catch (error) {
      expired = [404, 410].includes(error.statusCode)
      if (!expired) console.error('Push delivery failed', error.name)
    }
    if (expired) await admin.rpc('finish_push_job', { subscription_id: job.subscription_id, expired: true })
  }
}
