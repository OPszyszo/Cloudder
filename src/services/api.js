import { createClient } from '@supabase/supabase-js'
import { Capacitor } from '@capacitor/core'

export const native = Capacitor.isNativePlatform()
export const desktop = window.cloudderDesktop?.platform === 'windows' ? window.cloudderDesktop : null
const secureStorage = native
  ? (await import('@aparajita/capacitor-secure-storage')).SecureStorage
  : undefined
export const site = (import.meta.env.VITE_APP_URL || location.origin).replace(/\/$/, '')
const url = import.meta.env.VITE_SUPABASE_URL
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || import.meta.env.VITE_SUPABASE_ANON_KEY
export const db =
  url && key
    ? createClient(url, key, {
        auth: {
          flowType: 'pkce',
          storage: secureStorage,
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: !native && !desktop,
        },
      })
    : null
export const redirect = (path) =>
  (native ? 'app.cloudder.android://auth' : desktop ? 'cloudder://auth' : location.origin) + path

export function unwrap({ data, error }) {
  if (error) throw error
  return data
}
export async function rpc(name, params = {}) {
  if (!db) throw Error('Cloudder needs a Supabase connection. Check the website configuration.')
  return unwrap(await db.rpc(name, params).abortSignal(AbortSignal.timeout(20000)))
}
export async function action(kind, payload = {}) {
  const result = await rpc('perform_action', { kind, payload })
  if (result?.error) throw Error(result.error)
  if (result?.dispatch_push) await edge({ operation: 'dispatch_push' }).catch(() => {})
  return result
}
export async function edge(body) {
  const result = await db.functions.invoke('account', { body })
  if (result.error) {
    const detail = await result.error.context?.json?.().catch(() => null)
    throw Error(detail?.error || 'Could not complete the request. Check your connection and try again.')
  }
  return result.data
}
export async function uploadCredentials() {
  if (!db) throw Error('Supabase is not configured.')
  const { data, error } = await db.auth.getSession()
  if (error || !data.session) throw Error('Sign in again before uploading.')
  return {
    url: url + '/functions/v1/account',
    headers: { apikey: key, Authorization: 'Bearer ' + data.session.access_token },
  }
}
export async function oauth(provider, { link = false } = {}) {
  if (!db) throw Error('Supabase is not configured.')
  const settings = await fetch(url + '/auth/v1/settings', { headers: { apikey: key } })
  if (settings.ok && !(await settings.json()).external?.[provider])
    throw Error('This sign-in provider is not enabled yet. Please use email for now.')
  const destination = redirect(link ? '/settings/account' : '/home')
  const { url: authorizationUrl } = unwrap(
    await db.auth[link ? 'linkIdentity' : 'signInWithOAuth']({
      provider,
      options: {
        redirectTo: destination,
        skipBrowserRedirect: native || !!desktop,
      },
    }),
  )
  if (!authorizationUrl) throw Error('The sign-in provider did not return an authorization URL.')
  if (native)
    await (
      await import('@capacitor/browser')
    ).Browser.open({ url: authorizationUrl, windowName: '_system' })
  else if (desktop) await desktop.openSignIn(authorizationUrl)
}
export async function signOut() {
  await (await import('./notifications')).disableDeviceNotifications().catch(() => {})
  unwrap(await db.auth.signOut({ scope: 'local' }))
}
export function message(error) {
  if (/code challenge does not match|code verifier|pkce.*(expired|missing)/i.test(error?.message))
    return native || desktop
      ? 'This sign-in was started in another app or has expired. Start sign-in again here and return to Cloudder.'
      : 'This sign-in was started in another browser or the Cloudder app. Return there and try signing in again.'
  if (error?.code === 'manual_linking_disabled')
    return 'Connecting accounts is currently unavailable. Please try again later.'
  if (error?.code === 'identity_already_exists')
    return 'This sign-in account is already connected to another Cloudder account.'
  if (error?.code === '23514') return 'Check the length and format of your entry.'
  if (error?.code === '23505') return 'This name is already taken. Please choose another.'
  if (/network|failed to fetch|timeout|aborted/i.test(error?.message))
    return 'Could not connect. Check your network and try again.'
  return error?.message || 'Something went wrong. Please try again.'
}
