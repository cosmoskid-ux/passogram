import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import { registerPushDevice } from "../lib/pushNotifications";

const dismissedKey = (userId: string) => `passogram:push-permission-prompt:v1:${userId}`;

export default function PushPermissionPrompt({ children }: { children: React.ReactNode }) {
  const [userId, setUserId] = useState("");
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    let active = true;
    void supabase.auth.getUser().then(({ data, error }) => {
      if (!active || error || !data.user || data.user.is_anonymous) return;
      if (typeof Notification === "undefined" || Notification.permission !== "default") return;
      try {
        if (localStorage.getItem(dismissedKey(data.user.id)) === "1") return;
      } catch { /* The prompt can still be used when browser storage is unavailable. */ }
      setUserId(data.user.id);
      setVisible(true);
    });
    return () => { active = false; };
  }, []);

  function dismiss() {
    try { if (userId) localStorage.setItem(dismissedKey(userId), "1"); } catch { /* optional preference */ }
    setVisible(false);
  }

  async function enableNotifications() {
    if (!userId || busy) return;
    setBusy(true);
    setMessage("");
    try {
      await registerPushDevice(userId, true);
      dismiss();
    } catch (cause) {
      const text = cause instanceof Error ? cause.message : "Passogram couldn't enable notifications on this device.";
      setMessage(text);
      if (typeof Notification !== "undefined" && Notification.permission !== "default") {
        try { localStorage.setItem(dismissedKey(userId), "1"); } catch { /* optional preference */ }
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {children}
      {visible && (
        <div role="presentation" style={{ position: "fixed", inset: 0, zIndex: 10000, display: "flex", alignItems: "flex-end", justifyContent: "center", padding: 16, background: "rgba(4, 7, 20, .62)" }}>
          <section role="dialog" aria-modal="true" aria-labelledby="passogram-push-title" style={{ width: "min(100%, 440px)", boxSizing: "border-box", padding: 24, borderRadius: 24, border: "1px solid rgba(185, 160, 255, .28)", background: "linear-gradient(145deg, #17152d, #101426)", color: "#fff", boxShadow: "0 18px 60px rgba(0,0,0,.38)" }}>
            <div style={{ width: 44, height: 4, borderRadius: 8, background: "#8d75d8", margin: "0 auto 20px" }} />
            <div style={{ fontSize: 12, letterSpacing: 2, color: "#c5adff", fontWeight: 700, marginBottom: 8 }}>STAY IN THE LOOP</div>
            <h2 id="passogram-push-title" style={{ fontSize: 23, lineHeight: 1.2, margin: "0 0 10px", color: "#fff" }}>Turn on Passogram notifications</h2>
            <p style={{ fontSize: 14, lineHeight: 1.55, color: "#d4d1e2", margin: "0 0 18px" }}>Get alerts for messages and activity, even when Passogram isn't open. You can change this anytime in your device or browser settings.</p>
            {message && <p role="alert" style={{ fontSize: 13, lineHeight: 1.45, color: "#ffd49a", margin: "0 0 14px" }}>{message}</p>}
            <button type="button" onClick={() => void enableNotifications()} disabled={busy} style={{ width: "100%", minHeight: 48, border: 0, borderRadius: 14, background: "#b89bff", color: "#171126", fontWeight: 700, fontSize: 15, opacity: busy ? .7 : 1 }}>
              {busy ? "Enabling…" : "Enable notifications"}
            </button>
            <button type="button" onClick={dismiss} disabled={busy} style={{ width: "100%", minHeight: 44, marginTop: 8, border: 0, borderRadius: 14, background: "transparent", color: "#d6d0e8", fontWeight: 600, fontSize: 14 }}>
              Not now
            </button>
          </section>
        </div>
      )}
    </>
  );
}
