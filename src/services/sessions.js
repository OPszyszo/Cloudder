import { action, edge, native, desktop } from './api'

export function deviceInfo() {
  const agent = navigator.userAgent
  const platform = native
    ? 'Android'
    : desktop || /Windows/i.test(agent)
      ? 'Windows'
      : /Android/i.test(agent)
        ? 'Android'
        : /iPhone|iPad/i.test(agent)
          ? 'iOS'
          : /Mac/i.test(agent)
            ? 'macOS'
            : /Linux/i.test(agent)
              ? 'Linux'
              : 'Other'
  const app_type =
    native || desktop
      ? 'Cloudder App'
      : /Edg\//.test(agent)
        ? 'Edge'
        : /Firefox\//.test(agent)
          ? 'Firefox'
          : /Chrome\//.test(agent)
            ? 'Chromium browser'
            : /Safari\//.test(agent)
              ? 'Safari'
              : 'Browser'
  return {
    platform,
    app_type,
    device_name: platform + (native ? ' phone' : desktop ? ' Desktop' : ' device'),
  }
}
export function setupSession(session) {
  let key
  try {
    key = JSON.parse(
      atob(session.access_token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')),
    ).session_id
  } catch {
    key = session.user.id
  }
  const storageKey = 'cloudder.seen.' + key
  let pending = false
  async function touch() {
    if (
      document.visibilityState !== 'visible' ||
      pending ||
      Date.now() - Number(localStorage.getItem(storageKey)) < 180000
    )
      return
    pending = true
    try {
      const result = await action('session_touch', deviceInfo())
      if (result.login_alert) await edge({ operation: 'login_alert' }).catch(() => {})
      localStorage.setItem(storageKey, String(Date.now()))
    } catch {
    } finally {
      pending = false
    }
  }
  touch()
  const timer = setInterval(touch, 180000)
  window.addEventListener('focus', touch)
  document.addEventListener('visibilitychange', touch)
  return () => {
    clearInterval(timer)
    window.removeEventListener('focus', touch)
    document.removeEventListener('visibilitychange', touch)
  }
}
