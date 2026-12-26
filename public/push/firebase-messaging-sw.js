/* Passogram Firebase Cloud Messaging worker. Kept in its own narrow scope so it
   never replaces the existing Workbox/PWA service worker. */
importScripts("https://www.gstatic.com/firebasejs/12.0.0/firebase-app-compat.js");
importScripts("https://www.gstatic.com/firebasejs/12.0.0/firebase-messaging-compat.js");

firebase.initializeApp({
  apiKey: "AIzaSyCpGA-bFo9ZZkNabFojPni6LW-U09AAyh8",
  authDomain: "passogram.firebaseapp.com",
  projectId: "passogram",
  storageBucket: "passogram.firebasestorage.app",
  messagingSenderId: "388536602967",
  appId: "1:388536602967:web:1a1040ae9bf0df6a8aee12",
  measurementId: "G-428LN6FVFX"
});

const messaging = firebase.messaging();

messaging.onBackgroundMessage(payload => {
  const data = payload.data || {};
  const notification = payload.notification || {};
  const title = data.title || notification.title || "Passogram";
  const options = {
    body: data.body || notification.body || "You have a new notification.",
    icon: "/passogram/passogram-logo.jpg",
    badge: "/passogram/passogram-logo.jpg",
    image: data.avatar || notification.image || undefined,
    tag: data.eventKey || undefined,
    data: {
      url: data.url || notification.click_action || "/passogram/",
      category: data.category || "activity"
    }
  };
  return self.registration.showNotification(title, options);
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  const target = event.notification.data && event.notification.data.url
    ? event.notification.data.url
    : "/passogram/";
  const destination = new URL(target, self.location.origin).href;
  event.waitUntil((async () => {
    const windows = await clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const client of windows) {
      if ("focus" in client) {
        await client.focus();
        if ("navigate" in client) await client.navigate(destination);
        return;
      }
    }
    if (clients.openWindow) await clients.openWindow(destination);
  })());
});
