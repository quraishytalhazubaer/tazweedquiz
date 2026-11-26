self.addEventListener('push', (event) => {
  let payload
  try {
    payload = event.data ? event.data.json() : {}
  } catch {
    payload = { body: event.data?.text() || 'একটি নতুন assignment প্রকাশিত হয়েছে।' }
  }

  event.waitUntil(self.registration.showNotification(payload.title || 'নতুন assignment', {
    body: payload.body || 'Portal-এ assignment-এর বিস্তারিত দেখুন।',
    icon: '/IBBL.jpg',
    data: { url: payload.url || '/?studentPage=assignments' },
  }))
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const targetUrl = new URL(event.notification.data?.url || '/?studentPage=assignments', self.location.origin)
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    for (const client of windows) {
      if (client.url.startsWith(self.location.origin) && 'focus' in client) {
        await client.navigate(targetUrl.href)
        return client.focus()
      }
    }
    return self.clients.openWindow(targetUrl.href)
  })())
})
