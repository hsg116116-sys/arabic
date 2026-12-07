/* أرض اللغة — Service Worker لإشعارات التذكير الذكي */
self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = { title: 'أرض اللغة', body: event.data ? event.data.text() : 'حان وقت دراستك اليوم!' };
  }

  const title = payload.title || 'تذكير الدراسة — أرض اللغة';
  const options = {
    body: payload.body || 'حان موعد دراستك اليومي!',
    icon: payload.icon || '/favicon.png',
    badge: payload.badge || '/favicon.png',
    dir: 'rtl',
    lang: 'ar',
    tag: payload.tag || 'ard-study-reminder',
    renotify: true,
    requireInteraction: false,
    data: { url: payload.url || '/student/profile?tab=goals' },
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || '/student/profile?tab=goals';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if ('focus' in client) {
          if (client.url.includes('/student')) {
            return client.focus();
          }
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});
