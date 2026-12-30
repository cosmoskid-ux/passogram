import { useCallback, useEffect, useState } from "react";
import type { FormEvent } from "react";
import { Copy, KeyRound, LoaderCircle, Plus, ShieldCheck, Trash2 } from "lucide-react";
import { supabase } from "./lib/supabase";
import "./mfa-security.css";

type TotpFactor = {
  id: string;
  friendly_name: string | null;
  status: "verified" | "unverified" | string;
  created_at: string;
};

export function MFASettingsPanel() {
  const [factors, setFactors] = useState<TotpFactor[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [pendingFactor, setPendingFactor] = useState<{ id: string; qr: string; secret: string } | null>(null);
  const [code, setCode] = useState("");
  const [showSecret, setShowSecret] = useState(false);

  const refreshFactors = useCallback(async () => {
    const { data, error: factorsError } = await supabase.auth.mfa.listFactors();
    if (factorsError) throw factorsError;
    setFactors((data.totp ?? []) as TotpFactor[]);
  }, []);

  useEffect(() => {
    let active = true;
    void supabase.auth.mfa.listFactors().then(({ data, error: factorsError }) => {
      if (!active) return;
      if (factorsError) setError(factorsError.message);
      else setFactors((data.totp ?? []) as TotpFactor[]);
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  const verifiedFactors = factors.filter(factor => factor.status === "verified");
  const enabled = verifiedFactors.length > 0;

  async function beginEnrollment() {
    setBusy(true); setError(""); setNotice("");
    try {
      const { data, error: enrollError } = await supabase.auth.mfa.enroll({
        factorType: "totp",
        friendlyName: "Passogram authenticator"
      });
      if (enrollError) throw enrollError;
      setPendingFactor({ id: data.id, qr: data.totp.qr_code, secret: data.totp.secret });
      setCode("");
      setShowSecret(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not start authenticator setup.");
    } finally { setBusy(false); }
  }

  async function verifyEnrollment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!pendingFactor || !/^[0-9]{6}$/.test(code)) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const { data: challenge, error: challengeError } = await supabase.auth.mfa.challenge({ factorId: pendingFactor.id });
      if (challengeError) throw challengeError;
      const { error: verifyError } = await supabase.auth.mfa.verify({
        factorId: pendingFactor.id,
        challengeId: challenge.id,
        code
      });
      if (verifyError) throw verifyError;
      setPendingFactor(null); setCode("");
      await refreshFactors();
      setNotice("Authenticator verified. Two-factor authentication is now enabled for this account.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "That code couldn't be verified. Check the code and try again.");
    } finally { setBusy(false); }
  }

  async function removeFactor(factor: TotpFactor) {
    const lastVerified = factor.status === "verified" && verifiedFactors.length === 1;
    const prompt = lastVerified
      ? "Turn off two-factor authentication? You will need to enter a current authenticator code to confirm."
      : "Remove this authenticator? You will need access to another verified authenticator to sign in.";
    if (!window.confirm(prompt)) return;
    setBusy(true); setError(""); setNotice("");
    try {
      if (factor.status === "verified") {
        const currentCode = window.prompt("Enter the current six-digit code from this authenticator to confirm removal.");
        if (!currentCode || !/^[0-9]{6}$/.test(currentCode.trim())) throw new Error("A valid six-digit code is required to remove this authenticator.");
        const { error: proofError } = await supabase.auth.mfa.challengeAndVerify({
          factorId: factor.id,
          code: currentCode.trim()
        });
        if (proofError) throw proofError;
      }
      const { error: removeError } = await supabase.auth.mfa.unenroll({ factorId: factor.id });
      if (removeError) throw removeError;
      await refreshFactors();
      setNotice(lastVerified ? "Two-factor authentication has been turned off." : "Authenticator removed.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not remove this authenticator.");
    } finally { setBusy(false); }
  }

  async function copySecret() {
    if (!pendingFactor) return;
    try {
      await navigator.clipboard.writeText(pendingFactor.secret);
      setNotice("Setup key copied. Keep it private and store it somewhere safe.");
    } catch {
      setError("Copy isn't available in this browser. You can select and copy the setup key manually.");
      setShowSecret(true);
    }
  }

  return <section className="ps-detail-group ps-mfa-panel">
    <h2>TWO-FACTOR AUTHENTICATION</h2>
    <div className="ps-security-overview">
      <span className="ps-security-orb"><ShieldCheck size={23}/></span>
      <div><strong>{enabled ? "Authenticator protection is on" : "Authenticator protection is off"}</strong><small>{loading ? "Checking your account…" : enabled ? verifiedFactors.length + " verified authenticator" + (verifiedFactors.length === 1 ? "" : "s") + " linked to this account." : "Add an authenticator app for an extra sign-in check."}</small></div>
      <span className="ps-status">{loading ? "Checking" : enabled ? "Enabled" : "Off"}</span>
    </div>
    <p className="ps-feature-intro">Use a time-based code from a compatible authenticator app. Passogram asks for this code after your password or Google sign-in whenever this account has two-factor protection enabled.</p>

    {factors.filter(factor => factor.status === "verified").map((factor, index) => <div className="ps-mfa-factor" key={factor.id}>
      <span><KeyRound size={18}/></span>
      <div><strong>{factor.friendly_name || "Authenticator " + (index + 1)}</strong><small>Verified authenticator · Added {new Date(factor.created_at).toLocaleDateString()}</small></div>
      <button type="button" onClick={() => void removeFactor(factor)} disabled={busy} aria-label="Remove authenticator"><Trash2 size={17}/></button>
    </div>)}

    {factors.some(factor => factor.status === "unverified") && factors.filter(factor => factor.status === "unverified").map(factor => <div className="ps-mfa-factor" key={factor.id}>
      <span><KeyRound size={18}/></span><div><strong>Setup not finished</strong><small>This authenticator hasn't been verified.</small></div>
      <button type="button" onClick={() => void removeFactor(factor)} disabled={busy}>Cancel</button>
    </div>)}

    {!pendingFactor ? <button className="ps-action-card" type="button" onClick={() => void beginEnrollment()} disabled={busy || loading || factors.length >= 10}>
      {busy ? <LoaderCircle size={19} className="ps-mfa-spin"/> : <Plus size={19}/>}
      <span><strong>{enabled ? "Add a backup authenticator" : "Set up an authenticator"}</strong><small>{enabled ? "Link another authenticator so you have a backup." : "Scan a QR code or enter a setup key."}</small></span>
      <span className="ps-status">{factors.length}/10</span>
    </button> : <div className="ps-mfa-enrollment">
      <strong>Scan this QR code</strong>
      <p>Open your authenticator app, add a new account, then scan this code. Verifying setup will sign out your other Passogram sessions; those devices will need to sign in again.</p>
      <img className="ps-mfa-qr" src={pendingFactor.qr} alt="Authenticator setup QR code"/>
      <button type="button" className="ps-mfa-secret-toggle" onClick={() => setShowSecret(value => !value)}>{showSecret ? "Hide setup key" : "Can't scan? Show setup key"}</button>
      {showSecret && <code className="ps-mfa-secret">{pendingFactor.secret}</code>}
      <button type="button" className="ps-mfa-copy" onClick={() => void copySecret()}><Copy size={15}/> Copy setup key</button>
      <form className="ps-mfa-verify" onSubmit={verifyEnrollment}>
        <label htmlFor="ps-mfa-enroll-code">Enter the six-digit code from your app</label>
        <input id="ps-mfa-enroll-code" type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} value={code} onChange={event => setCode(event.target.value.replace(/[^0-9]/g, "").slice(0, 6))} placeholder="000000" required/>
        <button className="ps-primary-action" type="submit" disabled={busy || code.length !== 6}>{busy ? "Verifying…" : "Verify and enable 2FA"}</button>
        <button className="ps-mfa-cancel" type="button" disabled={busy} onClick={() => { const factorId = pendingFactor?.id; setPendingFactor(null); setCode(""); setError(""); if (factorId) void supabase.auth.mfa.unenroll({ factorId }).then(() => refreshFactors()).catch(() => setError("The unfinished authenticator could not be removed. Refresh this screen and try again.")); }}>Cancel setup</button>
      </form>
    </div>}
    <p className="ps-mfa-backup-note">Backup tip: you can add a second authenticator on another device. Supabase doesn't currently issue one-time recovery codes for TOTP, so keep access to at least one verified authenticator.</p>
    {error && <p className="ps-error" role="alert">{error}</p>}
    {notice && <p className="ps-feedback" role="status">{notice}</p>}
  </section>;
}
