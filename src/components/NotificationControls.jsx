import { useState } from 'react'
import { Bell, BellOff } from 'lucide-react'
import { useApp, useTask } from '../hooks/useData'
import { action } from '../services/api'
import {
  androidConfigured,
  notificationPlatform,
  enableDeviceNotifications,
  disableDeviceNotifications,
  deviceNotificationsEnabled,
} from '../services/notifications'
import { ErrorText } from './Base'

export default function NotificationControls({ preferences, refresh }) {
  const { session, notify, refreshMe } = useApp(),
    task = useTask(),
    [revision, setRevision] = useState(0)
  const enabled = deviceNotificationsEnabled(session.user.id)
  const unavailable = notificationPlatform === 'android' && !androidConfigured
  return (
    <section className="stack" key={revision}>
      <h3>This device</h3>
      <p>
        {notificationPlatform === 'windows'
          ? 'Native Windows notifications keep Cloudder running in the notification area when its window is closed. Use Exit in the tray menu to quit.'
          : notificationPlatform === 'android'
            ? 'Android push uses Firebase Cloud Messaging, including when the app is in the background.'
            : 'Browser push can arrive when Cloudder is closed. Permission is requested only when you enable it.'}
      </p>
      {unavailable && (
        <p>
          Firebase is not configured in this Android build yet. In-app notifications remain available.
        </p>
      )}
      <button
        className="outline"
        disabled={task.busy || unavailable}
        onClick={() =>
          task.run(async () => {
            if (enabled) await disableDeviceNotifications()
            else {
              await enableDeviceNotifications(session.user.id)
              await action('preferences', {
                preferences: { ...preferences, enabled: true, [notificationPlatform + '_push']: true },
              })
            }
            setRevision((value) => value + 1)
            refresh()
            refreshMe()
            notify(enabled ? 'Device notifications disabled.' : 'Device notifications enabled.')
          })
        }
      >
        {enabled ? <BellOff /> : <Bell />}
        {enabled ? 'Disable on this device' : 'Enable on this device'}
      </button>
      <ErrorText text={task.error} />
    </section>
  )
}
