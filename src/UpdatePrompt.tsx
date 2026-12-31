import { useEffect, useRef, useState } from "react";
import { Download, X } from "lucide-react";
import "./update-prompt.css";

export function UpdatePrompt() {
  const [available, setAvailable] = useState(false);
  const [updating, setUpdating] = useState(false);
  const registrationRef = useRef<ServiceWorkerRegistration | null>(null);
  const reloadAfterActivationRef = useRef(false);

  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;

    let active = true;
    const revealWaitingUpdate = () => {
      if (active && registrationRef.current?.waiting && navigator.serviceWorker.controller) {
        setAvailable(true);
      }
    };
    const onControllerChange = () => {
      if (reloadAfterActivationRef.current) window.location.reload();
    };
    const onUpdateFound = () => {
      const installing = registrationRef.current?.installing;
      installing?.addEventListener("statechange", () => {
        if (installing.state === "installed") revealWaitingUpdate();
      });
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        void registrationRef.current?.update().then(revealWaitingUpdate).catch(() => undefined);
      }
    };

    navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);
    document.addEventListener("visibilitychange", onVisibilityChange);

    void navigator.serviceWorker.ready.then(async registration => {
      if (!active) return;
      registrationRef.current = registration;
      registration.addEventListener("updatefound", onUpdateFound);
      revealWaitingUpdate();
      try {
        await registration.update();
        revealWaitingUpdate();
      } catch {
        // A temporary network failure should never interrupt the current app.
      }
    }).catch(() => undefined);

    const periodicCheck = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void registrationRef.current?.update().then(revealWaitingUpdate).catch(() => undefined);
      }
    }, 30 * 60 * 1000);

    return () => {
      active = false;
      window.clearInterval(periodicCheck);
      navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      registrationRef.current?.removeEventListener("updatefound", onUpdateFound);
    };
  }, []);

  async function applyUpdate() {
    const waitingWorker = registrationRef.current?.waiting;
    if (!waitingWorker) {
      setAvailable(false);
      setUpdating(false);
      return;
    }
    setUpdating(true);
    reloadAfterActivationRef.current = true;
    waitingWorker.postMessage({ type: "SKIP_WAITING" });
  }

  if (!available) return null;

  return (
    <aside className="passogram-update-prompt" role="status" aria-live="polite">
      <div className="passogram-update-copy">
        <span className="passogram-update-icon"><Download size={18} /></span>
        <span>
          <strong>A new Passogram update is ready</strong>
          <small>Get the latest improvements and features.</small>
        </span>
      </div>
      <div className="passogram-update-actions">
        <button type="button" className="passogram-update-later" onClick={() => setAvailable(false)} disabled={updating}>Later</button>
        <button type="button" className="passogram-update-apply" onClick={() => void applyUpdate()} disabled={updating}>
          {updating ? "Updating…" : "Update Passogram"}
        </button>
        <button type="button" className="passogram-update-dismiss" onClick={() => setAvailable(false)} aria-label="Dismiss update notice" disabled={updating}><X size={16}/></button>
      </div>
    </aside>
  );
}
