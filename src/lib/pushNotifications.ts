import { getApp, getApps, initializeApp } from "firebase/app";
import { getMessaging, getToken, isSupported, onMessage, deleteToken, type Messaging } from "firebase/messaging";
import { supabase } from "./supabase";

const firebaseConfig = {
  apiKey: "AIzaSyCpGA-bFo9ZZkNabFojPni6LW-U09AAyh8",
  authDomain: "passogram.firebaseapp.com",
  projectId: "passogram",
  storageBucket: "passogram.firebasestorage.app",
  messagingSenderId: "388536602967",
  appId: "1:388536602967:web:1a1040ae9bf0df6a8aee12",
  measurementId: "G-428LN6FVFX"
};

const vapidKey = "BArNSwizZpZ5J20fuXtxBXKReuIQAmkHOB0CSY3zAMUWOtLEOTXDaAtHEkRq93wFtLcjrdB9GsaZP0sV-ASKpRw";
const workerPath = import.meta.env.BASE_URL + "push/firebase-messaging-sw.js";
const workerScope = import.meta.env.BASE_URL + "push/";

let messagingPromise: Promise<Messaging | null> | null = null;
let foregroundListenerInstalled = false;

function getFirebaseMessaging() {
  if (!messagingPromise) {
    messagingPromise = (async () => {
      if (typeof window === "undefined" || !("Notification" in window) || !("serviceWorker" in navigator)) return null;
      if (!(await isSupported())) return null;
      const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
      return getMessaging(app);
    })();
  }
  return messagingPromise;
}

async function getPushWorker() {
  const registration = await navigator.serviceWorker.register(workerPath, { scope: workerScope });
  await navigator.serviceWorker.ready;
  return registration;
}

async function installForegroundListener(messaging: Messaging, registration: ServiceWorkerRegistration) {
  if (foregroundListenerInstalled) return;
  foregroundListenerInstalled = true;
  onMessage(messaging, payload => {
    const data = payload.data ?? {};
    const title = data.title || payload.notification?.title || "Passogram";
    const body = data.body || payload.notification?.body || "You have a new notification.";
    void registration.showNotification(title, {
      body,
      icon: import.meta.env.BASE_URL + "passogram-logo.jpg",
      badge: import.meta.env.BASE_URL + "passogram-logo.jpg",
      image: data.avatar || undefined,
      tag: data.eventKey || undefined,
      data: { url: data.url || import.meta.env.BASE_URL, category: data.category || "activity" }
    } as NotificationOptions);
  });
}

export async function registerPushDevice(userId: string, requestPermission = true) {
  if (!userId) throw new Error("Sign in to enable Passogram notifications.");
  if (!("Notification" in window) || !("serviceWorker" in navigator)) {
    throw new Error("Push notifications aren't supported by this browser. Try installing Passogram in Chrome on Android.");
  }

  let permission = Notification.permission;
  if (permission === "default" && requestPermission) permission = await Notification.requestPermission();
  if (permission !== "granted") {
    throw new Error(permission === "denied"
      ? "Notifications are blocked for Passogram in your browser settings."
      : "Allow notifications to enable Passogram alerts.");
  }

  const messaging = await getFirebaseMessaging();
  if (!messaging) throw new Error("This browser doesn't support Firebase push messaging.");
  const registration = await getPushWorker();
  const token = await getToken(messaging, { vapidKey, serviceWorkerRegistration: registration });
  if (!token) throw new Error("Firebase couldn't create a device notification token.");

  const { error } = await supabase.from("push_notification_devices").upsert({
    user_id: userId,
    fcm_token: token,
    platform: "web",
    user_agent: navigator.userAgent.slice(0, 500),
    last_seen_at: new Date().toISOString()
  }, { onConflict: "fcm_token" });
  if (error) throw error;

  await installForegroundListener(messaging, registration);
  return { token, permission };
}

export async function unregisterPushDevice(userId: string) {
  try {
    const messaging = await getFirebaseMessaging();
    if (!messaging || !("serviceWorker" in navigator)) return;
    const registration = await getPushWorker();
    const token = await getToken(messaging, { vapidKey, serviceWorkerRegistration: registration });
    if (token) {
      const { error } = await supabase.from("push_notification_devices")
        .delete().eq("user_id", userId).eq("fcm_token", token);
      if (error) console.warn("Passogram couldn't unregister this device token:", error.message);
      await deleteToken(messaging).catch(() => false);
    }
  } catch (error) {
    console.warn("Passogram device push cleanup was skipped:", error);
  }
}

export function restorePushDeviceIfAllowed(userId: string) {
  if (typeof window === "undefined" || !("Notification" in window) || Notification.permission !== "granted") return;
  void registerPushDevice(userId, false).catch(error => console.warn("Passogram push registration will retry when enabled:", error));
}
