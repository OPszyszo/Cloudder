import { App } from '@capacitor/app'
import { Browser } from '@capacitor/browser'
import { db, unwrap, message } from './api'
export async function setup(navigate, notify) {
  const handled = new Set()
  async function open({ url }) {
    const link = new URL(url)
    if (
      link.protocol !== 'app.cloudder.android:' ||
      link.hostname !== 'auth' ||
      !['/home', '/reset-password', '/settings/account'].includes(link.pathname) ||
      handled.has(url)
    )
      return
    handled.add(url)
    await Browser.close().catch(() => {})
    try {
      const problem = link.searchParams.get('error_description')
      if (problem) throw Error(problem)
      const code = link.searchParams.get('code')
      if (!code) throw Error('This sign-in link is invalid or expired.')
      unwrap(await db.auth.exchangeCodeForSession(code))
      navigate(link.pathname, { replace: true })
    } catch (e) {
      notify(message(e))
    }
  }
  const listeners = await Promise.all([
    App.addListener('appUrlOpen', open),
    App.addListener('backButton', () => {
      const dialog = document.querySelector('dialog[open]')
      if (dialog) dialog.dispatchEvent(new Event('cancel', { cancelable: true }))
      else if (window.history.state?.idx > 0) navigate(-1)
      else App.minimizeApp()
    }),
    App.addListener('appStateChange', ({ isActive }) => {
      if (isActive) {
        db.auth.startAutoRefresh()
        window.dispatchEvent(new Event('focus'))
      } else db.auth.stopAutoRefresh()
    }),
  ])
  const initial = await App.getLaunchUrl()
  if (initial) await open(initial)
  return () => listeners.forEach((l) => l.remove())
}
