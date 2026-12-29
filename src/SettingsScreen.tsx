import { useMemo, useState } from "react";
import type { Dispatch, SetStateAction, ChangeEvent, ReactNode } from "react";
import {
  ArrowLeft, Search, ChevronRight, ShieldCheck, LockKeyhole, Bell, Palette,
  MessageCircle, UserRound, Database, Accessibility, CircleHelp, Info,
  LogOut, Smartphone, KeyRound, Mail, Eye, EyeOff, Check, Sun, Moon, Monitor,
  ShieldAlert, Settings2, Sparkles, Download, Trash2, FileText
} from "lucide-react";
import { PushNotificationSettings } from "./PushNotificationSettings";

export type SettingsAppearance = {
  themeId: string;
  accent: string;
  backgroundImage: string;
  mode: "light" | "dark" | "system";
};

type ThemeOption = { id: string; name: string; bg: string; surface: string; accent: string; gold: string; muted: string };

type Props = {
  onBack: () => void;
  accountIsPrivate: boolean;
  privacyBusy: boolean;
  privacyError: string;
  updatePrivateAccount: (value: boolean) => void;
  showOnlineStatus: boolean;
  showLastActive: boolean;
  activityPrivacyBusy: boolean;
  activityPrivacyError: string;
  updateActivityPrivacy: (online: boolean, lastActive: boolean) => void;
  appearance: SettingsAppearance;
  setAppearance: Dispatch<SetStateAction<SettingsAppearance>>;
  themes: ThemeOption[];
  updateUniversalBackground: (event: ChangeEvent<HTMLInputElement>) => void;
  onLogout: () => void;
  followRequestsContent?: ReactNode;
  adminEntry?: ReactNode;
};

const categories = [
  { id: "security", title: "Account & Security", description: "Login, password, verification and protection", icon: ShieldCheck, group: "ACCOUNT" },
  { id: "privacy", title: "Privacy", description: "Visibility, activity and interaction controls", icon: LockKeyhole, group: "ACCOUNT" },
  { id: "notifications", title: "Notifications", description: "Messages, activity and Passogram updates", icon: Bell, group: "PREFERENCES" },
  { id: "appearance", title: "Appearance", description: "Light, dark and display preferences", icon: Palette, group: "PREFERENCES" },
  { id: "messages", title: "Messages & Calls", description: "Communication and call preferences", icon: MessageCircle, group: "PREFERENCES" },
  { id: "profile", title: "Profile & Identity", description: "Your public profile and personal details", icon: UserRound, group: "ACCOUNT" },
  { id: "storage", title: "Storage & Data", description: "Media, downloads and data controls", icon: Database, group: "PREFERENCES" },
  { id: "accessibility", title: "Accessibility", description: "Text, motion and interface support", icon: Accessibility, group: "PREFERENCES" },
  { id: "management", title: "Account Management", description: "Data export, deactivation and deletion", icon: Settings2, group: "ACCOUNT" },
  { id: "help", title: "Help & Support", description: "Guides, reports and support", icon: CircleHelp, group: "SUPPORT" },
  { id: "about", title: "About Passogram", description: "Version, policies and What's New", icon: Info, group: "SUPPORT" }
] as const;

const planned: Record<string, { heading: string; intro: string; items: { icon: typeof Mail; title: string; detail: string }[] }> = {
  messages: { heading: "Messages & Calls", intro: "Communication preferences will live here. Existing chat and call features remain unchanged.", items: [
    { icon: Mail, title: "Message requests", detail: "Choose who can start a conversation." },
    { icon: Eye, title: "Read receipts", detail: "Control read status visibility." },
    { icon: Smartphone, title: "Call preferences", detail: "Manage voice and video call options." }
  ]},
  profile: { heading: "Profile & Identity", intro: "Manage how other members discover and recognise your profile.", items: [
    { icon: UserRound, title: "Profile information", detail: "Your name, username and biography." },
    { icon: Sparkles, title: "Profile presentation", detail: "Profile appearance and personal links." },
    { icon: ShieldCheck, title: "Connected accounts", detail: "Review linked sign-in methods." }
  ]},
  storage: { heading: "Storage & Data", intro: "Data-management controls will be introduced here as their workflows become available.", items: [
    { icon: Database, title: "Media storage", detail: "Review your media and storage usage." },
    { icon: Download, title: "Downloads", detail: "Manage media saved to your device." },
    { icon: FileText, title: "Export your data", detail: "Request a copy of your Passogram information." }
  ]},
  accessibility: { heading: "Accessibility", intro: "Accessibility controls are being organised here. Your device accessibility settings continue to work.", items: [
    { icon: FileText, title: "Text display", detail: "Text size and readability options." },
    { icon: Sparkles, title: "Reduced motion", detail: "Reduce non-essential interface movement." },
    { icon: Eye, title: "Contrast", detail: "Improve visual distinction across the interface." }
  ]},
  management: { heading: "Account Management", intro: "Account-changing actions require clear explanations and confirmation. No account changes are available from this preview.", items: [
    { icon: FileText, title: "Account information", detail: "Review information associated with your account." },
    { icon: Download, title: "Download your data", detail: "A personal data export workflow is planned." },
    { icon: EyeOff, title: "Deactivate account", detail: "Temporarily make your account unavailable." },
    { icon: Trash2, title: "Delete account", detail: "Deletion will include a clearly explained 30-day recovery window." }
  ]},
  help: { heading: "Help & Support", intro: "Find assistance and share issues with the Passogram team.", items: [
    { icon: CircleHelp, title: "Help centre", detail: "Guides for using Passogram." },
    { icon: ShieldAlert, title: "Report a security issue", detail: "Share a concern about account safety." },
    { icon: MessageCircle, title: "Report a problem", detail: "Tell us when something isn't working." }
  ]},
  about: { heading: "About Passogram", intro: "Stay informed about the app and its changes.", items: [
    { icon: Info, title: "App version", detail: "Passogram preview." },
    { icon: Sparkles, title: "What's New", detail: "Discover product announcements and improvements." },
    { icon: FileText, title: "Policies & guidelines", detail: "Review the rules and policies of Passogram." }
  ]}
};

export function SettingsScreen(props: Props) {
  const [section, setSection] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const filtered = useMemo(() => categories.filter(item => (item.title + " " + item.description).toLowerCase().includes(query.trim().toLowerCase())), [query]);
  const active = categories.find(item => item.id === section);
  const setMode = (mode: SettingsAppearance["mode"]) => props.setAppearance(current => ({ ...current, mode }));
  const modeOptions = [
    { id: "light" as const, label: "Light", icon: Sun },
    { id: "dark" as const, label: "Dark", icon: Moon },
    { id: "system" as const, label: "System", icon: Monitor }
  ];

  const row = (Icon: typeof Mail, title: string, detail: string, status = "Coming soon") => (
    <div className="ps-detail-row" key={title}>
      <span className="ps-detail-icon"><Icon size={18}/></span>
      <span className="ps-detail-copy"><strong>{title}</strong><small>{detail}</small></span>
      <span className="ps-status">{status}</span>
    </div>
  );

  return <main className="ps-settings" aria-label="Passogram settings">
    <header className="ps-settings-header">
      <button className="ps-back" type="button" onClick={() => section ? setSection(null) : props.onBack()} aria-label={section ? "Back to settings" : "Back to profile"}><ArrowLeft size={20}/></button>
      <div><span className="ps-eyebrow">YOUR PASSOGRAM</span><h1>{active?.title ?? "Settings"}</h1></div>
      <span className="ps-header-mark">P</span>
    </header>

    {!section ? <>
      <p className="ps-subtitle">Your Passogram, your control.</p>
      <label className="ps-search"><Search size={18}/><input value={query} onChange={event => setQuery(event.target.value)} placeholder="Search settings" aria-label="Search settings"/>{query && <button type="button" onClick={() => setQuery("")} aria-label="Clear search">×</button>}</label>
      {props.adminEntry}
      {["ACCOUNT", "PREFERENCES", "SUPPORT"].map(group => {
        const items = filtered.filter(item => item.group === group);
        if (!items.length) return null;
        return <section className="ps-category-group" key={group}><h2>{group}</h2><div className="ps-category-list">
          {items.map(item => <button className="ps-category-row" type="button" key={item.id} onClick={() => setSection(item.id)}>
            <span className="ps-category-icon"><item.icon size={19}/></span><span className="ps-category-copy"><strong>{item.title}</strong><small>{item.description}</small></span><ChevronRight size={18} className="ps-chevron"/>
          </button>)}
        </div></section>;
      })}
      {!filtered.length && <p className="ps-empty">No settings match “{query}”.</p>}
      <section className="ps-logout">
        <span><strong>Log out</strong><small>Sign out on this device. Your account and content stay saved.</small></span>
        <button type="button" onClick={props.onLogout}><LogOut size={17}/> Log out</button>
      </section>
    </> : section === "security" ? <>
      <p className="ps-subtitle">Review the ways your account is protected.</p>
      <div className="ps-security-overview"><span className="ps-security-orb"><ShieldCheck size={25}/></span><div><strong>Account protection</strong><small>Some protection controls are not yet available.</small></div><span className="ps-status">In progress</span></div>
      <section className="ps-detail-group"><h2>LOGIN & VERIFICATION</h2>
        <button className="ps-action-card" type="button" onClick={() => window.dispatchEvent(new Event("passogram:secure-account"))}><KeyRound size={19}/><span><strong>Secure your account</strong><small>Add an email and password to your existing account.</small></span><ChevronRight size={18}/></button>
        {row(Mail, "Email verification", "Verification and account recovery details.")}
        {row(KeyRound, "Password", "Change your account password.")}
      </section>
      <section className="ps-detail-group"><h2>ADDITIONAL PROTECTION</h2>
        {row(ShieldCheck, "Two-factor authentication", "Add another verification step.")}
        {row(Smartphone, "Trusted devices", "Review devices associated with your account.")}
        {row(Eye, "Active sessions", "Review and sign out of other sessions.")}
        {row(ShieldAlert, "Security alerts", "Learn about unusual account activity.")}
      </section>
    </> : section === "privacy" ? <>
      <p className="ps-subtitle">Choose what other Passogram members can see.</p>
      <section className="ps-detail-group"><h2>ACCOUNT VISIBILITY</h2>
        <label className="ps-toggle-row"><span><strong>Private account</strong><small>{props.accountIsPrivate ? "New followers must request access." : "Anyone can follow you without approval."}</small></span><input type="checkbox" checked={props.accountIsPrivate} onChange={event => props.updatePrivateAccount(event.target.checked)} disabled={props.privacyBusy}/></label>
        {props.privacyBusy && <p className="ps-feedback">Updating account privacy…</p>}
        {props.privacyError && <p className="ps-error" role="alert">{props.privacyError}</p>}
      </section>
      <section className="ps-detail-group"><h2>ACTIVITY VISIBILITY</h2>
        <label className="ps-toggle-row"><span><strong>Show online status</strong><small>Show when you're currently using Passogram.</small></span><input type="checkbox" checked={props.showOnlineStatus} onChange={event => props.updateActivityPrivacy(event.target.checked, props.showLastActive)} disabled={props.activityPrivacyBusy}/></label>
        <label className="ps-toggle-row"><span><strong>Show last active</strong><small>Show a relative timestamp when you're offline.</small></span><input type="checkbox" checked={props.showLastActive} onChange={event => props.updateActivityPrivacy(props.showOnlineStatus, event.target.checked)} disabled={props.activityPrivacyBusy}/></label>
        {props.activityPrivacyBusy && <p className="ps-feedback">Updating activity privacy…</p>}
        {props.activityPrivacyError && <p className="ps-error" role="alert">{props.activityPrivacyError}</p>}
      </section>
      {props.followRequestsContent}
    </> : section === "notifications" ? <>
      <p className="ps-subtitle">Choose how Passogram keeps you informed.</p>
      <section className="ps-detail-group"><PushNotificationSettings/></section>
      {row(Bell, "Activity notifications", "Manage likes, replies, follows and other activity.")}
      {row(Sparkles, "Passogram announcements", "Product updates and What's New.")}
    </> : section === "appearance" ? <>
      <p className="ps-subtitle">Make Passogram feel like your space.</p>
      <section className="ps-detail-group"><h2>DISPLAY MODE</h2><div className="ps-mode-switch">
        {modeOptions.map(option => <button type="button" key={option.id} className={props.appearance.mode === option.id ? "is-active" : ""} onClick={() => setMode(option.id)}><option.icon size={18}/>{option.label>{option.label}</button>)}
      </div></section>
      <section className="ps-detail-group"><h2>COLOUR THEMES</h2><div className="universal-theme-grid">{props.themes.map(item => <button type="button" key={item.id} className={props.appearance.themeId === item.id ? "universal-theme-card is-selected" : "universal-theme-card"} onClick={() => props.setAppearance(current => ({ ...current, themeId: item.id, accent: item.accent }))}><span className="universal-theme-swatch" style={{ background: item.bg }}><i style={{ background: item.surface }}/><i style={{ background: props.appearance.themeId === item.id ? props.appearance.accent : item.accent }}/><b style={{ background: item.gold }}/></span><strong>{item.name}</strong>{props.appearance.themeId === item.id && <Check size={16}/>}</button>)}</div></section>
      <section className="ps-detail-group"><h2>PERSONALISE</h2><label className="appearance-colour-control"><span><strong>Accent colour</strong><small>Personalise buttons and highlights.</small></span><input type="color" value={props.appearance.accent} onChange={event => props.setAppearance(current => ({ ...current, accent: event.target.value }))}/></label><label className="appearance-background-picker"><Sparkles size={20}/><span><strong>Background image</strong><small>Choose an image from your device (up to 1.5 MB).</small></span><input type="file" accept="image/*" onChange={props.updateUniversalBackground}/></label>{props.appearance.backgroundImage && <button type="button" className="appearance-clear-background" onClick={() => props.setAppearance(current => ({ ...current, backgroundImage: "" }))}>Remove custom background</button>}</section>
      <div className="appearance-live-preview"><span className="section-kicker">LIVE PREVIEW</span><strong>Passogram, your way</strong><p>Your selected appearance is applied across the app.</p><span className="appearance-preview-action">Preview accent</span></div>
    </> : section === "management" ? <>
      <p className="ps-subtitle">Manage your account and personal information.</p>
      <div className="ps-notice"><ShieldCheck size={18}/> Account-changing actions will require clear confirmation. No deletion or deactivation is triggered from this screen.</div>
      <section className="ps-detail-group"><h2>YOUR ACCOUNT</h2>{planned.management.items.map(item => row(item.icon,item.title,item.detail))}</section>
    </> : <>
      <p className="ps-subtitle">{planned[section]?.intro}</p>
      <section className="ps-detail-group"><h2>{active?.title.toUpperCase()}</h2>{(planned[section]?.items ?? []).map(item => row(item.icon,item.title,item.detail))}</section>
    </>}
  </main>;
}
