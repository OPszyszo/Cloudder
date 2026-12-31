self.addEventListener('push', (event) => {
  let id = 'cloudder-activity'
  try {
    id = event.data.json().id || id
  } catch {}
  event.waitUntil(
    self.registration.showNotification('Cloudder', {
      body: 'You have new activity. Open Cloudder to view it.',
      icon: '/cloud.png',
      badge: '/favicon.png',
      tag: id,
      data: { url: '/notifications' },
    }),
  )
})
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      for (const client of windows) {
        if (new URL(client.url).origin === self.location.origin && 'focus' in client) {
          await client.navigate('/notifications')
          return client.focus()
        }
      }
      return self.clients.openWindow('/notifications')
    })(),
  )
})
