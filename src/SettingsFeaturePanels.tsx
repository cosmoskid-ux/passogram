import { useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import {
  UserRound, Palette, Database, Download, HardDrive, Send, Info,
  Mail, CalendarDays, ChevronRight, LoaderCircle, CheckCircle2, AlertCircle,
  Trash2
} from "lucide-react";
import { supabase } from "./lib/supabase";

export type SettingsFeatureSection = "messages" | "profile" | "accessibility" | "storage" | "management" | "help" | "about";
type MemberSettings = {
  message_request_policy: "everyone" | "following" | "nobody";
  read_receipts: boolean;
  allow_voice_calls: boolean;
  text_scale: "normal" | "large" | "largest";
  reduced_motion: boolean;
  high_contrast: boolean;
};
const defaults: MemberSettings = {
  message_request_policy: "everyone", read_receipts: true, allow_voice_calls: true,
  text_scale: "normal", reduced_motion: false, high_contrast: false
};

type StorageFile = { name: string; size: number; updatedAt: string | null; path: string };

function formatBytes(bytes: number) {
  if (!bytes) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  const index = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  return (bytes / Math.pow(1024, index)).toFixed(index ? 1 : 0) + " " + units[index];
}

function Toggle({ checked, onChange, disabled = false }: { checked: boolean; onChange: (value: boolean) => void; disabled?: boolean }) {
  return <input className="ps-feature-toggle" type="checkbox" checked={checked} onChange={event => onChange(event.target.checked)} disabled={disabled}/>;
}

export function SettingsFeaturePanel({ section, onEditProfile, onOpenAppearance }: {
  section: SettingsFeatureSection;
  onEditProfile: () => void;
  onOpenAppearance: () => void;
}) {
  const [settings, setSettings] = useState<MemberSettings>(defaults);
  const [settingsLoading, setSettingsLoading] = useState(true);
  const [savingKey, setSavingKey] = useState("");
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [account, setAccount] = useState<{ email: string; createdAt: string; username: string; name: string } | null>(null);
  const [storageFiles, setStorageFiles] = useState<StorageFile[]>([]);
  const [storageLoading, setStorageLoading] = useState(false);
  const [downloadBusy, setDownloadBusy] = useState("");
  const [announcements, setAnnouncements] = useState<Array<{ id: string; title: string; body: string; published_at: string }>>([]);
  const [announcementsLoading, setAnnouncementsLoading] = useState(false);
  const [reportCategory, setReportCategory] = useState("Bug or technical issue");
  const [reportDetails, setReportDetails] = useState("");
  const [reportBusy, setReportBusy] = useState(false);
  const [reportStatus, setReportStatus] = useState("");
  const [reportError, setReportError] = useState("");
  const [deactivationBusy, setDeactivationBusy] = useState(false);
  const [deactivationStatus, setDeactivationStatus] = useState("");

  useEffect(() => {
    let active = true;
    void (async () => {
      const { data, error: authError } = await supabase.auth.getUser();
      if (authError) throw authError;
      if (!data.user) throw new Error("Sign in to manage your settings.");
      const { data: row, error: readError } = await supabase.from("passogram_member_settings")
        .select("message_request_policy,read_receipts,allow_voice_calls,text_scale,reduced_motion,high_contrast")
        .eq("user_id", data.user.id).maybeSingle();
      if (readError) throw readError;
      if (!active) return;
      if (row) setSettings({ ...defaults, ...row });
      else {
        const { error: insertError } = await supabase.from("passogram_member_settings")
          .upsert({ user_id: data.user.id, ...defaults }, { onConflict: "user_id" });
        if (insertError) throw insertError;
      }
    })().catch(value => {
      if (active) setError(value instanceof Error ? value.message : "Settings couldn't be loaded.");
    }).finally(() => { if (active) setSettingsLoading(false); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.passogramTextScale = settings.text_scale;
    root.classList.toggle("passogram-reduced-motion", settings.reduced_motion);
    root.classList.toggle("passogram-high-contrast", settings.high_contrast);
    return undefined;
  }, [settings.text_scale, settings.reduced_motion, settings.high_contrast]);

  useEffect(() => {
    if (section !== "management") return;
    let active = true;
    void (async () => {
      const { data, error: authError } = await supabase.auth.getUser();
      if (authError) throw authError;
      if (!data.user) throw new Error("Your account session is unavailable.");
      const { data: profile, error: profileError } = await supabase.from("profiles")
        .select("username,full_name").eq("id", data.user.id).maybeSingle();
      if (profileError) throw profileError;
      if (active) setAccount({
        email: data.user.email || "Not available",
        createdAt: data.user.created_at,
        username: profile?.username || "Not set",
        name: profile?.full_name || "Not set"
      });
    })().catch(value => { if (active) setError(value instanceof Error ? value.message : "Account information couldn't be loaded."); });
    return () => { active = false; };
  }, [section]);

  useEffect(() => {
    if (section !== "storage") return;
    let active = true;
    setStorageLoading(true);
    void (async () => {
      const { data, error: authError } = await supabase.auth.getUser();
      if (authError) throw authError;
      if (!data.user) throw new Error("Sign in to view your media.");
      const files: StorageFile[] = [];
      const walkFolder = async (prefix: string, depth: number): Promise<void> => {
        if (depth > 4) return;
        const { data: entries, error: listError } = await supabase.storage.from("passogram-media")
          .list(prefix, { limit: 200, sortBy: { column: "updated_at", order: "desc" } });
        if (listError) throw listError;
        for (const item of entries ?? []) {
          if (!item.name || item.name === ".emptyFolderPlaceholder") continue;
          const path = prefix + "/" + item.name;
          if (item.id) {
            files.push({ name: item.name, size: Number(item.metadata?.size || 0), updatedAt: item.updated_at || null, path });
          } else {
            await walkFolder(path, depth + 1);
          }
        }
      };
      await walkFolder(data.user.id, 0);
      if (!active) return;
      setStorageFiles(files.sort((a, b) => (b.updatedAt || "").localeCompare(a.updatedAt || "")));
    })().catch(value => { if (active) setError(value instanceof Error ? value.message : "Media storage couldn't be loaded."); })
      .finally(() => { if (active) setStorageLoading(false); });
    return () => { active = false; };
  }, [section]);

  useEffect(() => {
    if (section !== "about") return;
    let active = true;
    setAnnouncementsLoading(true);
    void supabase.from("announcements").select("id,title,body,published_at")
      .not("published_at", "is", null).order("published_at", { ascending: false }).limit(30)
      .then(({ data, error: queryError }) => {
        if (queryError) throw queryError;
        if (active) setAnnouncements(data ?? []);
      }).catch(value => { if (active) setError(value instanceof Error ? value.message : "What's New couldn't be loaded."); })
      .finally(() => { if (active) setAnnouncementsLoading(false); });
    return () => { active = false; };
  }, [section]);

  async function saveSetting<K extends keyof MemberSettings>(key: K, value: MemberSettings[K]) {
    const previous = settings;
    const next = { ...settings, [key]: value };
    setSettings(next);
    setSavingKey(key);
    setError("");
    setStatus("");
    try {
      const { data, error: authError } = await supabase.auth.getUser();
      if (authError) throw authError;
      if (!data.user) throw new Error("Sign in again to save this setting.");
      const { error: writeError } = await supabase.from("passogram_member_settings")
        .upsert({ user_id: data.user.id, ...next }, { onConflict: "user_id" });
      if (writeError) throw writeError;
      setStatus("Your setting has been saved to your Passogram account.");
    } catch (value) {
      setSettings(previous);
      setError(value instanceof Error ? value.message : "Your setting couldn't be saved.");
    } finally { setSavingKey(""); }
  }

  async function downloadFile(file: StorageFile) {
    setDownloadBusy(file.path);
    setError("");
    try {
      const { data, error: authError } = await supabase.auth.getUser();
      if (authError) throw authError;
      if (!data.user || !file.path.startsWith(data.user.id + "/")) throw new Error("This file doesn't belong to your account.");
      const { data: signed, error: signedError } = await supabase.storage.from("passogram-media")
        .createSignedUrl(file.path, 60, { download: true });
      if (signedError || !signed?.signedUrl) throw signedError ?? new Error("A download link couldn't be created.");
      const anchor = document.createElement("a");
      anchor.href = signed.signedUrl;
      anchor.download = file.name;
      anchor.rel = "noopener";
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
    } catch (value) { setError(value instanceof Error ? value.message : "Download failed."); }
    finally { setDownloadBusy(""); }
  }

  async function submitReport(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (reportDetails.trim().length < 10) { setReportError("Please describe the issue in at least 10 characters."); return; }
    setReportBusy(true); setReportError(""); setReportStatus("");
    try {
      const { data, error: authError } = await supabase.auth.getUser();
      if (authError) throw authError;
      if (!data.user) throw new Error("Sign in before sending a report.");
      const { error: insertError } = await supabase.from("support_reports").insert({
        user_id: data.user.id, category: reportCategory, details: reportDetails.trim().slice(0, 3000)
      });
      if (insertError) throw insertError;
      setReportDetails("");
      setReportStatus("Your report has been sent to the Passogram support queue.");
    } catch (value) { setReportError(value instanceof Error ? value.message : "Your report couldn't be sent."); }
    finally { setReportBusy(false); }
  }

  async function requestDeactivation() {
    if (!window.confirm("Send a request to deactivate this Passogram account? Your account will remain active until the request is reviewed.")) return;
    setDeactivationBusy(true); setDeactivationStatus("");
    try {
      const { data, error: authError } = await supabase.auth.getUser();
      if (authError) throw authError;
      if (!data.user) throw new Error("Sign in again before requesting deactivation.");
      const { error: insertError } = await supabase.from("account_deactivation_requests")
        .insert({ user_id: data.user.id, status: "pending" });
      if (insertError && !/duplicate|unique/i.test(insertError.message)) throw insertError;
      setDeactivationStatus("Your deactivation request is recorded. Your account remains active until the request is reviewed.");
    } catch (value) { setError(value instanceof Error ? value.message : "Your request couldn't be submitted."); }
    finally { setDeactivationBusy(false); }
  }

  const totalBytes = useMemo(() => storageFiles.reduce((sum, file) => sum + file.size, 0), [storageFiles]);
  const heading = {
    messages: "Messages & Calls", profile: "Profile & Identity", accessibility: "Accessibility",
    storage: "Storage & Data", management: "Account Management", help: "Help & Support", about: "About Passogram"
  }[section];

  return <div className="ps-feature-panel">
    {section === "messages" && <>
      <p className="ps-feature-intro">Choose who can start a new private conversation and how your read status and calls work.</p>
      <section className="ps-detail-group"><h2>MESSAGE REQUESTS</h2>
        <label className="ps-feature-field"><span><strong>Who can send you a first message?</strong><small>Existing conversations stay available.</small></span>
          <select value={settings.message_request_policy} onChange={event => void saveSetting("message_request_policy", event.target.value as MemberSettings["message_request_policy"])} disabled={settingsLoading || Boolean(savingKey)}>
            <option value="everyone">Everyone</option><option value="following">People you follow</option><option value="nobody">No one</option>
          </select>
        </label>
      </section>
      <section className="ps-detail-group"><h2>READ RECEIPTS</h2>
        <label className="ps-feature-toggle-row"><span><strong>Send read receipts</strong><small>Let people know when you've read their messages.</small></span><Toggle checked={settings.read_receipts} onChange={value => void saveSetting("read_receipts", value)} disabled={settingsLoading || Boolean(savingKey)}/></label>
      </section>
      <section className="ps-detail-group"><h2>CALL PREFERENCES</h2>
        <label className="ps-feature-toggle-row"><span><strong>Allow incoming voice calls</strong><small>People can invite you to a Passogram voice call.</small></span><Toggle checked={settings.allow_voice_calls} onChange={value => void saveSetting("allow_voice_calls", value)} disabled={settingsLoading || Boolean(savingKey)}/></label>
      </section>
    </>}
    {section === "profile" && <>
      <p className="ps-feature-intro">Update the information and appearance other members see on your profile.</p>
      <button className="ps-feature-action" type="button" onClick={onEditProfile}><UserRound size={19}/><span><strong>Profile information</strong><small>Edit your name, username, biography and profile photo.</small></span><ChevronRight size={18}/></button>
      <button className="ps-feature-action" type="button" onClick={onOpenAppearance}><Palette size={19}/><span><strong>Profile presentation</strong><small>Choose your profile theme and Passogram appearance.</small></span><ChevronRight size={18}/></button>
    </>}
    {section === "accessibility" && <>
      <p className="ps-feature-intro">These preferences are saved to your account and follow you between devices.</p>
      <section className="ps-detail-group"><h2>TEXT DISPLAY</h2>
        <label className="ps-feature-field"><span><strong>Text size</strong><small>Adjust text throughout supported Passogram screens.</small></span>
          <select value={settings.text_scale} onChange={event => void saveSetting("text_scale", event.target.value as MemberSettings["text_scale"])} disabled={settingsLoading || Boolean(savingKey)}>
            <option value="normal">Standard</option><option value="large">Large</option><option value="largest">Extra large</option>
          </select>
        </label>
      </section>
      <section className="ps-detail-group"><h2>MOTION & CONTRAST</h2>
        <label className="ps-feature-toggle-row"><span><strong>Reduced motion</strong><small>Reduce non-essential transitions and animations.</small></span><Toggle checked={settings.reduced_motion} onChange={value => void saveSetting("reduced_motion", value)} disabled={settingsLoading || Boolean(savingKey)}/></label>
        <label className="ps-feature-toggle-row"><span><strong>High contrast</strong><small>Increase contrast on supported controls and text.</small></span><Toggle checked={settings.high_contrast} onChange={value => void saveSetting("high_contrast", value)} disabled={settingsLoading || Boolean(savingKey)}/></label>
      </section>
    </>}
    {section === "storage" && <>
      <p className="ps-feature-intro">Review media stored in your Passogram account and save available files to this device.</p>
      <div className="ps-storage-summary"><HardDrive size={22}/><div><strong>{storageLoading ? "Checking storage…" : formatBytes(totalBytes)}</strong><small>{storageLoading ? "Loading your media" : storageFiles.length + " file(s) listed in your personal media folder"}</small></div></div>
      <section className="ps-detail-group"><h2>YOUR MEDIA</h2>
        {storageLoading ? <p className="ps-feedback">Loading your media…</p> : storageFiles.length ? storageFiles.map(file => <div className="ps-storage-file" key={file.path}><span className="ps-storage-file-icon"><Database size={17}/></span><span><strong>{file.name}</strong><small>{formatBytes(file.size)}{file.updatedAt ? " · " + new Date(file.updatedAt).toLocaleDateString() : ""}</small></span><button type="button" onClick={() => void downloadFile(file)} disabled={Boolean(downloadBusy)} aria-label={"Download " + file.name}>{downloadBusy === file.path ? <LoaderCircle size={17}/> : <Download size={17}/>}</button></div>) : <p className="ps-feedback">No files were found in your personal media folder.</p>}
      </section>
      <p className="ps-feature-note">This view lists files directly stored in your personal media folder. App-managed content may be organised in other storage locations.</p>
    </>}
    {section === "management" && <>
      <p className="ps-feature-intro">Review the account details associated with your current Passogram sign-in.</p>
      <section className="ps-detail-group"><h2>ACCOUNT INFORMATION</h2>
        {account ? <>
          <div className="ps-account-info"><Mail size={17}/><span><small>Email</small><strong>{account.email}</strong></span></div>
          <div className="ps-account-info"><UserRound size={17}/><span><small>Name</small><strong>{account.name}</strong></span></div>
          <div className="ps-account-info"><Info size={17}/><span><small>Username</small><strong>@{account.username}</strong></span></div>
          <div className="ps-account-info"><CalendarDays size={17}/><span><small>Joined</small><strong>{new Date(account.createdAt).toLocaleDateString()}</strong></span></div>
        </> : <p className="ps-feedback">Loading account information…</p>}
      </section>
      <section className="ps-detail-group"><h2>ACCOUNT STATUS</h2>
        <button className="ps-feature-action ps-feature-danger" type="button" onClick={() => void requestDeactivation()} disabled={deactivationBusy}><Trash2 size={18}/><span><strong>Request account deactivation</strong><small>This submits a request for review; it does not immediately disable or delete your account.</small></span>{deactivationBusy ? <LoaderCircle size={17}/> : <ChevronRight size={18}/>}</button>
        {deactivationStatus && <p className="ps-feature-success"><CheckCircle2 size={16}/>{deactivationStatus}</p>}
      </section>
    </>}
    {section === "help" && <>
      <p className="ps-feature-intro">Find guidance or send a report directly to the Passogram support queue.</p>
      <section className="ps-detail-group"><h2>HELP CENTRE</h2>
        <details className="ps-help-item"><summary>How do I update my profile?</summary><p>Open your profile, choose Settings, then Profile & Identity. Select Profile information to edit your name, username, biography or photo.</p></details>
        <details className="ps-help-item"><summary>How do I control notifications?</summary><p>Open Settings, choose Notifications, and adjust the notification categories. Your preferences apply to your Passogram account.</p></details>
        <details className="ps-help-item"><summary>How do I report a safety concern?</summary><p>Use Report a problem below and select the security or privacy category. Include only the details needed to explain the issue.</p></details>
      </section>
      <section className="ps-detail-group"><h2>REPORT A PROBLEM</h2>
        <form className="ps-support-form" onSubmit={submitReport}>
          <label>What is this about?<select value={reportCategory} onChange={event => setReportCategory(event.target.value)}><option>Bug or technical issue</option><option>Account or sign-in</option><option>Privacy or safety</option><option>Content or moderation</option><option>Other</option></select></label>
          <label>Describe the problem<textarea value={reportDetails} onChange={event => setReportDetails(event.target.value)} rows={4} maxLength={3000} placeholder="Tell us what happened and what you expected…"/></label>
          <small>{reportDetails.length}/3000</small>
          <button type="submit" disabled={reportBusy || reportDetails.trim().length < 10}>{reportBusy ? "Sending report…" : "Send report"} <Send size={16}/></button>
          {reportStatus && <p className="ps-feature-success"><CheckCircle2 size={16}/>{reportStatus}</p>}
          {reportError && <p className="ps-error" role="alert">{reportError}</p>}
        </form>
      </section>
    </>}
    {section === "about" && <>
      <p className="ps-feature-intro">Passogram product information, announcements and community expectations.</p>
      <section className="ps-detail-group"><h2>WHAT'S NEW</h2>
        {announcementsLoading ? <p className="ps-feedback">Loading announcements…</p> : announcements.length ? announcements.map(item => <article className="ps-announcement-item" key={item.id}><span>{new Date(item.published_at).toLocaleDateString()}</span><strong>{item.title}</strong><p>{item.body}</p></article>) : <p className="ps-feedback">There are no published announcements yet.</p>}
      </section>
      <section className="ps-detail-group"><h2>POLICIES & GUIDELINES</h2>
        <details className="ps-help-item"><summary>Respect and safety</summary><p>Treat other members respectfully. Do not threaten, harass, impersonate or share another person's private information without permission.</p></details>
        <details className="ps-help-item"><summary>Content and ownership</summary><p>Only share content you have the right to use. Do not post illegal, exploitative, deceptive or harmful material.</p></details>
        <details className="ps-help-item"><summary>Privacy and account security</summary><p>Keep your sign-in details private. Use the privacy and notification settings to manage how other members interact with you.</p></details>
        <p className="ps-feature-note">These in-app guidelines are a concise summary, not a substitute for the full legal policy documents.</p>
      </section>
      <div className="ps-app-version"><Info size={16}/> Passogram Preview</div>
    </>}
    {settingsLoading && section === "messages" || settingsLoading && section === "accessibility" ? <p className="ps-feedback">Loading your account preferences…</p> : null}
    {savingKey && <p className="ps-feedback" role="status">Saving setting…</p>}
    {status && <p className="ps-feature-success"><CheckCircle2 size={16}/>{status}</p>}
    {error && <p className="ps-error" role="alert"><AlertCircle size={16}/>{error}</p>}
  </div>;
}
