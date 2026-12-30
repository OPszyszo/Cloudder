import { status } from './services/status'
const el = (id) => document.getElementById(id)
import { stamp as date } from './utils/dates'
async function check() {
  if (el('refresh').disabled) return
  el('refresh').disabled = true
  try {
    const data = await status()
    el('current').textContent = data.active ? 'Services unavailable' : 'All services operational'
    el('current').className = data.active ? 'paused' : 'operational'
    el('maintenance').textContent = data.active
      ? 'Active' + (data.ends_at ? ' until ' + date(data.ends_at) : '')
      : Date.parse(data.starts_at) > Date.now()
        ? 'Scheduled for ' + date(data.starts_at)
        : 'Inactive'
    el('announcement').textContent = data.announcement
    el('updated').textContent = date(data.updated_at)
  } catch {
    el('current').textContent = 'Unable to reach the status service'
    el('current').className = 'paused'
    el('maintenance').textContent = el('updated').textContent = 'Unknown'
    el('announcement').textContent = 'Check your connection and try again.'
  } finally {
    el('refresh').disabled = false
  }
}
check()
setInterval(check, 60000)
el('refresh').onclick = check
if (
  (localStorage.theme || 'system') === 'dark' ||
  (localStorage.theme !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches)
)
  document.documentElement.dataset.theme = 'dark'
