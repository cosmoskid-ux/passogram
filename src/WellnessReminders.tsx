import { useEffect, useRef, useState } from "react";
import "./wellness-reminders.css";

const HOUR = 60 * 60 * 1000;
const WATER_INTERVAL = 2 * HOUR;
const SNOOZE_INTERVAL = 30 * 60 * 1000;

type ReminderSession = { elapsedMs: number; nextWaterAt: number };

function readSession(userId: string): ReminderSession {
  const fallback = { elapsedMs: 0, nextWaterAt: WATER_INTERVAL };
  try {
    const raw = sessionStorage.getItem(`passogram:wellness-water:v1:${userId}`);
    if (!raw) return fallback;
    const value = JSON.parse(raw) as Partial<ReminderSession>;
    if (typeof value.elapsedMs !== "number" || !Number.isFinite(value.elapsedMs) ||
        typeof value.nextWaterAt !== "number" || !Number.isFinite(value.nextWaterAt)) return fallback;
    return { elapsedMs: Math.max(0, value.elapsedMs), nextWaterAt: Math.max(0, value.nextWaterAt) };
  } catch {
    return fallback;
  }
}

function playSoftChime() {
  try {
    const AudioContextClass = window.AudioContext;
    if (!AudioContextClass) return;
    const context = new AudioContextClass();
    const start = context.currentTime;
    [659.25, 783.99].forEach((frequency, index) => {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      const at = start + index * 0.22;
      oscillator.type = "sine";
      oscillator.frequency.setValueAtTime(frequency, at);
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(0.045, at + 0.035);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.42);
      oscillator.connect(gain);
      gain.connect(context.destination);
      oscillator.start(at);
      oscillator.stop(at + 0.44);
    });
    window.setTimeout(() => { void context.close().catch(() => undefined); }, 900);
  } catch {
    // Sound is an enhancement; the visual reminder remains available.
  }
}

async function showWaterNotification() {
  if (!( "Notification" in window) || Notification.permission !== "granted") return;
  const options: NotificationOptions = {
    body: "You've been on Passogram for 2 hours. Take a refreshing moment and remember to drink some water.",
    icon: import.meta.env.BASE_URL + "passogram-logo.jpg",
    badge: import.meta.env.BASE_URL + "passogram-logo.jpg",
    tag: "passogram-water-reminder",
    silent: true,
  };
  try {
    if ("serviceWorker" in navigator) {
      const registration = await navigator.serviceWorker.getRegistration(import.meta.env.BASE_URL + "push/");
      if (registration) {
        await registration.showNotification("Time to hydrate!", options);
        return;
      }
    }
    new Notification("Time to hydrate!", options);
  } catch {
    // Browser notification permissions or platform support may change at runtime.
  }
}

function WaterPourIllustration() {
  return (
    <svg className="water-reminder-illustration" viewBox="0 0 320 190" role="img" aria-label="A bottle pouring water into a clear glass">
      <defs>
        <linearGradient id="waterBottleGlass" x1="0" x2="1" y1="0" y2="1">
          <stop offset="0" stopColor="#ffffff" stopOpacity=".96"/>
          <stop offset=".48" stopColor="#bcecff" stopOpacity=".55"/>
          <stop offset="1" stopColor="#76c9ed" stopOpacity=".78"/>
        </linearGradient>
        <linearGradient id="waterGlassFill" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="#b9ecff" stopOpacity=".42"/>
          <stop offset="1" stopColor="#56b9e7" stopOpacity=".72"/>
        </linearGradient>
        <linearGradient id="waterStream" x1="0" x2="1">
          <stop offset="0" stopColor="#d9f7ff"/>
          <stop offset=".5" stopColor="#55bde9"/>
          <stop offset="1" stopColor="#e8fbff"/>
        </linearGradient>
      </defs>
      <g transform="translate(55 8) rotate(-34 53 42)">
        <rect x="32" y="7" width="43" height="18" rx="6" fill="#8ed5f3" stroke="#4baddb" strokeWidth="2"/>
        <path d="M36 23 Q25 30 25 43 L25 92 Q25 103 36 106 L72 106 Q83 103 83 92 L83 43 Q83 30 72 23Z" fill="url(#waterBottleGlass)" stroke="#72c4e7" strokeWidth="2.2"/>
        <path d="M29 59 Q54 53 79 59 L79 91 Q79 99 70 101 L38 101 Q29 99 29 91Z" fill="#bcefff" opacity=".55"/>
        <path d="M40 33 L40 86" stroke="#fff" strokeWidth="5" strokeLinecap="round" opacity=".72"/>
        <path d="M34 12 L73 12" stroke="#eafaff" strokeWidth="3" strokeLinecap="round" opacity=".9"/>
      </g>
      <path d="M137 82 C151 99 145 115 158 127 C165 134 166 141 166 146" fill="none" stroke="url(#waterStream)" strokeWidth="8" strokeLinecap="round"/>
      <path d="M139 85 C150 102 147 114 159 128" fill="none" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" opacity=".9"/>
      <g transform="translate(145 72)">
        <path d="M35 46 L47 46 L42 61" fill="none" stroke="#8bd9f6" strokeWidth="3" strokeLinecap="round"/>
        <path d="M17 65 L27 151 Q29 163 43 163 L91 163 Q105 163 107 151 L117 65" fill="url(#waterBottleGlass)" stroke="#67bfe5" strokeWidth="3"/>
        <path d="M24 111 Q66 104 110 111 L104 150 Q102 157 91 157 L43 157 Q32 157 30 150Z" fill="url(#waterGlassFill)"/>
        <path d="M18 65 Q67 73 116 65" fill="none" stroke="#ffffff" strokeWidth="5" strokeLinecap="round"/>
        <path d="M35 82 L43 145" stroke="#ffffff" strokeWidth="4" strokeLinecap="round" opacity=".8"/>
        <path d="M40 107 Q65 100 105 107" fill="none" stroke="#dff8ff" strokeWidth="2" opacity=".9"/>
        <circle cx="62" cy="123" r="3" fill="#ffffff" opacity=".8"/>
        <circle cx="82" cy="137" r="2" fill="#ffffff" opacity=".75"/>
      </g>
      <g fill="#ffffff" opacity=".85">
        <circle cx="126" cy="116" r="3"/><circle cx="250" cy="54" r="2.5"/><circle cx="270" cy="130" r="2"/>
      </g>
    </svg>
  );
}


const BREAK_INTERVAL = 12 * HOUR;
const BREAK_SNOOZE_INTERVAL = 30 * 60 * 1000;

type BreakSession = { elapsedMs: number; nextBreakAt: number };

function readBreakSession(userId: string): BreakSession {
  const fallback = { elapsedMs: 0, nextBreakAt: BREAK_INTERVAL };
  try {
    const raw = localStorage.getItem(`passogram:wellness-break:v1:${userId}`);
    if (!raw) return fallback;
    const value = JSON.parse(raw) as Partial<BreakSession>;
    if (typeof value.elapsedMs !== "number" || !Number.isFinite(value.elapsedMs) ||
        typeof value.nextBreakAt !== "number" || !Number.isFinite(value.nextBreakAt)) return fallback;
    return { elapsedMs: Math.max(0, value.elapsedMs), nextBreakAt: Math.max(0, value.nextBreakAt) };
  } catch {
    return fallback;
  }
}

async function showBreakNotification() {
  if (!("Notification" in window) || Notification.permission !== "granted") return;
  const options: NotificationOptions = {
    body: "You've been on Passogram for 12 hours. Take some time to rest, recharge and enjoy the world beyond your screen.",
    icon: import.meta.env.BASE_URL + "passogram-logo.jpg",
    badge: import.meta.env.BASE_URL + "passogram-logo.jpg",
    tag: "passogram-daily-break-reminder",
    silent: true,
  };
  try {
    if ("serviceWorker" in navigator) {
      const registration = await navigator.serviceWorker.getRegistration(import.meta.env.BASE_URL + "push/");
      if (registration) {
        await registration.showNotification("Time for a little break.", options);
        return;
      }
    }
    new Notification("Time for a little break.", options);
  } catch {
    // In-app reminder remains available if system notifications are unavailable.
  }
}

function MidnightMoonIllustration() {
  return (
    <svg className="break-reminder-moon" viewBox="0 0 240 150" role="img" aria-label="A glowing crescent moon surrounded by stars">
      <defs>
        <radialGradient id="midnight-moon-glow">
          <stop offset="0" stopColor="#dfe8fa" stopOpacity=".34"/>
          <stop offset="1" stopColor="#dfe8fa" stopOpacity="0"/>
        </radialGradient>
        <linearGradient id="midnight-moon-surface" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ffffff"/>
          <stop offset="1" stopColor="#aebbd5"/>
        </linearGradient>
      </defs>
      <circle cx="120" cy="76" r="68" fill="url(#midnight-moon-glow)"/>
      <path d="M139 24c-29 7-45 38-35 67 8 23 31 37 55 33-12 12-29 18-47 15-34-6-57-39-50-73 7-34 40-55 74-48 1 2 2 4 3 6Z" fill="url(#midnight-moon-surface)"/>
      <g fill="#e7edf8">
        <path d="M49 35l3 8 8 3-8 3-3 8-3-8-8-3 8-3z"/>
        <path d="M190 37l2.5 6.5L199 46l-6.5 2.5L190 55l-2.5-6.5L181 46l6.5-2.5z"/>
        <path d="M183 103l2 5 5 2-5 2-2 5-2-5-5-2 5-2z"/>
        <circle cx="78" cy="112" r="2.2"/><circle cx="161" cy="22" r="1.8"/><circle cx="211" cy="76" r="1.6"/>
      </g>
    </svg>
  );
}

function DailyBreakReminder({ userId }: { userId: string }) {
  const [open, setOpen] = useState(false);
  const sessionRef = useRef<BreakSession>(readBreakSession(userId));

  useEffect(() => {
    sessionRef.current = readBreakSession(userId);
    let lastPersistAt = Date.now();
    const storageKey = `passogram:wellness-break:v1:${userId}`;
    let lastActiveAt: number | null = document.visibilityState === "visible" ? Date.now() : null;
    const persist = () => {
      try { localStorage.setItem(storageKey, JSON.stringify(sessionRef.current)); } catch { /* persistence may be unavailable */ }
    };
    const tick = () => {
      if (document.visibilityState !== "visible") {
        lastActiveAt = null;
        return;
      }
      const now = Date.now();
      if (lastActiveAt === null) {
        lastActiveAt = now;
        return;
      }
      const delta = Math.max(0, Math.min(now - lastActiveAt, 5000));
      lastActiveAt = now;
      if (!delta) return;
      const current = sessionRef.current;
      current.elapsedMs += delta;
      if (current.elapsedMs >= current.nextBreakAt && !open) {
        current.nextBreakAt = current.elapsedMs + BREAK_INTERVAL;
        persist();
        setOpen(true);
        playSoftChime();
        void showBreakNotification();
      } else if (now - lastPersistAt >= 10000) {
        lastPersistAt = now;
        persist();
      }
    };
    const handleVisibility = () => {
      if (document.visibilityState !== "visible") {
        lastActiveAt = null;
        persist();
      } else {
        lastActiveAt = Date.now();
      }
    };
    const handlePageHide = persist;
    const timer = window.setInterval(tick, 1000);
    document.addEventListener("visibilitychange", handleVisibility);
    window.addEventListener("pagehide", handlePageHide);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", handleVisibility);
      window.removeEventListener("pagehide", handlePageHide);
      persist();
    };
  }, [userId, open]);

  const dismiss = (takeBreak: boolean) => {
    const current = sessionRef.current;
    current.nextBreakAt = takeBreak
      ? current.elapsedMs + BREAK_INTERVAL
      : current.elapsedMs + BREAK_SNOOZE_INTERVAL;
    persistBreakSession(userId, current);
    setOpen(false);
  };

  if (!open) return null;
  return (
    <div className="break-reminder-backdrop" role="presentation">
      <section className="break-reminder-card" role="dialog" aria-modal="true" aria-labelledby="break-reminder-title" aria-describedby="break-reminder-copy">
        <div className="break-reminder-stars break-reminder-stars-left" aria-hidden="true"/>
        <div className="break-reminder-stars break-reminder-stars-right" aria-hidden="true"/>
        <div className="break-reminder-content">
          <div className="break-reminder-kicker">✦ PASSOGRAM WELLNESS ✦</div>
          <MidnightMoonIllustration/>
          <h2 id="break-reminder-title">Time for a little break.</h2>
          <p className="break-reminder-lead">You've been on Passogram for 12 hours.</p>
          <p id="break-reminder-copy" className="break-reminder-copy">Take some time to rest, recharge and enjoy the world beyond your screen.</p>
          <div className="break-reminder-actions">
            <button type="button" className="break-reminder-primary" onClick={() => dismiss(true)}>Take a break</button>
            <button type="button" className="break-reminder-secondary" onClick={() => dismiss(false)}>Maybe later</button>
          </div>
          <span className="break-reminder-footnote">A gentle reminder from Passogram.</span>
        </div>
      </section>
    </div>
  );
}

function persistBreakSession(userId: string, session: BreakSession) {
  try { localStorage.setItem(`passogram:wellness-break:v1:${userId}`, JSON.stringify(session)); } catch { /* persistence may be unavailable */ }
}

export function WellnessReminders({ userId }: { userId: string }) {
  const [open, setOpen] = useState(false);
  const sessionRef = useRef<ReminderSession>(readSession(userId));
  const lastPersistRef = useRef(0);

  useEffect(() => {
    sessionRef.current = readSession(userId);
    setOpen(false);
    const storageKey = `passogram:wellness-water:v1:${userId}`;
    let lastActiveAt: number | null = document.visibilityState === "visible" ? Date.now() : null;

    const persist = () => {
      try { sessionStorage.setItem(storageKey, JSON.stringify(sessionRef.current)); } catch { /* optional session persistence */ }
    };

    const tick = () => {
      if (document.visibilityState !== "visible") {
        lastActiveAt = null;
        return;
      }
      const now = Date.now();
      if (lastActiveAt === null) {
        lastActiveAt = now;
        return;
      }
      const delta = Math.max(0, Math.min(now - lastActiveAt, 5000));
      lastActiveAt = now;
      if (!delta) return;

      const current = sessionRef.current;
      current.elapsedMs += delta;
      if (current.elapsedMs >= current.nextWaterAt && !open) {
        current.nextWaterAt = current.elapsedMs + WATER_INTERVAL;
        persist();
        setOpen(true);
        playSoftChime();
        void showWaterNotification();
      } else if (now - lastPersistRef.current >= 10000) {
        lastPersistRef.current = now;
        persist();
      }
    };

    const handleVisibility = () => {
      if (document.visibilityState !== "visible") {
        lastActiveAt = null;
        persist();
      } else {
        lastActiveAt = Date.now();
      }
    };
    const handlePageHide = () => persist();
    const timer = window.setInterval(tick, 1000);
    document.addEventListener("visibilitychange", handleVisibility);
    window.addEventListener("pagehide", handlePageHide);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", handleVisibility);
      window.removeEventListener("pagehide", handlePageHide);
      persist();
    };
  }, [userId, open]);

  const dismiss = (snooze: boolean) => {
    const current = sessionRef.current;
    current.nextWaterAt = current.elapsedMs + (snooze ? SNOOZE_INTERVAL : WATER_INTERVAL);
    try { sessionStorage.setItem(`passogram:wellness-water:v1:${userId}`, JSON.stringify(current)); } catch { /* optional session persistence */ }
    setOpen(false);
  };

  if (!open) return <DailyBreakReminder key={userId} userId={userId}/>;
  return (
    <>
    <div className="water-reminder-backdrop" role="presentation">
      <section className="water-reminder-card" role="dialog" aria-modal="true" aria-labelledby="water-reminder-title" aria-describedby="water-reminder-copy">
        <div className="water-reminder-smoke water-reminder-smoke-left" aria-hidden="true"/>
        <div className="water-reminder-smoke water-reminder-smoke-right" aria-hidden="true"/>
        <div className="water-reminder-content">
          <div className="water-reminder-kicker"><span className="water-reminder-sparkle">✦</span> PASSOGRAM WELLNESS <span className="water-reminder-sparkle">✦</span></div>
          <WaterPourIllustration/>
          <h2 id="water-reminder-title">Time to hydrate!</h2>
          <p className="water-reminder-lead">You've been on Passogram for 2 hours.</p>
          <p id="water-reminder-copy" className="water-reminder-copy">Take a refreshing moment. Remember to drink some water!</p>
          <div className="water-reminder-actions">
            <button type="button" className="water-reminder-primary" onClick={() => dismiss(false)}>Got it</button>
            <button type="button" className="water-reminder-secondary" onClick={() => dismiss(true)}>Remind me later</button>
          </div>
          <span className="water-reminder-footnote">A gentle reminder from Passogram.</span>
        </div>
      </section>
    </div>
    <DailyBreakReminder key={userId} userId={userId}/>
    </>
  );
}
