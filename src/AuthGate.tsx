import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { supabase } from "./lib/supabase";
import { restorePushDeviceIfAllowed, unregisterPushDevice } from "./lib/pushNotifications";
import PushPermissionPrompt from "./components/PushPermissionPrompt";
import { ArrowLeft, Camera, Eye, EyeOff, KeyRound, LockKeyhole, Mail, UserRound } from "lucide-react";
import "./auth-otp.css";

type Screen = "welcome" | "login" | "register" | "verify" | "forgot" | "setPassword" | "welcomeComplete" | "secureAccount" | "accountSecured" | "mfaChallenge" | "profileSetup" | "returning" | "discoverMembers";
const OAUTH_ENTRY_KEY = "passogram:oauth-entry:v1";
const LAST_LOGIN_KEY = "passogram:last-login-identifier:v1";

const PROFILE_DRAFT_DB = "passogram-profile-drafts";
const PROFILE_DRAFT_STORE = "photos";
const profileDraftTextKey = (userId: string) => `passogram:profile-setup-draft:v1:${userId}`;

type StoredProfilePhoto = { userId: string; name: string; type: string; lastModified: number; blob: Blob };

function openProfileDraftDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!("indexedDB" in window)) { reject(new Error("This browser cannot save the profile photo draft.")); return; }
    const request = window.indexedDB.open(PROFILE_DRAFT_DB, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(PROFILE_DRAFT_STORE)) db.createObjectStore(PROFILE_DRAFT_STORE, { keyPath: "userId" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Could not open profile draft storage."));
  });
}

async function saveProfilePhotoDraft(userId: string, file: File): Promise<void> {
  const db = await openProfileDraftDb();
  await new Promise<void>((resolve, reject) => {
    const transaction = db.transaction(PROFILE_DRAFT_STORE, "readwrite");
    transaction.objectStore(PROFILE_DRAFT_STORE).put({
      userId, name: file.name, type: file.type, lastModified: file.lastModified, blob: file
    } satisfies StoredProfilePhoto);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error("Could not save the selected photo."));
    transaction.onabort = () => reject(transaction.error ?? new Error("Saving the selected photo was interrupted."));
  }).finally(() => db.close());
}

async function loadProfilePhotoDraft(userId: string): Promise<StoredProfilePhoto | null> {
  const db = await openProfileDraftDb();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(PROFILE_DRAFT_STORE, "readonly");
    const request = transaction.objectStore(PROFILE_DRAFT_STORE).get(userId);
    request.onsuccess = () => resolve((request.result as StoredProfilePhoto | undefined) ?? null);
    request.onerror = () => reject(request.error ?? new Error("Could not restore the selected photo."));
    transaction.oncomplete = () => db.close();
    transaction.onerror = () => { db.close(); reject(transaction.error ?? new Error("Could not read the profile photo draft.")); };
  });
}

async function clearProfilePhotoDraft(userId: string): Promise<void> {
  try {
    const db = await openProfileDraftDb();
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction(PROFILE_DRAFT_STORE, "readwrite");
      transaction.objectStore(PROFILE_DRAFT_STORE).delete(userId);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error ?? new Error("Could not clear the profile photo draft."));
    }).finally(() => db.close());
  } catch { /* Draft cleanup must never block a successfully saved profile. */ }
}

async function prepareOnboardingAvatar(file: File): Promise<File> {
  const maxUploadBytes = 5 * 1024 * 1024;
  if (file.size <= maxUploadBytes) return file;
  let bitmap: ImageBitmap | null = null;
  try {
    bitmap = await createImageBitmap(file);
    const maxSide = 1440;
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Your photo couldn't be prepared for upload. Please choose a smaller image.");
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/jpeg", 0.82));
    if (!blob || blob.size > maxUploadBytes) throw new Error("Your photo is still too large after resizing. Please choose a smaller image.");
    return new File([blob], "profile-photo.jpg", { type: "image/jpeg", lastModified: Date.now() });
  } catch (cause) {
    if (cause instanceof Error && /too large|couldn't be prepared/.test(cause.message)) throw cause;
    throw new Error("Passogram couldn't prepare this photo. Please choose another JPG, PNG or WebP image.");
  } finally {
    bitmap?.close();
  }
}

function saveProfileTextDraft(userId: string, username: string, displayName: string) {
  try { localStorage.setItem(profileDraftTextKey(userId), JSON.stringify({ username, displayName })); }
  catch { /* The in-memory form remains usable if browser storage is unavailable. */ }
}

function clearProfileTextDraft(userId: string) {
  try { localStorage.removeItem(profileDraftTextKey(userId)); } catch { /* optional cleanup */ }
}


function messageFor(error: unknown) {
  const text = error instanceof Error ? error.message : "Something went wrong. Please try again.";
  if (/invalid login credentials/i.test(text)) return "Those login details don't match. Check them and try again.";
  if (/email not confirmed/i.test(text)) return "Please verify your email before signing in.";
  if (/user already registered/i.test(text)) return "An account with this email already exists. Try logging in.";
  if (/password should be at least/i.test(text)) return "Choose a stronger password with at least 8 characters.";
  return text;
}

export default function AuthGate({ children }: { children: React.ReactNode }) {
  const [screen, setScreen] = useState<Screen>("welcome");
  const [checking, setChecking] = useState(true);
  const [forceAuthPreview, setForceAuthPreview] = useState(() => new URLSearchParams(window.location.search).get("auth") === "preview");
  const [welcomeName, setWelcomeName] = useState("");
  const finishingRegistrationRef = useRef(false);
  const [hasAppSession, setHasAppSession] = useState(false);
  const [identifier, setIdentifier] = useState(() => {
    try { return localStorage.getItem(LAST_LOGIN_KEY) ?? ""; } catch { return ""; }
  });
  const [email, setEmail] = useState("");
  const [username, setUsername] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [dob, setDob] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [acceptedPrivacy, setAcceptedPrivacy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [pendingEmail, setPendingEmail] = useState("");
  const [verificationCode, setVerificationCode] = useState("");
  const [mfaFactorId, setMfaFactorId] = useState("");
  const [mfaFactorOptions, setMfaFactorOptions] = useState<Array<{ id: string; friendly_name: string | null }>>([]);
  const [mfaShowReturningConfirmation, setMfaShowReturningConfirmation] = useState(false);
  const [mfaCode, setMfaCode] = useState("");
  const [verificationType, setVerificationType] = useState<"signup" | "email_change">("email_change");
  const [resendCooldown, setResendCooldown] = useState(0);
  const [recoveryMode, setRecoveryMode] = useState(false);
  const [upgradeEmail, setUpgradeEmail] = useState("");
  const [profileUsername, setProfileUsername] = useState("");
  const [returningUsername, setReturningUsername] = useState("");
  const [discoverMembers, setDiscoverMembers] = useState<Array<{id:string;username:string;full_name:string|null;avatar_url:string|null;bio:string|null}>>([]);
  const [discoverFollowingIds, setDiscoverFollowingIds] = useState<string[]>([]);
  const [discoverLoading, setDiscoverLoading] = useState(false);
  const [discoverBusyId, setDiscoverBusyId] = useState("");
  const [discoverError, setDiscoverError] = useState("");
  const [expectedUsername, setExpectedUsername] = useState("");
  const [profileName, setProfileName] = useState("");
  const [profilePhoto, setProfilePhoto] = useState<File | null>(null);
  const [profilePhotoPreview, setProfilePhotoPreview] = useState("");
  const profileDraftUserIdRef = useRef("");
  const profilePhotoDraftWriteRef = useRef<Promise<void>>(Promise.resolve());
  const profilePhotoSelectionVersionRef = useRef(0);
  const profileDraftRestoreUserRef = useRef("");
  const oauthGateInProgressRef = useRef(false);
  const registrationFlowRef = useRef(false);
  const passwordStrength = password.length >= 12 && /[A-Z]/.test(password) && /[a-z]/.test(password) && /[0-9]/.test(password) && /[^A-Za-z0-9]/.test(password) ? "Strong" : password.length >= 8 && /[A-Za-z]/.test(password) && /[0-9]/.test(password) ? "Fair" : "Weak";

  useEffect(() => {
    let active = true;
    const restoreForSession = (userId: string | undefined, isAnonymous: boolean | undefined) => {
      if (active && userId && !isAnonymous) restorePushDeviceIfAllowed(userId);
    };
    void supabase.auth.getSession().then(({ data }) => {
      restoreForSession(data.session?.user.id, data.session?.user.is_anonymous);
    });
    const { data: authListener } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!session?.user) return;
      window.setTimeout(() => restoreForSession(session.user.id, session.user.is_anonymous), 0);
    });
    return () => {
      active = false;
      authListener.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setTimeout(() => setResendCooldown(value => Math.max(0, value - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [resendCooldown]);

  useEffect(() => {
    const openUpgrade = async () => {
      setError(""); setNotice("");
      const { data, error: sessionError } = await supabase.auth.getSession();
      if (sessionError) { setError(messageFor(sessionError)); return; }
      if (!data.session) { setError("Your current Passogram session could not be found. Please refresh and try again."); return; }
      if (data.session.user.is_anonymous) {
        await signInWithGoogle();
      } else if (data.session.user.email && data.session.user.email_confirmed_at) {
        setScreen("accountSecured");
      } else {
        setError("This account needs to be connected to Google before it can be secured. Choose Continue with Google using the same email address.");
        setScreen("welcome");
      }
      setHasAppSession(false);
      setForceAuthPreview(false);
    };
    window.addEventListener("passogram:secure-account", openUpgrade);
    return () => window.removeEventListener("passogram:secure-account", openUpgrade);
  }, []);

  async function routeAuthenticatedAccount(user: { id: string; is_anonymous?: boolean; user_metadata?: Record<string, unknown>; app_metadata?: Record<string, unknown> }, showReturningConfirmation = false) {
    if (oauthGateInProgressRef.current) return;
    oauthGateInProgressRef.current = true;
    profileDraftUserIdRef.current = user.id;
    setChecking(true);
    setHasAppSession(false);
    setError("");
    try {
      const { data: assurance, error: assuranceError } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
      if (assuranceError) throw assuranceError;
      if (assurance.nextLevel === "aal2" && assurance.currentLevel !== "aal2") {
        const { data: availableFactors, error: factorsError } = await supabase.auth.mfa.listFactors();
        if (factorsError) throw factorsError;
        const verifiedFactors = availableFactors.totp.filter(factor => factor.status === "verified");
        if (!verifiedFactors.length) {
          const allFactors = (availableFactors as unknown as { all?: Array<{ id: string; status: string }> }).all ?? [];
          const pendingFactors = allFactors.filter(factor => factor.status === "unverified");
          if (!pendingFactors.length) throw new Error("This account has a second sign-in factor that Passogram cannot verify here. Please contact Passogram support.");
          // An interrupted TOTP setup cannot authenticate the user. Clean it up
          // instead of leaving the account stuck behind an unusable factor.
          for (const pendingFactor of pendingFactors) {
            const { error: cleanupError } = await supabase.auth.mfa.unenroll({ factorId: pendingFactor.id });
            if (cleanupError) throw cleanupError;
          }
        } else {
          setMfaFactorOptions(verifiedFactors.map(factor => ({ id: factor.id, friendly_name: factor.friendly_name ?? null })));
          setMfaFactorId(verifiedFactors[0].id);
          setMfaShowReturningConfirmation(showReturningConfirmation);
          setMfaCode("");
          setScreen("mfaChallenge");
          return;
        }
      }
      const { data: existingProfile, error: profileLookupError } = await supabase
        .from("profiles")
        .select("username,full_name,avatar_url")
        .eq("id", user.id)
        .maybeSingle();
      if (profileLookupError) throw profileLookupError;

      const metadata = user.user_metadata ?? {};
      const profileIsComplete = Boolean(
        existingProfile?.username &&
        existingProfile?.full_name &&
        existingProfile?.avatar_url
      );

      if (profileIsComplete) {
        clearProfileTextDraft(user.id);
        void clearProfilePhotoDraft(user.id);
        if (user.user_metadata?.passogram_discovery_pending) {
          setScreen("discoverMembers");
          await loadDiscoverMembers();
        } else if (showReturningConfirmation) {
          setExpectedUsername(String(existingProfile?.username ?? "").replace(/^@/, "").toLowerCase());
          setReturningUsername("");
          setScreen("returning");
        } else {
          setHasAppSession(true);
        }
      } else {
        // Only Google registrations enter the one-hour cleanup queue. Email
        // and anonymous account setup continue through their existing paths.
        const appMetadata = user.app_metadata ?? {};
        const googleProviders = Array.isArray(appMetadata.providers) ? appMetadata.providers : [];
        if (appMetadata.provider === "google" && googleProviders.includes("google")) {
          const { error: registrationTrackingError } = await supabase.rpc("mark_incomplete_google_registration");
          if (registrationTrackingError) throw registrationTrackingError;
        }
        setProfileName(String(existingProfile?.full_name ?? metadata.full_name ?? metadata.name ?? ""));
        setProfileUsername(String(existingProfile?.username ?? metadata.username ?? "").replace(/^@/, "").toLowerCase());
        setProfilePhoto(null);
        setProfilePhotoPreview("");
        setScreen("profileSetup");
      }
    } catch (cause) {
      setError("Passogram couldn't check your profile yet. Please try again. " + messageFor(cause));
      setScreen("welcome");
    } finally {
      try { sessionStorage.removeItem(OAUTH_ENTRY_KEY); } catch { /* optional session marker */ }
      oauthGateInProgressRef.current = false;
      setChecking(false);
    }
  }

  async function routeGoogleAccount(user: { id: string; is_anonymous?: boolean; user_metadata?: Record<string, unknown>; app_metadata?: Record<string, unknown> }) {
    await routeAuthenticatedAccount(user, true);
  }

  useEffect(() => {
    let active = true;
    supabase.auth.getSession().then(async ({ data, error: sessionError }) => {
      if (!active) return;
      if (sessionError) setError("We couldn't restore your session. Please try again.");
      const session = data.session;
      let oauthEntry = false;
      try { oauthEntry = sessionStorage.getItem(OAUTH_ENTRY_KEY) === "1"; } catch { /* optional session marker */ }
      if (session && oauthEntry) {
        await routeGoogleAccount(session.user);
      } else if (!session) {
        setHasAppSession(false);
        setScreen("welcome");
      } else if (session.user.user_metadata?.passogram_registration_pending) {
        setHasAppSession(false);
        setScreen("welcome");
      } else if (session.user.is_anonymous || (session.user.email && session.user.email_confirmed_at)) {
        // Every signed-in identity, including legacy anonymous accounts, must pass the mandatory profile setup gate.
        await routeAuthenticatedAccount(session.user);
      } else {
        setHasAppSession(false);
        setScreen("welcome");
      }
      setChecking(false);
    }).catch(() => { if (active) { setError("We couldn't connect to Passogram."); setChecking(false); } });
    const { data: listener } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active) return;
      if (event === "SIGNED_OUT") {
        setHasAppSession(false);
        setScreen("welcome");
        setPassword("");
        setConfirmPassword("");
        setError("");
        setNotice("");
        setChecking(false);
        return;
      }
      if (event === "PASSWORD_RECOVERY") {
        setRecoveryMode(true); setScreen("setPassword"); setHasAppSession(false); setChecking(false);
      } else if (event === "SIGNED_IN" && session?.user.user_metadata?.passogram_registration_pending) {
        // Only a fresh sign-in should enforce the pending-registration gate.
        // USER_UPDATED and TOKEN_REFRESHED can fire during onboarding (including
        // profile-photo upload) and must never send the user back to Welcome.
        setScreen("welcome"); setHasAppSession(false); setChecking(false);
      } else if (event === "SIGNED_IN" && session?.user.is_anonymous && !registrationFlowRef.current) {
        void routeAuthenticatedAccount(session.user);
      } else if (session?.user.email && session.user.email_confirmed_at && finishingRegistrationRef.current) {
        setScreen("welcomeComplete"); setHasAppSession(false); setChecking(false);
      } else if (event === "SIGNED_IN" && session?.user.email && session.user.email_confirmed_at) {
        // Only a real sign-in should start account routing. USER_UPDATED and
        // TOKEN_REFRESHED also fire during onboarding and must not reset its form.
        void routeAuthenticatedAccount(session.user);
      } else if (event === "SIGNED_IN" && session?.user.email) {
        setHasAppSession(false);
        setScreen("welcome");
        setChecking(false);
      }
    });
    return () => { active = false; listener.subscription.unsubscribe(); };
  }, []);

  async function signInWithGoogle() {
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const { data: current, error: sessionError } = await supabase.auth.getSession();
      if (sessionError) throw sessionError;
      const redirectTo = new URL(import.meta.env.BASE_URL, window.location.origin).toString();
      if (!current.session?.user.is_anonymous) {
        try { sessionStorage.setItem(OAUTH_ENTRY_KEY, "1"); } catch { /* OAuth still works without the marker */ }
      }
      const result = current.session?.user.is_anonymous
        ? await supabase.auth.linkIdentity({ provider: "google", options: { redirectTo } })
        : await supabase.auth.signInWithOAuth({
            provider: "google",
            options: {
              redirectTo,
              queryParams: { prompt: "select_account" }
            }
          });
      if (result.error) throw result.error;
    } catch (cause) {
      setError(messageFor(cause));
      setBusy(false);
    }
  }

  async function ensureAnonymousSession() {
    const { data, error: sessionError } = await supabase.auth.getSession();
    if (sessionError) throw sessionError;
    if (data.session) return data.session.user.id;
    const { data: anonymous, error: anonymousError } = await supabase.auth.signInAnonymously();
    if (anonymousError) throw anonymousError;
    if (!anonymous.user) throw new Error("Passogram couldn't prepare your account. Please try again.");
    return anonymous.user.id;
  }

  function chooseOnboardingPhoto(file?: File) {
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp", "image/avif"].includes(file.type)) {
      setError("Choose a JPG, PNG, WebP or AVIF profile photo.");
      return;
    }
    if (file.size > 20 * 1024 * 1024) {
      setError("Choose a profile photo smaller than 20 MB.");
      return;
    }
    setError("");
    profilePhotoSelectionVersionRef.current += 1;
    setProfilePhoto(file);
    setProfilePhotoPreview(URL.createObjectURL(file));
    const userId = profileDraftUserIdRef.current;
    if (userId) {
      profilePhotoDraftWriteRef.current = saveProfilePhotoDraft(userId, file).catch(() => {
        setError("Your photo is selected, but Passogram couldn't preserve it if the page reloads. Please try selecting it again.");
      });
    }
  }

  useEffect(() => {
    if (screen !== "profileSetup") return;
    let cancelled = false;
    const restoreDraft = async () => {
      try {
        const { data, error: authError } = await supabase.auth.getUser();
        if (authError) throw authError;
        const userId = data.user?.id;
        if (!userId || cancelled) return;
        profileDraftUserIdRef.current = userId;
        const textKey = profileDraftTextKey(userId);
        try {
          const rawDraft = localStorage.getItem(textKey);
          if (rawDraft) {
            const draft = JSON.parse(rawDraft) as { username?: string; displayName?: string };
            if (typeof draft.username === "string") setProfileUsername(draft.username);
            if (typeof draft.displayName === "string") setProfileName(draft.displayName);
          }
        } catch { /* Ignore an invalid or unavailable local draft. */ }
        if (profileDraftRestoreUserRef.current === userId) return;
        profileDraftRestoreUserRef.current = userId;
        const selectionVersion = profilePhotoSelectionVersionRef.current;
        try {
          const storedPhoto = await loadProfilePhotoDraft(userId);
          if (cancelled || !storedPhoto || selectionVersion !== profilePhotoSelectionVersionRef.current) return;
          const restoredFile = new File([storedPhoto.blob], storedPhoto.name, {
            type: storedPhoto.type, lastModified: storedPhoto.lastModified
          });
          setProfilePhoto(restoredFile);
          setProfilePhotoPreview(URL.createObjectURL(restoredFile));
        } catch {
          if (!cancelled) setError("Your profile details were restored, but the selected photo could not be restored. Please choose it again.");
        }
      } catch {
        if (!cancelled) setError("Passogram couldn't restore your profile draft. Your account is safe; please try again.");
      }
    };
    void restoreDraft();
    return () => { cancelled = true; };
  }, [screen]);

  async function submitMfaChallenge(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (!/^[0-9]{6}$/.test(mfaCode)) { setError("Enter the six-digit code from your authenticator app."); return; }
    setBusy(true); setError("");
    try {
      const { data: challenge, error: challengeError } = await supabase.auth.mfa.challenge({ factorId: mfaFactorId });
      if (challengeError) throw challengeError;
      const { error: verifyError } = await supabase.auth.mfa.verify({ factorId: mfaFactorId, challengeId: challenge.id, code: mfaCode });
      if (verifyError) throw verifyError;
      const { data: currentUser, error: userError } = await supabase.auth.getUser();
      if (userError) throw userError;
      if (!currentUser.user) throw new Error("Your sign-in session expired. Please sign in again.");
      await routeAuthenticatedAccount(currentUser.user, mfaShowReturningConfirmation);
    } catch (cause) {
      setError(messageFor(cause));
    } finally { setBusy(false); }
  }

  async function submitReturningUsername(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const entered = returningUsername.trim().replace(/^@/, "").toLowerCase();
    if (!entered) { setError("Enter your existing Passogram username."); return; }
    if (entered !== expectedUsername) {
      setError("That username doesn't match this Google account. Please try again.");
      return;
    }
    setError("");
    await enterAfterWelcome();
  }

  async function loadDiscoverMembers() {
    setDiscoverLoading(true); setDiscoverError("");
    try {
      const { data: authData, error: authError } = await supabase.auth.getUser();
      if (authError) throw authError;
      const userId = authData.user?.id;
      if (!userId) throw new Error("Your sign-in session expired. Please sign in again.");
      const [peopleResult, followsResult] = await Promise.all([
        supabase.from("profiles").select("id,username,full_name,avatar_url,bio").neq("id", userId).not("username", "is", null).order("full_name", { ascending: true }).limit(100),
        supabase.from("follows").select("following_id").eq("follower_id", userId)
      ]);
      if (peopleResult.error) throw peopleResult.error;
      if (followsResult.error) throw followsResult.error;
      setDiscoverMembers((peopleResult.data ?? []).filter(person => Boolean(person.username)));
      setDiscoverFollowingIds((followsResult.data ?? []).map(row => row.following_id));
    } catch (cause) { setDiscoverError(messageFor(cause)); }
    finally { setDiscoverLoading(false); }
  }

  async function followDiscoverMember(memberId: string) {
    if (discoverBusyId) return;
    setDiscoverBusyId(memberId); setDiscoverError("");
    try {
      const { data, error: authError } = await supabase.auth.getUser();
      if (authError) throw authError;
      const userId = data.user?.id;
      if (!userId) throw new Error("Your sign-in session expired. Please sign in again.");
      const { error } = await supabase.from("follows").upsert({ follower_id: userId, following_id: memberId }, { onConflict: "follower_id,following_id", ignoreDuplicates: true });
      if (error) throw error;
      setDiscoverFollowingIds(current => current.includes(memberId) ? current : [...current, memberId]);
    } catch (cause) { setDiscoverError(messageFor(cause)); }
    finally { setDiscoverBusyId(""); }
  }

  async function dismissDiscoverMembers(messageUserId?: string) {
    try {
      if (messageUserId) { try { sessionStorage.setItem("passogram:open-message-user:v1", messageUserId); } catch { /* optional handoff */ } }
      const { data, error: authError } = await supabase.auth.getUser();
      if (authError) throw authError;
      if (data.user) {
        const { error } = await supabase.auth.updateUser({ data: { ...((data.user.user_metadata ?? {}) as Record<string, unknown>), passogram_discovery_pending: false } });
        if (error) throw error;
      }
      const { data: refreshed, error: refreshError } = await supabase.auth.getUser();
      if (refreshError) throw refreshError;
      if (!refreshed.user) throw new Error("Your sign-in session expired. Please sign in again.");
      setForceAuthPreview(false);
      await routeAuthenticatedAccount(refreshed.user);
    } catch (cause) { setDiscoverError(messageFor(cause)); }
  }

  async function submitProfileSetup(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const cleanUsername = profileUsername.trim().replace(/^@/, "").toLowerCase();
    if (!/^[a-z0-9._]{3,25}$/.test(cleanUsername)) {
      setError("Choose a username with 3–25 letters, numbers, dots or underscores.");
      return;
    }
    const cleanDisplayName = profileName.trim();
    if (!cleanDisplayName || cleanDisplayName.length > 50) {
      setError("Enter a display name between 1 and 50 characters.");
      return;
    }
    if (!profilePhoto) {
      setError("Add a profile photo to continue. Passogram will keep your details here until the photo is saved.");
      return;
    }
    setBusy(true);
    setError("");
    let uploadedPath: string | null = null;
    try {
      const { data: userData, error: userError } = await supabase.auth.getUser();
      if (userError) throw userError;
      const userId = userData.user?.id;
      if (!userId) throw new Error("Your sign-in session expired. Please sign in again.");
      profileDraftUserIdRef.current = userId;
      await profilePhotoDraftWriteRef.current;

      const { data: taken, error: usernameLookupError } = await supabase
        .from("profiles").select("id").eq("username", cleanUsername).maybeSingle();
      if (usernameLookupError) throw usernameLookupError;
      if (taken && taken.id !== userId) throw new Error("That username is already taken. Please choose another.");
      // Prepare large phone photos for the existing shared profile-avatars bucket.
      // Onboarding completes only after the image is stored successfully.
      const uploadFile = await prepareOnboardingAvatar(profilePhoto);
      const extension = uploadFile.type === "image/png" ? "png"
        : uploadFile.type === "image/webp" ? "webp"
        : uploadFile.type === "image/avif" ? "avif" : "jpg";
      uploadedPath = userId + "/avatar." + extension;
      let uploadError: Error | null = null;
      for (let attempt = 0; attempt < 3; attempt += 1) {
        try {
          const result = await supabase.storage.from("profile-avatars").upload(uploadedPath, uploadFile, {
            upsert: true,
            contentType: uploadFile.type || "image/jpeg",
            cacheControl: "3600"
          });
          if (!result.error) { uploadError = null; break; }
          uploadError = result.error;
        } catch (cause) {
          uploadError = cause instanceof Error ? cause : new Error(String(cause));
        }
        if (attempt < 2) await new Promise(resolve => window.setTimeout(resolve, attempt === 0 ? 900 : 1800));
      }
      if (uploadError) {
        uploadedPath = null;
        const detail = uploadError.message || String(uploadError);
        if (/failed to fetch|networkerror|network request failed/i.test(detail)) {
          throw new Error("Passogram couldn't reach profile photo storage after 3 attempts. Your details are still here—check your connection and tap Done again.");
        }
        throw new Error("Your profile photo couldn't be saved: " + detail + ". Your details are still here—please try Done again.");
      }
      const { data: publicUrlData } = supabase.storage.from("profile-avatars").getPublicUrl(uploadedPath);
      const avatarUrl = publicUrlData.publicUrl + "?v=" + Date.now();
      const { error: saveError } = await supabase.from("profiles").upsert({
        id: userId,
        username: cleanUsername,
        full_name: cleanDisplayName,
        bio: "",
        avatar_url: avatarUrl
      }, { onConflict: "id" });
      if (saveError) throw saveError;

      const { error: metadataError } = await supabase.auth.updateUser({ data: {
        ...((userData.user?.user_metadata ?? {}) as Record<string, unknown>),
        username: cleanUsername,
        full_name: cleanDisplayName,
        passogram_profile_setup_complete: true,
        passogram_discovery_pending: true
      } });
      if (metadataError) throw metadataError;
      clearProfileTextDraft(userId);
      await clearProfilePhotoDraft(userId);
      profileDraftRestoreUserRef.current = "";
      setNotice("Your profile is ready.");
      setExpectedUsername(cleanUsername);
      setHasAppSession(false);
      setScreen("discoverMembers");
      await loadDiscoverMembers();
    } catch (cause) {
      if (uploadedPath) {
        await supabase.storage.from("profile-avatars").remove([uploadedPath]).catch(() => undefined);
      }
      setError(messageFor(cause));
    } finally {
      setBusy(false);
    }
  }

  async function submitLogin(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const cleanIdentifier = identifier.trim();
      if (!cleanIdentifier || !password) throw new Error("Enter your email or username and password.");
      if (cleanIdentifier.includes("@")) {
        const { error: loginError } = await supabase.auth.signInWithPassword({ email: cleanIdentifier, password });
        if (loginError) throw loginError;
      } else {
        const { data, error: loginError } = await supabase.functions.invoke("login-by-username", {
          body: { username: cleanIdentifier.toLowerCase(), password }
        });
        if (loginError) throw loginError;
        if (!data?.access_token || !data?.refresh_token) throw new Error("We couldn't sign you in with that username. Check your details and try again.");
        const { error: sessionError } = await supabase.auth.setSession({ access_token: data.access_token, refresh_token: data.refresh_token });
        if (sessionError) throw sessionError;
      }
      try { localStorage.setItem(LAST_LOGIN_KEY, cleanIdentifier); } catch { /* optional convenience */ }
      const { data: sessionData } = await supabase.auth.getSession();
      if (sessionData.session?.user.email && !sessionData.session.user.email_confirmed_at) {
        setPendingEmail(sessionData.session.user.email); setVerificationType("signup"); setScreen("verify");
      } else if (sessionData.session?.user) {
        await routeAuthenticatedAccount(sessionData.session.user);
      } else {
        throw new Error("Your sign-in session could not be restored. Please try again.");
      }
    } catch (cause) {
      setError(messageFor(cause));
    } finally { setBusy(false); }
  }

  async function submitRegistration(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setError(""); setNotice("");
    const cleanEmail = email.trim().toLowerCase();
    const cleanUsername = username.trim().toLowerCase();
    const cleanName = displayName.trim();
    if (!cleanEmail || !cleanUsername || !cleanName || !dob || !password) { setError("Complete all required fields."); return; }
    if (!/^[a-z0-9._]{3,25}$/.test(cleanUsername)) { setError("Usernames must be 3–25 characters and use lowercase letters, numbers, dots or underscores."); return; }
    if (password.length < 8) { setError("Use a password with at least 8 characters."); return; }
    if (password !== confirmPassword) { setError("Your passwords don't match."); return; }
    if (!acceptedTerms || !acceptedPrivacy) { setError("Please accept both the Terms of Service and Privacy Policy."); return; }
    if (new Date(dob).getTime() >= new Date(new Date().toDateString()).getTime()) { setError("Enter a valid date of birth."); return; }
    setBusy(true);
    registrationFlowRef.current = true;
    try {
      const currentSessionId = await ensureAnonymousSession();
      const { data: existing, error: lookupError } = await supabase.from("profiles").select("id").eq("username", cleanUsername).maybeSingle();
      if (lookupError) throw lookupError;
      if (existing && existing.id !== currentSessionId) throw new Error("That username is already taken. Try another one.");
      const { data: current } = await supabase.auth.getSession();
      const { data: updated, error: updateError } = await supabase.auth.updateUser({
        email: cleanEmail,
        data: {
          username: cleanUsername,
          full_name: cleanName,
          passogram_registration_pending: true
        }
      });
      if (updateError) throw updateError;
      const userId = updated.user?.id ?? currentSessionId;
      const { error: profileError } = await supabase.from("profiles").upsert(
        { id: userId, username: cleanUsername, full_name: cleanName },
        { onConflict: "id" }
      );
      if (profileError) throw profileError;
      const acceptedAt = new Date().toISOString();
      const { error: privateDetailsError } = await supabase.from("account_private").upsert({
        id: userId,
        date_of_birth: dob,
        terms_accepted_at: acceptedAt,
        privacy_accepted_at: acceptedAt,
        updated_at: acceptedAt
      }, { onConflict: "id" });
      if (privateDetailsError) throw privateDetailsError;
      try { localStorage.setItem(LAST_LOGIN_KEY, cleanEmail); } catch { /* optional convenience */ }
      setPendingEmail(cleanEmail);
      setVerificationType("email_change");
      setVerificationCode("");
      setResendCooldown(60);
      setScreen("verify");
      setNotice("Your existing Passogram session and content stay attached while you verify your email. After verification, you will set your password.");
      if (current.session?.user.id !== userId) throw new Error("Your account identity changed unexpectedly. Please contact support before continuing.");
    } catch (cause) {
      setError(messageFor(cause));
    } finally { setBusy(false); registrationFlowRef.current = false; }
  }

  async function resendVerification() {
    if (!pendingEmail || busy || resendCooldown > 0) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const { error: resendError } = await supabase.auth.resend({ type: verificationType, email: pendingEmail });
      if (resendError) throw resendError;
      setResendCooldown(60);
      setNotice("A new six-digit code has been sent. Check your inbox and spam folder.");
    } catch (cause) { setError(messageFor(cause)); }
    finally { setBusy(false); }
  }

  async function submitVerification(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const token = verificationCode.replace(/\D/g, "").slice(0, 6);
    if (!pendingEmail || !/^\d{6}$/.test(token)) {
      setError("Enter the six-digit code from your email.");
      return;
    }
    setBusy(true); setError(""); setNotice("");
    try {
      const { error: verifyError } = await supabase.auth.verifyOtp({
        email: pendingEmail,
        token,
        type: verificationType
      });
      if (verifyError) throw verifyError;
      setVerificationCode("");
      setScreen("setPassword");
      setNotice("Email verified. Now choose a password for your Passogram account.");
    } catch (cause) { setError(messageFor(cause)); }
    finally { setBusy(false); }
  }

  async function submitAccountUpgrade(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const cleanEmail = upgradeEmail.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setError("Enter a valid email address."); return;
    }
    setBusy(true); setError(""); setNotice("");
    registrationFlowRef.current = true;
    try {
      const { data: current, error: sessionError } = await supabase.auth.getSession();
      if (sessionError) throw sessionError;
      if (!current.session?.user.is_anonymous) {
        throw new Error("This upgrade is only for an existing guest account. Your account may already be secured.");
      }
      const { data: updated, error: updateError } = await supabase.auth.updateUser({
        email: cleanEmail,
        data: { ...current.session.user.user_metadata, passogram_registration_pending: true, passogram_account_upgrade: true }
      }, { emailRedirectTo: window.location.origin + window.location.pathname });
      if (updateError) throw updateError;
      if (updated.user?.id !== current.session.user.id) {
        throw new Error("Passogram could not confirm that your original account identity was preserved. Stop here and contact support.");
      }
      setPendingEmail(cleanEmail);
      setVerificationType("email_change");
      setVerificationCode("");
      setResendCooldown(60);
      setScreen("verify");
      setNotice("A six-digit code is on its way. Your existing account ID and content remain in place. After verification, you'll create its password.");
      try { localStorage.setItem(LAST_LOGIN_KEY, cleanEmail); } catch { /* optional convenience */ }
    } catch (cause) {
      setError(messageFor(cause));
    } finally {
      setBusy(false);
      registrationFlowRef.current = false;
    }
  }

  async function submitNewPassword(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (password.length < 8) { setError("Use a password with at least 8 characters."); return; }
    if (password !== confirmPassword) { setError("Your passwords don't match."); return; }
    setBusy(true); setError(""); setNotice("");
    try {
      const { error: passwordError } = await supabase.auth.updateUser({ password });
      if (passwordError) throw passwordError;
      if (!recoveryMode) {
        finishingRegistrationRef.current = true;
        const { data } = await supabase.auth.getUser();
        const metadata = data.user?.user_metadata ?? {};
        const { error: metadataError } = await supabase.auth.updateUser({
          data: { ...metadata, passogram_registration_pending: false }
        });
        if (metadataError) throw metadataError;
        setWelcomeName(String(metadata.full_name ?? ""));
        setPassword(""); setConfirmPassword(""); setScreen("welcomeComplete"); setHasAppSession(false);
      } else {
        setPassword(""); setConfirmPassword(""); setForceAuthPreview(false); await enterAfterWelcome();
      }
    } catch (cause) { setError(messageFor(cause)); }
    finally { setBusy(false); }
  }

  async function enterAfterWelcome() {
    finishingRegistrationRef.current = false;
    const { data, error: userError } = await supabase.auth.getUser();
    if (userError) {
      setError(messageFor(userError));
      return;
    }
    if (!data.user) {
      setError("Your sign-in session could not be restored. Please sign in again.");
      return;
    }
    await routeAuthenticatedAccount(data.user);
  }

  async function submitForgot(event: FormEvent) {
    event.preventDefault();
    if (!identifier.trim() || busy) return;
    setBusy(true); setError(""); setNotice("");
    try {
      if (!identifier.includes("@")) throw new Error("Enter the email address linked to your account to reset your password.");
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(identifier.trim(), {
        redirectTo: window.location.origin + window.location.pathname
      });
      if (resetError) throw resetError;
      setNotice("If an account exists for that email, a password-reset link is on its way.");
    } catch (cause) { setError(messageFor(cause)); }
    finally { setBusy(false); }
  }

  if (checking) return <main className="app-opening-screen" role="status" aria-label="Opening Passogram">
    <div className="app-opening-glow" aria-hidden="true" />
    <div className="app-opening-mark">P</div>
    <strong>Passogram</strong>
    <span>Preparing your account…</span>
    <div className="app-opening-track"><i /></div>
    <div className="app-opening-skeleton" aria-hidden="true"><i /><i /><i /></div>
  </main>;
  if (hasAppSession && !forceAuthPreview) return <PushPermissionPrompt>{children}</PushPermissionPrompt>;

  const go = (next: Screen) => { setError(""); setNotice(""); setScreen(next); };
  return (
    <main className={screen === "welcome" ? "auth-shell auth-welcome-shell" : "auth-shell"}>
      <div className="auth-nebula auth-nebula-one" />
      <div className="auth-nebula auth-nebula-two" />
      <section className={screen === "welcome" ? "auth-panel auth-welcome-panel" : "auth-panel"}>
        {screen !== "welcomeComplete" && <div className="auth-brand">
          <img className="auth-logo-image" src={import.meta.env.BASE_URL + "passogram-logo.jpg"} alt="Passogram logo" />
          <div className="auth-wordmark">Passogram</div>
          <p>Share. Connect. Express.</p>
        </div>}

        {screen === "welcomeComplete" && <>
          <div className="auth-brand auth-complete-brand">
            <img className="auth-logo-image" src={import.meta.env.BASE_URL + "passogram-logo.jpg"} alt="Passogram logo" />
            <div className="auth-wordmark">Passogram</div>
          </div>
          <div className="auth-complete-copy"><span className="auth-eyebrow">YOU'RE ALL SET</span><h1>Welcome to Passogram{welcomeName ? "," : ""}</h1>{welcomeName && <h2>{welcomeName}</h2>}<p>Your account is ready. Your next chapter starts here.</p></div>
          <button className="auth-primary" onClick={() => { setForceAuthPreview(false); void enterAfterWelcome(); }}>Enter Passogram</button>
        </>}

        {screen === "secureAccount" && <>
          <div className="auth-intro"><span className="auth-eyebrow">KEEP YOUR PASSOGRAM</span><h1>Secure your account.</h1><p>Add an email and password to the account you're already using. Your profile, posts and connections stay with this account.</p></div>
          <form className="auth-form" onSubmit={submitAccountUpgrade}>
            <label>Email address<div className="auth-input-wrap"><Mail size={18}/><input type="email" autoComplete="email" value={upgradeEmail} onChange={event=>setUpgradeEmail(event.target.value)} placeholder="you@example.com" required/></div></label>
            <button className="auth-primary" disabled={busy}>{busy ? "Sending verification…" : "Verify email"}</button>
          </form>
          <p className="auth-helper">We'll verify your email first. You'll create your password afterwards.</p>
          <button className="auth-back-link" type="button" onClick={() => void enterAfterWelcome()}>Cancel and return to Passogram</button>
        </>}

        {screen === "accountSecured" && <>
          <div className="auth-intro"><span className="auth-eyebrow">ACCOUNT SECURITY</span><h1>Your account is already secured.</h1><p>This Passogram account already has permanent sign-in credentials.</p></div>
          <button className="auth-primary" onClick={() => void enterAfterWelcome()}>Return to Passogram</button>
        </>}

        {screen === "mfaChallenge" && <>
          <div className="auth-intro"><span className="auth-eyebrow">EXTRA ACCOUNT PROTECTION</span><h1>Verify it’s you.</h1><p>Enter the six-digit code from your authenticator app to finish signing in to Passogram.</p></div>
          <form className="auth-form" onSubmit={submitMfaChallenge}>
            {mfaFactorOptions.length > 1 && <label>Choose authenticator<select value={mfaFactorId} onChange={event => setMfaFactorId(event.target.value)}>{mfaFactorOptions.map((factor, index) => <option key={factor.id} value={factor.id}>{factor.friendly_name || "Authenticator " + (index + 1)}</option>)}</select></label>}
            <label>Authenticator code<input className="auth-otp-input" type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} value={mfaCode} onChange={event => setMfaCode(event.target.value.replace(/[^0-9]/g, "").slice(0, 6))} placeholder="000000" required /></label>
            <button className="auth-primary" disabled={busy || mfaCode.length !== 6}>{busy ? "Verifying…" : "Verify and continue"}</button>
          </form>
          <button className="auth-back-link" type="button" onClick={() => void supabase.auth.signOut()}>Sign out instead</button>
        </>}

        {screen === "profileSetup" && <>
          <div className="auth-intro"><span className="auth-eyebrow">MAKE IT YOURS</span><h1>Set up your profile.</h1><p>Add a photo and choose the username people will find you by.</p></div>
          <form className="auth-form auth-profile-setup" onSubmit={submitProfileSetup}>
            <label className="auth-profile-photo-picker">
              <input type="file" accept="image/jpeg,image/png,image/webp,image/avif" onChange={event => chooseOnboardingPhoto(event.target.files?.[0])} />
              <span className="auth-profile-photo-preview">
                {profilePhotoPreview ? <img src={profilePhotoPreview} alt="Profile photo preview" /> : <Camera size={28} />}
                <i><Camera size={15} /></i>
              </span>
              <strong>{profilePhoto ? "Change profile photo" : "Add profile photo"}</strong>
              <small>Required · JPG, PNG, WebP or AVIF</small>
            </label>
            <label>Username<div className="auth-input-wrap"><span className="auth-at">@</span><input autoComplete="username" value={profileUsername} onChange={event => {
              const value = event.target.value.toLowerCase();
              setProfileUsername(value);
              const userId = profileDraftUserIdRef.current;
              if (userId) saveProfileTextDraft(userId, value, profileName);
            }} placeholder="yourusername" minLength={3} maxLength={25} required /></div></label>
            <label>Display name<div className="auth-input-wrap"><UserRound size={18}/><input autoComplete="name" value={profileName} onChange={event => {
              const value = event.target.value;
              setProfileName(value);
              const userId = profileDraftUserIdRef.current;
              if (userId) saveProfileTextDraft(userId, profileUsername, value);
            }} placeholder="How people see you" maxLength={50} required /></div></label>
            <button className="auth-primary" disabled={busy || !/^[a-z0-9._]{3,25}$/.test(profileUsername.trim().replace(/^@/, "").toLowerCase()) || !profileName.trim() || !profilePhoto}>{busy ? "Setting up your profile…" : "Done"}</button>
          </form>
          <p className="auth-helper">Choose a username (3–25 characters), add your display name and select a photo to continue.</p>
          <button className="auth-back-link" type="button" disabled={busy} onClick={async () => {
            setBusy(true); setError("");
            if (profileDraftUserIdRef.current) await unregisterPushDevice(profileDraftUserIdRef.current);
            const { error: signOutError } = await supabase.auth.signOut();
            setBusy(false);
            if (signOutError) { setError(messageFor(signOutError)); return; }
            clearProfileTextDraft(profileDraftUserIdRef.current);
            void clearProfilePhotoDraft(profileDraftUserIdRef.current);
            profileDraftUserIdRef.current = "";
            profileDraftRestoreUserRef.current = "";
            profilePhotoSelectionVersionRef.current += 1;
            setHasAppSession(false); setProfilePhoto(null); setProfilePhotoPreview(""); setProfileUsername(""); setProfileName(""); setScreen("welcome");
          }}>Sign out and use another account</button>
        </>}

        {screen === "discoverMembers" && <>
          <div className="auth-intro"><span className="auth-eyebrow">FIND YOUR PEOPLE</span><h1>Discover Passogram members.</h1><p>These are real registered Passogram accounts. Follow anyone you would like to connect with.</p></div>
          <div className="auth-discover-list" aria-live="polite">
            {discoverLoading ? <p className="auth-helper">Finding real Passogram members…</p> : discoverMembers.length ? discoverMembers.map(member => {
              const following = discoverFollowingIds.includes(member.id);
              const name = member.full_name?.trim() || member.username;
              return <div className="auth-discover-member" key={member.id}>
                <span className="auth-discover-avatar">{member.avatar_url ? <img src={member.avatar_url} alt="" /> : (name?.charAt(0) || "P").toUpperCase()}</span>
                <span className="auth-discover-copy"><strong>{name}</strong><small>@{member.username}</small>{member.bio && <small>{member.bio}</small>}</span>
                <span className="auth-discover-actions">
                  <button type="button" className={following ? "auth-following" : "auth-follow"} disabled={discoverBusyId === member.id} onClick={() => following ? undefined : void followDiscoverMember(member.id)}>{discoverBusyId === member.id ? "…" : following ? "Following" : "Follow"}</button>
                  {following && <button type="button" className="auth-message" onClick={() => void dismissDiscoverMembers(member.id)}>Message</button>}
                </span>
              </div>;
            }) : <p className="auth-helper">No other registered members are available yet. You can continue and discover members later.</p>}
          </div>
          {discoverError && <p className="auth-error" role="alert">{discoverError}</p>}
          <button className="auth-primary" type="button" onClick={() => void dismissDiscoverMembers()} disabled={discoverLoading}>Dismiss and enter Passogram</button>
        </>}
        {screen === "returning" && <>
          <div className="auth-intro"><span className="auth-eyebrow">WELCOME BACK</span><h1>Good to have you back.</h1><p>Enter the username already linked to this Google account to continue.</p></div>
          <form className="auth-form" onSubmit={submitReturningUsername}>
            <label>Your username<div className="auth-input-wrap"><span className="auth-at">@</span><input autoComplete="username" value={returningUsername} onChange={event => setReturningUsername(event.target.value)} placeholder="yourusername" required /></div></label>
            <button className="auth-primary" disabled={!returningUsername.trim()}>Continue</button>
          </form>
        </>}

        {screen === "welcome" && <>
          <div className="auth-actions auth-welcome-actions">
            <button className="auth-primary" onClick={signInWithGoogle} disabled={busy}>
              {busy ? "Connecting…" : "Continue with Google"}
            </button>
          </div>
        </>}

        {screen === "login" && <>
          <button className="auth-back" onClick={() => go("welcome")}><ArrowLeft size={17}/> Back</button>
          <div className="auth-heading"><span className="auth-eyebrow">WELCOME BACK</span><h1>Log in</h1><p>Pick up right where you left off.</p></div>
          <form className="auth-form" onSubmit={submitLogin}>
            <label>Email or username<div className="auth-input-wrap"><UserRound size={18}/><input autoComplete="username" value={identifier} onChange={e=>setIdentifier(e.target.value)} placeholder="Email or username" required /></div></label>
            <label>Password<div className="auth-input-wrap"><LockKeyhole size={18}/><input autoComplete="current-password" type={showPassword?"text":"password"} value={password} onChange={e=>setPassword(e.target.value)} placeholder="Your password" required/><button type="button" className="auth-eye" onClick={()=>setShowPassword(v=>!v)} aria-label={showPassword?"Hide password":"Show password"}>{showPassword?<EyeOff size={18}/>:<Eye size={18}/>}</button></div></label>
            <button type="button" className="auth-text-link auth-forgot" onClick={()=>go("forgot")}>Forgot password?</button>
            <button className="auth-primary" disabled={busy}>{busy?"Signing in…":"Log in"}</button>
          </form>
          <div className="auth-switch">New to Passogram? <button onClick={()=>go("register")}>Create account</button></div>
        </>}

        {screen === "register" && <>
          <button className="auth-back" onClick={() => go("welcome")}><ArrowLeft size={17}/> Back</button>
          <div className="auth-heading"><span className="auth-eyebrow">JOIN THE CONVERSATION</span><h1>Create account</h1><p>Your Passogram journey starts here.</p></div>
          <form className="auth-form auth-register-form" onSubmit={submitRegistration}>
            <label>Email address<div className="auth-input-wrap"><Mail size={18}/><input type="email" autoComplete="email" value={email} onChange={e=>setEmail(e.target.value)} placeholder="you@example.com" required /></div></label>
            <label>Username<div className="auth-input-wrap"><span className="auth-at">@</span><input autoComplete="username" value={username} onChange={e=>setUsername(e.target.value.toLowerCase())} placeholder="yourusername" minLength={3} maxLength={25} required /></div></label>
            <label>Display name<div className="auth-input-wrap"><UserRound size={18}/><input autoComplete="name" value={displayName} onChange={e=>setDisplayName(e.target.value)} placeholder="How people see you" maxLength={50} required /></div></label>
            <label>Date of birth<input className="auth-date" type="date" value={dob} onChange={e=>setDob(e.target.value)} required /></label>
            <label>Password<div className="auth-input-wrap"><LockKeyhole size={18}/><input autoComplete="new-password" type={showPassword?"text":"password"} value={password} onChange={e=>setPassword(e.target.value)} placeholder="At least 8 characters" minLength={8} required/><button type="button" className="auth-eye" onClick={()=>setShowPassword(v=>!v)} aria-label={showPassword?"Hide password":"Show password"}>{showPassword?<EyeOff size={18}/>:<Eye size={18}/>}</button></div><small className="auth-helper">Use a unique password you don't use elsewhere.</small><div className={"auth-strength auth-strength-" + passwordStrength.toLowerCase()}><span /><span /><span /><small>Password strength: {password ? passwordStrength : "Not entered"}</small></div></label>
            <label>Confirm password<div className="auth-input-wrap"><LockKeyhole size={18}/><input autoComplete="new-password" type={showPassword?"text":"password"} value={confirmPassword} onChange={e=>setConfirmPassword(e.target.value)} placeholder="Enter password again" required/></div></label>
            <label className="auth-consent"><input type="checkbox" checked={acceptedTerms} onChange={e=>setAcceptedTerms(e.target.checked)}/><span>I agree to the <a href={import.meta.env.BASE_URL + "terms.html"} target="_blank" rel="noreferrer">Terms of Service</a>.</span></label>
            <label className="auth-consent"><input type="checkbox" checked={acceptedPrivacy} onChange={e=>setAcceptedPrivacy(e.target.checked)}/><span>I have read the <a href={import.meta.env.BASE_URL + "privacy.html"} target="_blank" rel="noreferrer">Privacy Policy</a>.</span></label>
            <button className="auth-primary" disabled={busy}>{busy?"Creating account…":"Create account"}</button>
          </form>
          <div className="auth-switch">Already a member? <button onClick={()=>go("login")}>Log in</button></div>
        </>}

        {screen === "verify" && <>
          <div className="auth-verify-icon"><KeyRound size={27}/></div>
          <div className="auth-heading"><span className="auth-eyebrow">ONE LAST STEP</span><h1>Enter your code</h1><p>We sent a six-digit verification code to <strong>{pendingEmail}</strong>. Your existing Passogram content stays safe while you verify.</p></div>
          <form className="auth-form auth-otp-form" onSubmit={submitVerification}>
            <label htmlFor="passogram-email-code">Verification code</label>
            <input id="passogram-email-code" className="auth-otp-input" type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} value={verificationCode} onChange={event=>setVerificationCode(event.target.value.replace(/\D/g, "").slice(0, 6))} placeholder="000000" aria-label="Six-digit email verification code" required />
            <button className="auth-primary" disabled={busy || verificationCode.length !== 6}>{busy?"Verifying…":"Verify email"}</button>
          </form>
          <button className="auth-text-link auth-otp-resend" onClick={resendVerification} disabled={busy || resendCooldown > 0}>{busy?"Please wait…":resendCooldown > 0 ? "Resend code in " + resendCooldown + "s" : "Resend code"}</button>
          <button className="auth-secondary auth-verify-back" onClick={()=>go("login")}>Back to log in</button>
        </>}

        {screen === "setPassword" && <>
          <div className="auth-verify-icon"><LockKeyhole size={27}/></div>
          <div className="auth-heading"><span className="auth-eyebrow">{recoveryMode ? "ACCOUNT RECOVERY" : "EMAIL VERIFIED"}</span><h1>{recoveryMode ? "Choose a new password" : "Secure your account"}</h1><p>{recoveryMode ? "Choose a new password for your Passogram account." : "Your email is verified. Set a password to finish creating your account."}</p></div>
          <form className="auth-form" onSubmit={submitNewPassword}>
            <label>New password<div className="auth-input-wrap"><LockKeyhole size={18}/><input autoComplete="new-password" type={showPassword?"text":"password"} value={password} onChange={e=>setPassword(e.target.value)} placeholder="At least 8 characters" minLength={8} required/><button type="button" className="auth-eye" onClick={()=>setShowPassword(v=>!v)} aria-label={showPassword?"Hide password":"Show password"}>{showPassword?<EyeOff size={18}/>:<Eye size={18}/>}</button></div></label>
            <label>Confirm new password<div className="auth-input-wrap"><LockKeyhole size={18}/><input autoComplete="new-password" type={showPassword?"text":"password"} value={confirmPassword} onChange={e=>setConfirmPassword(e.target.value)} required/></div></label>
            <button className="auth-primary" disabled={busy}>{busy?"Saving…":"Save password"}</button>
          </form>
        </>}

        {screen === "forgot" && <>
          <button className="auth-back" onClick={() => go("login")}><ArrowLeft size={17}/> Back to login</button>
          <div className="auth-heading"><span className="auth-eyebrow">ACCOUNT RECOVERY</span><h1>Reset password</h1><p>We'll send a secure reset link to your account email.</p></div>
          <form className="auth-form" onSubmit={submitForgot}>
            <label>Email address<div className="auth-input-wrap"><Mail size={18}/><input type="email" value={identifier} onChange={e=>setIdentifier(e.target.value)} placeholder="you@example.com" required/></div></label>
            <button className="auth-primary" disabled={busy}>{busy?"Sending…":"Send reset link"}</button>
          </form>
        </>}

        {error && <div className="auth-message auth-error" role="alert">{error}</div>}
        {notice && <div className="auth-message auth-notice" role="status">{notice}</div>}
      </section>
      <div className="auth-bottom-note"><span>Made for meaningful connections</span><small>from waynova digital</small></div>
    </main>
  );
}
