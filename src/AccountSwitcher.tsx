import { useEffect, useMemo, useState } from "react";
import { Plus, ShieldCheck, Trash2, UserRound, LockKeyhole, ArrowRightLeft } from "lucide-react";
import { supabase } from "./lib/supabase";

type Ciphertext = { iv: string; data: string };
type SavedAccount = { userId: string; username: string; avatarUrl: string | null; encryptedSession: Ciphertext; updatedAt: string };
type Vault = { version: 1; salt: string; check: Ciphertext; accounts: SavedAccount[] };
type VaultAction = "save" | "add" | "switch" | "remove" | "finish-add" | null;

const VAULT_KEY = "passogram:device-account-vault:v1";
const PENDING_ADD_KEY = "passogram:device-account-add-pending:v1";

function toBase64(bytes: Uint8Array) {
  let binary = "";
  bytes.forEach(value => { binary += String.fromCharCode(value); });
  return btoa(binary);
}
function fromBase64(value: string) {
  return Uint8Array.from(atob(value), character => character.charCodeAt(0));
}
async function derivePinKey(pin: string, salt: Uint8Array) {
  const material = await crypto.subtle.importKey("raw", new TextEncoder().encode(pin), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", salt, iterations: 600000, hash: "SHA-256" }, material, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}
async function encryptJson(key: CryptoKey, value: unknown): Promise<Ciphertext> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(JSON.stringify(value)));
  return { iv: toBase64(iv), data: toBase64(new Uint8Array(data)) };
}
async function decryptJson<T>(key: CryptoKey, value: Ciphertext): Promise<T> {
  const clear = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromBase64(value.iv) }, key, fromBase64(value.data));
  return JSON.parse(new TextDecoder().decode(clear)) as T;
}
function readVault(): Vault | null {
  try {
    const value = localStorage.getItem(VAULT_KEY);
    if (!value) return null;
    const parsed = JSON.parse(value) as Vault;
    return parsed.version === 1 && Array.isArray(parsed.accounts) ? parsed : null;
  } catch { return null; }
}
async function getCurrentAccount() {
  const { data, error } = await supabase.auth.getSession();
  if (error) throw error;
  const session = data.session;
  if (!session) throw new Error("Sign in before saving an account.");
  const { data: profile } = await supabase.from("profiles").select("username,full_name,avatar_url").eq("id", session.user.id).maybeSingle();
  const username = profile?.username || session.user.email || session.user.user_metadata?.username || "Passogram account";
  return {
    userId: session.user.id,
    username: profile?.username ? "@" + profile.username : (username.startsWith("@") ? username : "@" + username),
    avatarUrl: profile?.avatar_url ?? null,
    session: { access_token: session.access_token, refresh_token: session.refresh_token }
  };
}

export function AccountSwitcher() {
  const [accounts, setAccounts] = useState<SavedAccount[]>([]);
  const [activeUserId, setActiveUserId] = useState("");
  const [currentUsername, setCurrentUsername] = useState("This device");
  const [currentAvatarUrl, setCurrentAvatarUrl] = useState<string | null>(null);
  const [vaultExists, setVaultExists] = useState(false);
  const [action, setAction] = useState<VaultAction>(null);
  const [targetUserId, setTargetUserId] = useState("");
  const [pin, setPin] = useState("");
  const [pinAgain, setPinAgain] = useState("");
  const [pinMode, setPinMode] = useState<"create" | "verify">("verify");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    const vault = readVault();
    setAccounts(vault?.accounts ?? []);
    setVaultExists(Boolean(vault));
    void getCurrentAccount().then(current => {
      setActiveUserId(current.userId);
      setCurrentUsername(current.username);
      setCurrentAvatarUrl(current.avatarUrl);
      if (localStorage.getItem(PENDING_ADD_KEY) === "1") {
        setAction("finish-add");
        setPinMode("verify");
        setMessage("Enter your device PIN to add this signed-in account to your saved accounts.");
      }
    }).catch(error => setMessage(error instanceof Error ? error.message : "Account details are unavailable."));
  }, []);

  const currentIsSaved = useMemo(() => accounts.some(account => account.userId === activeUserId), [accounts, activeUserId]);

  function begin(actionToRun: Exclude<VaultAction, null>, target = "") {
    setAction(actionToRun);
    setTargetUserId(target);
    setPin("");
    setPinAgain("");
    setMessage("");
    setPinMode(vaultExists ? "verify" : "create");
  }

  async function saveCurrentAccount(key: CryptoKey, existingVault: Vault | null) {
    const current = await getCurrentAccount();
    const encryptedSession = await encryptJson(key, current.session);
    const nextAccount: SavedAccount = {
      userId: current.userId, username: current.username, avatarUrl: current.avatarUrl,
      encryptedSession, updatedAt: new Date().toISOString()
    };
    const nextAccounts = [...(existingVault?.accounts ?? []).filter(account => account.userId !== current.userId), nextAccount];
    const vault: Vault = existingVault ?? {
      version: 1,
      salt: "",
      check: await encryptJson(key, { purpose: "Passogram device account vault" }),
      accounts: []
    };
    vault.accounts = nextAccounts;
    localStorage.setItem(VAULT_KEY, JSON.stringify(vault));
    setAccounts(nextAccounts);
    setActiveUserId(current.userId);
    setCurrentUsername(current.username);
    setCurrentAvatarUrl(current.avatarUrl);
    setVaultExists(true);
    return vault;
  }

  async function submitPin() {
    if (busy || !action) return;
    if (!/^\d{8,12}$/.test(pin)) { setMessage("Use an 8–12 digit PIN."); return; }
    if (pinMode === "create" && pin !== pinAgain) { setMessage("The PINs don't match."); return; }
    setBusy(true);
    setMessage("");
    try {
      let vault = readVault();
      let key: CryptoKey;
      if (!vault) {
        if (action !== "save" && action !== "add") throw new Error("Create a device PIN by saving this account first.");
        const salt = crypto.getRandomValues(new Uint8Array(16));
        key = await derivePinKey(pin, salt);
        vault = {
          version: 1, salt: toBase64(salt),
          check: await encryptJson(key, { purpose: "Passogram device account vault" }),
          accounts: []
        };
      } else {
        key = await derivePinKey(pin, fromBase64(vault.salt));
        const check = await decryptJson<{ purpose: string }>(key, vault.check);
        if (check.purpose !== "Passogram device account vault") throw new Error("Incorrect PIN. Try again.");
      }

      if (action === "save" || action === "finish-add") {
        await saveCurrentAccount(key, vault);
        if (action === "finish-add") localStorage.removeItem(PENDING_ADD_KEY);
        setAction(null); setPin(""); setPinAgain("");
        setMessage("Account saved securely on this device.");
      } else if (action === "add") {
        await saveCurrentAccount(key, vault);
        localStorage.setItem(PENDING_ADD_KEY, "1");
        const { error } = await supabase.auth.signOut({ scope: "local" });
        if (error) throw error;
        setAction(null);
        setMessage("Signed out on this device. Sign in to the other account; Passogram will then ask you to save it.");
      } else if (action === "remove") {
        const nextAccounts = vault.accounts.filter(account => account.userId !== targetUserId);
        vault.accounts = nextAccounts;
        localStorage.setItem(VAULT_KEY, JSON.stringify(vault));
        setAccounts(nextAccounts);
        setAction(null); setPin("");
        setMessage("Removed from this device only. The Passogram account itself was not deleted.");
      } else if (action === "switch") {
        const target = vault.accounts.find(account => account.userId === targetUserId);
        if (!target) throw new Error("That saved account is no longer on this device.");
        await saveCurrentAccount(key, vault);
        const refreshedVault = readVault();
        const refreshedTarget = refreshedVault?.accounts.find(account => account.userId === targetUserId);
        if (!refreshedTarget) throw new Error("The saved account could not be opened.");
        const session = await decryptJson<{ access_token: string; refresh_token: string }>(key, refreshedTarget.encryptedSession);
        const { error } = await supabase.auth.setSession(session);
        if (error) throw error;
        window.location.reload();
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "The account action couldn't be completed.");
    } finally {
      setBusy(false);
    }
  }

  return <section className="privacy-settings-card account-switcher-card" aria-label="Saved accounts">
    <div className="section-kicker">THIS DEVICE</div>
    <h2 className="appearance-section-title">Saved accounts</h2>
    <p className="appearance-intro">Keep separate Passogram accounts on this phone. Each switch requires your device PIN. Account data stays with its own sign-in.</p>
    <div className="account-switcher-current"><span className="account-switcher-avatar">{currentAvatarUrl ? <img src={currentAvatarUrl} alt=""/> : <UserRound size={18}/>}</span><span><strong>{currentUsername}</strong><small>Currently active</small></span>{currentIsSaved && <ShieldCheck size={17}/>} {currentIsSaved && <button type="button" className="account-switcher-remove-current" onClick={() => begin("remove", activeUserId)} aria-label="Remove active account from this device"><Trash2 size={15}/></button>}</div>
    {accounts.filter(account => account.userId !== activeUserId).map(account => <div className="account-switcher-row" key={account.userId}>
      <span className="account-switcher-avatar">{account.avatarUrl ? <img src={account.avatarUrl} alt=""/> : <UserRound size={18}/>}</span>
      <span><strong>{account.username}</strong><small>Saved on this device</small></span>
      <button type="button" aria-label={"Switch to " + account.username} onClick={() => begin("switch", account.userId)}><ArrowRightLeft size={16}/> Switch</button>
      <button type="button" aria-label={"Remove " + account.username + " from this device"} onClick={() => begin("remove", account.userId)}><Trash2 size={15}/></button>
    </div>)}
    {!currentIsSaved && <button type="button" className="account-switcher-primary" onClick={() => begin("save")}> <ShieldCheck size={17}/> Save this account on this device</button>}
    <button type="button" className="account-switcher-add" onClick={() => begin("add")}><Plus size={17}/> Add another account</button>
    {action && <div className="account-pin-panel">
      <div className="account-pin-panel-heading"><LockKeyhole size={18}/><strong>{pinMode === "create" ? "Create your device PIN" : "Verify your device PIN"}</strong></div>
      <p>{pinMode === "create" ? "Choose an 8–12 digit PIN. It encrypts saved sign-in sessions on this device." : "Enter your PIN to continue. It is never saved as plain text."}</p>
      <input value={pin} onChange={event => setPin(event.target.value.replace(/\D/g, "").slice(0,12))} type="password" inputMode="numeric" autoComplete="off" placeholder="8–12 digit PIN" aria-label="Device PIN"/>
      {pinMode === "create" && <input value={pinAgain} onChange={event => setPinAgain(event.target.value.replace(/\D/g, "").slice(0,12))} type="password" inputMode="numeric" autoComplete="off" placeholder="Confirm PIN" aria-label="Confirm device PIN"/>}
      <div><button type="button" onClick={() => { setAction(null); setPin(""); setPinAgain(""); setMessage(""); }} disabled={busy}>Cancel</button><button type="button" onClick={() => void submitPin()} disabled={busy}>{busy ? "Please wait…" : "Continue"}</button></div>
    </div>}
    {message && <p className="account-switcher-message" role="status">{message}</p>}
  </section>;
}
