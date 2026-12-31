import { db, native, desktop, action, edge, unwrap } from './api'

const platform = native ? 'android' : desktop ? 'windows' : 'browser'
const deviceKey = (uid) => 'cloudder.notifications.' + uid + '.' + platform
const seenAndroidEvents = new Set()
const seenDesktopEvents = new Set()
export const notificationPlatform = platform
export const androidConfigured = import.meta.env.VITE_FIREBASE_CONFIGURED === 'true'

function vapidBytes(value) {
  return Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/')), (character) =>
    character.charCodeAt(0),
  )
}
async function androidPlugins() {
  const [{ PushNotifications }, { LocalNotifications }] = await Promise.all([
    import('@capacitor/push-notifications'),
    import('@capacitor/local-notifications'),
  ])
  return { PushNotifications, LocalNotifications }
}
export async function enableDeviceNotifications(uid) {
  if (desktop) {
    if (!desktop.notificationsAvailable || !desktop.setNotificationsEnabled)
      throw Error('Install the current Cloudder Windows installer to enable native notifications.')
    await desktop.setNotificationsEnabled(true)
  } else if (native) {
    if (!androidConfigured)
      throw Error('Android push needs Firebase setup. This build is not configured yet.')
    const config = await edge({ operation: 'push_config' })
    if (!config.android) throw Error('The server needs Firebase configuration first.')
    const { PushNotifications, LocalNotifications } = await androidPlugins()
    const permissions = await PushNotifications.requestPermissions()
    if (permissions.receive !== 'granted') throw Error('Notifications are blocked in Android settings.')
    await LocalNotifications.requestPermissions()
    await LocalNotifications.createChannel({
      id: 'cloudder_activity',
      name: 'Cloudder activity',
      importance: 3,
    })
    await new Promise(async (resolve, reject) => {
      let success, failure
      const timer = setTimeout(() => {
        cleanup()
        reject(Error('Notification registration timed out. Try again.'))
      }, 20000)
      const cleanup = () => {
        clearTimeout(timer)
        success?.remove()
        failure?.remove()
      }
      try {
        success = await PushNotifications.addListener('registration', async ({ value }) => {
          try {
            await action('push_subscribe', { platform, subscription: { token: value } })
            cleanup()
            resolve()
          } catch (error) {
            cleanup()
            reject(error)
          }
        })
        failure = await PushNotifications.addListener('registrationError', () => {
          cleanup()
          reject(Error('Android could not register for push notifications.'))
        })
        await PushNotifications.register()
      } catch (error) {
        cleanup()
        reject(error)
      }
    })
  } else {
    const publicKey = import.meta.env.VITE_VAPID_PUBLIC_KEY
    if (!publicKey) throw Error('Browser push needs VAPID configuration first.')
    if (!('serviceWorker' in navigator) || !('PushManager' in window))
      throw Error('Push notifications are not supported in this browser.')
    const config = await edge({ operation: 'push_config' })
    if (!config.browser) throw Error('The server needs VAPID configuration first.')
    if ((await Notification.requestPermission()) !== 'granted')
      throw Error('Allow notifications in your browser settings to continue.')
    const registration = await navigator.serviceWorker.register('/sw.js')
    await navigator.serviceWorker.ready
    const subscription =
      (await registration.pushManager.getSubscription()) ||
      (await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: vapidBytes(publicKey),
      }))
    await action('push_subscribe', { platform, subscription: subscription.toJSON() })
  }
  localStorage.setItem(deviceKey(uid), 'enabled')
}
export async function disableDeviceNotifications() {
  const { session } = unwrap(await db.auth.getSession())
  if (!session) return
  localStorage.removeItem(deviceKey(session.user.id))
  await action('push_unsubscribe', { platform }).catch(() => {})
  if (desktop) await desktop.setNotificationsEnabled?.(false)
  else if (native && androidConfigured) await (await androidPlugins()).PushNotifications.unregister()
  else if ('serviceWorker' in navigator) {
    const registration = await navigator.serviceWorker.getRegistration('/sw.js')
    await (await registration?.pushManager.getSubscription())?.unsubscribe()
  }
}
export function deviceNotificationsEnabled(uid) {
  return localStorage.getItem(deviceKey(uid)) === 'enabled'
}
export async function showNativeActivity(id, uid, prefs) {
  if (!prefs?.enabled || !deviceNotificationsEnabled(uid)) return
  const seen = desktop ? seenDesktopEvents : seenAndroidEvents
  if (seen.has(id)) return
  if ((desktop && !prefs.windows_push) || (native && !prefs.android_push)) return
  seen.add(id)
  if (seen.size > 100) seen.delete(seen.values().next().value)
  if (desktop) await desktop.showNotification?.(id)
  else if (native && androidConfigured) {
    const { LocalNotifications } = await androidPlugins()
    await LocalNotifications.schedule({
      notifications: [
        {
          id: Math.floor(Date.now() % 2147483646),
          title: 'Cloudder',
          body: 'You have new activity. Open Cloudder to view it.',
          channelId: 'cloudder_activity',
        },
      ],
    })
  }
}

export async function setupNotifications(user, prefs, navigate, refresh) {
  const listeners = []
  let channel
  if (native && androidConfigured) {
    const { PushNotifications, LocalNotifications } = await androidPlugins()
    if (deviceNotificationsEnabled(user.id)) {
      listeners.push(
        await PushNotifications.addListener('registration', ({ value }) => {
          action('push_subscribe', { platform: 'android', subscription: { token: value } }).catch(
            () => {},
          )
        }),
      )
      if ((await PushNotifications.checkPermissions()).receive === 'granted')
        await PushNotifications.register()
    }
    listeners.push(
      await PushNotifications.addListener('pushNotificationActionPerformed', () => {
        navigate('/notifications')
        refresh()
      }),
    )
    listeners.push(
      await LocalNotifications.addListener('localNotificationActionPerformed', () => {
        navigate('/notifications')
        refresh()
      }),
    )
    listeners.push(
      await PushNotifications.addListener('pushNotificationReceived', async (notification) => {
        refresh()
        if (!prefs?.enabled || !prefs.android_push || !deviceNotificationsEnabled(user.id)) return
        const eventId = notification.data?.event_id || notification.id
        if (eventId && seenAndroidEvents.has(eventId)) return
        if (eventId) {
          seenAndroidEvents.add(eventId)
          if (seenAndroidEvents.size > 100)
            seenAndroidEvents.delete(seenAndroidEvents.values().next().value)
        }
        await LocalNotifications.schedule({
          notifications: [
            {
              id: Math.floor(Date.now() % 2147483646),
              title: 'Cloudder',
              body: 'You have new activity. Open Cloudder to view it.',
              channelId: 'cloudder_activity',
            },
          ],
        })
      }),
    )
  }
  if (desktop?.setNotificationsEnabled) {
    const enabled = !!(prefs?.enabled && prefs.windows_push && deviceNotificationsEnabled(user.id))
    await desktop.setNotificationsEnabled(enabled)
    if (enabled) {
      db.auth.startAutoRefresh()
      channel = db
        .channel('cloudder-native-' + user.id)
        .on(
          'postgres_changes',
          {
            event: 'INSERT',
            schema: 'public',
            table: 'notifications',
            filter: 'recipient=eq.' + user.id,
          },
          (event) => {
            const category =
              event.new.category === 'followers' && /request/i.test(event.new.details)
                ? 'requests'
                : event.new.category
            if (!prefs[category]) return
            refresh()
            showNativeActivity(event.new.id, user.id, prefs).catch(() => {})
          },
        )
        .subscribe()
    }
  }
  return () => {
    listeners.forEach((listener) => listener.remove())
    if (channel) db.removeChannel(channel)
    desktop?.setNotificationsEnabled?.(false)
  }
}
