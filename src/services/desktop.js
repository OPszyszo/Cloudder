import { db, desktop, unwrap, message } from './api'

export function setup(navigate, notify) {
  const handled = new Set()
  return desktop.onAuthLink(async (raw) => {
    try {
      const url = new URL(raw)
      if (url.protocol === 'cloudder:' && url.hostname === 'open' && url.pathname === '/notifications') {
        navigate('/notifications')
        return
      }
      if (
        url.protocol !== 'cloudder:' ||
        url.hostname !== 'auth' ||
        !['/home', '/reset-password', '/settings/account'].includes(url.pathname) ||
        handled.has(raw)
      )
        return
      handled.add(raw)
      const problem = url.searchParams.get('error_description')
      if (problem) throw Error(problem)
      const code = url.searchParams.get('code')
      if (!code) throw Error('This sign-in link is invalid or expired.')
      unwrap(await db.auth.exchangeCodeForSession(code))
      navigate(url.pathname, { replace: true })
    } catch (e) {
      notify(message(e))
    }
  })
}
