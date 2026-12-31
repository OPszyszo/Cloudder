import { native, desktop, edge } from './api'
import { deviceNotificationsEnabled, showNativeActivity } from './notifications'

export function setupReleaseChecks(user, preferences, refresh) {
  if (!native && !desktop) return () => {}
  const key = 'cloudder.release-check.' + user.id
  let busy = false,
    stopped = false
  async function check() {
    if (
      stopped ||
      busy ||
      (!desktop && document.visibilityState !== 'visible') ||
      Date.now() - Number(localStorage.getItem(key)) < 3600000
    )
      return
    busy = true
    try {
      const version = native
        ? (await (await import('@capacitor/app')).App.getInfo()).version
        : desktop.version || '0.0.0'
      const result = await edge({
        operation: 'check_release',
        platform: native ? 'android' : 'windows',
        version,
      })
      localStorage.setItem(key, String(Date.now()))
      if (!stopped && result.release?.id) {
        refresh()
        if (preferences?.enabled && preferences.account && deviceNotificationsEnabled(user.id))
          await showNativeActivity(result.release.id, user.id, preferences)
      }
    } catch {
      /* Offline and rate-limited checks retry on a later foreground event. */
    } finally {
      busy = false
    }
  }
  check()
  const timer = setInterval(check, 3600000)
  window.addEventListener('focus', check)
  document.addEventListener('visibilitychange', check)
  return () => {
    stopped = true
    clearInterval(timer)
    window.removeEventListener('focus', check)
    document.removeEventListener('visibilitychange', check)
  }
}
