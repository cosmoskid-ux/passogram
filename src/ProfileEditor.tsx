import { useMemo, useRef, useState } from "react";
import { ArrowLeft, Camera, Check, Crown, ImagePlus, Lock, Trash2 } from "lucide-react";
import { supabase, supabaseUrl } from "./lib/supabase";
import { FREE_PROFILE_THEMES, PREMIUM_LIVE_THEMES } from "./profileThemes";

type Props = {
  name: string;
  handle: string;
  bio: string;
  avatarUrl: string | null;
  coverUrl: string | null;
  themeId: string;
  onBack: () => void;
  onDraftSaved?: (profile: { name: string; handle: string; bio: string; avatarUrl: string | null; coverUrl: string | null; themeId: string }) => void;
  onSaved: (profile: { name: string; handle: string; bio: string; avatarUrl: string | null; coverUrl: string | null; themeId: string }) => void;
};

async function prepareAvatar(file: File): Promise<File> {
  // Keep the original format whenever it already fits the Storage limit.
  // Only oversized phone photos are resized and converted to JPEG.
  const maxUploadBytes = 5 * 1024 * 1024;
  if (file.size <= maxUploadBytes) return file;
  try {
    const bitmap = await createImageBitmap(file);
    const maxSide = 1440;
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) {
      bitmap.close();
      return file;
    }
    context.drawImage(bitmap, 0, 0, width, height);
    bitmap.close();
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/jpeg", 0.82));
    if (!blob) return file;
    return new File([blob], "profile-photo.jpg", { type: "image/jpeg", lastModified: Date.now() });
  } catch (error) {
    console.warn("Passogram couldn't resize the selected photo; using the original:", error);
    return file;
  }
}

function avatarExtension(mimeType: string): string {
  switch (mimeType) {
    case "image/png": return "png";
    case "image/webp": return "webp";
    case "image/avif": return "avif";
    default: return "jpg";
  }
}

function describeStorageError(error: unknown): string {
  if (!error || typeof error !== "object") return String(error);
  const detail = error as {
    name?: unknown;
    message?: unknown;
    status?: unknown;
    statusCode?: unknown;
    error?: unknown;
  };
  return [
    typeof detail.name === "string" ? "name=" + detail.name : "",
    typeof detail.message === "string" ? "message=" + detail.message : "",
    typeof detail.status === "number" || typeof detail.status === "string" ? "status=" + detail.status : "",
    typeof detail.statusCode === "number" || typeof detail.statusCode === "string" ? "statusCode=" + detail.statusCode : "",
    typeof detail.error === "string" ? "error=" + detail.error : ""
  ].filter(Boolean).join("; ") || String(error);
}

async function getUserId() {
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) throw sessionError;
  let userId = sessionData.session?.user.id;
  if (!userId) {
    const { data, error } = await supabase.auth.signInAnonymously();
    if (error) throw error;
    userId = data.user?.id;
  }
  if (!userId) throw new Error("Your Passogram session is unavailable. Please refresh and try again.");
  return userId;
}

export function ProfileEditor({ name, handle, bio, avatarUrl, coverUrl, themeId, onBack, onDraftSaved, onSaved }: Props) {
  const [editName, setEditName] = useState(name);
  const [editHandle, setEditHandle] = useState(handle.replace(/^@/, ""));
  const [editBio, setEditBio] = useState(bio);
  const [selectedTheme, setSelectedTheme] = useState(themeId);
  const [photo, setPhoto] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(avatarUrl);
  const [coverPhoto, setCoverPhoto] = useState<File | null>(null);
  const [coverPreviewUrl, setCoverPreviewUrl] = useState<string | null>(coverUrl);
  const [removeCover, setRemoveCover] = useState(false);
  const [removePhoto, setRemovePhoto] = useState(false);
  const coverGalleryRef = useRef<HTMLInputElement>(null);
  const [saving, setSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [premiumNotice, setPremiumNotice] = useState("");
  const galleryRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const chosenTheme = useMemo(() => FREE_PROFILE_THEMES.find(item => item.id === selectedTheme) ?? FREE_PROFILE_THEMES[0], [selectedTheme]);

  function choosePhoto(file?: File) {
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp", "image/avif"].includes(file.type)) {
      setErrorMessage("Choose a JPG, PNG, WebP or AVIF image.");
      return;
    }
    if (file.size > 20 * 1024 * 1024) {
      setErrorMessage("Please choose a photo smaller than 20 MB.");
      return;
    }
    setErrorMessage("");
    setPhoto(file);
    setRemovePhoto(false);
    setPreviewUrl(URL.createObjectURL(file));
  }

  async function saveProfile(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const cleanName = editName.trim();
    const cleanHandle = editHandle.trim().replace(/^@/, "").toLowerCase();
    if (!cleanName) { setErrorMessage("Please enter your name."); return; }
    if (!/^[a-z0-9._]{3,25}$/.test(cleanHandle)) {
      setErrorMessage("Username must be 3–25 characters using letters, numbers, dots or underscores.");
      return;
    }
    setSaving(true);
    setErrorMessage("");
    let detailsSaved = false;
    // Never carry an avatar URL forward if it belongs to the retired Supabase project.
    // Such URLs cannot be served by this app's current Storage bucket.
    const currentStorageOrigin = new URL(supabaseUrl).origin;
    let existingAvatarIsCurrent = false;
    if (avatarUrl && !removePhoto) {
      try {
        existingAvatarIsCurrent = new URL(avatarUrl).origin === currentStorageOrigin;
      } catch {
        existingAvatarIsCurrent = false;
      }
    }
    const detailsAvatarUrl = removePhoto || !existingAvatarIsCurrent ? null : avatarUrl;
    const savedProfile = {
      name: cleanName,
      handle: "@" + cleanHandle,
      bio: editBio.trim().slice(0, 160),
      avatarUrl: detailsAvatarUrl,
      coverUrl: coverUrl,
      themeId: selectedTheme
    };
    try {
      const userId = await getUserId();
      const updates = {
        id: userId,
        username: cleanHandle,
        full_name: cleanName,
        bio: savedProfile.bio,
        avatar_url: detailsAvatarUrl,
        profile_theme_id: selectedTheme,
        profile_cover_url: removeCover ? null : coverUrl,
        updated_at: new Date().toISOString()
      };

      // Save the profile details first so a photo-network issue cannot discard them.
      const { error: profileError } = await supabase.from("profiles").upsert(updates, { onConflict: "id" });
      if (profileError) throw profileError;
      detailsSaved = true;
      onDraftSaved?.(savedProfile);

      let nextAvatarUrl = detailsAvatarUrl;
      if (photo) {
        try {
          const uploadFile = await prepareAvatar(photo);
          if (uploadFile.size > 5 * 1024 * 1024) {
            throw new Error("This photo is still larger than 5 MB after resizing. Please choose a smaller image.");
          }
          const extension = avatarExtension(uploadFile.type);
          // Match Socialink's stable per-user avatar path and overwrite the
          // previous object instead of creating a new timestamped object.
          const path = userId + "/avatar." + extension;
          // Verify the authenticated user and the live Storage session immediately before upload.
          // Never log the access token or any credential value.
          const { data: verifiedUserData, error: verifiedUserError } = await supabase.auth.getUser();
          const { data: uploadSessionData, error: uploadSessionError } = await supabase.auth.getSession();
          const uploadSession = uploadSessionData.session;
          const tokenPresent = Boolean(uploadSession?.access_token);
          const sessionUserMatches = uploadSession?.user.id === userId;
          const verifiedUserMatches = verifiedUserData.user?.id === userId;
          const expiresAt = uploadSession?.expires_at ?? null;
          const tokenExpired = typeof expiresAt === "number" ? expiresAt <= Math.floor(Date.now() / 1000) : null;
          const authDiagnostics = {
            tokenPresent,
            sessionUserMatches,
            verifiedUserMatches,
            tokenExpired,
            expiresAtKnown: typeof expiresAt === "number",
            getUserSucceeded: !verifiedUserError,
            getSessionSucceeded: !uploadSessionError
          };
          console.info("Passogram avatar upload auth diagnostics:", authDiagnostics);
          if (verifiedUserError || uploadSessionError || !tokenPresent || !sessionUserMatches || !verifiedUserMatches || tokenExpired === true) {
            throw new Error("The signed-in session could not be verified for this photo upload. Please refresh your Passogram session and try again. " + JSON.stringify(authDiagnostics));
          }

          let uploadError: unknown = null;
          const uploadAttemptDiagnostics: string[] = [];
          // Retry transient mobile-network failures with a little more breathing room.
          for (let attempt = 0; attempt < 3; attempt += 1) {
            try {
              const result = await supabase.storage.from("profile-avatars").upload(path, uploadFile, {
                upsert: true,
                contentType: uploadFile.type || "image/jpeg",
                cacheControl: "3600"
              });
              if (!result.error) {
                uploadError = null;
                break;
              }
              uploadError = result.error;
              uploadAttemptDiagnostics.push("attempt " + (attempt + 1) + ": " + describeStorageError(result.error));
            } catch (networkError) {
              uploadError = networkError;
              uploadAttemptDiagnostics.push("attempt " + (attempt + 1) + ": " + describeStorageError(networkError));
            }
            if (attempt < 2) {
              const retryDelay = attempt === 0 ? 900 : 1800;
              await new Promise(resolve => window.setTimeout(resolve, retryDelay));
            }
          }
          if (uploadError) {
            const message = describeStorageError(uploadError);
            const onlineState = typeof navigator !== "undefined" ? String(navigator.onLine) : "unknown";
            const endpoint = new URL("/storage/v1/object/profile-avatars", supabaseUrl).toString();
            const diagnostic = "Upload diagnostics: " + uploadAttemptDiagnostics.join(" | ")
              + "; browserOnline=" + onlineState
              + "; endpoint=" + endpoint
              + "; fileType=" + (uploadFile.type || "unknown")
              + "; fileSizeBytes=" + uploadFile.size;
            console.error("Passogram profile avatar upload diagnostics:", {
              attempts: uploadAttemptDiagnostics,
              browserOnline: onlineState,
              endpoint,
              fileType: uploadFile.type || "unknown",
              fileSizeBytes: uploadFile.size,
              error: uploadError
            });
            if (/failed to fetch|networkerror|network request failed/i.test(message)) {
              throw new Error("Passogram couldn't reach image storage after 3 attempts. Your profile details are safe. " + diagnostic);
            }
            throw new Error(message + ". " + diagnostic);
          }
          const publicUrl = supabase.storage.from("profile-avatars").getPublicUrl(path).data.publicUrl;
          nextAvatarUrl = publicUrl + (publicUrl.includes("?") ? "&" : "?") + "v=" + Date.now();
        } catch (uploadError) {
          console.error("Passogram profile details saved, but avatar upload failed:", uploadError);
          const uploadMessage = uploadError instanceof Error ? uploadError.message : String(uploadError);
          setErrorMessage("Your profile details are safe, but the photo upload failed: " + uploadMessage);
          return;
        }

        const { error: avatarUpdateError } = await supabase
          .from("profiles")
          .update({ avatar_url: nextAvatarUrl, updated_at: new Date().toISOString() })
          .eq("id", userId);
        if (avatarUpdateError) {
          console.error("Passogram avatar uploaded, but its profile link failed:", avatarUpdateError);
          setErrorMessage("Your profile details were saved, but the photo link couldn't be saved. Please try again.");
          return;
        }
      }

      let nextCoverUrl = removeCover ? null : coverUrl;
      if (coverPhoto) {
        const uploadFile = await prepareAvatar(coverPhoto);
        const extension = avatarExtension(uploadFile.type);
        const path = userId + "/cover." + extension;
        const { error: coverUploadError } = await supabase.storage.from("profile-avatars").upload(path, uploadFile, {
          upsert: true, contentType: uploadFile.type || "image/jpeg", cacheControl: "3600"
        });
        if (coverUploadError) throw new Error("Your profile details were saved, but the cover photo upload failed: " + coverUploadError.message);
        const publicUrl = supabase.storage.from("profile-avatars").getPublicUrl(path).data.publicUrl;
        nextCoverUrl = publicUrl + (publicUrl.includes("?") ? "&" : "?") + "v=" + Date.now();
      }
      if (removeCover || coverPhoto) {
        const { error: coverLinkError } = await supabase.from("profiles")
          .update({ profile_cover_url: nextCoverUrl, updated_at: new Date().toISOString() }).eq("id", userId);
        if (coverLinkError) throw coverLinkError;
      }
      onSaved({ ...savedProfile, avatarUrl: nextAvatarUrl, coverUrl: nextCoverUrl });
    } catch (error) {
      console.error("Passogram profile could not be saved:", error);
      const message = error instanceof Error ? error.message : "Please try again.";
      setErrorMessage(detailsSaved
        ? "Your profile details were saved, but another step failed: " + message
        : message.toLowerCase().includes("profiles_username_lower_unique") || message.toLowerCase().includes("duplicate key")
          ? "That username is already taken. Try another one."
          : "Your profile couldn't be saved. " + message);
    } finally {
      setSaving(false);
    }
  }

  return <section className="screen-section profile-editor-page" aria-label="Edit profile">
    <header className="profile-editor-header">
      <button type="button" className="back-button" onClick={onBack}><ArrowLeft size={19}/> Back</button>
      <h1>Edit Profile</h1>
      <button type="submit" form="passogram-profile-editor-form" className="profile-editor-save-top" disabled={saving}>{saving ? "Saving…" : "Save"}</button>
    </header>
    <form id="passogram-profile-editor-form" onSubmit={saveProfile}>
      <div className="profile-editor-photo-area">
        <div className="profile-editor-avatar" style={{ background: chosenTheme.background }}>
          {previewUrl ? <img src={previewUrl} alt="Profile preview"/> : <span>{editName.trim().charAt(0).toUpperCase() || "P"}</span>}
        </div>
        <strong>Profile photo</strong>
        <p>Choose a photo or take a new one. Your preview updates immediately.</p>
        <div className="profile-editor-photo-actions">
          <button type="button" onClick={() => galleryRef.current?.click()}><ImagePlus size={16}/> Gallery</button>
          <button type="button" onClick={() => cameraRef.current?.click()}><Camera size={16}/> Take photo</button>
          {(previewUrl || photo) && <button type="button" className="profile-editor-remove-photo" onClick={() => { setPhoto(null); setPreviewUrl(null); setRemovePhoto(true); }}><Trash2 size={15}/> Remove</button>}
        </div>
        <input ref={galleryRef} type="file" accept="image/jpeg,image/png,image/webp,image/avif" onChange={event => choosePhoto(event.target.files?.[0])} hidden/>
        <input ref={cameraRef} type="file" accept="image/*" capture="environment" onChange={event => choosePhoto(event.target.files?.[0])} hidden/>
      </div>
      <div className="profile-editor-cover-area">
        <div className="profile-editor-cover-preview" style={coverPreviewUrl ? { backgroundImage: `linear-gradient(rgba(5,7,18,.12),rgba(5,7,18,.62)),url("${coverPreviewUrl}")` } : {}}>
          {!coverPreviewUrl && <span>Profile header preview</span>}
        </div>
        <strong>Profile background photo</strong>
        <p>This image appears only in the header of your profile, above your bio. It won't change Passogram's overall background.</p>
        <div className="profile-editor-photo-actions">
          <button type="button" onClick={() => coverGalleryRef.current?.click()}><ImagePlus size={16}/> Choose cover</button>
          {coverPreviewUrl && <button type="button" className="profile-editor-remove-photo" onClick={() => { setCoverPhoto(null); setCoverPreviewUrl(null); setRemoveCover(true); }}>Remove cover</button>}
        </div>
        <input ref={coverGalleryRef} type="file" accept="image/jpeg,image/png,image/webp,image/avif" onChange={event => {
          const file = event.target.files?.[0];
          if (!file) return;
          if (!["image/jpeg","image/png","image/webp","image/avif"].includes(file.type) || file.size > 20 * 1024 * 1024) {
            setErrorMessage("Choose a JPG, PNG, WebP or AVIF cover smaller than 20 MB."); return;
          }
          setCoverPhoto(file); setCoverPreviewUrl(URL.createObjectURL(file)); setRemoveCover(false); setErrorMessage("");
        }} hidden/>
      </div>
      <div className="profile-editor-fields">
        <h2>Personal information</h2>
        <label>Name<input value={editName} onChange={event => setEditName(event.target.value)} maxLength={40} placeholder="Your name"/></label>
        <label>Username<div className="profile-editor-username"><span>@</span><input value={editHandle} onChange={event => setEditHandle(event.target.value.replace(/[^a-zA-Z0-9._]/g, ""))} maxLength={25} placeholder="username"/></div></label>
        <label>Bio<textarea value={editBio} onChange={event => setEditBio(event.target.value)} maxLength={160} rows={3} placeholder="Tell people a little about yourself…"/><small>{editBio.length}/160</small></label>
      </div>
      <div className="profile-editor-themes">
        <div className="profile-editor-section-heading"><div><h2>Profile theme</h2><p>20 free themes for everyone. Calm designs that keep your profile in focus.</p></div><span>FREE</span></div>
        <div className="profile-editor-theme-grid">
          {FREE_PROFILE_THEMES.map(theme => <button type="button" key={theme.id} className={selectedTheme === theme.id ? "profile-editor-theme is-selected" : "profile-editor-theme"} onClick={() => setSelectedTheme(theme.id)}>
            <span className="profile-editor-theme-swatch" style={{ background: theme.background }}><i style={{ background: theme.accent }}/>{selectedTheme === theme.id && <Check size={15}/>}</span>
            <strong>{theme.name}</strong>
          </button>)}
        </div>
        <div className="profile-editor-section-heading premium-heading"><div><h2><Crown size={16}/> Live themes</h2><p>Gentle motion, reserved for Premium.</p></div><span>PREMIUM</span></div>
        <div className="profile-editor-theme-grid premium-theme-grid">
          {PREMIUM_LIVE_THEMES.map(theme => <button type="button" key={theme.id} className="profile-editor-theme is-locked" onClick={() => setPremiumNotice("Live themes are a Premium feature and aren't available on this account yet.")}>
            <span className="profile-editor-theme-swatch profile-editor-live-swatch" style={{ background: theme.background }}><Lock size={15}/></span>
            <strong>{theme.name}</strong><small>Premium</small>
          </button>)}
        </div>
        {premiumNotice && <p className="profile-editor-note">{premiumNotice}</p>}
      </div>
      {errorMessage && <p className="profile-editor-error" role="alert">{errorMessage}</p>}
      <button className="profile-editor-save-bottom" type="submit" disabled={saving}>{saving ? "Saving profile…" : "Save changes"}</button>
    </form>
  </section>;
}
