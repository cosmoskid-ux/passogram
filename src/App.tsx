import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import * as tus from "tus-js-client";
import { createPortal } from "react-dom";
import Hls from "hls.js";
import { supabase, supabaseUrl, supabasePublishableKey } from "./lib/supabase";
import { getProfileTheme } from "./profileThemes";
import type { ChatPerson } from "./PrivateChat";
import type { StudioEntry, MomentEditData, MomentEditChanges } from "./CreationStudio";
import type { SpotlightContent } from "./SpotlightViewer";
import { MomentEngagement } from "./MomentEngagement";
import { SnapsScreen } from "./SnapsScreen";
import { SettingsScreen } from "./SettingsScreen";
import { saveMusicAttachment } from "./music/musicCatalog";
import { ArtistMusicSubmission } from "./music/ArtistMusicSubmission";
import { AdminMusicReview } from "./music/AdminMusicReview";
import type { SettingsAppearance } from "./SettingsScreen";
import { WellnessReminders } from "./WellnessReminders";
import { AsnoCompanion } from "./AsnoCompanion";
import { unregisterPushDevice } from "./lib/pushNotifications";
import {
  ArrowLeft, Bookmark, Heart, House, MessageCircle, MoreHorizontal, Plus,
  Repeat2, Search, Send, Share2, Star, UserRound, Video, Volume2, Gauge,
  AlignLeft, AlignCenter, AlignRight,
  ImagePlus, Clapperboard, Sparkles, Camera, Users, Gamepad2, DoorOpen,
  GraduationCap, Pin, Paintbrush, Music2, Pencil, Eye, Check, BadgeCheck, Flame, SmilePlus,
  Download, FolderPlus, Flag, Trash2, Edit3, MessageSquare, ChevronDown, Bell, Settings
} from "lucide-react";

const ProfileEditor = lazy(() => import("./ProfileEditor").then(module => ({ default: module.ProfileEditor })));
const PrivateChatScreen = lazy(() => import("./PrivateChat").then(module => ({ default: module.PrivateChatScreen })));
const NewMessageScreen = lazy(() => import("./PrivateChat").then(module => ({ default: module.NewMessageScreen })));
const GroupChatsScreen = lazy(() => import("./GroupChats"));
// Group conversations currently use a local-first prototype; live sync is a later backend phase.
const CreationStudio = lazy(() => import("./CreationStudio").then(module => ({ default: module.CreationStudio })));
const SpotlightViewer = lazy(() => import("./SpotlightViewer").then(module => ({ default: module.SpotlightViewer })));
const ScreenLoading = () => <main className="app-opening-screen" role="status" aria-label="Opening Passogram">
  <div className="app-opening-glow" aria-hidden="true" />
  <div className="app-opening-mark">P</div>
  <strong>Passogram</strong>
  <span>Getting your space ready…</span>
  <div className="app-opening-track"><i /></div>
  <div className="app-opening-skeleton" aria-hidden="true"><i /><i /><i /></div>
</main>;

function PostPhotoCarousel({ photos }: { photos: Array<{ id: string; image: string; alt: string }> }) {
  const [activeIndex, setActiveIndex] = useState(0);
  return <div className="post-photo-carousel">
    <div className="post-photo-track" onScroll={event => {
      const element = event.currentTarget;
      const next = Math.round(element.scrollLeft / Math.max(1, element.clientWidth));
      setActiveIndex(Math.max(0, Math.min(photos.length - 1, next)));
    }}>
      {photos.map(photo => <div className="post-photo-slide" key={photo.id}><img src={photo.image} alt={photo.alt} loading="lazy" decoding="async"/></div>)}
    </div>
    <div
      className="post-photo-indicators"
      role="group"
      aria-label={`Photo ${activeIndex + 1} of ${photos.length}`}
      style={{
        position: "absolute",
        zIndex: 2,
        left: "50%",
        bottom: 12,
        transform: "translateX(-50%)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        gap: 7,
        padding: "7px 10px",
        borderRadius: 999,
        background: "rgba(7,8,18,.48)",
        backdropFilter: "blur(8px)",
        pointerEvents: "none"
      }}
    >
      {photos.map((photo, index) => (
        <span
          key={photo.id}
          aria-hidden="true"
          className={index === activeIndex ? "post-photo-dot active" : "post-photo-dot"}
          style={{
            display: "block",
            width: 7,
            height: 7,
            flex: "0 0 7px",
            borderRadius: 999,
            background: index === activeIndex ? "#3b82f6" : "rgba(255,255,255,.72)",
            transform: index === activeIndex ? "scale(1.2)" : "scale(1)",
            boxShadow: index === activeIndex ? "0 0 7px rgba(59,130,246,.65)" : "none",
            transition: "background-color 180ms ease, transform 180ms ease, box-shadow 180ms ease"
          }}
        />
      ))}
    </div>
  </div>;
}

function MomentVideoPlayer({ src, muted, mediaItemId, trimStart = 0, trimEnd, onEnded, paused = false, onProgress }: { src: string; muted: boolean; mediaItemId?: string; trimStart?: number | null; trimEnd?: number | null; onEnded?: () => void; paused?: boolean; onProgress?: (progress: number) => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [resolvedSrc, setResolvedSrc] = useState(src);
  const [playbackMessage, setPlaybackMessage] = useState("");
  const [, setTrimProgress] = useState(0);
  const onProgressRef = useRef(onProgress);
  const wasPlayingBeforeHoldRef = useRef(false);
  useEffect(() => { onProgressRef.current = onProgress; }, [onProgress]);
  const trimStartRef = useRef(Math.max(0, trimStart ?? 0));
  const trimEndRef = useRef(trimEnd ?? 0);
  useEffect(() => {
    trimStartRef.current = Math.max(0, trimStart ?? 0);
    trimEndRef.current = trimEnd ?? 0;
    setTrimProgress(0);
    const video = videoRef.current;
    if (!video || !Number.isFinite(video.duration)) return;
    const end = trimEndRef.current > trimStartRef.current ? Math.min(trimEndRef.current, video.duration) : video.duration;
    if (video.currentTime < trimStartRef.current || video.currentTime >= end) video.currentTime = trimStartRef.current;
  }, [trimStart, trimEnd, resolvedSrc]);
  useEffect(() => {
    let active = true;
    setResolvedSrc(src);
    setPlaybackMessage("");
    if (src || !mediaItemId) return () => { active = false; };
    setPlaybackMessage("Preparing your video…");
    void (async () => {
      try {
        for (let attempt = 0; attempt < 60; attempt++) {
          if (!active) return;
          const { data, error } = await supabase.from("media_items")
            .select("processing_status, processing_error, mux_playback_id, playback_variants, media_path")
            .eq("id", mediaItemId).maybeSingle();
          if (error) throw error;
          if (data?.processing_status === "failed") throw new Error(data.processing_error || "This video couldn't be prepared for playback.");
          if (data?.processing_status === "ready" && (data.mux_playback_id || data.playback_variants?.hls_path)) {
            const playbackUrl = await getMuxMediaItemPlaybackUrl(mediaItemId);
            if (active) setResolvedSrc(playbackUrl);
            return;
          }
          // Older uploads may be queued while the optional transcoding worker is
          // unavailable. Their original private Storage object is still playable.
          if (data?.processing_status === "processing" && data.media_path && !String(data.media_path).startsWith("mux://")) {
            const { data: original, error: originalError } = await supabase.storage
              .from("passogram-media").createSignedUrl(data.media_path, 24 * 60 * 60);
            if (originalError || !original?.signedUrl) throw originalError ?? new Error("The original video file is unavailable.");
            if (active) setResolvedSrc(original.signedUrl);
            return;
          }
          await new Promise(resolve => window.setTimeout(resolve, 2000));
        }
        throw new Error("This video is taking longer than expected to prepare. Please close and reopen the Moment shortly.");
      } catch (error) {
        if (active) setPlaybackMessage(error instanceof Error ? error.message : "This video isn't ready to play yet.");
      }
    })();
    return () => { active = false; };
  }, [src, mediaItemId]);
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !resolvedSrc) return;
    if (paused) {
      wasPlayingBeforeHoldRef.current = !video.paused;
      video.pause();
    } else if (wasPlayingBeforeHoldRef.current) {
      wasPlayingBeforeHoldRef.current = false;
      void video.play().catch(() => undefined);
    }
  }, [paused]);
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !resolvedSrc) return;
    const getTrimEnd = () => trimEndRef.current > trimStartRef.current
      ? Math.min(trimEndRef.current, Number.isFinite(video.duration) ? video.duration : trimEndRef.current)
      : video.duration;
    const seekToTrimStart = () => {
      if (!Number.isFinite(video.duration)) return;
      const start = Math.min(trimStartRef.current, Math.max(0, video.duration - 0.05));
      const end = getTrimEnd();
      if (video.currentTime < start - 0.08 || (Number.isFinite(end) && video.currentTime >= end)) {
        video.currentTime = start;
      }
      setTrimProgress(0);
    };
    let trimEndHandled = false;
    const updateTrimProgress = () => {
      const start = trimStartRef.current;
      const end = getTrimEnd();
      if (!Number.isFinite(end) || end <= start) return;
      if (video.currentTime >= end - 0.04) {
        video.pause();
        video.currentTime = end;
        if (!trimEndHandled) { trimEndHandled = true; onEnded?.(); }
      }
      const nextProgress = Math.max(0, Math.min(1, (Math.min(video.currentTime, end) - start) / (end - start)));
      setTrimProgress(nextProgress);
      onProgressRef.current?.(nextProgress);
    };
    video.addEventListener("loadedmetadata", seekToTrimStart);
    video.addEventListener("durationchange", seekToTrimStart);
    video.addEventListener("timeupdate", updateTrimProgress);
    video.addEventListener("seeking", updateTrimProgress);
    let hls: Hls | null = null;
    const isMuxHls = /stream\.mux\.com/i.test(resolvedSrc) || /\.m3u8(?:\?|$)/i.test(resolvedSrc) || /^blob:/i.test(resolvedSrc);
    if (isMuxHls && Hls.isSupported()) {
      hls = new Hls({ enableWorker: true, lowLatencyMode: false, backBufferLength: 30, maxBufferLength: 30 });
      hls.on(Hls.Events.ERROR, (_event, data) => {
        if (!data.fatal) return;
        if (data.type === Hls.ErrorTypes.NETWORK_ERROR) hls?.startLoad();
        else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) hls?.recoverMediaError();
        else { hls?.destroy(); hls = null; video.src = resolvedSrc; }
      });
      hls.loadSource(resolvedSrc);
      hls.attachMedia(video);
    } else {
      video.src = resolvedSrc;
    }
    return () => {
      video.removeEventListener("loadedmetadata", seekToTrimStart);
      video.removeEventListener("durationchange", seekToTrimStart);
      video.removeEventListener("timeupdate", updateTrimProgress);
      video.removeEventListener("seeking", updateTrimProgress);
      hls?.destroy();
      video.removeAttribute("src");
      video.load();
    };
  }, [resolvedSrc]);
  return (
    <div className="profile-moment-video-stage">
      <video
        ref={videoRef}
        controls={Boolean(resolvedSrc)}
        playsInline
        muted={muted}
        preload="auto"
        onEnded={onEnded}
      />
      {!resolvedSrc && (
        <div className="profile-moment-video-status" role="status">
          {playbackMessage || "Getting your video ready in the background…"}
        </div>
      )}
    </div>
  );
}

type CachedSpotlightUrl = { url: string; expiresAt: number };
const spotlightSignedUrlCache = new Map<string, CachedSpotlightUrl>();

async function getSpotlightSignedUrl(mediaPath: string, expiresInSeconds: number) {
  const now = Date.now();
  const cached = spotlightSignedUrlCache.get(mediaPath);
  if (cached && cached.expiresAt > now + 60_000) return cached.url;
  const safeExpirySeconds = Math.max(60, Math.floor(expiresInSeconds));
  const { data, error } = await supabase.storage.from("spotlight-media")
    .createSignedUrl(mediaPath, safeExpirySeconds);
  if (error || !data?.signedUrl) throw error ?? new Error("Could not create a Spotlight media link.");
  spotlightSignedUrlCache.set(mediaPath, {
    url: data.signedUrl,
    expiresAt: now + safeExpirySeconds * 1000
  });
  return data.signedUrl;
}

async function uploadSpotlightToStorage(media: Blob, mediaPath: string, onProgress: (value: number) => void) {
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) throw sessionError;
  const token = sessionData.session?.access_token;
  if (!token) throw new Error("Passogram session expired. Please try again.");
  const encodedPath = mediaPath.split("/").map(encodeURIComponent).join("/");
  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", supabaseUrl + "/storage/v1/object/spotlight-media/" + encodedPath);
    xhr.setRequestHeader("apikey", supabasePublishableKey);
    xhr.setRequestHeader("Authorization", "Bearer " + token);
    xhr.setRequestHeader("Content-Type", media.type || "application/octet-stream");
    xhr.setRequestHeader("Cache-Control", "max-age=86400");
    xhr.setRequestHeader("x-upsert", "false");
    xhr.upload.onprogress = event => { if (event.lengthComputable) onProgress(event.loaded / event.total); };
    xhr.onload = () => xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error("Spotlight upload failed with status " + xhr.status));
    xhr.onerror = () => reject(new Error("Spotlight upload connection was interrupted."));
    xhr.onabort = () => reject(new Error("Spotlight upload was cancelled."));
    xhr.send(media);
  });
  onProgress(1);
}

async function uploadSpotlightToMux(media: Blob, onProgress: (value: number) => void): Promise<string> {
  const { data, error } = await supabase.functions.invoke("mux-create-upload", {
    body: { mimeType: media.type, size: media.size }
  });
  if (error) {
    let message = error.message || "Mux upload preparation failed.";
    const context = (error as { context?: unknown }).context;
    if (context instanceof Response) {
      try {
        const payload = await context.clone().json() as { error?: string; message?: string };
        message = payload.error || payload.message || message;
      } catch { /* Keep the original Supabase error when no JSON body is available. */ }
    }
    throw new Error(message);
  }
  if (!data?.uploadId || !data?.uploadUrl) throw new Error("Mux did not provide a secure upload URL.");
  const uploadId = String(data.uploadId);
  try {
    await new Promise<void>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open("PUT", String(data.uploadUrl));
      xhr.setRequestHeader("Content-Type", media.type || "application/octet-stream");
      xhr.timeout = 60 * 60 * 1000;
      xhr.upload.onprogress = event => {
        if (event.lengthComputable && event.total > 0) onProgress(event.loaded / event.total);
      };
      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          onProgress(1);
          resolve();
        } else {
          reject(new Error("Mux video upload failed with status " + xhr.status + "."));
        }
      };
      xhr.onerror = () => reject(new Error("Mux video upload connection was interrupted."));
      xhr.ontimeout = () => reject(new Error("Mux video upload timed out. Please try again."));
      xhr.onabort = () => reject(new Error("Mux video upload was cancelled."));
      xhr.send(media);
    });
    return uploadId;
  } catch (error) {
    await supabase.functions.invoke("mux-cancel-upload", { body: { uploadId } }).catch(() => undefined);
    throw error;
  }
}

type CachedEnginePlayback = { url: string; blobUrls: string[]; expiresAt: number };
const enginePlaybackCache = new Map<string, CachedEnginePlayback>();
const ENGINE_PLAYBACK_CACHE_TTL_MS = 50 * 60 * 1000;
const ENGINE_PLAYBACK_CACHE_MAX_ITEMS = 16;

function clearEnginePlaybackCache() {
  for (const entry of enginePlaybackCache.values()) {
    entry.blobUrls.forEach(url => URL.revokeObjectURL(url));
  }
  enginePlaybackCache.clear();
}

async function getEnginePlaybackUrl(target: { mediaItemId?: string; spotlightId?: string }): Promise<string> {
  const cacheKey = target.mediaItemId ? "media:" + target.mediaItemId : "spotlight:" + target.spotlightId;
  const now = Date.now();
  const cached = enginePlaybackCache.get(cacheKey);
  if (cached && cached.expiresAt > now + 60_000) return cached.url;
  if (cached) {
    cached.blobUrls.forEach(url => URL.revokeObjectURL(url));
    enginePlaybackCache.delete(cacheKey);
  }

  const { data, error } = await supabase.functions.invoke("passogram-playback", { body: target });
  if (error) throw error;
  if (!data?.masterPlaylist || !data?.variantPlaylists) throw new Error("Passogram Engine has not prepared playback yet.");
  const childUrls: string[] = [];
  const variantUrls = new Map<string, string>();
  try {
    for (const [path, playlist] of Object.entries(data.variantPlaylists as Record<string, string>)) {
      const childUrl = URL.createObjectURL(new Blob([playlist], { type: "application/vnd.apple.mpegurl" }));
      childUrls.push(childUrl);
      variantUrls.set(path, childUrl);
    }
    const masterLines = String(data.masterPlaylist).split(/\r?\n/).map(line => {
      const value = line.trim();
      if (!value || value.startsWith("#")) return line;
      const match = [...variantUrls.entries()].find(([path]) => path.endsWith(value));
      if (!match) throw new Error("Passogram Engine returned an incomplete playback playlist.");
      return match[1];
    });
    const masterUrl = URL.createObjectURL(new Blob([masterLines.join("\n")], { type: "application/vnd.apple.mpegurl" }));
    const blobUrls = [...childUrls, masterUrl];
    while (enginePlaybackCache.size >= ENGINE_PLAYBACK_CACHE_MAX_ITEMS) {
      const oldestKey = enginePlaybackCache.keys().next().value;
      if (!oldestKey) break;
      const oldest = enginePlaybackCache.get(oldestKey);
      oldest?.blobUrls.forEach(url => URL.revokeObjectURL(url));
      enginePlaybackCache.delete(oldestKey);
    }
    enginePlaybackCache.set(cacheKey, { url: masterUrl, blobUrls, expiresAt: now + ENGINE_PLAYBACK_CACHE_TTL_MS });
    return masterUrl;
  } catch (error) {
    childUrls.forEach(url => URL.revokeObjectURL(url));
    throw error;
  }
}

async function getMuxSpotlightPlaybackUrl(spotlightId: string): Promise<string> {
  const { data: row, error: rowError } = await supabase.from("spotlights")
    .select("processing_status, playback_variants").eq("id", spotlightId).maybeSingle();
  if (rowError) throw rowError;
  if (row?.processing_status === "ready" && row.playback_variants?.hls_path) return getEnginePlaybackUrl({ spotlightId });
  const { data, error } = await supabase.functions.invoke("mux-playback-token", { body: { spotlightId } });
  if (error) throw error;
  if (!data?.playbackUrl) throw new Error("Video has not been prepared for playback yet.");
  return String(data.playbackUrl);
}

async function getMuxMediaItemPlaybackUrl(mediaItemId: string): Promise<string> {
  const { data: row, error: rowError } = await supabase.from("media_items")
    .select("processing_status, playback_variants").eq("id", mediaItemId).maybeSingle();
  if (rowError) throw rowError;
  if (row?.processing_status === "ready" && row.playback_variants?.hls_path) return getEnginePlaybackUrl({ mediaItemId });
  const { data, error } = await supabase.functions.invoke("mux-playback-token", { body: { mediaItemId } });
  if (error) throw error;
  if (!data?.playbackUrl) throw new Error("Video has not been prepared for playback yet.");
  return String(data.playbackUrl);
}

async function getSharedMediaPlaybackUrl(row: Pick<SharedMediaItem, "id" | "media_path"> & Partial<Pick<SharedMediaItem, "media_mime_type" | "processing_status" | "playback_variants">>): Promise<string> {
  if (row.media_path.startsWith("mux://upload/")) return "";
  if (row.media_path.startsWith("mux://asset/")) return getMuxMediaItemPlaybackUrl(row.id);
  if (row.media_mime_type?.startsWith("video/") && row.processing_status === "ready" && row.playback_variants?.hls_path) return getEnginePlaybackUrl({ mediaItemId: row.id });
  return createSharedMediaUrl(row.media_path);
}

async function migrateLegacyReelToMux(row: Pick<SharedMediaItem, "id" | "media_path">): Promise<string> {
  if (row.media_path.startsWith("mux://asset/")) return getMuxMediaItemPlaybackUrl(row.id);
  const { error: migrationError } = await supabase.functions.invoke("mux-migrate-reel", {
    body: { mediaItemId: row.id }
  });
  if (migrationError) throw migrationError;
  for (let attempt = 0; attempt < 55; attempt++) {
    const { data, error } = await supabase.from("media_items")
      .select("processing_status, processing_error, mux_playback_id")
      .eq("id", row.id).maybeSingle();
    if (error) throw error;
    if (data?.processing_status === "ready" && data.mux_playback_id) {
      return getMuxMediaItemPlaybackUrl(row.id);
    }
    if (data?.processing_status === "failed") {
      throw new Error(data.processing_error || "Mux could not process this Reel.");
    }
    await new Promise(resolve => window.setTimeout(resolve, 1500));
  }
  throw new Error("This Reel is still being prepared for smooth playback. Please try again shortly.");
}

// Use TUS chunks for larger video files so interrupted transfers can resume.
async function uploadLargeVideoResumable(media: Blob, mediaPath: string, onProgress?: (message: string) => void): Promise<void> {
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) throw sessionError;
  const token = sessionData.session?.access_token;
  if (!token) throw new Error("Passogram session expired. Please try again.");
  const projectUrl = new URL(supabaseUrl);
  const storageHost = projectUrl.hostname.replace(/\.supabase\.co$/i, ".storage.supabase.co");
  if (storageHost === projectUrl.hostname) throw new Error("Resumable video uploads are not configured for this Storage domain.");
  const endpoint = projectUrl.protocol + "//" + storageHost + "/storage/v1/upload/resumable";
  await new Promise<void>((resolve, reject) => {
    const upload = new tus.Upload(media, {
      endpoint,
      retryDelays: [0, 3000, 5000, 10000, 20000],
      headers: { authorization: "Bearer " + token, apikey: supabasePublishableKey },
      uploadDataDuringCreation: true,
      removeFingerprintOnSuccess: true,
      chunkSize: 6 * 1024 * 1024,
      metadata: { bucketName: "passogram-media", objectName: mediaPath, contentType: media.type || "application/octet-stream", cacheControl: "31536000" },
      onError(error) { reject(error); },
      onProgress(bytesUploaded, bytesTotal) {
        const percentage = bytesTotal > 0 ? Math.round((bytesUploaded / bytesTotal) * 100) : 0;
        onProgress?.("Uploading video… " + percentage + "%");
      },
      onSuccess() { onProgress?.("Video uploaded. Saving your post…"); resolve(); }
    });
    upload.findPreviousUploads().then(previousUploads => {
      if (previousUploads.length) upload.resumeFromPreviousUpload(previousUploads[0]);
      upload.start();
    }).catch(reject);
  });
}

// Reduce oversized photo uploads on-device before sending them to Storage.
// Keep transparency by skipping PNG compression; animated formats are also left untouched.
async function compressPhotoForUpload(media: Blob): Promise<Blob> {
  if (!media.type.startsWith("image/") || media.type === "image/gif" || media.type === "image/png" || media.size < 3 * 1024 * 1024) return media;
  if (typeof createImageBitmap !== "function") return media;
  let bitmap: ImageBitmap | null = null;
  try {
    bitmap = await createImageBitmap(media);
    const maxDimension = 2048;
    const scale = Math.min(1, maxDimension / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d", { alpha: false });
    if (!context) return media;
    context.drawImage(bitmap, 0, 0, width, height);
    const compressed = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/jpeg", 0.86));
    return compressed && compressed.size < media.size
      ? compressed
      : media;
  } catch (error) {
    console.warn("Passogram photo compression skipped:", error);
    return media;
  } finally {
    bitmap?.close();
  }
}


async function uploadPhotoWithProgress(media: Blob, mediaPath: string, onProgress: (value: number) => void): Promise<void> {
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) throw sessionError;
  const token = sessionData.session?.access_token;
  if (!token) throw new Error("Passogram session expired. Please try again.");
  const encodedPath = mediaPath.split("/").map(encodeURIComponent).join("/");
  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", supabaseUrl + "/storage/v1/object/passogram-media/" + encodedPath);
    xhr.setRequestHeader("apikey", supabasePublishableKey);
    xhr.setRequestHeader("Authorization", "Bearer " + token);
    xhr.setRequestHeader("Content-Type", media.type || "application/octet-stream");
    xhr.setRequestHeader("Cache-Control", "max-age=31536000");
    xhr.setRequestHeader("x-upsert", "false");
    xhr.timeout = 15 * 60 * 1000;
    xhr.upload.onprogress = event => {
      if (event.lengthComputable && event.total > 0) onProgress(event.loaded / event.total);
    };
    xhr.onload = () => xhr.status >= 200 && xhr.status < 300
      ? resolve()
      : reject(new Error("Photo upload failed with status " + xhr.status + "."));
    xhr.onerror = () => reject(new Error("Photo upload connection was interrupted."));
    xhr.ontimeout = () => reject(new Error("Photo upload timed out. Please check your connection and try again."));
    xhr.onabort = () => reject(new Error("Photo upload was cancelled."));
    xhr.send(media);
  });
  onProgress(1);
}

async function uploadSharedMedia(detail: {
  type: "Moments" | "Post" | "Reel"; media: Blob; mediaName: string; caption: string;
  location?: string; taggedPeople?: string; audience?: string; selectedTrack?: string | null;
  trimStart?: number; trimEnd?: number; videoMuted?: boolean; filterStyle?: string;
  transformStyle?: string; textLayers?: NonNullable<SpotlightContent["textLayers"]>;
  stickers?: string[]; drawingDataUrl?: string; momentCollectionId?: string | null; postAlbumId?: string | null; postAlbumPosition?: number; progressStart?: number; progressEnd?: number; onProgress?: (message: string) => void;
}): Promise<SharedMediaItem> {
  const ownerId = await getOrCreatePassogramUserId();
  if (detail.media.type.startsWith("image/")) detail.onProgress?.("Preparing photo…");
  const mediaToUpload = detail.media.type.startsWith("image/") ? await compressPhotoForUpload(detail.media) : detail.media;
  const progressStart = Math.max(0, Math.min(100, detail.progressStart ?? 0));
  const progressEnd = Math.max(progressStart, Math.min(100, detail.progressEnd ?? 100));
  const mediaMimeType = mediaToUpload.type || detail.media.type || "application/octet-stream";
  const uploadName = mediaToUpload !== detail.media && mediaMimeType === "image/jpeg"
    ? (detail.mediaName || "passogram-photo").replace(/\\.[^.]+$/, "") + ".jpg"
    : detail.mediaName;
  const mediaId = crypto.randomUUID();
  const safeName = (uploadName || "passogram-media").replace(/[^a-zA-Z0-9._-]/g, "-").slice(-100);
  // New videos are stored in Passogram and queued for the shared Engine.
  // Keep original uploaded video files immediately playable until the shared
  // transcoding worker is deployed and verified for every account.
  const useEngine = false;
  const mediaPath = ownerId + "/" + mediaId + "-" + safeName;
  if (useEngine && mediaToUpload.size > 6 * 1024 * 1024) {
    detail.onProgress?.("Uploading video to Passogram…");
    await uploadLargeVideoResumable(mediaToUpload, mediaPath, detail.onProgress);
  } else if (useEngine) {
    detail.onProgress?.("Uploading video to Passogram…");
    const { error: uploadError } = await supabase.storage.from("passogram-media").upload(mediaPath, mediaToUpload, {
      contentType: mediaMimeType, cacheControl: "31536000", upsert: false
    });
    if (uploadError) throw uploadError;
  } else if (detail.media.type.startsWith("video/") && detail.media.size > 6 * 1024 * 1024) {
    detail.onProgress?.("Starting a resumable video upload…");
    await uploadLargeVideoResumable(mediaToUpload, mediaPath, detail.onProgress);
  } else if (detail.media.type.startsWith("image/")) {
    await uploadPhotoWithProgress(mediaToUpload, mediaPath, progress => {
      const percentage = Math.round(progressStart + (progressEnd - progressStart) * progress * 0.88);
      detail.onProgress?.("Uploading photo… " + percentage + "%");
    });
  } else {
    detail.onProgress?.("Uploading your media…");
    const { error: uploadError } = await supabase.storage.from("passogram-media").upload(mediaPath, mediaToUpload, {
      contentType: mediaMimeType,
      cacheControl: "31536000",
      upsert: false
    });
    if (uploadError) throw uploadError;
  }
  detail.onProgress?.(detail.media.type.startsWith("image/")
    ? "Saving photo details… " + Math.round(progressStart + (progressEnd - progressStart) * 0.92) + "%"
    : "Saving your post details…");
  const { data: row, error: insertError } = await supabase.from("media_items").insert({
    id: mediaId,
    owner_id: ownerId,
    content_type: detail.type,
    media_path: mediaPath,
    processing_status: useEngine ? "processing" : "ready",
    media_mime_type: mediaMimeType,
    media_name: safeName,
    caption: detail.caption ?? "",
    location: detail.location || null,
    tagged_people: detail.taggedPeople || null,
    audience: detail.audience || "Everyone",
    selected_track: detail.selectedTrack || null,
    trim_start: detail.trimStart ?? null,
    trim_end: detail.trimEnd ?? null,
    video_muted: detail.videoMuted ?? false,
    filter_style: detail.filterStyle || null,
    transform_style: detail.transformStyle || null,
    text_layers: detail.textLayers ?? [],
    stickers: detail.stickers ?? [],
    drawing_data_url: detail.drawingDataUrl || null,
    moment_collection_id: detail.momentCollectionId || null,
    post_album_id: detail.postAlbumId || null,
    post_album_position: detail.postAlbumPosition ?? 0
  }).select("*").single();
  if (insertError || !row) {
    await supabase.storage.from("passogram-media").remove([mediaPath]);
    throw insertError ?? new Error("Passogram could not save the media details.");
  }
  if (useEngine) {
    const { error: queueError } = await supabase.rpc("enqueue_passogram_video_job", {
      p_target_type: "media_item", p_target_id: mediaId
    });
    if (queueError) {
      await supabase.from("media_items").delete().eq("id", mediaId).eq("owner_id", ownerId);
      await supabase.storage.from("passogram-media").remove([mediaPath]);
      throw queueError;
    }
    detail.onProgress?.("Published. Passogram Engine is preparing your video…");
    return { ...row, mediaUrl: "", processing_status: "processing" } as SharedMediaItem;
  }
  detail.onProgress?.("Preparing your post for playback…");
  const { data: signed, error: signedError } = await supabase.storage.from("passogram-media").createSignedUrl(mediaPath, 24 * 60 * 60);
  if (signedError || !signed?.signedUrl) {
    await supabase.from("media_items").delete().eq("id", mediaId).eq("owner_id", ownerId);
    await supabase.storage.from("passogram-media").remove([mediaPath]);
    throw signedError ?? new Error("Passogram could not prepare this media for playback.");
  }
  if (detail.media.type.startsWith("image/")) detail.onProgress?.("Photo ready… " + Math.round(progressEnd) + "%");
  return { ...row, mediaUrl: signed.signedUrl } as SharedMediaItem;
}

async function createSharedMediaUrl(mediaPath: string) {
  const { data, error } = await supabase.storage.from("passogram-media").createSignedUrl(mediaPath, 24 * 60 * 60);
  if (error || !data?.signedUrl) throw error ?? new Error("Could not prepare media for playback.");
  return data.signedUrl;
}

async function createSharedMediaUrls(mediaPaths: string[]): Promise<Map<string, string>> {
  const paths = [...new Set(mediaPaths.filter(path => typeof path === "string" && path.length > 0))];
  const urls = new Map<string, string>();
  if (!paths.length) return urls;
  const { data, error } = await supabase.storage.from("passogram-media")
    .createSignedUrls(paths, 24 * 60 * 60);
  if (!error) {
    for (const item of data ?? []) {
      if (item.path && item.signedUrl) urls.set(item.path, item.signedUrl);
    }
  } else {
    console.warn("Batched media signing was unavailable; falling back to individual links:", error);
  }
  // Recover individual failures without making one failed path block the whole feed.
  const missing = paths.filter(path => !urls.has(path));
  if (missing.length) {
    const resolved = await Promise.all(missing.map(async path => {
      try { return [path, await createSharedMediaUrl(path)] as const; }
      catch (signError) {
        console.warn("A Passogram photo could not be prepared:", signError);
        return null;
      }
    }));
    for (const item of resolved) if (item) urls.set(item[0], item[1]);
  }
  return urls;
}

type Comment = { id: string; post_id: string; user_id: string; parent_id: string | null; content: string; created_at: string; };
type FollowRequestItem = {
  id: string;
  requester_id: string;
  created_at: string;
  requester: { username: string; full_name: string; avatar_url: string | null } | null;
};
type PassogramAnnouncement = { id: string; title: string; body: string; published_at: string };
type ActivityNotification = {
  id: string; recipient_id: string; actor_id: string | null; type: string;
  entity_type: string | null; entity_id: string | null; created_at: string;
  read_at: string | null; announcement_id?: string | null;
  actor?: { id: string; username: string | null; full_name: string | null; avatar_url: string | null } | null;
  announcement?: PassogramAnnouncement | null;
};
type ThoughtEngagementMember = { user_id: string; username: string; avatar_url: string | null; created_at: string; viewed_at?: string; };
type ProfileMoment = { id: string; owner: string; image: string; caption: string; createdAt: string; mediaType?: string; videoMuted?: boolean; trimStart?: number | null; trimEnd?: number | null; collectionId?: string | null; };
// A Moment collection groups multiple media items behind one profile cover.
export type MomentCollection = { id: string; owner_id: string; title: string; cover_media_item_id: string | null; privacy: "Everyone" | "Followers" | "Only me"; sort_order: number; created_at: string; };
type SharedMediaItem = {
  id: string; owner_id: string; content_type: "Moments" | "Post" | "Reel"; media_path: string; post_album_id?: string | null; post_album_position?: number;
  media_mime_type: string; media_name: string; caption: string; location: string | null;
  tagged_people: string | null; audience: "Everyone" | "Followers" | "Only me";
  selected_track: string | null; trim_start: number | null; trim_end: number | null;
  video_muted: boolean; filter_style: string | null; transform_style: string | null;
  text_layers: NonNullable<SpotlightContent["textLayers"]>; stickers: string[];
  drawing_data_url: string | null; created_at: string; mediaUrl: string; moment_collection_id?: string | null; processing_status?: "processing" | "ready" | "failed"; processing_error?: string | null; mux_asset_id?: string | null; playback_variants?: { hls_path?: string; low?: string; medium?: string; high?: string } | null;
};
type MusicTrack = { id: string; title: string; artist: string; duration: number; category: "Popular" | "Suggested"; keywords: string; artwork: string; };

function formatActivityLabel(timestamp: string) {
  const elapsed = Math.max(0, Date.now() - new Date(timestamp).getTime());
  const minutes = Math.floor(elapsed / 60000);
  if (minutes < 1) return "Active just now";
  if (minutes < 60) return `Active ${minutes} minute${minutes === 1 ? "" : "s"} ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `Active ${hours} hour${hours === 1 ? "" : "s"} ago`;
  const days = Math.floor(hours / 24);
  return `Active ${days} day${days === 1 ? "" : "s"} ago`;
}

type Profile = {
  id?: string;
  name: string;
  initials: string;
  tone: string;
  online?: boolean;
  spotlight?: boolean;
  handle: string;
  bio: string;
  thought?: string;
  musicTitle?: string;
  musicArtist?: string;
  musicLyrics?: string;
  avatarUrl?: string | null;
  themeId?: string | null;
};

const profiles: Profile[] = [
  { name: "Your profile", handle: "@you", initials: "Y", tone: "violet", spotlight: false, bio: "Your Passogram space." },
  { name: "Amara", handle: "@amara", initials: "A", tone: "rose", online: true, spotlight: true, bio: "Collecting little moments ✨", thought: "Golden hour kind of mood ✨" },
  { name: "Nia", handle: "@nia", initials: "N", tone: "blue", online: true, bio: "Finding beauty in the everyday.", thought: "Taking the scenic route." },
  { name: "Kai", handle: "@kai", initials: "K", tone: "gold", online: true, spotlight: true, bio: "Out exploring.", musicTitle: "Open Skies", musicArtist: "Passogram Sessions", musicLyrics: "Open roads and morning skies,\nnew horizons in our eyes.\nEvery step, a chance to begin." },
  { name: "Mika", handle: "@mika", initials: "M", tone: "green", spotlight: true, bio: "Making memories." },
  { name: "Eli", handle: "@eli", initials: "E", tone: "plum", bio: "Hello, world." }
];

const profileMoments: ProfileMoment[] = [
  { id: "amara-moment", owner: "@amara", image: "https://images.unsplash.com/photo-1470252649378-9c29740c9fa8?auto=format&fit=crop&w=900&q=85", caption: "A little pause to take it all in. ✨", createdAt: "Today" },
  { id: "nia-moment", owner: "@nia", image: "https://images.unsplash.com/photo-1470770841072-f978cf4d019e?auto=format&fit=crop&w=900&q=85", caption: "Finding beauty in the everyday.", createdAt: "Today" },
  { id: "kai-moment", owner: "@kai", image: "https://images.unsplash.com/photo-1500530855697-b586d89ba3ee?auto=format&fit=crop&w=900&q=85", caption: "Somewhere new, and exactly where I need to be.", createdAt: "Today" },
  { id: "mika-moment", owner: "@mika", image: "https://images.unsplash.com/photo-1472214103451-9374bd1c798e?auto=format&fit=crop&w=900&q=85", caption: "Making memories, one day at a time.", createdAt: "Today" },
  { id: "eli-moment", owner: "@eli", image: "https://images.unsplash.com/photo-1501785888041-af3ef285b470?auto=format&fit=crop&w=900&q=85", caption: "A fresh perspective.", createdAt: "Today" }
];

type FeedPost = {
  id: string;
  name: string;
  handle: string;
  image: string;
  caption: string;
  initials?: string;
  tone?: string;
  avatarUrl?: string | null;
  location?: string;
  mediaType?: string;
  videoMuted?: boolean;
  trimStart?: number | null;
  trimEnd?: number | null;
  track?: string;
  alt?: string;
  ownerId?: string;
  processingStatus?: "processing" | "ready" | "failed";
  mediaItem?: SharedMediaItem;
  albumItems?: Array<{ id: string; image: string; alt: string }>;
};

const posts: FeedPost[] = []; // Amara and Kai sample feed posts removed by request.

const navigation = [
  { label: "Home", icon: House },
  { label: "Reels", icon: Video },
  { label: "Add", icon: Plus },
  { label: "Messages", icon: MessageCircle },
  { label: "My Page", icon: UserRound }
];

function Avatar({ profile, large = false }: { profile: Pick<Profile, "initials" | "tone"> & { avatarUrl?: string | null }; large?: boolean }) {
  return <span className={`avatar avatar-${profile.tone} ${large ? "avatar-large" : ""}`}>{profile.avatarUrl ? <img className="avatar-photo" src={profile.avatarUrl} alt="" /> : profile.initials}</span>;
}

function notificationTime(value: string) {
  const seconds = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 1000));
  if (seconds < 60) return "Just now";
  if (seconds < 3600) return Math.floor(seconds / 60) + "m ago";
  if (seconds < 86400) return Math.floor(seconds / 3600) + "h ago";
  if (seconds < 604800) return Math.floor(seconds / 86400) + "d ago";
  return new Date(value).toLocaleDateString();
}

function AnnouncementDetail({ announcement, onClose }: { announcement: PassogramAnnouncement; onClose: () => void }) {
  return (
    <div className="announcement-detail-backdrop" role="presentation" onClick={onClose}>
      <article className="announcement-detail-card" role="dialog" aria-modal="true" aria-labelledby="announcement-detail-title" onClick={event => event.stopPropagation()}>
        <button type="button" className="announcement-detail-close" onClick={onClose}>Close</button>
        <span className="announcement-detail-kicker">PASSOGRAM UPDATE</span>
        <h2 id="announcement-detail-title">{announcement.title}</h2>
        <p>{announcement.body}</p>
        <small>{new Date(announcement.published_at).toLocaleDateString([], { year: "numeric", month: "long", day: "numeric" })}</small>
      </article>
    </div>
  );
}

function NotificationsScreen({ items, loading, error, onBack, onMarkAllRead, onOpen, activeAnnouncement, onCloseAnnouncement }: {
  items: ActivityNotification[]; loading: boolean; error: string;
  onBack: () => void; onMarkAllRead: () => void; onOpen: (item: ActivityNotification) => void;
  activeAnnouncement: PassogramAnnouncement | null; onCloseAnnouncement: () => void;
}) {
  const unreadCount = items.filter(item => !item.read_at).length;
  const descriptions: Record<string, string> = {
    follow: "started following you",
    post_like: "liked your post",
    reel_like: "liked your Reel",
    moment_like: "liked your Moment",
    spotlight_like: "liked your Spotlight",
    post_comment: "commented on your post",
    reel_comment: "commented on your Reel",
    moment_comment: "commented on your Moment",
    spotlight_comment: "replied to your Spotlight",
    post_repost: "reposted your post",
    reel_repost: "reposted your Reel",
    poll_votes_batch: "5 people voted on your poll"
  };
  return (
    <section className="screen-section notifications-screen" aria-label="Notifications">
      <header className="notifications-heading">
        <button className="back-button" type="button" onClick={onBack}><ArrowLeft size={19}/> Back</button>
        <div className="notifications-title-row">
          <div><span className="section-kicker">YOUR PASSOGRAM</span><h1>Notifications</h1><p>Updates from your community.</p></div>
          <button type="button" className="notifications-read-all" onClick={onMarkAllRead} disabled={unreadCount === 0}>Mark all read</button>
        </div>
      </header>
      {loading ? <p className="notifications-status">Loading your notifications…</p> :
        error ? <p className="notifications-status notifications-error">{error}</p> :
        items.length === 0 ? <div className="notifications-empty"><Bell size={30}/><strong>You're all caught up</strong><span>When someone follows or interacts with you, you'll see it here.</span></div> :
        <div className="notifications-list">
          {items.map(item => {
            const isAnnouncement = item.type === "announcement";
            const actorName = isAnnouncement ? "Passogram" : item.actor?.full_name || item.actor?.username || "A Passogram member";
            const initials = actorName.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join("").toUpperCase() || "P";
            const notificationText = isAnnouncement
              ? item.announcement?.title || "A new Passogram update is available"
              : descriptions[item.type] || "interacted with you";
            return (
              <button type="button" key={item.id} className={item.read_at ? "notification-item" : "notification-item is-unread"} onClick={() => onOpen(item)}>
                <Avatar profile={{ initials, tone: isAnnouncement ? "gold" : "plum", avatarUrl: isAnnouncement ? null : item.actor?.avatar_url ?? null }}/>
                <span className="notification-copy"><strong>{actorName}</strong><span>{notificationText}</span><small>{notificationTime(item.created_at)}</small></span>
                {!item.read_at && <i className="notification-unread-dot" aria-label="Unread"/>}
              </button>
            );
          })}
        </div>
      }
      {activeAnnouncement && <AnnouncementDetail announcement={activeAnnouncement} onClose={onCloseAnnouncement}/>}
    </section>
  );
}

const MUSIC_TRACKS: MusicTrack[] = [
  { id: "open-skies", title: "Open Skies", artist: "Passogram Sessions", duration: 184, category: "Popular", keywords: "horizon morning journey bright freedom sky", artwork: "sky" },
  { id: "soft-horizons", title: "Soft Horizons", artist: "Passogram Library", duration: 212, category: "Popular", keywords: "calm sunset golden peaceful ambient", artwork: "sunset" },
  { id: "golden-hour-demo", title: "Golden Hour", artist: "Passogram Demo", duration: 196, category: "Suggested", keywords: "warm light evening mellow", artwork: "gold" },
  { id: "midnight-walk-demo", title: "Midnight Walk", artist: "Passogram Demo", duration: 228, category: "Suggested", keywords: "night city soft electronic", artwork: "night" }
];

type UniversalAppearance = SettingsAppearance;
const UNIVERSAL_THEMES = [
  { id: "midnight", name: "Midnight Elegance", bg: "#080D20", surface: "#151B32", accent: "#8060D5", gold: "#D9B45F", muted: "#AEB6CC" },
  { id: "ocean", name: "Ocean Glass", bg: "#091923", surface: "#142B3A", accent: "#63AFC0", gold: "#D9B45F", muted: "#AFC5D0" },
  { id: "velvet", name: "Velvet Dusk", bg: "#170F22", surface: "#281A35", accent: "#A879C8", gold: "#D9B45F", muted: "#C1AEC9" },
  { id: "golden", name: "Golden Hour", bg: "#171522", surface: "#292538", accent: "#B58A4C", gold: "#E5C77D", muted: "#C5BDAD" }
];
const DEFAULT_APPEARANCE: UniversalAppearance = { themeId: "midnight", accent: "#8060D5", backgroundImage: "", mode: "dark" };

async function getOrCreatePassogramUserId() {
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) throw sessionError;
  let userId = sessionData.session?.user.id;
  if (!userId) {
    const { data, error } = await supabase.auth.signInAnonymously();
    if (error) throw error;
    userId = data.user?.id;
  }
  if (!userId) throw new Error("Passogram could not establish a user session.");
  // Every authenticated Passogram member gets a profile row, even before
  // opening Edit Profile. ignoreDuplicates protects any chosen username.
  const { error: profileError } = await supabase.from("profiles").upsert(
    {
      id: userId,
      username: `member_${userId.replace(/-/g, "").slice(0, 8)}`,
      full_name: "Passogram Member"
    },
    { onConflict: "id", ignoreDuplicates: true }
  );
  if (profileError) throw profileError;
  return userId;
}


const FIRST_PLAYBACK_NOTICE_KEY = "passogram:first-playback-notice:v1";

function claimFirstPlaybackNotice(): boolean {
  try {
    if (window.localStorage.getItem(FIRST_PLAYBACK_NOTICE_KEY) === "seen") return false;
    window.localStorage.setItem(FIRST_PLAYBACK_NOTICE_KEY, "seen");
    return true;
  } catch {
    return false;
  }
}

let activePostVideo: HTMLVideoElement | null = null;

function PostVideo({ src, muted, label, autoPlay = false, trimStart = 0, trimEnd, mediaItem }: { src: string; muted?: boolean; label?: string; autoPlay?: boolean; trimStart?: number | null; trimEnd?: number | null; mediaItem?: SharedMediaItem }) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const shellRef = useRef<HTMLDivElement | null>(null);
  const [loading, setLoading] = useState(false);
  const [showFirstNotice, setShowFirstNotice] = useState(false);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const video = videoRef.current;
    const shell = shellRef.current;
    if (!video || !shell || (!src && !mediaItem)) return;
    let hls: Hls | null = null;
    let disposed = false;
    let resolving = false;
    let attached = false;

    const preparePlayback = async () => {
      if (disposed || resolving) return;
      if (attached) { hls?.startLoad(); return; }
      resolving = true;
      try {
        const playbackSrc = src || (mediaItem ? await getSharedMediaPlaybackUrl(mediaItem) : "");
        if (disposed) return;
        if (!playbackSrc) throw new Error("This video is not ready for playback.");
        attached = true;
        const isHls = playbackSrc.includes(".m3u8") || playbackSrc.includes("stream.mux.com") || playbackSrc.startsWith("blob:");
        if (isHls && Hls.isSupported()) {
          hls = new Hls({
            enableWorker: true,
            lowLatencyMode: false,
            capLevelToPlayerSize: true,
            backBufferLength: 12,
            maxBufferLength: 12,
            maxMaxBufferLength: 24
          });
          hls.on(Hls.Events.MEDIA_ATTACHED, () => hls?.loadSource(playbackSrc));
          hls.on(Hls.Events.ERROR, (_event, data) => {
            if (!data.fatal || !hls) return;
            if (data.type === Hls.ErrorTypes.NETWORK_ERROR) hls.startLoad();
            else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) hls.recoverMediaError();
            else {
              hls.destroy();
              hls = null;
              setLoading(false);
              setShowFirstNotice(false);
              setFailed(true);
            }
          });
          hls.attachMedia(video);
        } else {
          video.src = playbackSrc;
          video.load();
        }
      } catch (error) {
        if (!disposed) {
          console.warn("Passogram post playback could not be prepared:", error);
          setLoading(false);
          setShowFirstNotice(false);
          setFailed(true);
        }
      } finally {
        resolving = false;
      }
    };

    const observer = typeof IntersectionObserver !== "undefined"
      ? new IntersectionObserver(entries => {
          const entry = entries[0];
          if (!entry) return;
          if (entry.isIntersecting) void preparePlayback();
          else {
            video.pause();
            hls?.stopLoad();
          }
        }, { rootMargin: "400px 0px", threshold: 0.01 })
      : null;
    if (observer) observer.observe(shell);
    else void preparePlayback();

    return () => {
      disposed = true;
      observer?.disconnect();
      if (activePostVideo === video) activePostVideo = null;
      if (hls) hls.destroy();
      video.pause();
      video.removeAttribute("src");
      video.load();
    };
  }, [src, mediaItem?.id, attempt]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !src) return;
    const start = Math.max(0, trimStart ?? 0);
    const getEnd = () => Number.isFinite(video.duration)
      ? (trimEnd != null && trimEnd > start ? Math.min(trimEnd, video.duration) : video.duration)
      : trimEnd != null && trimEnd > start ? trimEnd : Number.POSITIVE_INFINITY;
    const enforceTrim = () => {
      if (!Number.isFinite(video.duration)) return;
      const end = getEnd();
      if (video.currentTime < start - 0.05) video.currentTime = Math.min(start, Math.max(0, video.duration - 0.05));
      else if (video.currentTime > end) video.currentTime = end;
    };
    const stopAtTrimEnd = () => {
      const end = getEnd();
      if (Number.isFinite(end) && end > start && video.currentTime >= end - 0.04) {
        video.pause();
        video.currentTime = end;
      }
    };
    video.addEventListener("loadedmetadata", enforceTrim);
    video.addEventListener("seeking", enforceTrim);
    video.addEventListener("timeupdate", stopAtTrimEnd);
    if (video.readyState >= HTMLMediaElement.HAVE_METADATA) enforceTrim();
    return () => {
      video.removeEventListener("loadedmetadata", enforceTrim);
      video.removeEventListener("seeking", enforceTrim);
      video.removeEventListener("timeupdate", stopAtTrimEnd);
    };
  }, [src, trimStart, trimEnd, attempt]);

  return (
    <div className="post-video-shell" ref={shellRef}>
      <video
        ref={videoRef}
        controls
        autoPlay={autoPlay}
        playsInline
        muted={muted}
        preload="none"
        aria-label={label}
        onLoadStart={() => {
          setLoading(true);
          setFailed(false);
          if (claimFirstPlaybackNotice()) setShowFirstNotice(true);
        }}
        onWaiting={() => setLoading(true)}
        onCanPlay={() => { setLoading(false); setShowFirstNotice(false); setFailed(false); }}
        onPlay={event => {
          const currentVideo = event.currentTarget;
          if (activePostVideo && activePostVideo !== currentVideo) activePostVideo.pause();
          activePostVideo = currentVideo;
        }}
        onPlaying={() => { setLoading(false); setShowFirstNotice(false); setFailed(false); }}
        onPause={event => {
          if (activePostVideo === event.currentTarget) activePostVideo = null;
        }}
        onError={() => { setLoading(false); setShowFirstNotice(false); setFailed(true); }}
      />
      {loading && (
        <div className={showFirstNotice ? "media-loading-overlay" : "media-loading-overlay media-loading-subtle"} role="status" aria-label="Video buffering">
          <span className="media-loading-spinner" />
          {showFirstNotice && <span><strong>Getting your post ready…</strong><small>First playback may take a little longer while your media loads.</small></span>}
        </div>
      )}
      {failed && (
        <div className="media-loading-overlay media-loading-error" role="alert">
          <strong>This post couldn't load.</strong>
          <button type="button" onClick={() => setAttempt(value => value + 1)}>Try again</button>
        </div>
      )}
    </div>
  );
}

type ReposterProfile = { id: string; username: string | null; full_name: string | null; avatar_url: string | null };

function RepostersDisplay({ kind, itemId, count, className = "" }: {
  kind: "post" | "reel"; itemId: string; count: number; className?: string;
}) {
  const [reposters, setReposters] = useState<ReposterProfile[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [dismissed, setDismissed] = useState(false);
  const swipeStartX = useRef<number | null>(null);
  const suppressNextClick = useRef(false);

  useEffect(() => { setDismissed(false); }, [kind, itemId]);

  useEffect(() => {
    let active = true;
    async function loadReposters() {
      if (!itemId || count <= 0) {
        setReposters([]);
        return;
      }
      setLoading(true);
      setLoadError("");
      try {
        const column = kind === "post" ? "post_id" : "reel_id";
        const table = kind === "post" ? "post_reposts" : "reel_reposts";
        const { data: rows, error: repostError } = await supabase
          .from(table)
          .select("user_id, created_at")
          .eq(column, itemId)
          .order("created_at", { ascending: false });
        if (repostError) throw repostError;
        const userIds = [...new Set((rows ?? []).map(row => row.user_id))];
        if (!userIds.length) {
          if (active) setReposters([]);
          return;
        }
        const { data: profiles, error: profileError } = await supabase
          .from("profiles")
          .select("id, username, full_name, avatar_url")
          .in("id", userIds);
        if (profileError) throw profileError;
        const byId = new Map((profiles ?? []).map(profile => [profile.id, profile]));
        const ordered = userIds.map(id => byId.get(id)).filter((profile): profile is NonNullable<typeof profile> => Boolean(profile));
        if (active) setReposters(ordered);
      } catch (error) {
        console.warn("Passogram reposters could not be loaded:", error);
        if (active) setLoadError("Reposters couldn't load right now.");
      } finally {
        if (active) setLoading(false);
      }
    }
    void loadReposters();
    return () => { active = false; };
  }, [kind, itemId, count]);

  if (count <= 0) return null;
  const visible = reposters.slice(0, 3);
  const avatarContent = (profile: ReposterProfile) => {
    const initials = (profile.full_name?.trim() || profile.username || "?").replace(/^@/, "").slice(0, 1).toUpperCase();
    return <span className="reposter-pin-frame"><span className="reposter-pin-inner">
      {profile.avatar_url ? <img src={profile.avatar_url} alt="" loading="lazy" /> : <span>{initials}</span>}
    </span></span>;
  };

  return (
    <>
      {!dismissed && <button type="button" className={`reposters-preview ${className}`} onPointerDown={event => { swipeStartX.current = event.clientX; }} onPointerUp={event => { if (swipeStartX.current !== null && Math.abs(event.clientX - swipeStartX.current) > 38) { suppressNextClick.current = true; setDismissed(true); } swipeStartX.current = null; }} onPointerCancel={() => { swipeStartX.current = null; }} onClick={() => { if (suppressNextClick.current) { suppressNextClick.current = false; return; } setOpen(true); }} aria-label={`View ${count} people who reposted this ${kind}. Swipe sideways to hide.`} title="Swipe sideways to hide">
        <span className="reposters-avatars">
          {visible[0] && avatarContent(visible[0])}
          <span className="reposters-mark-badge"><Repeat2 size={14} aria-hidden="true" /></span>
        </span>
      </button>}
      {open && createPortal(
        <div className="reposters-backdrop" onClick={() => setOpen(false)}>
          <section className="reposters-sheet" role="dialog" aria-modal="true" aria-label="People who reposted" onClick={event => event.stopPropagation()}>
            <div className="reposters-sheet-heading">
              <div><span className="section-kicker">PASSOGRAM</span><h2>Reposted by <span>{count}</span></h2></div>
              <button type="button" className="reposters-close" onClick={() => setOpen(false)} aria-label="Close reposters">×</button>
            </div>
            <div className="reposters-list">
              {loading && !reposters.length ? <p className="reposters-empty">Loading people…</p> :
                loadError ? <p className="reposters-empty">{loadError}</p> :
                reposters.length ? reposters.map(profile => (
                  <div className="reposters-person" key={profile.id}>
                    {avatarContent(profile)}
                    <span><strong>{profile.full_name || profile.username || "Passogram user"}</strong><small>@{(profile.username || "passogram").replace(/^@/, "")}</small></span>
                    <Repeat2 size={15} aria-hidden="true" />
                  </div>
                )) : <p className="reposters-empty">No reposters to show yet.</p>}
            </div>
          </section>
        </div>,
        document.body
      )}
    </>
  );
}

function CaptionPreview({ caption, className = "" }: { caption: string; className?: string }) {
  const [expanded, setExpanded] = useState(false);
  const canExpand = caption.trim().length > 100;
  return (
    <div className={`caption-preview ${className}`}>
      <p className={expanded ? "caption-preview-text is-expanded" : "caption-preview-text"}>{caption}</p>
      {canExpand && (
        <button
          type="button"
          className="caption-preview-toggle"
          onClick={() => setExpanded(value => !value)}
          aria-expanded={expanded}
        >
          {expanded ? "less" : "…more"}
        </button>
      )}
    </div>
  );
}

function ReelsScreen({ reels, creatorProfiles, onStartSpotlight, selectedReelId, onClose }: { reels: SharedMediaItem[]; creatorProfiles: Record<string, { username: string | null; full_name: string | null; avatar_url: string | null }>; onStartSpotlight: (sourceUrl: string, sourceName: string, caption: string) => void; selectedReelId?: string; onClose?: () => void }) {
  const [reelIndex, setReelIndex] = useState(0);
  const [transitionPhase, setTransitionPhase] = useState<"idle" | "exit" | "enter">("idle");
  const [transitionDirection, setTransitionDirection] = useState<"up" | "down">("up");
  const transitionTimer = useRef<number | null>(null);
  const pointerStartY = useRef<number | null>(null);
  const lastReelNavigationAt = useRef(0);
  const currentReel = (selectedReelId ? reels.find(item => item.id === selectedReelId) : reels[reelIndex]) ?? null;
  const activeReelId = currentReel?.id ?? "demo-reel-001";
  const reelTrimStart = Math.max(0, currentReel?.trim_start ?? 0);
  const reelTrimEnd = currentReel?.trim_end ?? null;

  useEffect(() => {
    setReelIndex(index => Math.min(index, Math.max(0, reels.length - 1)));
  }, [reels.length]);

  function navigateReel(direction: -1 | 1) {
    if (selectedReelId || reels.length < 2 || transitionPhase !== "idle") return;
    const nextIndex = Math.max(0, Math.min(reels.length - 1, reelIndex + direction));
    if (nextIndex === reelIndex) return;
    const now = Date.now();
    if (now - lastReelNavigationAt.current < 720) return;
    lastReelNavigationAt.current = now;
    // Warm only the immediately upcoming Reel while the current one exits.
    const nextReel = reels[nextIndex];
    if (nextReel) void getSharedMediaPlaybackUrl(nextReel).catch(error => {
      console.warn("Passogram could not prewarm the next Reel:", error);
    });
    setTransitionDirection(direction > 0 ? "up" : "down");
    setTransitionPhase("exit");
    videoRef.current?.pause();
    transitionTimer.current = window.setTimeout(() => {
      setReelIndex(nextIndex);
      setTransitionPhase("enter");
      transitionTimer.current = window.setTimeout(() => {
        setTransitionPhase("idle");
        transitionTimer.current = null;
      }, 560);
    }, 220);
  }

  useEffect(() => () => {
    if (transitionTimer.current !== null) window.clearTimeout(transitionTimer.current);
  }, []);

  function handleReelWheel(event: React.WheelEvent<HTMLElement>) {
    if (Math.abs(event.deltaY) < 24) return;
    navigateReel(event.deltaY > 0 ? 1 : -1);
  }

  function handleReelPointerDown(event: React.PointerEvent<HTMLElement>) {
    if (!event.isPrimary) return;
    pointerStartY.current = event.clientY;
  }

  function handleReelPointerUp(event: React.PointerEvent<HTMLElement>) {
    if (pointerStartY.current === null || !event.isPrimary) return;
    const distance = pointerStartY.current - event.clientY;
    pointerStartY.current = null;
    if (Math.abs(distance) > 42) navigateReel(distance > 0 ? 1 : -1);
  }

  function handleReelPointerCancel() {
    pointerStartY.current = null;
  }
  const [resolvedReelSource, setResolvedReelSource] = useState("");
  useEffect(() => {
    let active = true;
    setResolvedReelSource("");
    if (!currentReel) return () => { active = false; };
    if (currentReel.mediaUrl) {
      setResolvedReelSource(currentReel.mediaUrl);
      return () => { active = false; };
    }
    void (async () => {
      const viewerId = await getOrCreatePassogramUserId();
      const isLegacyOwnedReel = currentReel.owner_id === viewerId
        && currentReel.media_mime_type.startsWith("video/")
        && currentReel.processing_status === "ready"
        && !currentReel.playback_variants?.hls_path
        && !currentReel.media_path.startsWith("mux://");
      return isLegacyOwnedReel
        ? migrateLegacyReelToMux(currentReel)
        : getSharedMediaPlaybackUrl(currentReel);
    })().then(url => {
      if (active) setResolvedReelSource(url);
    }).catch(error => {
      console.warn("Passogram could not prepare the selected Reel:", error);
      if (active) setResolvedReelSource("");
    });
    return () => { active = false; };
  }, [currentReel?.id, currentReel?.mediaUrl]);
  const reelSource = currentReel ? resolvedReelSource : "https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4";
  const reelCaption = currentReel?.caption || "";
  const reelCreator = currentReel ? creatorProfiles[currentReel.owner_id] : null;
  const reelUsername = reelCreator?.username ? "@" + reelCreator.username : "@passogram";
  const reelDisplayName = reelCreator?.full_name || "Passogram";
  const reelAvatar = reelCreator?.avatar_url || null;
  const [playing, setPlaying] = useState(true);
  const [buffering, setBuffering] = useState(false);
  const [showFirstPlaybackNotice, setShowFirstPlaybackNotice] = useState(false);
  const [heartBurst, setHeartBurst] = useState<{ x: number; y: number; key: number } | null>(null);
  const [liked, setLiked] = useState(false);
  const [likeCount, setLikeCount] = useState(0);
  const [likeBusy, setLikeBusy] = useState(false);
  const [likeError, setLikeError] = useState("");
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [reelComments, setReelComments] = useState<Comment[]>([]);
  const [reelCommentCount, setReelCommentCount] = useState(0);
  const [commentsLoading, setCommentsLoading] = useState(false);
  const [commentDraft, setCommentDraft] = useState("");
  const [commentUserId, setCommentUserId] = useState<string | null>(null);
  const [commentSending, setCommentSending] = useState(false);
  const [commentError, setCommentError] = useState("");
  const [saved, setSaved] = useState(false);
  const [saveBusy, setSaveBusy] = useState(true);
  const [saveError, setSaveError] = useState("");
  const [reposted, setReposted] = useState(false);
  const [repostCount, setRepostCount] = useState(0);
  const [repostBusy, setRepostBusy] = useState(false);
  const [repostError, setRepostError] = useState("");
  const [muted, setMuted] = useState(false);
  const autoPlayAttempted = useRef(false);
  const [speed, setSpeed] = useState("1");
  const [progress, setProgress] = useState(0);
  const [duration, setDuration] = useState(0);
  const [spotlightOpen, setSpotlightOpen] = useState(false);
  const [spotlightId, setSpotlightId] = useState<string | null>(null);
  const [spotlightExpiresAt, setSpotlightExpiresAt] = useState<string | null>(null);
  const [spotlightBusy, setSpotlightBusy] = useState(false);
  const [spotlightError, setSpotlightError] = useState("");
  const videoRef = useMemo(() => ({ current: null as HTMLVideoElement | null }), []);
  const videoTapTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (videoRef.current) videoRef.current.playbackRate = Number(speed);
  }, [speed, videoRef]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !reelSource) return;
    autoPlayAttempted.current = false;
    let hls: Hls | null = null;
    const isHls = reelSource.includes(".m3u8") || reelSource.includes("stream.mux.com");
    if (isHls && Hls.isSupported()) {
      hls = new Hls({
        enableWorker: true,
        lowLatencyMode: false,
        backBufferLength: 30,
        maxBufferLength: 20,
        maxMaxBufferLength: 40
      });
      hls.attachMedia(video);
      hls.on(Hls.Events.MEDIA_ATTACHED, () => hls?.loadSource(reelSource));
      hls.on(Hls.Events.ERROR, (_event, data) => {
        if (!data.fatal || !hls) return;
        if (data.type === Hls.ErrorTypes.NETWORK_ERROR) hls.startLoad();
        else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) hls.recoverMediaError();
        else { hls.destroy(); hls = null; setBuffering(false); }
      });
    } else {
      video.src = reelSource;
    }
    return () => {
      if (hls) hls.destroy();
      video.pause();
      video.removeAttribute("src");
      video.load();
    };
  }, [reelSource, activeReelId]);

  useEffect(() => () => {
    if (videoTapTimer.current) clearTimeout(videoTapTimer.current);
  }, [activeReelId]);

  useEffect(() => {
    let active = true;
    async function loadReelLikes() {
      try {
        const userId = await getOrCreatePassogramUserId();
        const { data, error } = await supabase
          .from("reel_likes")
          .select("user_id")
           .eq("reel_id", activeReelId);
        if (error) throw error;
        if (active) {
          const rows = data ?? [];
          setLikeCount(rows.length);
          setLiked(rows.some(row => row.user_id === userId));
        }
      } catch (error) {
        console.error("Passogram could not load Reel likes:", error);
        if (active) setLikeError("Likes couldn't load. Please refresh and try again.");
      }
    }
    void loadReelLikes();
    return () => { active = false; };
  }, [activeReelId]);

  useEffect(() => {
    let active = true;
    async function loadReelCommentCount() {
      try {
        const { count, error } = await supabase.from("comments")
          .select("id", { count: "exact", head: true })
          .eq("post_id", activeReelId);
        if (error) throw error;
        if (active) setReelCommentCount(count ?? 0);
      } catch (error) {
        console.error("Passogram could not load Reel comment count:", error);
      }
    }
    void loadReelCommentCount();
    return () => { active = false; };
  }, [activeReelId]);

  useEffect(() => {
    let active = true;
    async function loadReelReposts() {
      try {
        const userId = await getOrCreatePassogramUserId();
        const { data, error } = await supabase
          .from("reel_reposts")
          .select("user_id")
          .eq("reel_id", activeReelId);
        if (error) throw error;
        if (active) {
          const rows = data ?? [];
          setRepostCount(rows.length);
          setReposted(rows.some(row => row.user_id === userId));
        }
      } catch (error) {
        console.error("Passogram could not load Reel reposts:", error);
        if (active) setRepostError("Reposts couldn't load. Please refresh and try again.");
      }
    }
    void loadReelReposts();
    return () => { active = false; };
  }, [activeReelId]);

  useEffect(() => {
    let active = true;
    async function loadReelSave() {
      try {
        const userId = await getOrCreatePassogramUserId();
        const { data, error } = await supabase
          .from("reel_saves")
          .select("reel_id")
          .eq("reel_id", activeReelId)
          .eq("user_id", userId)
          .maybeSingle();
        if (error) throw error;
        if (active) setSaved(Boolean(data));
      } catch (error) {
        console.error("Passogram could not load this Reel save:", error);
        if (active) setSaveError("Saved status couldn't load. Please refresh and try again.");
      } finally {
        if (active) setSaveBusy(false);
      }
    }
    void loadReelSave();
    return () => { active = false; };
  }, [activeReelId]);

  async function publishReelSpotlight() {
    if (spotlightBusy || spotlightId) return;
    setSpotlightBusy(true);
    setSpotlightError("");
    try {
      const userId = await getOrCreatePassogramUserId();
      const { data, error } = await supabase
        .from("reel_spotlights")
        .insert({ reel_id: activeReelId, user_id: userId })
        .select("id, expires_at")
        .single();
      if (error) throw error;
      setSpotlightId(data.id);
      setSpotlightExpiresAt(data.expires_at);
    } catch (error) {
      console.error("Passogram could not publish this Reel to Spotlight:", error);
      setSpotlightError("Spotlight couldn't be published. Please try again.");
    } finally {
      setSpotlightBusy(false);
    }
  }

  async function removeReelSpotlight() {
    if (!spotlightId || spotlightBusy) return;
    setSpotlightBusy(true);
    setSpotlightError("");
    try {
      const { error } = await supabase
        .from("reel_spotlights")
        .delete()
        .eq("id", spotlightId);
      if (error) throw error;
      setSpotlightId(null);
      setSpotlightExpiresAt(null);
    } catch (error) {
      console.error("Passogram could not remove this Reel Spotlight:", error);
      setSpotlightError("Spotlight couldn't be removed. Please try again.");
    } finally {
      setSpotlightBusy(false);
    }
  }

  async function toggleReelSave() {
    if (saveBusy) return;
    setSaveBusy(true);
    setSaveError("");
    try {
      const userId = await getOrCreatePassogramUserId();
      if (saved) {
        const { error } = await supabase
          .from("reel_saves")
          .delete()
          .eq("reel_id", activeReelId)
          .eq("user_id", userId);
        if (error) throw error;
        setSaved(false);
      } else {
        const { error } = await supabase
          .from("reel_saves")
          .insert({ reel_id: activeReelId, user_id: userId });
        if (error) throw error;
        setSaved(true);
      }
    } catch (error) {
      console.error("Passogram could not save this Reel:", error);
      setSaveError("Save couldn't be updated. Please try again.");
    } finally {
      setSaveBusy(false);
    }
  }

  async function toggleReelRepost() {
    if (repostBusy) return;
    setRepostBusy(true);
    setRepostError("");
    try {
      const userId = await getOrCreatePassogramUserId();
      if (reposted) {
        const { error } = await supabase
          .from("reel_reposts")
          .delete()
          .eq("reel_id", activeReelId)
          .eq("user_id", userId);
        if (error) throw error;
        setReposted(false);
        setRepostCount(count => Math.max(0, count - 1));
      } else {
        const { error } = await supabase
          .from("reel_reposts")
          .insert({ reel_id: activeReelId, user_id: userId });
        if (error) throw error;
        setReposted(true);
        setRepostCount(count => count + 1);
      }
    } catch (error) {
      console.error("Passogram could not save this Reel repost:", error);
      setRepostError("Repost couldn't be saved. Please try again.");
    } finally {
      setRepostBusy(false);
    }
  }

  async function toggleReelLike() {
    if (likeBusy) return;
    setLikeBusy(true);
    setLikeError("");
    try {
      const userId = await getOrCreatePassogramUserId();
      if (liked) {
        const { error } = await supabase
          .from("reel_likes")
          .delete()
          .eq("reel_id", activeReelId)
          .eq("user_id", userId);
        if (error) throw error;
        setLiked(false);
        setLikeCount(count => Math.max(0, count - 1));
      } else {
        const { error } = await supabase
          .from("reel_likes")
          .insert({ reel_id: activeReelId, user_id: userId });
        if (error) throw error;
        setLiked(true);
        setLikeCount(count => count + 1);
      }
    } catch (error) {
      console.error("Passogram could not save this Reel like:", error);
      setLikeError("Like couldn't be saved. Please try again.");
    } finally {
      setLikeBusy(false);
    }
  }

  async function openReelComments() {
    setCommentsOpen(true);
    setCommentsLoading(true);
    setCommentError("");
    try {
      const userId = await getOrCreatePassogramUserId();
      setCommentUserId(userId);
      const { data, error } = await supabase
        .from("comments")
        .select("id, post_id, user_id, parent_id, content, created_at")
        .eq("post_id", activeReelId)
        .order("created_at", { ascending: true });
      if (error) throw error;
      setReelComments((data ?? []) as Comment[]);
      setReelCommentCount((data ?? []).length);
    } catch (error) {
      console.error("Passogram could not load Reel comments:", error);
      setCommentError("Comments couldn't load. Please try again.");
    } finally {
      setCommentsLoading(false);
    }
  }

  async function submitReelComment(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const content = commentDraft.trim();
    if (!content || commentSending) return;
    setCommentSending(true);
    setCommentError("");
    try {
      const userId = commentUserId ?? await getOrCreatePassogramUserId();
      setCommentUserId(userId);
      const { data, error } = await supabase
        .from("comments")
        .insert({ post_id: activeReelId, user_id: userId, content })
        .select("id, post_id, user_id, parent_id, content, created_at")
        .single();
      if (error) throw error;
      setReelComments(current => [...current, data as Comment]);
      setReelCommentCount(count => count + 1);
      setCommentDraft("");
    } catch (error) {
      console.error("Passogram could not save Reel comment:", error);
      setCommentError("Your comment couldn't be posted. Please try again.");
    } finally {
      setCommentSending(false);
    }
  }

  async function toggleReelSound() {
    const video = videoRef.current;
    if (!video) return;
    if (!muted) {
      video.muted = true;
      setMuted(true);
      return;
    }
    video.muted = false;
    setMuted(false);
    try {
      await video.play();
      setPlaying(true);
    } catch {
      video.muted = true;
      setMuted(true);
      setPlaying(false);
    }
  }

  function handleReelCanPlay() {
    setBuffering(false);
    const video = videoRef.current;
    if (!video || autoPlayAttempted.current) return;
    autoPlayAttempted.current = true;
    void video.play().then(() => setPlaying(true)).catch(() => {
      video.muted = true;
      setMuted(true);
      void video.play().then(() => setPlaying(true)).catch(() => setPlaying(false));
    });
  }

  function togglePlayback() {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      void video.play().then(() => setPlaying(true)).catch(() => setPlaying(false));
    } else {
      video.pause();
      setPlaying(false);
    }
  }

  function handleReelVideoTap(event: React.MouseEvent<HTMLVideoElement>) {
    const bounds = event.currentTarget.getBoundingClientRect();
    const point = { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
    if (videoTapTimer.current) {
      clearTimeout(videoTapTimer.current);
      videoTapTimer.current = null;
      setHeartBurst(current => ({ ...point, key: (current?.key ?? 0) + 1 }));
      void toggleReelLike();
      return;
    }
    videoTapTimer.current = setTimeout(() => {
      videoTapTimer.current = null;
      togglePlayback();
    }, 260);
  }

  function seek(value: number) {
    const video = videoRef.current;
    if (!video || !Number.isFinite(video.duration)) return;
    const start = Math.min(reelTrimStart, Math.max(0, video.duration - 0.05));
    const end = reelTrimEnd != null && reelTrimEnd > start ? Math.min(reelTrimEnd, video.duration) : video.duration;
    const relative = Math.max(0, Math.min(value, Math.max(0, end - start)));
    video.currentTime = start + relative;
    setProgress(relative);
  }

  async function shareReel() {
    const data = { title: "Passogram Reel", text: "Watch this Reel on Passogram", url: window.location.href };
    try {
      const nativeShare = Reflect.get(navigator, "share");
      if (typeof nativeShare === "function") await nativeShare.call(navigator, data);
      else if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(data.url);
    } catch (error) {
      if (!(error instanceof Error && error.name === "AbortError")) console.error("Reel share failed:", error);
    }
  }

  return (
    <section className={`reels-screen reel-transition-${transitionPhase} reel-transition-${transitionDirection}`} aria-label="Reels" onWheel={handleReelWheel} onPointerDown={handleReelPointerDown} onPointerUp={handleReelPointerUp} onPointerCancel={handleReelPointerCancel}>
      <video
        ref={node => { videoRef.current = node; }}
        className="reel-video"
        autoPlay
        preload="auto"
        muted={muted}
        loop
        playsInline
        onLoadStart={() => { setBuffering(true); if (claimFirstPlaybackNotice()) setShowFirstPlaybackNotice(true); }}
        onPlay={() => { setPlaying(true); setBuffering(false); setShowFirstPlaybackNotice(false); }}
        onPlaying={() => { setBuffering(false); setShowFirstPlaybackNotice(false); }}
        onWaiting={() => setBuffering(true)}
        onCanPlay={handleReelCanPlay}
        onPause={() => setPlaying(false)}
        onTimeUpdate={event => {
          const video = event.currentTarget;
          const start = Math.min(reelTrimStart, Math.max(0, video.duration - 0.05));
          const end = reelTrimEnd != null && reelTrimEnd > start ? Math.min(reelTrimEnd, video.duration) : video.duration;
          if (Number.isFinite(end) && end > start && video.currentTime >= end - 0.04) {
            video.currentTime = start;
            setProgress(0);
          } else setProgress(Math.max(0, video.currentTime - start));
        }}
        onLoadedMetadata={event => {
          const video = event.currentTarget;
          const start = Math.min(reelTrimStart, Math.max(0, video.duration - 0.05));
          const end = reelTrimEnd != null && reelTrimEnd > start ? Math.min(reelTrimEnd, video.duration) : video.duration;
          if (video.currentTime < start || video.currentTime >= end) video.currentTime = start;
          setDuration(Math.max(0.1, end - start));
          setProgress(0);
        }}
        onSeeking={event => {
          const video = event.currentTarget;
          const start = Math.min(reelTrimStart, Math.max(0, video.duration - 0.05));
          const end = reelTrimEnd != null && reelTrimEnd > start ? Math.min(reelTrimEnd, video.duration) : video.duration;
          if (video.currentTime < start) video.currentTime = start;
          else if (video.currentTime > end) video.currentTime = end;
        }}
        onClick={handleReelVideoTap}
        aria-label="Reel video. Tap to pause or resume; double-tap to like."
      />
      {heartBurst && <div key={heartBurst.key} className="reel-heart-burst" style={{ left: heartBurst.x, top: heartBurst.y }} aria-hidden="true"><span className="reel-galaxy-heart">♥</span><i>✦</i><b>✧</b></div>}
      {buffering && <div className={showFirstPlaybackNotice ? "reel-buffering reel-buffering-intro" : "reel-buffering"} role="status" aria-label="Loading Reel"><span />{showFirstPlaybackNotice && <strong>Getting your Reel ready…</strong>}{showFirstPlaybackNotice && <small>First playback may take a little longer while your media loads.</small>}</div>}
      {!playing && !buffering && <button className="reel-play-indicator" type="button" onClick={togglePlayback} aria-label="Resume Reel">▶</button>}
      <div className="reel-topbar">
        {onClose && <button type="button" className="reel-collection-back" onClick={onClose} aria-label="Back to collection"><ArrowLeft size={21}/></button>}
        <span className="reel-heading">{onClose ? "Reel" : "Reels"}</span>
        <button className="reel-speed" type="button" onClick={() => setSpeed(current => current === "1" ? "1.5" : current === "1.5" ? "2" : current === "2" ? "0.5" : "1")} aria-label={`Playback speed ${speed} times. Tap to change.`}><Gauge size={16} /> {speed}×</button>
      </div>
      <div className="reel-gradient" />
      <div className="reel-details">
        <div className="reel-creator">
          {reelAvatar ? <img className="avatar avatar-photo reel-creator-avatar" src={reelAvatar} alt="" /> : <Avatar profile={{ initials: (reelDisplayName[0] || "P").toUpperCase(), tone: "violet" }} />}
          <span className="reel-creator-identity"><strong>{reelUsername}</strong><small>{reelDisplayName}</small></span>
          <span className="reel-follow-label">• For You</span>
        </div>
        {reelCaption && <CaptionPreview caption={reelCaption} className="reel-caption" />}
        <div className="reel-audio"><span className="reel-disc">♫</span><span>{currentReel?.selected_track || "Original audio · Passogram"}</span></div>
        <RepostersDisplay kind="reel" itemId={activeReelId} count={repostCount} className="reel-reposters reel-reposters-float" />
      </div>
      <div className="reel-actions" aria-label="Reel actions">
        <button type="button" className={liked ? "reel-action is-liked" : "reel-action"} onClick={() => void toggleReelLike()} disabled={likeBusy} aria-pressed={liked} aria-label={liked ? "Unlike Reel" : "Like Reel"}><Heart fill={liked ? "currentColor" : "none"} /><small>{likeCount > 0 ? likeCount : "Like"}</small></button>
        <button type="button" className="reel-action" onClick={() => void openReelComments()} aria-label="Comment on Reel"><MessageCircle /><small>{reelCommentCount > 0 ? reelCommentCount : "Comment"}</small></button>
        <button type="button" className={reposted ? "reel-action is-active" : "reel-action"} onClick={() => void toggleReelRepost()} disabled={repostBusy} aria-pressed={reposted} aria-label={reposted ? "Undo repost" : "Repost Reel"}><Repeat2 /><small>{repostCount > 0 ? repostCount : "Repost"}</small></button>
        <button type="button" className="reel-action" onClick={shareReel} aria-label="Share Reel"><Send /><small>Share</small></button>
        <button type="button" className={saved ? "reel-action is-active" : "reel-action"} onClick={() => void toggleReelSave()} disabled={saveBusy} aria-pressed={saved} aria-label={saved ? "Remove Reel from Saved" : "Save Reel"}><Bookmark fill={saved ? "currentColor" : "none"} /><small>{saved ? "Saved" : "Save"}</small></button>
        <button type="button" className="reel-action spotlight-orb" onClick={() => onStartSpotlight(reelSource, currentReel?.media_name || "passogram-reel.mp4", reelCaption)} aria-label="Add Reel as Spotlight"><span><Star fill="currentColor" /></span><small>Spotlight</small></button>
        <button type="button" className={`reel-action reel-sound ${muted ? "is-muted" : "is-unmuted"}`} onClick={() => void toggleReelSound()} aria-label={muted ? "Turn sound on" : "Mute Reel"} aria-pressed={muted}><span className="reel-sound-icon">{muted ? <Flame /> : <Volume2 />}</span><small>{muted ? "Sound off" : "Sound on"}</small></button>
        {(likeError || repostError || saveError) && <small className="reel-feedback" role="status">{likeError || repostError || saveError}</small>}
      </div>
      <div className="reel-progress-wrap">
        <input aria-label="Reel playback position" type="range" min="0" max={duration || 1} step="0.1" value={Math.min(progress, duration || 1)} onChange={event => seek(Number(event.target.value))} className="reel-progress" />
      </div>
      {commentsOpen && createPortal(
        <div className="comments-backdrop" onClick={() => setCommentsOpen(false)}>
          <section className="comments-sheet reel-comments-sheet" onClick={event => event.stopPropagation()} aria-label="Reel comments">
            <div className="comments-sheet-heading">
              <div><span className="section-kicker">THE CONVERSATION</span><h2>Comments <span className="reel-comment-total">{reelCommentCount}</span></h2></div>
              <button className="comments-close" type="button" aria-label="Close comments" onClick={() => setCommentsOpen(false)}>×</button>
            </div>
            <div className="comments-list">
              {commentsLoading ? <p className="comments-status">Loading comments…</p> :
                reelComments.length === 0 ? <p className="comments-status">No comments yet. Start the conversation.</p> :
                reelComments.map(comment => (
                  <div className="comment-thread" key={comment.id}>
                    <div className="comment-row">
                      <Avatar profile={{ initials: comment.user_id === commentUserId ? "Y" : "P", tone: comment.user_id === commentUserId ? "violet" : "plum" }} />
                      <div className="comment-copy">
                        <strong>{comment.user_id === commentUserId ? "You" : "Passogram member"}</strong>
                        <p>{comment.content}</p>
                        <small className="comment-time">{new Date(comment.created_at).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}</small>
                      </div>
                    </div>
                  </div>
                ))}
              {commentError && <p className="comments-error" role="status">{commentError}</p>}
            </div>
            <form className="comment-composer" onSubmit={submitReelComment}>
              <input value={commentDraft} onChange={event => setCommentDraft(event.target.value)} maxLength={2000} placeholder="Add a comment…" aria-label="Write a comment" />
              <button type="submit" disabled={!commentDraft.trim() || commentSending}>{commentSending ? "Sending…" : "Post"}</button>
            </form>
          </section>
        </div>,
        document.body
      )}

      {spotlightOpen && (
        <div className="reel-modal-backdrop" onClick={() => setSpotlightOpen(false)}>
          <section className="reel-spotlight-modal" onClick={event => event.stopPropagation()}>
            <button className="comments-close" type="button" onClick={() => setSpotlightOpen(false)} aria-label="Close Spotlight preview">×</button>
            <span className="spotlight-modal-star">⭐</span>
            <h2>{spotlightId ? "Spotlight is live" : "Review your Spotlight"}</h2>
            <p>{spotlightId ? "Your Reel is visible in Spotlight and will expire automatically after 24 hours." : "Review this Reel before publishing. Once live, it will be visible in Spotlight for 24 hours."}</p>
            {spotlightExpiresAt && <p className="spotlight-expiry">Expires {new Date(spotlightExpiresAt).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}</p>}
            {spotlightError && <p className="comments-error" role="status">{spotlightError}</p>}
            {spotlightId ? (
              <button type="button" className="follow-button" onClick={() => void removeReelSpotlight()} disabled={spotlightBusy}>{spotlightBusy ? "Please wait…" : "Remove Spotlight"}</button>
            ) : (
              <button type="button" className="follow-button" onClick={() => void publishReelSpotlight()} disabled={spotlightBusy}>{spotlightBusy ? "Publishing…" : "Publish Spotlight"}</button>
            )}
          </section>
        </div>
      )}
    </section>
  );
}


const THOUGHT_FONT_STYLES = [
  { id: "elegant-serif", label: "Elegant Serif", family: '"Iowan Old Style", "Palatino Linotype", Georgia, serif' },
  { id: "modern-sans", label: "Modern Sans", family: 'Inter, "Helvetica Neue", Arial, sans-serif' },
  { id: "handwritten", label: "Handwritten", family: '"Brush Script MT", "Segoe Script", cursive' },
  { id: "classic", label: "Classic", family: 'Georgia, "Times New Roman", serif' },
  { id: "minimal", label: "Minimal", family: '"Avenir Next", "Helvetica Neue", Arial, sans-serif' }
] as const;
const THOUGHT_COLOURS = ["#17172B","#242044","#33265F","#49327A","#67439A","#8755B5","#A76AC6","#C17BBE","#7D355D","#A84665","#C95C67","#E27B65","#D88C55","#E9B56B","#F0D58B","#F5E9C9","#FFFFFF","#E8EAF0","#BFC8D8","#8294AA","#52677F","#34566D","#397C82","#5D9B87","#8EAD79","#B7C98C","#D6DDAA","#353535","#242424","#101010"] as const;
function thoughtFontFamily(style: string) {
  if (style === "normal") return THOUGHT_FONT_STYLES[3].family;
  if (style === "italic") return THOUGHT_FONT_STYLES[0].family;
  return THOUGHT_FONT_STYLES.find(font => font.id === style)?.family || THOUGHT_FONT_STYLES[3].family;
}

function MessagesScreen({ onOpenProfile, ownProfileName, ownProfileHandle, ownProfileBio, ownProfileAvatarUrl, startMessageUserId, onStartMessageHandled }: { onOpenProfile: (person: ChatPerson) => void; ownProfileName: string; ownProfileHandle: string; ownProfileBio: string; ownProfileAvatarUrl: string | null; startMessageUserId: string | null; onStartMessageHandled: () => void }) {
  const ownProfile: Profile = { ...profiles[0], name: ownProfileName, handle: ownProfileHandle, initials: ownProfileName.trim().charAt(0).toUpperCase() || "Y", bio: ownProfileBio, avatarUrl: ownProfileAvatarUrl };
  const [activeChat, setActiveChat] = useState<{ person: ChatPerson; preview?: string; hasHistory: boolean } | null>(null);
  const [groupsOpen, setGroupsOpen] = useState(false);
  const [initialGroupId, setInitialGroupId] = useState<string | null>(() => { try { return sessionStorage.getItem("passogram:open-group-id:v1"); } catch { return null; } });
  useEffect(() => { if (!initialGroupId) return; try { sessionStorage.removeItem("passogram:open-group-id:v1"); } catch { /* optional navigation handoff */ } setGroupsOpen(true); }, [initialGroupId]);
  useEffect(() => {
    const connection = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
    if (connection?.saveData || connection?.effectiveType === "2g" || connection?.effectiveType === "slow-2g") return;
    const idleWindow = window as Window & {
      requestIdleCallback?: (callback: () => void, options?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (idleWindow.requestIdleCallback) {
      const idleId = idleWindow.requestIdleCallback(() => { void import("./GroupChats"); }, { timeout: 3500 });
      return () => idleWindow.cancelIdleCallback?.(idleId);
    }
    const timeoutId = window.setTimeout(() => { void import("./GroupChats"); }, 1800);
    return () => window.clearTimeout(timeoutId);
  }, []);
  const [newMessageOpen, setNewMessageOpen] = useState(false);
  const [thoughtOpen, setThoughtOpen] = useState(false);
  const [thoughtEditOpen, setThoughtEditOpen] = useState(false);
  const [thoughtText, setThoughtText] = useState("");
  const [songTitle, setSongTitle] = useState("");
  const [songArtist, setSongArtist] = useState("");
  const [lyrics, setLyrics] = useState("");
  const [songStart, setSongStart] = useState(0);
  const [songEnd, setSongEnd] = useState(30);
  const [musicScreenOpen, setMusicScreenOpen] = useState(false);
  const [musicSearch, setMusicSearch] = useState("");
  const [musicCategory, setMusicCategory] = useState<"Popular" | "Saved" | "Favourite Music" | "Suggested">("Popular");
  const [musicPreviewTrack, setMusicPreviewTrack] = useState<MusicTrack | null>(null);
  const [savedMusic, setSavedMusic] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem("passogram-saved-music") || "[]"); } catch { return []; } });
  const [favouriteMusic, setFavouriteMusic] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem("passogram-favourite-music") || "[]"); } catch { return []; } });
  const [thoughtBusy, setThoughtBusy] = useState(false);
  const [thoughtError, setThoughtError] = useState("");
  const [thoughtStatus, setThoughtStatus] = useState("");
  const [textColor, setTextColor] = useState("#f7fbfd");
  const [textSize, setTextSize] = useState("1.35rem");
  const [textAlign, setTextAlign] = useState<"left" | "center" | "right">("center");
  const [thoughtBackground, setThoughtBackground] = useState("#171e3a");
  const [fontStyle, setFontStyle] = useState("classic");
  const [thoughtControlOpen, setThoughtControlOpen] = useState<"font" | "background" | "colour" | "alignment" | null>(null);
  type ThoughtRecord = {
    id: string; user_id: string; content: string; song_title: string | null;
    song_artist: string | null; lyrics: string | null; song_start_seconds?: number | null; song_end_seconds?: number | null; created_at: string; expires_at: string;
    text_color: string; text_size: string; text_align: "left" | "center" | "right";
    thought_background: string; font_style: string;
  };
  const [ownThought, setOwnThought] = useState<ThoughtRecord | null>(null);
  const [sharedThoughts, setSharedThoughts] = useState<Array<{ thought: ThoughtRecord; profile: Profile }>>([]);
  const [selectedSharedThought, setSelectedSharedThought] = useState<{ thought: ThoughtRecord; profile: Profile } | null>(null);
  const [sharedThoughtLiked, setSharedThoughtLiked] = useState(false);
  const [sharedThoughtLikeBusy, setSharedThoughtLikeBusy] = useState(false);
  const [sharedThoughtReplyDraft, setSharedThoughtReplyDraft] = useState("");
  const [sharedThoughtReplyBusy, setSharedThoughtReplyBusy] = useState(false);
  const [sharedThoughtReplyError, setSharedThoughtReplyError] = useState("");
  const [sharedThoughtReactionOpen, setSharedThoughtReactionOpen] = useState(false);
  const [sharedThoughtReactionBusy, setSharedThoughtReactionBusy] = useState(false);
  const [thoughtViewerOpen, setThoughtViewerOpen] = useState(false);
  const [musicProfileOpen, setMusicProfileOpen] = useState<Profile | null>(null);
  const [thoughtLiked, setThoughtLiked] = useState(false);
  const [thoughtLikeBusy, setThoughtLikeBusy] = useState(false);
  const [thoughtReplyError, setThoughtReplyError] = useState("");
  const [thoughtReplies, setThoughtReplies] = useState<{id:string;content:string;created_at:string}[]>([]);
  const [thoughtViewsCount, setThoughtViewsCount] = useState(0);
  const [thoughtLikesCount, setThoughtLikesCount] = useState(0);
  const [thoughtViewers, setThoughtViewers] = useState<ThoughtEngagementMember[]>([]);
  const [thoughtLikers, setThoughtLikers] = useState<ThoughtEngagementMember[]>([]);
  const [thoughtEngagementPanel, setThoughtEngagementPanel] = useState<"views" | "likes" | null>(null);
  const [selectedThoughtViewer, setSelectedThoughtViewer] = useState<string | null>(null);
  const [thoughtMenuOpen, setThoughtMenuOpen] = useState(false);
  const thoughtTouchStartY = useRef<number | null>(null);

  useEffect(() => {
    let active = true;
    let channel: ReturnType<typeof supabase.channel> | null = null;
    async function refreshThoughts() {
      try {
        const userId = await getOrCreatePassogramUserId();
        const { data, error } = await supabase.from("thoughts")
          .select("id,user_id,content,song_title,song_artist,lyrics,song_start_seconds,song_end_seconds,created_at,expires_at,text_color,text_size,text_align,thought_background,font_style")
          .gt("expires_at", new Date().toISOString())
          .order("created_at", { ascending: false }).limit(100);
        if (error) throw error;
        const rows = (data ?? []) as ThoughtRecord[];
        const ownerIds = [...new Set(rows.map(row => row.user_id))];
        const { data: memberProfiles, error: profilesError } = ownerIds.length
          ? await supabase.from("profiles").select("id,username,full_name,avatar_url,bio").in("id", ownerIds)
          : { data: [], error: null };
        if (profilesError) throw profilesError;
        if (!active) return;
        const profileById = new Map((memberProfiles ?? []).map(profile => [profile.id, profile]));
        const own = rows.find(row => row.user_id === userId) ?? null;
        setOwnThought(own);
        if (own) {
          setThoughtText(own.content);
          setSongTitle(own.song_title ?? "");
          setSongArtist(own.song_artist ?? "");
          setLyrics(own.lyrics ?? "");
          setSongStart(Number(own.song_start_seconds ?? 0));
          setSongEnd(Number(own.song_end_seconds ?? 30));
          setTextColor(own.text_color ?? "#f7fbfd");
          setTextSize(own.text_size ?? "1.35rem");
          setTextAlign(own.text_align ?? "center");
          setThoughtBackground(own.thought_background ?? "#171e3a");
          setFontStyle(own.font_style ?? "classic");
        }
        setSharedThoughts(rows.filter(row => row.user_id !== userId).flatMap(thought => {
          const member = profileById.get(thought.user_id);
          if (!member) return [];
          const name = member.full_name?.trim() || member.username || "Passogram member";
          return [{
            thought,
            profile: {
              id: member.id, name, initials: name.slice(0, 1).toUpperCase(),
              tone: "violet", handle: "@" + (member.username || "member"),
              bio: member.bio ?? "", avatarUrl: member.avatar_url ?? null
            }
          }];
        }));
      } catch (error) {
        console.error("Thoughts could not load:", error);
      }
    }
    void refreshThoughts();
    void getOrCreatePassogramUserId().then(userId => {
      if (!active) return;
      channel = supabase.channel("passogram-thoughts-header-" + userId)
        .on("postgres_changes", { event: "*", schema: "public", table: "thoughts" }, () => {
          void refreshThoughts();
        }).subscribe();
    }).catch(error => console.error("Thought updates could not subscribe:", error));
    return () => {
      active = false;
      if (channel) void supabase.removeChannel(channel);
    };
  }, []);

  async function submitThought() {
    const content = thoughtText.trim().slice(0, 83);
    if (!content || thoughtBusy) return;
    setThoughtBusy(true); setThoughtError(""); setThoughtStatus("");
    try {
      const userId = await getOrCreatePassogramUserId();
      const { error: expireError } = await supabase.from("thoughts")
        .delete().eq("user_id", userId);
      if (expireError) throw expireError;
      const { data, error } = await supabase.from("thoughts").insert({
        user_id: userId, content, song_title: songTitle.trim() || null,
        song_artist: songArtist.trim() || null, lyrics: lyrics.trim() || null,
        song_start_seconds: songTitle.trim() ? songStart : null, song_end_seconds: songTitle.trim() ? songEnd : null,
        text_color: textColor, text_size: textSize, text_align: textAlign,
        thought_background: thoughtBackground, font_style: fontStyle
      }).select("id,user_id,content,song_title,song_artist,lyrics,song_start_seconds,song_end_seconds,created_at,expires_at,text_color,text_size,text_align,thought_background,font_style").single();
      if (error) throw error;
      setOwnThought(data);
      setThoughtOpen(false); setThoughtEditOpen(false);
      setThoughtStatus("Your Thought has been shared.");
    } catch (error) {
      console.error("Thought could not be published:", error);
      setThoughtError("Your Thought couldn't be shared. Please try again.");
    } finally { setThoughtBusy(false); }
  }
  async function openOwnThought() {
    if (!ownThought) { startNewThought(); return; }
    setThoughtViewerOpen(true);
    setThoughtMenuOpen(false);
    setThoughtReplyError("");
    try {
      const userId = await getOrCreatePassogramUserId();
      await supabase.from("thought_member_profiles").upsert(
        { user_id: userId, username: `member_${userId.replace(/-/g, "").slice(0, 8)}` },
        { onConflict: "user_id", ignoreDuplicates: true }
      );
      const [likesResult, viewsResult, repliesResult] = await Promise.all([
        supabase.from("thought_likes")
          .select("user_id,created_at,member:thought_member_profiles(username,avatar_url)")
          .eq("thought_id", ownThought.id).order("created_at", { ascending: false }),
        supabase.from("thought_views")
          .select("user_id,viewed_at,member:thought_member_profiles(username,avatar_url)")
          .eq("thought_id", ownThought.id).neq("user_id", userId)
          .order("viewed_at", { ascending: false }),
        supabase.from("thought_replies").select("id,content,created_at").eq("thought_id", ownThought.id).order("created_at", { ascending: true })
      ]);
      if (likesResult.error) throw likesResult.error;
      if (viewsResult.error) throw viewsResult.error;
      if (repliesResult.error) throw repliesResult.error;
      const likes = (likesResult.data ?? []) as any[];
      const views = (viewsResult.data ?? []) as any[];
      setThoughtLikers(likes.map(row => ({ user_id: row.user_id, username: row.member?.username ?? `member_${row.user_id.slice(0, 8)}`, avatar_url: row.member?.avatar_url ?? null, created_at: row.created_at })));
      setThoughtViewers(views.map(row => ({ user_id: row.user_id, username: row.member?.username ?? `member_${row.user_id.slice(0, 8)}`, avatar_url: row.member?.avatar_url ?? null, created_at: row.viewed_at, viewed_at: row.viewed_at })));
      setThoughtLikesCount(likes.length);
      setThoughtViewsCount(views.length);
      setThoughtReplies(repliesResult.data ?? []);
      setThoughtEngagementPanel(null);
      setSelectedThoughtViewer(null);
    } catch (error) {
      console.error("Thought preview engagement could not load:", error);
      setThoughtReplyError("Some Thought activity couldn't load. Please try again.");
    }
  }

  function startNewThought() {
    setThoughtText("");
    setSongTitle("");
    setSongArtist("");
    setLyrics("");
    setSongStart(0);
    setSongEnd(30);
    setMusicPreviewTrack(null);
    setMusicSearch("");
    setMusicCategory("Popular");
    setTextColor("#f7fbfd");
    setTextSize("1.35rem");
    setTextAlign("center");
    setThoughtBackground("#171e3a");
    setFontStyle("classic");
    setThoughtControlOpen(null);
    setThoughtError("");
    setThoughtReplyError("");
    setThoughtMenuOpen(false);
    setThoughtViewerOpen(false);
    setThoughtOpen(true);
  }

  function persistMusicLists(nextSaved: string[], nextFavourites: string[]) {
    setSavedMusic(nextSaved); setFavouriteMusic(nextFavourites);
    localStorage.setItem("passogram-saved-music", JSON.stringify(nextSaved));
    localStorage.setItem("passogram-favourite-music", JSON.stringify(nextFavourites));
  }
  function toggleMusicList(trackId: string, list: "saved" | "favourite") {
    if (list === "saved") {
      persistMusicLists(savedMusic.includes(trackId) ? savedMusic.filter(id => id !== trackId) : [...savedMusic, trackId], favouriteMusic);
    } else {
      persistMusicLists(savedMusic, favouriteMusic.includes(trackId) ? favouriteMusic.filter(id => id !== trackId) : [...favouriteMusic, trackId]);
    }
  }
  const visibleMusicTracks = MUSIC_TRACKS.filter(track => {
    const inCategory = musicCategory === "Popular" ? track.category === "Popular" : musicCategory === "Suggested" ? track.category === "Suggested" : musicCategory === "Saved" ? savedMusic.includes(track.id) : favouriteMusic.includes(track.id);
    return inCategory && (!musicSearch.trim() || `${track.title} ${track.artist} ${track.keywords}`.toLowerCase().includes(musicSearch.trim().toLowerCase()));
  });
  function openMusicScreen() { setMusicSearch(""); setMusicCategory("Popular"); setMusicPreviewTrack(null); setMusicScreenOpen(true); }
  function chooseMusicTrack(track: MusicTrack) { setMusicPreviewTrack(track); setSongStart(0); setSongEnd(Math.min(30, track.duration)); }
  function attachMusicTrack() {
    if (!musicPreviewTrack) return;
    setSongTitle(musicPreviewTrack.title); setSongArtist(musicPreviewTrack.artist); setLyrics("");
    setMusicPreviewTrack(null); setMusicScreenOpen(false);
  }
  function formatMusicTime(seconds: number) {
    const safe = Math.max(0, Math.floor(seconds));
    return `${Math.floor(safe / 60)}:${String(safe % 60).padStart(2, "0")}`;
  }

  async function deleteOwnThought() {
    if (!ownThought) return;
    setThoughtReplyError("");
    try {
      const { error } = await supabase.from("thoughts").delete().eq("id", ownThought.id);
      if (error) throw error;
      setOwnThought(null);
      setThoughtMenuOpen(false);
      setThoughtViewerOpen(false);
      setThoughtReplies([]);
      setThoughtLiked(false);
      setThoughtLikesCount(0);
      setThoughtViewsCount(0);
      setThoughtViewers([]);
      setThoughtLikers([]);
      setThoughtEngagementPanel(null);
      setSelectedThoughtViewer(null);
      setThoughtStatus("Your note was deleted. You can add another anytime.");
    } catch (error) {
      console.error("Thought could not be deleted:", error);
      setThoughtReplyError("Your note couldn't be deleted. Please try again.");
    }
  }

  async function openSharedThought(entry: { thought: ThoughtRecord; profile: Profile }) {
    setSelectedSharedThought(entry);
    setSharedThoughtLiked(false);
    setSharedThoughtReplyDraft("");
    setSharedThoughtReplyError("");
    setSharedThoughtReactionOpen(false);
    try {
      const userId = await getOrCreatePassogramUserId();
      const { data, error } = await supabase.from("thought_likes")
        .select("id").eq("thought_id", entry.thought.id).eq("user_id", userId).maybeSingle();
      if (error) throw error;
      setSharedThoughtLiked(Boolean(data));
    } catch (error) {
      console.error("Thought like status could not load:", error);
      setSharedThoughtReplyError("Some Thought activity couldn't load. You can still read this Thought.");
    }
  }

  async function toggleSharedThoughtLike() {
    if (!selectedSharedThought || sharedThoughtLikeBusy) return;
    setSharedThoughtLikeBusy(true);
    setSharedThoughtReplyError("");
    try {
      const userId = await getOrCreatePassogramUserId();
      if (sharedThoughtLiked) {
        const { error } = await supabase.from("thought_likes").delete()
          .eq("thought_id", selectedSharedThought.thought.id).eq("user_id", userId);
        if (error) throw error;
        setSharedThoughtLiked(false);
      } else {
        const { error } = await supabase.from("thought_likes").insert({
          thought_id: selectedSharedThought.thought.id, user_id: userId
        });
        if (error) throw error;
        setSharedThoughtLiked(true);
      }
    } catch (error) {
      console.error("Shared Thought Like could not be saved:", error);
      setSharedThoughtReplyError("Your Like couldn't be saved. Please try again.");
    } finally { setSharedThoughtLikeBusy(false); }
  }

  async function submitSharedThoughtReply(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const content = sharedThoughtReplyDraft.trim();
    if (!selectedSharedThought || !content || sharedThoughtReplyBusy) return;
    setSharedThoughtReplyBusy(true);
    setSharedThoughtReplyError("");
    try {
      const userId = await getOrCreatePassogramUserId();
      const thoughtOwnerId = selectedSharedThought.thought.user_id;
      if (!thoughtOwnerId || thoughtOwnerId === userId) {
        throw new Error("A Thought reply must be sent to another member.");
      }

      // Thought replies are private messages, not public Thought comments.
      const { data: savedMessage, error: messageError } = await supabase.from("direct_messages")
        .insert({
          sender_id: userId,
          recipient_id: thoughtOwnerId,
          body: "[[PASSOGRAM_THOUGHT_REPLY]]" + JSON.stringify({
            reply: content,
            thought: {
              content: selectedSharedThought.thought.content,
              background: selectedSharedThought.thought.thought_background,
              textColor: selectedSharedThought.thought.text_color,
              textSize: selectedSharedThought.thought.text_size,
              textAlign: selectedSharedThought.thought.text_align,
              fontStyle: selectedSharedThought.thought.font_style
            }
          })
        })
        .select("id,sender_id,recipient_id,body,created_at")
        .single();
      if (messageError || !savedMessage) throw messageError ?? new Error("The private message was not saved.");

      const profile = selectedSharedThought.profile;
      const person: ChatPerson = {
        userId: thoughtOwnerId,
        name: profile.name,
        handle: profile.handle,
        initials: profile.initials,
        tone: profile.tone,
        avatarUrl: profile.avatarUrl ?? null,
        bio: profile.bio,
        displayName: profile.name
      };
      const time = new Date(savedMessage.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      setConversations(current => {
        const existing = current.find(item => item.userId === thoughtOwnerId);
        const next: InboxConversation = {
          ...(existing || person), ...person,
          pinned: existing?.pinned ?? false,
          message: "You: " + content,
          time,
          unread: 0
        };
        return [next, ...current.filter(item => item.userId !== thoughtOwnerId)];
      });
      // Keep the sender on the Thought; the message is available in the
      // recipient's private conversation without forcing a navigation change.
      setSharedThoughtReplyDraft("");
    } catch (error) {
      console.error("Shared Thought reply could not be sent:", error);
      setSharedThoughtReplyError("Your reply couldn't be sent. Please try again.");
    } finally { setSharedThoughtReplyBusy(false); }
  }

  async function sendSharedThoughtReaction(reaction: string) {
    if (!selectedSharedThought || sharedThoughtReactionBusy) return;
    setSharedThoughtReactionBusy(true);
    setSharedThoughtReplyError("");
    try {
      const userId = await getOrCreatePassogramUserId();
      const { error } = await supabase.from("thought_replies").insert({
        thought_id: selectedSharedThought.thought.id, user_id: userId, content: reaction
      });
      if (error) throw error;
      setSharedThoughtReactionOpen(false);
    } catch (error) {
      console.error("Shared Thought reaction could not be sent:", error);
      setSharedThoughtReplyError("Your reaction couldn't be sent. Please try again.");
    } finally { setSharedThoughtReactionBusy(false); }
  }

  async function toggleThoughtLike() {
    if (!ownThought || thoughtLikeBusy) return;
    setThoughtLikeBusy(true);
    try {
      const userId = await getOrCreatePassogramUserId();
      if (thoughtLiked) {
        const { error } = await supabase.from("thought_likes").delete()
          .eq("thought_id", ownThought.id).eq("user_id", userId);
        if (error) throw error;
        setThoughtLiked(false);
        setThoughtLikesCount(count => Math.max(0, count - 1));
      } else {
        const { error } = await supabase.from("thought_likes").insert({ thought_id: ownThought.id, user_id: userId });
        if (error) throw error;
        setThoughtLiked(true);
        setThoughtLikesCount(count => count + 1);
      }
    } catch (error) {
      console.error("Thought like could not be updated:", error);
      setThoughtReplyError("Your Like couldn't be saved. Please try again.");
    } finally { setThoughtLikeBusy(false); }
  }

  const shortcuts = [
    { label: "Games", icon: Gamepad2 },
    { label: "Rooms", icon: DoorOpen },
    { label: "Education", icon: GraduationCap }
  ];
  const inboxMessageText = (body: string) => {
    const prefix = "[[PASSOGRAM_THOUGHT_REPLY]]";
    if (!body.startsWith(prefix)) return body;
    try {
      const payload = JSON.parse(body.slice(prefix.length)) as { reply?: unknown };
      return typeof payload.reply === "string" ? payload.reply : body;
    } catch { return body; }
  };
  // A conversation enters the inbox only after the first message is sent.
  type InboxConversation = ChatPerson & { pinned: boolean; message: string; time: string; unread: number };
  const [inboxOwnerId, setInboxOwnerId] = useState<string | null>(null);
  const [conversations, setConversations] = useState<InboxConversation[]>([]);
  useEffect(() => {
    let active = true;
    const loadAccountInbox = (userId: string | null) => {
      setConversations([]);
      if (!userId) return;
      try {
        const cached = JSON.parse(localStorage.getItem("passogram-inbox-conversations:" + userId) || "[]");
        if (active && Array.isArray(cached)) setConversations(cached as InboxConversation[]);
      } catch { /* The database inbox remains the source of truth. */ }
    };
    const { data: authListener } = supabase.auth.onAuthStateChange((_event, session) => {
      const userId = session?.user.id ?? null;
      setInboxOwnerId(userId);
      loadAccountInbox(userId);
    });
    void supabase.auth.getSession().then(({ data, error }) => {
      if (error) throw error;
      if (!active) return;
      const userId = data.session?.user.id ?? null;
      setInboxOwnerId(userId);
      loadAccountInbox(userId);
    }).catch(error => console.warn("Passogram inbox account could not be loaded:", error));
    return () => {
      active = false;
      authListener.subscription.unsubscribe();
    };
  }, []);
  useEffect(() => {
    if (!inboxOwnerId) return;
    try { localStorage.setItem("passogram-inbox-conversations:" + inboxOwnerId, JSON.stringify(conversations)); }
    catch (error) { console.warn("Passogram couldn't save the inbox locally:", error); }
  }, [conversations, inboxOwnerId]);

  useEffect(() => {
    if (!inboxOwnerId) {
      setConversations([]);
      return;
    }
    let active = true;
    let channel: ReturnType<typeof supabase.channel> | null = null;

    async function loadRemoteInbox() {
      const { data: authData, error: authError } = await supabase.auth.getUser();
      if (authError) throw authError;
      const userId = authData.user?.id;
      if (!userId || userId !== inboxOwnerId || !active) return;

      const { data: rows, error: messagesError } = await supabase.from("direct_messages")
        .select("id,sender_id,recipient_id,body,created_at,read_at")
        .or(`sender_id.eq.${userId},recipient_id.eq.${userId}`)
        .order("created_at", { ascending: false }).limit(300);
      if (messagesError) throw messagesError;
      if (!active) return;

      const latestByPeer = new Map<string, {
        id: string; sender_id: string; recipient_id: string;
        body: string; created_at: string; read_at: string | null;
      }>();
      for (const row of rows ?? []) {
        const peerId = row.sender_id === userId ? row.recipient_id : row.sender_id;
        if (!latestByPeer.has(peerId)) latestByPeer.set(peerId, row);
      }

      // Count only incoming messages that are still unread. Fetch in pages so
      // older unread messages are not silently omitted by the recent-message
      // preview limit above.
      const unreadByPeer = new Map<string, number>();
      const unreadPageSize = 1000;
      for (let offset = 0; active; offset += unreadPageSize) {
        const { data: unreadRows, error: unreadError } = await supabase.from("direct_messages")
          .select("sender_id")
          .eq("recipient_id", userId)
          .is("read_at", null)
          .order("created_at", { ascending: false })
          .range(offset, offset + unreadPageSize - 1);
        if (unreadError) throw unreadError;
        for (const unreadRow of unreadRows ?? []) {
          unreadByPeer.set(unreadRow.sender_id, (unreadByPeer.get(unreadRow.sender_id) ?? 0) + 1);
        }
        if (!unreadRows || unreadRows.length < unreadPageSize) break;
      }
      if (!active) return;
      const peerIds = [...latestByPeer.keys()];
      if (!peerIds.length) {
        setConversations([]);
        return;
      }
      const { data: people, error: peopleError } = await supabase.from("profiles")
        .select("id,username,full_name,avatar_url,bio")
        .in("id", peerIds);
      if (peopleError) throw peopleError;
      const { data: activityRows, error: activityError } = await supabase.rpc("get_profile_activity", { p_user_ids: peerIds });
      if (activityError) console.warn("Passogram inbox activity could not refresh:", activityError);
      if (!active) return;

      const peopleById = new Map((people ?? []).map(person => [person.id, person]));
      const activityById = new Map<string, { user_id: string; is_online: boolean; last_active_at: string | null }>(
        (activityRows ?? []).map((row: { user_id: string; is_online: boolean; last_active_at: string | null }) => [row.user_id, row] as const)
      );
      const nextConversations: InboxConversation[] = peerIds.flatMap(peerId => {
        const row = latestByPeer.get(peerId)!;
        const profile = peopleById.get(peerId);
        if (!profile) return [];
        const name = profile.full_name?.trim() || profile.username || "Passogram member";
        const handle = "@" + (profile.username || "member");
        return [{
          userId: profile.id,
          name, handle,
          initials: name.split(/\s+/).slice(0, 2).map((part: string) => part[0]).join("").toUpperCase() || "P",
          tone: "violet",
          avatarUrl: profile.avatar_url ?? null,
          bio: profile.bio ?? "",
          online: Boolean(activityById.get(peerId)?.is_online),
          lastActiveAt: activityById.get(peerId)?.last_active_at ?? null,
          pinned: false,
          message: row.sender_id === userId ? "You: " + inboxMessageText(row.body) : inboxMessageText(row.body),
          time: new Date(row.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
          unread: unreadByPeer.get(peerId) ?? 0
        }];
      });
      setConversations(previous => {
        const previousByUserId = new Map(previous.filter(item => item.userId).map(item => [item.userId as string, item]));
        return nextConversations.map(item => ({
          ...item, pinned: previousByUserId.get(item.userId || "")?.pinned ?? false
        }));
      });
    }

    const refreshInboxFromChat = () => {
      void loadRemoteInbox().catch(error => console.warn("Inbox refresh after opening a chat failed:", error));
    };
    window.addEventListener("passogram-inbox-refresh", refreshInboxFromChat);

    void loadRemoteInbox().catch(error => {
      console.error("Passogram inbox could not sync:", error);
    });

    void supabase.auth.getUser().then(({ data, error }) => {
      if (error || !active || !data.user) return;
      const userId = data.user.id;
      channel = supabase.channel(`inbox-sync:${userId}`)
        .on("postgres_changes", {
          event: "INSERT", schema: "public", table: "direct_messages",
          filter: `recipient_id=eq.${userId}`
        }, () => { void loadRemoteInbox().catch(error => console.warn("Inbox refresh failed:", error)); })
        .on("postgres_changes", {
          event: "INSERT", schema: "public", table: "direct_messages",
          filter: `sender_id=eq.${userId}`
        }, () => { void loadRemoteInbox().catch(error => console.warn("Inbox refresh failed:", error)); })
        .on("postgres_changes", {
          event: "UPDATE", schema: "public", table: "direct_messages",
          filter: `recipient_id=eq.${userId}`
        }, () => { void loadRemoteInbox().catch(error => console.warn("Inbox unread-count refresh failed:", error)); })
        .subscribe();
    });

    const activityRefresh = window.setInterval(() => {
      void loadRemoteInbox().catch(error => console.warn("Inbox activity refresh failed:", error));
    }, 30000);
    return () => {
      active = false;
      window.removeEventListener("passogram-inbox-refresh", refreshInboxFromChat);
      window.clearInterval(activityRefresh);
      if (channel) void supabase.removeChannel(channel);
    };
  }, [inboxOwnerId]);
  const filtered = conversations;
  const [chatContacts, setChatContacts] = useState<ChatPerson[]>([]);
  useEffect(() => {
    if (!inboxOwnerId) {
      setChatContacts([]);
      return;
    }
    let active = true;
    async function loadChatContacts() {
      try {
        const { data: authData, error: authError } = await supabase.auth.getUser();
        if (authError) throw authError;
        const userId = authData.user?.id;
        if (!userId || userId !== inboxOwnerId) return;
        const { data, error } = await supabase.from("profiles")
          .select("id,username,full_name,bio,avatar_url")
          .neq("id", userId).order("full_name", { ascending: true }).limit(100);
        if (error) throw error;
        if (!active) return;
        setChatContacts((data ?? []).map(profile => {
          const name = profile.full_name?.trim() || profile.username || "Passogram member";
          return {
            userId: profile.id,
            name,
            handle: "@" + (profile.username || "member"),
            initials: name.split(/\s+/).slice(0, 2).map((part: string) => part[0]).join("").toUpperCase() || "P",
            tone: "violet",
            avatarUrl: profile.avatar_url ?? null,
            bio: profile.bio ?? "",
            displayName: name,
            gender: "Not specified",
            verified: false
          };
        }));
      } catch (error) {
        console.error("Passogram contacts could not be loaded:", error);
      }
    }
    void loadChatContacts();
    return () => { active = false; };
  }, [inboxOwnerId]);
  const existingHandles = conversations.map(chat => chat.handle);
  useEffect(() => {
    if (!startMessageUserId) return;
    let active = true;
    void (async () => {
      try {
        let person = chatContacts.find(contact => contact.userId === startMessageUserId);
        // The inbox contact list is bounded. Resolve a notification target directly
        // so a sender outside that list can still be opened from their notification.
        if (!person) {
          const { data, error } = await supabase.from("profiles")
            .select("id,username,full_name,avatar_url,bio")
            .eq("id", startMessageUserId).maybeSingle();
          if (error) throw error;
          if (data) {
            const name = data.full_name?.trim() || data.username || "Passogram member";
            person = {
              userId: data.id,
              name,
              handle: "@" + (data.username || "member"),
              initials: name.split(/\s+/).slice(0, 2).map((part: string) => part[0]).join("").toUpperCase() || "P",
              tone: "violet",
              avatarUrl: data.avatar_url ?? null,
              bio: data.bio ?? "",
              displayName: name,
              gender: "Not specified",
              verified: false
            };
          }
        }
        if (!active) return;
        if (person) {
          const existing = conversations.find(chat => chat.handle === person!.handle);
          setActiveChat({ person, preview: existing?.message, hasHistory: Boolean(existing) });
        }
        onStartMessageHandled();
      } catch (error) {
        console.error("Passogram could not open the notification chat:", error);
        if (active) onStartMessageHandled();
      }
    })();
    return () => { active = false; };
  }, [startMessageUserId, chatContacts, conversations, onStartMessageHandled]);

  if (groupsOpen) return <Suspense fallback={<ScreenLoading />}><GroupChatsScreen initialGroupId={initialGroupId} onBack={() => { setGroupsOpen(false); setInitialGroupId(null); }} onOpenProfile={profile => onOpenProfile({ userId: profile.id, name: profile.full_name || profile.username || "Passogram member", handle: "@" + (profile.username || "member"), initials: (profile.full_name || profile.username || "P").slice(0,1).toUpperCase(), tone: "violet", avatarUrl: profile.avatar_url })} /></Suspense>;
  if (activeChat) {
    return <Suspense fallback={<ScreenLoading />}><PrivateChatScreen person={activeChat.person} initialPreview={activeChat.hasHistory ? activeChat.preview : undefined}
      contacts={chatContacts} onForwardMessage={(recipient, text, time) => {
        setConversations(current => {
          const existing = current.find(chat => chat.handle === recipient.handle);
          const next: InboxConversation = { ...(existing || recipient), ...recipient, pinned: existing?.pinned ?? false, message: "You: " + text, time, unread: 0 };
          return [next, ...current.filter(chat => chat.handle !== recipient.handle)];
        });
      }}
      ownProfileName={ownProfileName} ownProfileAvatarUrl={ownProfileAvatarUrl}
      onMessageSent={(text, time) => {
        setConversations(current => {
          const existing = current.find(chat => chat.handle === activeChat.person.handle);
          const next: InboxConversation = {
            ...(existing || activeChat.person),
            ...activeChat.person,
            pinned: existing?.pinned ?? false,
            message: text,
            time,
            unread: 0
          };
          return [next, ...current.filter(chat => chat.handle !== activeChat.person.handle)];
        });
      }}
      onBack={() => setActiveChat(null)} onOpenProfile={onOpenProfile} /></Suspense>;
  }
  if (newMessageOpen) {
    return <Suspense fallback={<ScreenLoading />}><NewMessageScreen contacts={chatContacts} existingHandles={existingHandles}
      onBack={() => setNewMessageOpen(false)}
      onSelect={(person, hasHistory) => {
        const existing = conversations.find(chat => chat.handle === person.handle);
        setActiveChat({ person, preview: existing?.message, hasHistory });
        setNewMessageOpen(false);
      }}
      onOpenProfile={onOpenProfile} /></Suspense>;
  }

  return (
    <section className="messages-screen" aria-label="Messages inbox">
      <div className="messages-header">
        <div className="thoughts-header">
          <div className="thoughts-strip">
            <button className={`thought-bubble-item own-thought ${ownThought ? "has-active-thought" : "is-empty-thought"}`} type="button" onClick={() => void openOwnThought()} aria-label={ownThought ? "Open your Thought: " + ownThought.content : "Add a thought"}>
              <span className="thought-bubble-trail" aria-hidden="true"><i /><i /></span>
              <span className="thought-note-bubble" style={ownThought ? { color: ownThought.text_color, background: ownThought.thought_background, textAlign: ownThought.text_align, fontFamily: thoughtFontFamily(ownThought.font_style) } : undefined}>{ownThought ? ownThought.content : "Add a thought"}</span>
              <span className="thought-avatar-wrap"><Avatar profile={ownProfile} large /></span>
              <span className="thought-name">{ownThought ? "Your thought" : "Add a thought"}</span>
            </button>
            {sharedThoughts.map(({ thought, profile }) => (
              <button
                className="thought-bubble-item has-note"
                key={thought.id}
                type="button"
                onClick={() => void openSharedThought({ thought, profile })}
                aria-label={profile.name + " Thought: " + thought.content}
              >
                <span className="thought-bubble-trail" aria-hidden="true"><i /><i /></span>
                <span className="thought-note-bubble" style={{
                  color: thought.text_color, background: thought.thought_background,
                  textAlign: thought.text_align, fontFamily: thoughtFontFamily(thought.font_style)
                }}>{thought.content}</span>
                <span className="thought-avatar-wrap"><Avatar profile={profile} large /></span>
                <span className="thought-name">{profile.name}</span>
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="messages-title-row"><h1>Messages</h1><div className="messages-title-actions"><span className="messages-count">Inbox</span><button type="button" className="new-message-button" onPointerDown={() => { void import("./PrivateChat"); }} onClick={() => setNewMessageOpen(true)} aria-label="New message"><Plus size={19}/></button></div></div>
      <div className="messages-groups-row" aria-label="Message shortcuts">
        {[{ label: "Groups", icon: Users }, ...shortcuts].map(({ label, icon: Icon }) => (
          <button
            type="button"
            className="messages-shortcut"
            key={label}
            onPointerDown={() => { if (label === "Groups") void import("./GroupChats"); }}
            onClick={() => { if (label === "Groups") setGroupsOpen(true); }}
          >
            <span className="messages-shortcut-icon"><Icon size={19} strokeWidth={1.75} /></span>
            <span>{label}</span>
          </button>
        ))}
      </div>
      {thoughtStatus && <p className="thought-success" role="status">{thoughtStatus}</p>}
      <div className="conversation-list" aria-label="Recent conversations">
        {filtered.length ? filtered.map(chat => (
          <article className="conversation-row" key={chat.handle} role="button" tabIndex={0}
            onPointerDown={() => { void import("./PrivateChat"); }}
            onClick={() => setActiveChat({ person: chat, preview: chat.message, hasHistory: true })}
            onKeyDown={event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); setActiveChat({ person: chat, preview: chat.message, hasHistory: true }); } }}>
            <span className="conversation-avatar-wrap">
              <button type="button" className="conversation-profile-button" aria-label={"Open " + chat.name + "'s profile"} onPointerDown={() => { void import("./ProfileEditor"); }} onClick={event => { event.stopPropagation(); onOpenProfile(chat); }}>
                <Avatar profile={chat} large />
              </button>
              {chat.online && <span className="conversation-online-dot" />}
            </span>
            <span className="conversation-copy">
              <span className="conversation-name-line"><button type="button" className="conversation-name-button" onClick={event => { event.stopPropagation(); onOpenProfile(chat); }}>{chat.name}</button>{chat.pinned && <Pin className="conversation-pin" size={13} fill="currentColor" />}</span>
              <span className="conversation-preview">{chat.message}</span>
              {chat.online ? <small className="conversation-activity is-online">Active now</small> : chat.lastActiveAt ? <small className="conversation-activity">{formatActivityLabel(chat.lastActiveAt)}</small> : null}
            </span>
            <span className="conversation-meta"><time>{chat.time}</time>{chat.unread > 0 && <span className="conversation-unread">{chat.unread}</span>}</span>
          </article>
        )) : <p className="messages-empty">Your inbox is empty. Start a new conversation.</p>}
      </div>

      {thoughtViewerOpen && ownThought && (
        <div className="thought-viewer-backdrop" role="presentation" onClick={() => setThoughtViewerOpen(false)}>
          <section
            className="thought-viewer thought-viewer-sheet"
            aria-label="Thought preview"
            role="dialog"
            aria-modal="true"
            onClick={event => event.stopPropagation()}
            onTouchStart={event => { thoughtTouchStartY.current = event.currentTarget.scrollTop <= 2 ? event.touches[0]?.clientY ?? null : null; }}
            onTouchEnd={event => {
              const startY = thoughtTouchStartY.current;
              const endY = event.changedTouches[0]?.clientY;
              thoughtTouchStartY.current = null;
              if (startY !== null && endY !== undefined && endY - startY > 60 && event.currentTarget.scrollTop <= 2) setThoughtViewerOpen(false);
            }}
            onTouchCancel={() => { thoughtTouchStartY.current = null; }}
          >
            <div className="thought-sheet-drag-area" aria-label="Swipe down to close Thought preview">
              <span className="thought-sheet-drag-handle" />
            </div>
            <header className="thought-viewer-topbar">
              <button type="button" onClick={() => setThoughtViewerOpen(false)} aria-label="Close Thought">×</button>
              <span aria-hidden="true" />
              <button type="button" onClick={() => setThoughtMenuOpen(open => !open)} aria-label="Edit Thought options"><Pencil size={19}/></button>
            </header>
            {thoughtMenuOpen && (
              <div className="thought-viewer-menu" role="group" aria-label="Thought options">
                <button type="button" className="thought-menu-option" onClick={() => void deleteOwnThought()}>Delete note</button>
                <button type="button" className="thought-menu-option" onClick={startNewThought}>Add a new note</button>
              </div>
            )}
            <div className="thought-message" style={{color:ownThought.text_color,fontSize:ownThought.text_size,textAlign:ownThought.text_align,fontFamily:thoughtFontFamily(ownThought.font_style),background:ownThought.thought_background}}>
              {ownThought.content}
            </div>
            <div className="thought-viewer-creator">
              <Avatar profile={ownProfile} large />
              <div><strong>{ownProfile.name}</strong><span>{ownProfile.handle}</span></div>
            </div>
            {(ownThought.song_title || ownThought.song_artist) && (
              <div className="thought-song-line">
                <span className="thought-song-note" aria-hidden="true">𝅘𝅥𝅯</span>
                <div className="thought-song-line-meta">
                  <strong>{ownThought.song_title || "Untitled song"}</strong>
                  <span>{ownThought.song_artist || "Artist not added"}</span>
                </div>
              </div>
            )}
            {ownThought.lyrics?.trim() && (
              <div className="thought-lyrics">
                <p>{ownThought.lyrics}</p>
              </div>
            )}
            <div className="thought-viewer-actions">
              <p className="thought-reply-private-note">Replies to your Thought are delivered to your private messages.</p>
              <button type="button" className={thoughtLiked ? "thought-viewer-like is-liked" : "thought-viewer-like"} onClick={() => void toggleThoughtLike()} disabled={thoughtLikeBusy} aria-label={thoughtLiked ? "Unlike Thought" : "Like Thought"} aria-pressed={thoughtLiked}><Heart size={21} fill={thoughtLiked ? "currentColor" : "none"}/></button>
            </div>
            {thoughtReplyError && <p className="thought-error" role="alert">{thoughtReplyError}</p>}
            <div className="thought-private-stats" aria-label="Private Thought insights">
              <span>PRIVATE TO YOU</span>
              <button type="button" className="thought-stat-icon-button" onClick={() => { setThoughtEngagementPanel(current => current === "likes" ? null : "likes"); setSelectedThoughtViewer(null); }} aria-label={`Show ${thoughtLikesCount} likes`} aria-expanded={thoughtEngagementPanel === "likes"}><b>{thoughtLikesCount}</b><Heart size={17} fill="currentColor"/></button>
              <button type="button" className="thought-stat-icon-button" onClick={() => { setThoughtEngagementPanel(current => current === "views" ? null : "views"); setSelectedThoughtViewer(null); }} aria-label={`Show ${thoughtViewsCount} views`} aria-expanded={thoughtEngagementPanel === "views"}><b>{thoughtViewsCount}</b><Eye size={17}/></button>
              <span className="thought-reply-stat"><b>{thoughtReplies.length}</b> Replies</span>
            </div>
            {thoughtEngagementPanel === "views" && (
              <section className="thought-engagement-panel" aria-label="Thought viewers">
                <strong>Views</strong>
                {thoughtViewers.length ? <>
                  <div className="thought-viewer-avatars">
                    {thoughtViewers.map(viewer => <button type="button" key={viewer.user_id} className={selectedThoughtViewer === viewer.user_id ? "thought-member-avatar selected" : "thought-member-avatar"} onClick={() => setSelectedThoughtViewer(current => current === viewer.user_id ? null : viewer.user_id)} aria-label={`View details for ${viewer.username}`} title={viewer.username}>
                      {viewer.avatar_url ? <img src={viewer.avatar_url} alt="" /> : <span>{viewer.username.slice(-1).toUpperCase()}</span>}
                    </button>)}
                  </div>
                  {selectedThoughtViewer && thoughtViewers.filter(viewer => viewer.user_id === selectedThoughtViewer).map(viewer => <div className="thought-member-detail" key={viewer.user_id}><strong>@{viewer.username}</strong><span>Viewed {new Date(viewer.viewed_at || viewer.created_at).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}</span></div>)}
                </> : <p className="thought-engagement-empty">No viewers yet.</p>}
              </section>
            )}
            {thoughtEngagementPanel === "likes" && (
              <section className="thought-engagement-panel" aria-label="People who liked this Thought">
                <strong>Likes</strong>
                {thoughtLikers.length ? <div className="thought-liker-list">{thoughtLikers.map(liker => <div className="thought-liker-row" key={liker.user_id}>
                  <span className="thought-liker-avatar">{liker.avatar_url ? <img src={liker.avatar_url} alt="" /> : liker.username.slice(-1).toUpperCase()}</span>
                  <span className="thought-liker-username">@{liker.username}</span>
                  <span className="thought-gradient-heart" aria-label="Liked">♥</span>
                </div>)}</div> : <p className="thought-engagement-empty">No likes yet.</p>}
              </section>
            )}
            {thoughtReplies.length > 0 && <div className="thought-private-replies"><strong>Your replies received</strong>{thoughtReplies.map(reply=><p key={reply.id}>{reply.content}</p>)}</div>}
          </section>
        </div>
      )}

      {selectedSharedThought && (
        <div className="thought-viewer-backdrop shared-thought-backdrop" role="presentation" onClick={() => { setSelectedSharedThought(null); setSharedThoughtReactionOpen(false); }}>
          <section className="thought-viewer thought-viewer-sheet shared-thought-sheet" role="dialog" aria-modal="true" aria-label={selectedSharedThought.profile.name + " Thought"} onClick={event => event.stopPropagation()}>
            <div className="thought-sheet-drag-area"><span className="thought-sheet-drag-handle" /></div>
            <header className="thought-viewer-topbar">
              <button type="button" onClick={() => setSelectedSharedThought(null)} aria-label="Close Thought">×</button>
              <span>THOUGHT</span>
              <span aria-hidden="true" />
            </header>
            <div className="thought-message" style={{color:selectedSharedThought.thought.text_color,fontSize:selectedSharedThought.thought.text_size,textAlign:selectedSharedThought.thought.text_align,fontFamily:thoughtFontFamily(selectedSharedThought.thought.font_style),background:selectedSharedThought.thought.thought_background}}>
              {selectedSharedThought.thought.content}
            </div>
            <div className="thought-viewer-creator">
              <Avatar profile={selectedSharedThought.profile} large />
              <div><strong>{selectedSharedThought.profile.name}</strong><span>{selectedSharedThought.profile.handle}</span></div>
            </div>
            {(selectedSharedThought.thought.song_title || selectedSharedThought.thought.song_artist) && (
              <div className="thought-song-line">
                <span className="thought-song-note" aria-hidden="true">𝅘𝅥𝅯</span>
                <div className="thought-song-line-meta">
                  <strong>{selectedSharedThought.thought.song_title || "Untitled song"}</strong>
                  <span>{selectedSharedThought.thought.song_artist || "Artist not added"}</span>
                </div>
              </div>
            )}
            {selectedSharedThought.thought.lyrics?.trim() && (
              <div className="thought-lyrics"><p>{selectedSharedThought.thought.lyrics}</p></div>
            )}
            <div className="shared-thought-engagement">
              <div className="shared-thought-action-row">
                <button type="button" className={sharedThoughtLiked ? "shared-thought-like is-liked" : "shared-thought-like"} onClick={() => void toggleSharedThoughtLike()} disabled={sharedThoughtLikeBusy} aria-label={sharedThoughtLiked ? "Unlike Thought" : "Like Thought"} aria-pressed={sharedThoughtLiked}>
                  <Heart size={21} fill={sharedThoughtLiked ? "currentColor" : "none"}/><span>{sharedThoughtLiked ? "Liked" : "Like"}</span>
                </button>
                <button type="button" className="shared-thought-react" onClick={() => setSharedThoughtReactionOpen(open => !open)} aria-expanded={sharedThoughtReactionOpen} aria-label="React to Thought">
                  <SmilePlus size={20}/><span>React</span>
                </button>
              </div>
              {sharedThoughtReactionOpen && (
                <div className="shared-thought-reaction-picker" aria-label="Choose a reaction">
                  {["❤️","😂","😮","😢","🔥","👏"].map(reaction => (
                    <button key={reaction} type="button" onClick={() => void sendSharedThoughtReaction(reaction)} disabled={sharedThoughtReactionBusy} aria-label={"Send reaction " + reaction}>{reaction}</button>
                  ))}
                </div>
              )}
              <form className="shared-thought-reply-form" onSubmit={submitSharedThoughtReply}>
                <input value={sharedThoughtReplyDraft} onChange={event => setSharedThoughtReplyDraft(event.target.value)} maxLength={300} placeholder="Write a reply…" aria-label="Write a reply to this Thought"/>
                <button type="submit" disabled={!sharedThoughtReplyDraft.trim() || sharedThoughtReplyBusy} aria-label="Send reply"><Send size={18}/></button>
              </form>
              {sharedThoughtReplyError && <p className="shared-thought-error" role="alert">{sharedThoughtReplyError}</p>}
            </div>
          </section>
        </div>
      )}

      {musicProfileOpen && (
        <div className="thought-viewer-backdrop" role="presentation" onClick={() => setMusicProfileOpen(null)}>
          <section className="thought-viewer thought-viewer-sheet music-profile-sheet" role="dialog" aria-modal="true" aria-label={musicProfileOpen.name + " music"} onClick={event => event.stopPropagation()}>
            <div className="thought-sheet-drag-area"><span className="thought-sheet-drag-handle" /></div>
            <header className="thought-viewer-topbar">
              <button type="button" onClick={() => setMusicProfileOpen(null)} aria-label="Close music preview">×</button>
              <span>PASSOGRAM MUSIC</span>
              <span aria-hidden="true" />
            </header>
            <div className="thought-viewer-creator">
              <Avatar profile={musicProfileOpen} large />
              <div><strong>{musicProfileOpen.name}</strong><span>{musicProfileOpen.handle}</span></div>
            </div>
            <div className="thought-song-line">
              <span className="thought-song-note" aria-hidden="true">𝅘𝅥𝅯</span>
              <div className="thought-song-line-meta">
                <strong>{musicProfileOpen.musicTitle || "Untitled song"}</strong>
                <span>{musicProfileOpen.musicArtist || "Artist not added"}</span>
              </div>
            </div>
            {musicProfileOpen.musicLyrics?.trim() && (
              <div className="thought-lyrics"><p>{musicProfileOpen.musicLyrics}</p></div>
            )}
          </section>
        </div>
      )}

      {thoughtOpen && (
        <div className="thought-composer-backdrop">
          <section className="thought-composer" aria-label="Create a Thought">
            <header className="thought-composer-header">
              <button type="button" onClick={() => { setThoughtOpen(false); setThoughtEditOpen(false); }} aria-label="Close"><ArrowLeft size={21}/></button>
              <strong>Your Thought</strong>
              <button type="button" className="thought-submit" onClick={() => void submitThought()} disabled={!thoughtText.trim() || thoughtBusy}>{thoughtBusy ? "Sharing…" : "Submit"}</button>
            </header>
            <div className="thought-paper-preview" style={{ background: thoughtBackground }}>
              <textarea className="thought-text-input" value={thoughtText} maxLength={83} onChange={event => setThoughtText(event.target.value)} placeholder="What's on your mind?" aria-label="Write your thought" style={{ color: textColor, textAlign, fontFamily: thoughtFontFamily(fontStyle) }}/>
            </div>
            <div className="thought-char-count">{thoughtText.length} / 83</div>
            <div className="thought-composer-tools">
              <button type="button" className="thought-song-disc" onClick={openMusicScreen} aria-label="Open music library"><span>𝅘𝅥𝅯</span></button>
              <button type="button" className="thought-edit-button" onClick={() => setThoughtEditOpen(true)} aria-label="Edit Thought"><Paintbrush size={23}/></button>
            </div>
            {(songTitle || songArtist) && <div className="thought-song-selected"><Music2 size={15}/><span>{songTitle || "Song"}{songArtist ? ` · ${songArtist}` : ""}</span><button type="button" onClick={() => { setSongTitle(""); setSongArtist(""); setLyrics(""); setSongStart(0); setSongEnd(30); }} aria-label="Remove selected music">×</button></div>}
            {thoughtError && <p className="thought-error" role="alert">{thoughtError}</p>}
          </section>
        </div>
      )}

      {musicScreenOpen && (
        <div className="music-screen-backdrop">
          <section className="music-screen" role="dialog" aria-modal="true" aria-label="Passogram Music">
            <header className="music-screen-header">
              <button type="button" onClick={() => { setMusicScreenOpen(false); setMusicPreviewTrack(null); }} aria-label="Close music screen"><ArrowLeft size={21}/></button>
              <div><span className="music-kicker">PASSOGRAM</span><h2>Music</h2></div><span className="music-header-note">♫</span>
            </header>
            <label className="music-search"><Search size={18}/><input value={musicSearch} onChange={event => setMusicSearch(event.target.value)} placeholder="Search songs, artists or lyrics" aria-label="Search songs, artists or lyrics"/></label>
            <nav className="music-categories" aria-label="Music categories">
              {(["Popular","Saved","Favourite Music","Suggested"] as const).map(category => <button type="button" key={category} className={musicCategory === category ? "is-active" : ""} onClick={() => setMusicCategory(category)}>{category}</button>)}
            </nav>
            <div className="music-library-label"><span>{musicCategory}</span><small>Sample catalogue</small></div>
            <div className="music-results">
              {visibleMusicTracks.length ? visibleMusicTracks.map(track => (
                <article className="music-track-row" key={track.id}>
                  <button type="button" className={`music-art music-art-${track.artwork}`} onClick={() => chooseMusicTrack(track)} aria-label={`Preview ${track.title}`}><Music2 size={24}/></button>
                  <button type="button" className="music-track-copy" onClick={() => chooseMusicTrack(track)}><strong>{track.title}</strong><span>{track.artist}</span></button>
                  <button type="button" className={savedMusic.includes(track.id) ? "music-list-action is-active" : "music-list-action"} onClick={() => toggleMusicList(track.id,"saved")} aria-label={savedMusic.includes(track.id) ? "Remove from Saved" : "Save song"}><Bookmark size={18} fill={savedMusic.includes(track.id) ? "currentColor" : "none"}/></button>
                  <button type="button" className={favouriteMusic.includes(track.id) ? "music-list-action is-favourite" : "music-list-action"} onClick={() => toggleMusicList(track.id,"favourite")} aria-label={favouriteMusic.includes(track.id) ? "Remove from Favourite Music" : "Add to Favourite Music"}><Heart size={18} fill={favouriteMusic.includes(track.id) ? "currentColor" : "none"}/></button>
                </article>
              )) : <div className="music-empty"><Music2 size={27}/><strong>{musicSearch ? "No matching songs" : "Nothing here yet"}</strong><span>{musicSearch ? "Try another song, artist or lyric keyword." : "Songs you add to this collection will appear here."}</span></div>}
            </div>
            <p className="music-catalogue-note">Sample library only. Live music search and audio playback need a licensed music catalogue connection.</p>
            {musicPreviewTrack && (
              <div className="music-preview-panel">
                <header><div><span>SONG PREVIEW</span><strong>{musicPreviewTrack.title}</strong><small>{musicPreviewTrack.artist}</small></div><button type="button" onClick={() => setMusicPreviewTrack(null)} aria-label="Close song preview">×</button></header>
                <div className="music-trim-heading"><strong>Trim your song</strong><span>{formatMusicTime(songEnd-songStart)} selected</span></div>
                <div className="music-waveform" aria-label="Audio trimming timeline">{Array.from({length:44},(_,i)=><i key={i} style={{height:`${12+((i*17+7)%25)}px`}}/>)}<div className="music-trim-window" style={{left:`${songStart/musicPreviewTrack.duration*100}%`,width:`${(songEnd-songStart)/musicPreviewTrack.duration*100}%`}}/></div>
                <div className="music-range-controls">
                  <label>Start <input type="range" min="0" max={Math.max(1,musicPreviewTrack.duration-5)} step="1" value={songStart} onChange={event => setSongStart(Math.min(Number(event.target.value),songEnd-5))}/><b>{formatMusicTime(songStart)}</b></label>
                  <label>End <input type="range" min={songStart+5} max={musicPreviewTrack.duration} step="1" value={Math.max(songStart+5,songEnd)} onChange={event => setSongEnd(Number(event.target.value))}/><b>{formatMusicTime(songEnd)}</b></label>
                </div>
                <p className="music-preview-unavailable">Audio preview will be available when the music catalogue is connected.</p>
                <button type="button" className="music-attach-button" onClick={attachMusicTrack}>Add to Thought</button>
              </div>
            )}
          </section>
        </div>
      )}

      {thoughtEditOpen && (
        <div className="thought-editor-backdrop">
          <section className="thought-editor" aria-label="Edit Thought">
            <header className="thought-composer-header">
              <button type="button" onClick={() => { setThoughtEditOpen(false); setThoughtControlOpen(null); }} aria-label="Back"><ArrowLeft size={21}/></button>
              <strong>Edit Thought</strong>
              <button type="button" className="thought-submit" onClick={() => setThoughtEditOpen(false)}>Done</button>
            </header>
            <span className="thought-preview-label">LIVE PREVIEW</span>
            <div className="thought-live-preview" style={{background:thoughtBackground}}>
              <p style={{color:textColor,fontSize:textSize,textAlign:textAlign,fontFamily:thoughtFontFamily(fontStyle)}}>{thoughtText || "Your thought appears here"}</p>
              {(songTitle || songArtist) && <small>{songTitle}{songArtist ? ` · ${songArtist}` : ""}</small>}
            </div>
            <div className="thought-editor-controls" aria-label="Thought styling controls">
              <div className="thought-control-item">
                <button type="button" className="thought-style-button" onClick={() => setThoughtControlOpen(current => current === "font" ? null : "font")} aria-expanded={thoughtControlOpen === "font"}><span>Font Style</span><ChevronDown size={16}/></button>
                {thoughtControlOpen === "font" && <div className="thought-style-popover thought-font-popover"><button type="button" className="thought-control-done" onClick={() => setThoughtControlOpen(null)} aria-label="Done with font style"><Check size={17}/></button>{THOUGHT_FONT_STYLES.map(font => <button type="button" key={font.id} className={fontStyle === font.id ? "thought-font-option is-selected" : "thought-font-option"} style={{fontFamily:font.family}} onClick={() => setFontStyle(font.id)}>{font.label}{fontStyle === font.id && <Check size={15}/>}</button>)}</div>}
              </div>
              <div className="thought-control-item">
                <button type="button" className="thought-style-button" onClick={() => setThoughtControlOpen(current => current === "background" ? null : "background")} aria-expanded={thoughtControlOpen === "background"}><span>Text Background</span><ChevronDown size={16}/></button>
                {thoughtControlOpen === "background" && <div className="thought-style-popover thought-colour-popover"><button type="button" className="thought-control-done" onClick={() => setThoughtControlOpen(null)} aria-label="Done with text background"><Check size={17}/></button><div className="thought-colour-grid">{THOUGHT_COLOURS.map(colour => <button type="button" key={colour} className={thoughtBackground.toLowerCase() === colour.toLowerCase() ? "thought-colour-swatch is-selected" : "thought-colour-swatch"} style={{background:colour}} onClick={() => setThoughtBackground(colour)} aria-label={"Background colour " + colour} aria-pressed={thoughtBackground.toLowerCase() === colour.toLowerCase()}>{thoughtBackground.toLowerCase() === colour.toLowerCase() && <Check size={15}/>}</button>)}</div></div>}
              </div>
              <div className="thought-control-item">
                <button type="button" className="thought-style-button" onClick={() => setThoughtControlOpen(current => current === "colour" ? null : "colour")} aria-expanded={thoughtControlOpen === "colour"}><span>Text Colour</span><ChevronDown size={16}/></button>
                {thoughtControlOpen === "colour" && <div className="thought-style-popover thought-colour-popover"><button type="button" className="thought-control-done" onClick={() => setThoughtControlOpen(null)} aria-label="Done with text colour"><Check size={17}/></button><div className="thought-colour-grid">{THOUGHT_COLOURS.map(colour => <button type="button" key={colour} className={textColor.toLowerCase() === colour.toLowerCase() ? "thought-colour-swatch is-selected" : "thought-colour-swatch"} style={{background:colour}} onClick={() => setTextColor(colour)} aria-label={"Text colour " + colour} aria-pressed={textColor.toLowerCase() === colour.toLowerCase()}>{textColor.toLowerCase() === colour.toLowerCase() && <Check size={15}/>}</button>)}</div></div>}
              </div>
              <div className="thought-control-item thought-alignment-control">
                <button type="button" className="thought-alignment-button" onClick={() => setThoughtControlOpen(current => current === "alignment" ? null : "alignment")} aria-label="Text alignment" aria-expanded={thoughtControlOpen === "alignment"}>{textAlign === "left" ? <AlignLeft size={21}/> : textAlign === "right" ? <AlignRight size={21}/> : <AlignCenter size={21}/>}<ChevronDown size={14}/></button>
                {thoughtControlOpen === "alignment" && <div className="thought-style-popover thought-alignment-popover"><button type="button" className="thought-control-done" onClick={() => setThoughtControlOpen(null)} aria-label="Done with alignment"><Check size={17}/></button><div className="thought-alignment-options"><button type="button" className={textAlign === "left" ? "is-selected" : ""} onClick={() => setTextAlign("left")} aria-label="Align left"><AlignLeft size={20}/></button><button type="button" className={textAlign === "center" ? "is-selected" : ""} onClick={() => setTextAlign("center")} aria-label="Align center"><AlignCenter size={20}/></button><button type="button" className={textAlign === "right" ? "is-selected" : ""} onClick={() => setTextAlign("right")} aria-label="Align right"><AlignRight size={20}/></button></div></div>}
              </div>
            </div>
          </section>
        </div>
      )}
    </section>
  );
}


type OfficialUsersAccount = {
  id: string; email: string; created_at: string;
  username: string | null; full_name: string | null; avatar_url: string | null;
};
type OfficialUsersDashboardData = { total: number; accounts: OfficialUsersAccount[]; };

function OfficialUsersScreen({ onBack }: { onBack: () => void }) {
  const [dashboard, setDashboard] = useState<OfficialUsersDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [accountsExpanded, setAccountsExpanded] = useState(false);

  useEffect(() => {
    let active = true;
    async function loadDashboard() {
      setLoading(true); setError("");
      try {
        const { data, error: rpcError } = await supabase.rpc("passogram_official_users_dashboard");
        if (rpcError) throw rpcError;
        const result = data as OfficialUsersDashboardData | null;
        if (!result || typeof result.total !== "number" || !Array.isArray(result.accounts)) {
          throw new Error("Passogram returned an unexpected Users dashboard response.");
        }
        if (active) setDashboard(result);
      } catch (loadError) {
        console.error("Passogram Users dashboard could not load:", loadError);
        if (active) setError(loadError instanceof Error ? loadError.message : "Users couldn't load. Please try again.");
      } finally { if (active) setLoading(false); }
    }
    void loadDashboard();
    return () => { active = false; };
  }, []);

  return (
    <section className="screen-section official-users-screen" aria-label="Passogram registered users">
      <button className="back-button" type="button" onClick={onBack}><ArrowLeft size={19}/> Back</button>
      <header className="official-users-heading">
        <span className="section-kicker">PASSOGRAM · OFFICIAL</span>
        <h1>Users</h1><p>Registered accounts across Passogram.</p>
      </header>
      <div className="official-users-total-card">
        <div className="official-users-total-label"><Users size={16}/> TOTAL REGISTERED USERS</div>
        <div className="official-users-total-value" aria-live="polite">{loading ? "—" : error ? "—" : dashboard?.total ?? 0}</div>
        <div className="official-users-total-note">Unique email-registered accounts · live from Supabase</div>
      </div>
      <div className="official-users-list-card">
        <button type="button" className="official-users-dropdown" aria-expanded={accountsExpanded}
          aria-controls="official-users-account-list" onClick={() => setAccountsExpanded(open => !open)}>
          <span><strong>Registered accounts</strong><small>{loading ? "Loading account list…" : error ? "Account list unavailable" : `${dashboard?.accounts.length ?? 0} accounts`}</small></span>
          <ChevronDown size={19} className={accountsExpanded ? "is-expanded" : ""}/>
        </button>
        {accountsExpanded && <div id="official-users-account-list" className="official-users-account-list">
          {loading ? <p className="official-users-status">Loading registered accounts…</p> :
            error ? <p className="official-users-status is-error">{error}</p> :
            !dashboard?.accounts.length ? <p className="official-users-status">No registered accounts found.</p> :
            dashboard.accounts.map(account => {
              const displayName = account.full_name?.trim() || account.username || "Passogram member";
              const initials = displayName.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join("").toUpperCase() || "P";
              return <div className="official-users-account" key={account.id}>
                {account.avatar_url ? <img className="official-users-avatar" src={account.avatar_url} alt="" loading="lazy"/> :
                  <span className="official-users-avatar official-users-avatar-fallback">{initials}</span>}
                <span className="official-users-account-copy">
                  <strong>{displayName}</strong>
                  <small>{account.username ? `@${account.username}` : "Username not set"}</small>
                  <small className="official-users-email">{account.email}</small>
                </span>
                <time dateTime={account.created_at}>{new Date(account.created_at).toLocaleDateString()}</time>
              </div>;
            })}
        </div>}
      </div>
      {error && !accountsExpanded && <p className="official-users-status is-error" role="alert">{error}</p>}
    </section>
  );
}

export default function App() {
  const [liked, setLiked] = useState<string[]>([]);
  const [postLikeBusyIds, setPostLikeBusyIds] = useState<string[]>([]);
  const [postEngagementCounts, setPostEngagementCounts] = useState<Record<string, { likes: number; comments: number; reposts: number }>>({});
  const [savedPostIds, setSavedPostIds] = useState<string[]>([]);
  const [savedReelIds, setSavedReelIds] = useState<string[]>([]);
  const [repostedPostIds, setRepostedPostIds] = useState<string[]>([]);
  const [repostedReelIds, setRepostedReelIds] = useState<string[]>([]);
  const [activeCollectionReel, setActiveCollectionReel] = useState<SharedMediaItem | null>(null);
  const [pendingHomePostId, setPendingHomePostId] = useState<string | null>(null);
  const [postSaveBusyIds, setPostSaveBusyIds] = useState<string[]>([]);
  const [postRepostBusyIds, setPostRepostBusyIds] = useState<string[]>([]);
  const [postActionNotice, setPostActionNotice] = useState("");
  const [activeTab, setActiveTab] = useState("Home");
  const [homeDiscoverTab, setHomeDiscoverTab] = useState<"For You" | "Popular" | "Snaps">("For You");
  const [dockExpanded, setDockExpanded] = useState(false);
  const [dockLastInteraction, setDockLastInteraction] = useState(0);
  useEffect(() => {
    if (!dockExpanded) return;
    const idleTimer = window.setTimeout(() => setDockExpanded(false), 5 * 60 * 1000);
    return () => window.clearTimeout(idleTimer);
  }, [dockExpanded, dockLastInteraction]);
  const [pendingMessageUserId, setPendingMessageUserId] = useState<string | null>(null);
  const [pendingPushNotification, setPendingPushNotification] = useState<{ id?: string; announcementId?: string } | null>(null);
  useEffect(() => { try { const target = sessionStorage.getItem("passogram:open-message-user:v1"); if (target) { sessionStorage.removeItem("passogram:open-message-user:v1"); setPendingMessageUserId(target); setActiveTab("Messages"); } } catch { /* optional onboarding handoff */ } }, []);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const target = params.get("push");
    if (target === "message") {
      const userId = params.get("userId");
      if (userId) { setPendingMessageUserId(userId); setActiveTab("Messages"); }
    } else if (target === "post") {
      const postId = params.get("postId");
      if (postId) { setPendingHomePostId(postId); setActiveTab("Home"); }
    } else if (target === "group") {
      const groupId = params.get("groupId");
      if (groupId) {
        try { sessionStorage.setItem("passogram:open-group-id:v1", groupId); } catch { /* optional navigation handoff */ }
        setActiveTab("Messages");
      }
    } else if (target === "notifications" || target === "announcement") {
      setPendingPushNotification({
        id: params.get("notificationId") || undefined,
        announcementId: params.get("announcementId") || undefined
      });
      setActiveTab("Notifications");
    }
    if (target) window.history.replaceState({}, "", window.location.pathname + window.location.hash);
  }, []);

  const [notifications, setNotifications] = useState<ActivityNotification[]>([]);
  const [notificationsLoading, setNotificationsLoading] = useState(false);
  const [notificationsError, setNotificationsError] = useState("");
  const [unreadNotificationCount, setUnreadNotificationCount] = useState(0);
  const [activeAnnouncement, setActiveAnnouncement] = useState<PassogramAnnouncement | null>(null);
  useEffect(() => {
    if (!pendingPushNotification) return;
    const item = notifications.find(candidate =>
      (pendingPushNotification.id && candidate.id === pendingPushNotification.id) ||
      (pendingPushNotification.announcementId && candidate.announcement_id === pendingPushNotification.announcementId)
    );
    if (item) {
      openNotification(item);
      setPendingPushNotification(null);
    }
  }, [pendingPushNotification, notifications]);
  const [profilesDashboardOpen, setProfilesDashboardOpen] = useState(() => {
    try { return localStorage.getItem("passogram:profiles-dashboard-open:v1") === "true"; }
    catch { return false; }
  });
  useEffect(() => {
    try { localStorage.setItem("passogram:profiles-dashboard-open:v1", String(profilesDashboardOpen)); }
    catch { /* Keep the control usable when local storage is unavailable. */ }
  }, [profilesDashboardOpen]);
  const [createOpen, setCreateOpen] = useState(false);
  const [studioType, setStudioType] = useState<StudioEntry | null>(null);
  const [studioInitialMedia, setStudioInitialMedia] = useState<Blob | null>(null);
  const [studioInitialMediaName, setStudioInitialMediaName] = useState("");
  const [studioInitialCaption, setStudioInitialCaption] = useState("");
  const [studioEditMoment, setStudioEditMoment] = useState<MomentEditData | null>(null);
  const [activeMomentCollection, setActiveMomentCollection] = useState<MomentCollection | null>(null);
  const [momentCollectionMenuPosition, setMomentCollectionMenuPosition] = useState<{ top: number; left: number } | null>(null);
  const [coverEditCollection, setCoverEditCollection] = useState<MomentCollection | null>(null);
  const momentCoverFileInputRef = useRef<HTMLInputElement>(null);
  const momentCollectionPressTimerRef = useRef<number | null>(null);
  const momentCollectionLongPressRef = useRef(false);
  const momentBackEntryRef = useRef(false);
  const momentCollectionBackEntryRef = useRef(false);
  const spotlightReturnScrollRef = useRef<number | null>(null);
  const [myMoments, setMyMoments] = useState<ProfileMoment[]>([]);
  const [myMomentCollections, setMyMomentCollections] = useState<MomentCollection[]>([]);
  const [remoteMedia, setRemoteMedia] = useState<SharedMediaItem[]>([]);
  const [currentUserIdForFeed, setCurrentUserIdForFeed] = useState("");
  const [reelCreatorProfiles, setReelCreatorProfiles] = useState<Record<string, { username: string | null; full_name: string | null; avatar_url: string | null }>>({});
  useEffect(() => {
    let active = true;
    let channel: ReturnType<typeof supabase.channel> | null = null;
    async function refreshUnreadCount() {
      const userId = await getOrCreatePassogramUserId();
      const { count, error } = await supabase.from("notifications")
        .select("id", { count: "exact", head: true })
        .eq("recipient_id", userId).is("read_at", null);
      if (error) throw error;
      if (active) setUnreadNotificationCount(count ?? 0);
      return userId;
    }
    void refreshUnreadCount().then(userId => {
      if (!active) return;
      channel = supabase.channel("passogram-notification-badge-" + userId)
        .on("postgres_changes", { event: "*", schema: "public", table: "notifications", filter: "recipient_id=eq." + userId }, () => {
          void refreshUnreadCount().catch(error => console.warn("Notification badge refresh failed:", error));
        }).subscribe();
    }).catch(error => {
      if (active) console.warn("Notification badge is unavailable:", error);
    });
    return () => {
      active = false;
      if (channel) void supabase.removeChannel(channel);
    };
  }, []);
  useEffect(() => {
    if (activeTab !== "Notifications") return;
    let active = true;
    let channel: ReturnType<typeof supabase.channel> | null = null;
    async function refreshNotifications() {
      try {
        setNotificationsLoading(true);
        setNotificationsError("");
        const userId = await getOrCreatePassogramUserId();
        const { data, error } = await supabase.from("notifications")
          .select("id, recipient_id, actor_id, type, entity_type, entity_id, announcement_id, created_at, read_at")
          .eq("recipient_id", userId).order("created_at", { ascending: false }).limit(1000);
        if (error) throw error;
        const rows = (data ?? []) as Omit<ActivityNotification, "actor" | "announcement">[];
        const actorIds = [...new Set(rows.map(row => row.actor_id).filter((id): id is string => Boolean(id)))];
        const announcementIds = [...new Set(rows.map(row => row.announcement_id).filter((id): id is string => Boolean(id)))];
        let actorMap = new Map<string, NonNullable<ActivityNotification["actor"]>>();
        let announcementMap = new Map<string, PassogramAnnouncement>();
        if (actorIds.length) {
          const { data: actors, error: actorError } = await supabase.from("profiles")
            .select("id, username, full_name, avatar_url").in("id", actorIds);
          if (actorError) throw actorError;
          actorMap = new Map((actors ?? []).map(actor => [actor.id, actor]));
        }
        if (announcementIds.length) {
          const { data: announcements, error: announcementError } = await supabase.from("announcements")
            .select("id, title, body, published_at").in("id", announcementIds);
          if (announcementError) throw announcementError;
          announcementMap = new Map((announcements ?? []).map(announcement => [announcement.id, announcement as PassogramAnnouncement]));
        }
        if (active) setNotifications(rows.map(row => ({
          ...row,
          actor: row.actor_id ? actorMap.get(row.actor_id) ?? null : null,
          announcement: row.announcement_id ? announcementMap.get(row.announcement_id) ?? null : null
        })));
      } catch (error) {
        if (active) setNotificationsError(error instanceof Error ? error.message : "Notifications couldn't be loaded.");
      } finally {
        if (active) setNotificationsLoading(false);
      }
    }
    void refreshNotifications();
    void getOrCreatePassogramUserId().then(userId => {
      if (!active) return;
      channel = supabase.channel("passogram-notifications-" + userId)
        .on("postgres_changes", { event: "*", schema: "public", table: "notifications", filter: "recipient_id=eq." + userId }, () => {
          void refreshNotifications();
        }).subscribe();
    }).catch(error => {
      if (active) setNotificationsError(error instanceof Error ? error.message : "Live notifications aren't available right now.");
    });
    return () => {
      active = false;
      if (channel) void supabase.removeChannel(channel);
    };
  }, [activeTab]);
  const [mySpotlightActive, setMySpotlightActive] = useState(false);
  const [mySpotlightContent, setMySpotlightContent] = useState<SpotlightContent | null>(null);
  const [activeSpotlight, setActiveSpotlight] = useState<SpotlightContent | null>(null);
  const [spotlightOpenError, setSpotlightOpenError] = useState("");
  const [pendingSpotlight, setPendingSpotlight] = useState<SpotlightContent | null>(null);
  const [spotlightUploadProgress, setSpotlightUploadProgress] = useState<number | null>(null);
  const [spotlightUploadStage, setSpotlightUploadStage] = useState<"uploading" | "preparing" | null>(null);
  const [, setPendingSpotlightProgress] = useState(0);
  const [, setPendingSpotlightError] = useState("");
  const [activeSpotlightKey, setActiveSpotlightKey] = useState<string | null>(null);
  const [spotlightQueue, setSpotlightQueue] = useState<SpotlightContent[]>([]);
  const [spotlightQueueIndex, setSpotlightQueueIndex] = useState(0);
  const [viewedSpotlights, setViewedSpotlights] = useState<Record<string, boolean>>(() => {
    try { return JSON.parse(localStorage.getItem("passogram-viewed-spotlights") || "{}") as Record<string, boolean>; }
    catch { return {}; }
  });
  const [myCreations, setMyCreations] = useState<Array<{ id: string; type: "Post" | "Reel"; image: string; caption: string; mediaType: string }>>([]);

  useEffect(() => {
    let active = true;
    async function loadSharedMedia() {
      try {
        const userId = await getOrCreatePassogramUserId();
        if (active) setCurrentUserIdForFeed(userId);
        const { data, error } = await supabase.from("media_items").select("*").order("created_at", { ascending: false }).limit(100);
        if (error) throw error;
        const rows = (data ?? []) as Omit<SharedMediaItem, "mediaUrl">[];
        // Photos and other Storage-backed still media share one signing request.
        // Feed videos remain deferred until their player approaches the viewport.
        const stillMediaPaths = rows
          .filter(row => !row.media_mime_type.startsWith("video/") && !row.media_path.startsWith("mux://"))
          .map(row => row.media_path);
        const stillMediaUrls = await createSharedMediaUrls(stillMediaPaths);
        const hydrated = await Promise.all(rows.map(async row => {
          try {
            if (row.media_mime_type.startsWith("video/") && (row.content_type === "Post" || row.content_type === "Reel")) {
              return { ...row, mediaUrl: "" } as SharedMediaItem;
            }
            if (!row.media_mime_type.startsWith("video/") && !row.media_path.startsWith("mux://")) {
              const mediaUrl = stillMediaUrls.get(row.media_path);
              if (!mediaUrl) return null;
              return { ...row, mediaUrl } as SharedMediaItem;
            }
            return { ...row, mediaUrl: await getSharedMediaPlaybackUrl(row) } as SharedMediaItem;
          } catch (error) { console.warn("Passogram media is not currently playable:", row.id, error); return null; }
        }));
        if (!active) return;
        const ready = hydrated.filter((item): item is SharedMediaItem => Boolean(item));
        setRemoteMedia(ready);
        const mine = ready.filter(item => item.owner_id === userId);
        setMyMoments(mine.filter(item => item.content_type === "Moments").map(item => ({
          id: item.id, owner: "@you", image: item.mediaUrl, caption: item.caption, createdAt: new Date(item.created_at).toLocaleDateString(), mediaType: item.media_mime_type, videoMuted: item.video_muted, trimStart: item.trim_start, trimEnd: item.trim_end, collectionId: item.moment_collection_id ?? null
        })));
        const { data: collectionRows, error: collectionError } = await supabase.from("moment_collections")
          .select("id, owner_id, title, cover_media_item_id, privacy, sort_order, created_at")
          .eq("owner_id", userId).order("sort_order", { ascending: true }).order("created_at", { ascending: false });
        if (collectionError) throw collectionError;
        if (active) setMyMomentCollections((collectionRows ?? []) as MomentCollection[]);
        setMyCreations(mine.filter(item => item.content_type === "Post" || item.content_type === "Reel").map(item => ({
          id: item.id, type: item.content_type as "Post" | "Reel", image: item.mediaUrl, caption: item.caption, mediaType: item.media_mime_type
        })));
      } catch (error) {
        console.error("Passogram could not load shared media:", error);
      }
    }
    void loadSharedMedia();
    return () => { active = false; };
  }, []);
  useEffect(() => {
    const pending = remoteMedia.filter(item => item.media_mime_type.startsWith("video/") && (item.processing_status === "processing" || item.media_path.startsWith("mux://upload/")));
    if (!pending.length) return;
    let active = true;
    const checkPendingVideos = async () => {
      await Promise.all(pending.map(async item => {
        try {
          const { data, error } = await supabase.from("media_items")
            .select("processing_status, processing_error, mux_asset_id, media_path, playback_variants")
            .eq("id", item.id).maybeSingle();
          if (error) throw error;
          if (!active || !data) return;
          if (data.processing_status === "ready") {
            const playbackUrl = data.playback_variants?.hls_path
              ? await getEnginePlaybackUrl({ mediaItemId: item.id })
              : await getMuxMediaItemPlaybackUrl(item.id);
            if (!active) return;
            const readyItem = { ...item, media_path: data.media_path, playback_variants: data.playback_variants, mediaUrl: playbackUrl, processing_status: "ready" as const };
            setRemoteMedia(current => current.map(existing => existing.id === item.id ? readyItem : existing));
            setMyCreations(current => current.map(creation => creation.id === item.id ? { ...creation, image: playbackUrl } : creation));
          } else if (data.processing_status === "failed") {
            const failedItem = { ...item, processing_status: "failed" as const, processing_error: data.processing_error || "Video preparation failed." };
            setRemoteMedia(current => current.map(existing => existing.id === item.id ? failedItem : existing));
          }
        } catch (error) {
          console.warn("Passogram is still checking video preparation:", item.id, error);
        }
      }));
    };
    void checkPendingVideos();
    const timer = window.setInterval(() => { void checkPendingVideos(); }, 3000);
    return () => { active = false; window.clearInterval(timer); };
  }, [remoteMedia]);
  useEffect(() => {
    if (!currentUserIdForFeed) return;
    let active = true;
    async function loadProfileCollections() {
      try {
        const [savedPosts, savedReels, repostedPosts, repostedReels] = await Promise.all([
          supabase.from("post_saves").select("post_id").eq("user_id", currentUserIdForFeed),
          supabase.from("reel_saves").select("reel_id").eq("user_id", currentUserIdForFeed),
          supabase.from("post_reposts").select("post_id").eq("user_id", currentUserIdForFeed),
          supabase.from("reel_reposts").select("reel_id").eq("user_id", currentUserIdForFeed)
        ]);
        const failure = savedPosts.error || savedReels.error || repostedPosts.error || repostedReels.error;
        if (failure) throw failure;
        if (!active) return;
        setSavedPostIds((savedPosts.data ?? []).map(row => row.post_id));
        setSavedReelIds((savedReels.data ?? []).map(row => row.reel_id));
        setRepostedPostIds((repostedPosts.data ?? []).map(row => row.post_id));
        setRepostedReelIds((repostedReels.data ?? []).map(row => row.reel_id));
      } catch (error) {
        console.error("Passogram profile collections could not be loaded:", error);
      }
    }
    void loadProfileCollections();
    return () => { active = false; };
  }, [currentUserIdForFeed]);

  useEffect(() => {
    const postIds = [...new Set([
      ...remoteMedia.filter(item => item.content_type === "Post").map(item => item.id),
      ...posts.map(post => post.id)
    ])];
    if (!postIds.length) {
      setPostEngagementCounts({});
      setLiked([]);
      return;
    }
    let active = true;
    async function loadPostEngagementCounts() {
      try {
        const [likeRows, ...countRows] = await Promise.all([
          supabase.from("post_likes").select("post_id").eq("user_id", currentUserIdForFeed).in("post_id", postIds),
          ...postIds.map(postId => Promise.all([
            supabase.from("post_likes").select("*", { count: "exact", head: true }).eq("post_id", postId),
            supabase.from("comments").select("*", { count: "exact", head: true }).eq("post_id", postId),
            supabase.from("post_reposts").select("*", { count: "exact", head: true }).eq("post_id", postId)
          ]))
        ]);
        if (likeRows.error) throw likeRows.error;
        const nextCounts: Record<string, { likes: number; comments: number; reposts: number }> = {};
        postIds.forEach((postId, index) => {
          const [likesResult, commentsResult, repostsResult] = countRows[index] as [
            { count: number | null; error: { message: string } | null },
            { count: number | null; error: { message: string } | null },
            { count: number | null; error: { message: string } | null }
          ];
          const failure = likesResult.error || commentsResult.error || repostsResult.error;
          if (failure) throw failure;
          nextCounts[postId] = {
            likes: likesResult.count ?? 0,
            comments: commentsResult.count ?? 0,
            reposts: repostsResult.count ?? 0
          };
        });
        if (!active) return;
        setPostEngagementCounts(nextCounts);
        setLiked((likeRows.data ?? []).map(row => row.post_id));
      } catch (error) {
        console.error("Passogram post engagement counts could not be loaded:", error);
      }
    }
    void loadPostEngagementCounts();
    return () => { active = false; };
  }, [remoteMedia, currentUserIdForFeed]);

  useEffect(() => {
    const ownerIds = [...new Set(remoteMedia.map(item => item.owner_id))];
    if (!ownerIds.length) return;
    let active = true;
    async function loadReelCreators() {
      const { data, error } = await supabase.from("profiles")
        .select("id, username, full_name, avatar_url")
        .in("id", ownerIds);
      if (error) {
        console.warn("Passogram Reel creator profiles could not be loaded:", error);
        return;
      }
      if (!active) return;
      const mapped: Record<string, { username: string | null; full_name: string | null; avatar_url: string | null }> = {};
      for (const profile of data ?? []) mapped[profile.id] = {
        username: profile.username ?? null,
        full_name: profile.full_name ?? null,
        avatar_url: profile.avatar_url ?? null
      };
      setReelCreatorProfiles(previous => ({ ...previous, ...mapped }));
    }
    void loadReelCreators();
    return () => { active = false; };
  }, [remoteMedia]);

  useEffect(() => {
    if (activeTab !== "Reels") return;
    let active = true;
    async function refreshPublishedReels() {
      try {
        const { data, error } = await supabase.from("media_items")
          .select("*")
          .eq("content_type", "Reel")
          .order("created_at", { ascending: false })
          .limit(100);
        if (error) throw error;
        const rows = (data ?? []) as Omit<SharedMediaItem, "mediaUrl">[];
        // Keep Reel records lightweight here. ReelsScreen resolves only the
        // selected Reel and the upcoming Reel instead of signing every video at once.
        const hydrated = rows.map(row => ({ ...row, mediaUrl: "" } as SharedMediaItem));
        if (!active) return;
        const ready = hydrated.filter((item): item is SharedMediaItem => Boolean(item));
        setRemoteMedia(current => {
          const byId = new Map(current.map(item => [item.id, item]));
          for (const item of ready) byId.set(item.id, item);
          return [...byId.values()].sort((a, b) => b.created_at.localeCompare(a.created_at));
        });
      } catch (error) {
        console.error("Passogram could not refresh published Reels:", error);
      }
    }
    void refreshPublishedReels();
    return () => { active = false; };
  }, [activeTab]);

  const [activeCommentPost, setActiveCommentPost] = useState<(typeof posts)[number] | null>(null);
  const [comments, setComments] = useState<Comment[]>([]);
  const [commentsLoading, setCommentsLoading] = useState(false);
  const [commentDraft, setCommentDraft] = useState("");
  const [replyTo, setReplyTo] = useState<Comment | null>(null);
  const [commentUserId, setCommentUserId] = useState<string | null>(null);
  const [commentError, setCommentError] = useState("");
  const [sharePost, setSharePost] = useState<(typeof posts)[number] | null>(null);
  const [shareMessage, setShareMessage] = useState("");
  const [postMenu, setPostMenu] = useState<(typeof posts)[number] | null>(null);
  const [postMenuMessage, setPostMenuMessage] = useState("");
  const [spotlightPost, setSpotlightPost] = useState<(typeof posts)[number] | null>(null);
  const [postSpotlightId, setPostSpotlightId] = useState<string | null>(null);
  const [postSpotlightExpiry, setPostSpotlightExpiry] = useState<string | null>(null);
  const [postSpotlightBusy, setPostSpotlightBusy] = useState(false);
  const [postSpotlightError, setPostSpotlightError] = useState("");
  const [ownFollowCounts, setOwnFollowCounts] = useState({ followers: 0, following: 0 });
  useEffect(() => {
    let active = true;
    let channel: ReturnType<typeof supabase.channel> | null = null;
    const loadCounts = async () => {
      const { data: authData, error: authError } = await supabase.auth.getUser();
      if (authError) throw authError;
      const userId = authData.user?.id;
      if (!userId) return;
      const [followers, following] = await Promise.all([
        supabase.from("follows").select("follower_id", { count: "exact", head: true }).eq("following_id", userId),
        supabase.from("follows").select("following_id", { count: "exact", head: true }).eq("follower_id", userId)
      ]);
      if (followers.error) throw followers.error;
      if (following.error) throw following.error;
      if (active) setOwnFollowCounts({ followers: followers.count ?? 0, following: following.count ?? 0 });
      if (!channel) {
        channel = supabase.channel("own-follow-counts:" + userId)
          .on("postgres_changes", { event: "*", schema: "public", table: "follows", filter: "following_id=eq." + userId }, () => { void loadCounts().catch(error => console.warn("Follower counts refresh failed:", error)); })
          .on("postgres_changes", { event: "*", schema: "public", table: "follows", filter: "follower_id=eq." + userId }, () => { void loadCounts().catch(error => console.warn("Following counts refresh failed:", error)); })
          .subscribe();
      }
    };
    void loadCounts().catch(error => console.warn("Passogram follow counts could not load:", error));
    return () => { active = false; if (channel) void supabase.removeChannel(channel); };
  }, []);
  const [myProfileName, setMyProfileName] = useState("Your Name");
  const [myProfileHandle, setMyProfileHandle] = useState("@yourusername");
  const [myProfileBio, setMyProfileBio] = useState("A little introduction about yourself.");
  const [myProfileAvatarUrl, setMyProfileAvatarUrl] = useState<string | null>(null);
  const [myProfileThemeId, setMyProfileThemeId] = useState("midnight");
  const ownProfile: Profile = { ...profiles[0], name: myProfileName, handle: myProfileHandle, initials: myProfileName.trim().charAt(0).toUpperCase() || "Y", bio: myProfileBio, avatarUrl: myProfileAvatarUrl };
  const [profileStorageReady, setProfileStorageReady] = useState(false);
  const [profileEditOpen, setProfileEditOpen] = useState(false);
  const [profileContentTab, setProfileContentTab] = useState<"Post" | "Reels" | "Saved" | "Repost">("Post");
  const [profileCollectionKind, setProfileCollectionKind] = useState<"Post" | "Reels">("Post");
  const spotlightPreparationsRef = useRef(new WeakMap<Blob, Promise<{ userId: string; uploadId: string }>>());

  useEffect(() => {
    const handleSpotlightMediaSelected = (event: Event) => {
      const detail = (event as CustomEvent<{ media: Blob; mediaName: string }>).detail;
      if (!detail?.media || !detail.media.type.startsWith("video/")) return;
      setSpotlightUploadProgress(0);
      setSpotlightUploadStage("uploading");
      const preparation = (async () => {
        const userId = await getOrCreatePassogramUserId();
        const uploadId = await uploadSpotlightToMux(detail.media, value => setSpotlightUploadProgress(Math.round(value * 90)));
        setSpotlightUploadProgress(92);
        setSpotlightUploadStage("preparing");
        return { userId, uploadId };
      })();
      spotlightPreparationsRef.current.set(detail.media, preparation);
      void preparation.catch(error => console.error("Passogram early Spotlight upload failed:", error));
    };
    const handleSpotlightMediaCancelled = (event: Event) => {
      const detail = (event as CustomEvent<{ media: Blob }>).detail;
      if (!detail?.media) return;
      setSpotlightUploadProgress(null);
      setSpotlightUploadStage(null);
      const preparation = spotlightPreparationsRef.current.get(detail.media);
      spotlightPreparationsRef.current.delete(detail.media);
      if (preparation) void preparation.then(async ({ uploadId }) => {
        const { error: cancelError } = await supabase.functions.invoke("mux-cancel-upload", { body: { uploadId } });
        if (cancelError) console.warn("Passogram could not cancel the pending Mux upload:", cancelError);
      }).catch(error => console.warn("Passogram could not clean up a cancelled Spotlight upload:", error));
    };
    window.addEventListener("passogram:spotlight-media-selected", handleSpotlightMediaSelected);
    window.addEventListener("passogram:spotlight-media-cancelled", handleSpotlightMediaCancelled);
    return () => {
      window.removeEventListener("passogram:spotlight-media-selected", handleSpotlightMediaSelected);
      window.removeEventListener("passogram:spotlight-media-cancelled", handleSpotlightMediaCancelled);
    };
  }, []);

  useEffect(() => {
    const handleCreationPublished = (event: Event) => {
      const detail = (event as CustomEvent<{ type: "Spotlight" | "Moments" | "Post" | "Reel"; media: Blob; mediaName: string; additionalMedia?: Blob[]; additionalMediaNames?: string[]; caption: string; location?: string; taggedPeople?: string; audience?: string; selectedTrack?: string | null; musicStart?: number; musicEnd?: number; trimStart?: number; trimEnd?: number; videoMuted?: boolean; filterStyle?: string; transformStyle?: string; textLayers?: NonNullable<SpotlightContent["textLayers"]>; stickers?: string[]; drawingDataUrl?: string; momentCollectionId?: string; collectionTitle?: string; setAsCover?: boolean; coverMedia?: Blob; coverMediaName?: string; onProgress?: (message: string) => void; onComplete?: (error?: Error) => void }>).detail;
      if (!detail?.media) return;
      if (detail.type === "Spotlight") {
        void (async () => {
          try {
            const earlyPreparation = spotlightPreparationsRef.current.get(detail.media);
            let userId: string;
            let mediaPath: string;
            let uploadId: string | null = null;
            const isVideo = detail.media.type.startsWith("video/");
            if (isVideo) {
              if (earlyPreparation) {
                try {
                  ({ userId, uploadId } = await earlyPreparation);
                } catch (preparationError) {
                  // A failed background preparation must not poison publishing.
                  // Retry once when the user explicitly taps Done.
                  console.warn("Passogram early Spotlight preparation failed; retrying on publish:", preparationError);
                  userId = await getOrCreatePassogramUserId();
                  uploadId = await uploadSpotlightToMux(detail.media, value => setSpotlightUploadProgress(Math.round(value * 90)));
                } finally {
                  spotlightPreparationsRef.current.delete(detail.media);
                }
              } else {
                userId = await getOrCreatePassogramUserId();
                uploadId = await uploadSpotlightToMux(detail.media, value => setSpotlightUploadProgress(Math.round(value * 90)));
              }
              setSpotlightUploadProgress(92);
              setSpotlightUploadStage("preparing");
              mediaPath = "mux://upload/" + uploadId;
            } else {
              userId = await getOrCreatePassogramUserId();
              mediaPath = `${userId}/${crypto.randomUUID()}-${(detail.mediaName || "spotlight-photo").replace(/[^a-zA-Z0-9._-]/g, "-")}`;
              await uploadSpotlightToStorage(detail.media, mediaPath, value => setSpotlightUploadProgress(Math.round(value * 90)));
            }
            // The user may have switched accounts while a video was uploading.
            // Never attach this media to a session different from the one that began it.
            const confirmedUserId = await getOrCreatePassogramUserId();
            if (confirmedUserId !== userId) {
              if (isVideo && uploadId) {
                await supabase.functions.invoke("mux-cancel-upload", { body: { uploadId } }).catch(() => undefined);
              } else if (!isVideo) {
                await supabase.storage.from("spotlight-media").remove([mediaPath!]);
              }
              throw new Error("Your Passogram account changed during upload. Please select the Spotlight again.");
            }
            const { data: inserted, error: insertError } = await supabase.from("spotlights").insert({
              owner_id: userId,
              media_path: mediaPath,
              media_type: detail.media.type,
              caption: detail.caption ?? "",
              trim_start: detail.trimStart ?? null,
              trim_end: detail.trimEnd ?? null,
              video_muted: detail.videoMuted ?? false,
              filter_style: detail.filterStyle ?? null,
              transform_style: detail.transformStyle ?? null,
              text_layers: detail.textLayers ?? [],
              stickers: detail.stickers ?? [],
              drawing_data_url: detail.drawingDataUrl ?? null,
              processing_requested: false,
              processing_status: isVideo ? "processing" : "ready"
            }).select("id, expires_at").single();
            if (insertError || !inserted) {
              if (uploadId) await supabase.functions.invoke("mux-cancel-upload", { body: { uploadId } }).catch(() => undefined);
              else await supabase.storage.from("spotlight-media").remove([mediaPath]);
              throw insertError ?? new Error("Passogram could not save your Spotlight.");
            }
            if (detail.selectedTrack) {
              try {
                await saveMusicAttachment("spotlight", inserted.id, {
                  trackId: detail.selectedTrack, startSeconds: detail.musicStart ?? 0,
                  endSeconds: Math.max((detail.musicStart ?? 0) + 1, detail.musicEnd ?? 30), musicVolume: 0.8
                });
              } catch (musicError) {
                console.error("Spotlight published, but its selected music could not be attached:", musicError);
                window.alert("Your Spotlight was saved, but its selected music couldn't be attached. Please edit it and try again.");
              }
            }
            if (uploadId) {
              const { data: linkData, error: linkError } = await supabase.functions.invoke("mux-link-spotlight", {
                body: { spotlightId: inserted.id, uploadId }
              });
              if (linkError || !linkData?.linked) {
                await supabase.from("spotlights").delete().eq("id", inserted.id).eq("owner_id", userId);
                await supabase.functions.invoke("mux-cancel-upload", { body: { uploadId } }).catch(() => undefined);
                throw linkError ?? new Error("Passogram could not connect the video to your Spotlight.");
              }
            }
            const playbackUrl = isVideo ? "" : await getSpotlightSignedUrl(mediaPath, 24 * 60 * 60);
            const uploadedSpotlight: SpotlightContent = {
              id: inserted.id, mediaPath: mediaPath!, ownerId: userId, owner: myProfileName, handle: myProfileHandle, image: playbackUrl,
              caption: detail.caption ?? "", mediaType: detail.media.type, trimStart: detail.trimStart,
              trimEnd: detail.trimEnd, videoMuted: detail.videoMuted, filterStyle: detail.filterStyle,
              transformStyle: detail.transformStyle, textLayers: detail.textLayers, stickers: detail.stickers,
              drawingDataUrl: detail.drawingDataUrl, processingStatus: isVideo ? "processing" : "ready", playbackVariants: {}, expiresAt: inserted.expires_at, ownerAvatar: myProfileAvatarUrl
            };
            setMySpotlightContent(uploadedSpotlight);
            setActiveSpotlightKey("@you");
            setMySpotlightActive(true);
            if (isVideo) {
              setSpotlightUploadProgress(95);
              setSpotlightUploadStage("preparing");
              setPendingSpotlight(uploadedSpotlight);
              setPendingSpotlightProgress(0);
              setPendingSpotlightError("");
            } else {
              setActiveSpotlight(uploadedSpotlight);
            }
            setViewedSpotlights(current => {
              const next = { ...current, "@you": false };
              localStorage.setItem("passogram-viewed-spotlights", JSON.stringify(next));
              return next;
            });
            detail.onComplete?.();
          } catch (error) {
            console.error("Passogram could not publish Spotlight:", error);
            const publishError = error instanceof Error ? error : new Error("Spotlight couldn't be saved. Please try again.");
            detail.onComplete?.(publishError);
            if (!detail.onComplete) window.alert(publishError.message);
          }
        })();
      }
      if (detail.type === "Moments" || detail.type === "Post" || detail.type === "Reel") {
        void (async () => {
          let createdCollectionId: string | null = null;
          let createdCoverItem: SharedMediaItem | null = null;
          const uploadedPostAlbum: SharedMediaItem[] = [];
          try {
            let collectionId = detail.momentCollectionId || null;
            if (detail.type === "Moments" && detail.collectionTitle) {
              const ownerId = await getOrCreatePassogramUserId();
              const { data: collection, error: collectionInsertError } = await supabase.from("moment_collections")
                .insert({ owner_id: ownerId, title: detail.collectionTitle.trim(), privacy: detail.audience || "Everyone" })
                .select("id, owner_id, title, cover_media_item_id, privacy, sort_order, created_at").single();
              if (collectionInsertError || !collection) throw collectionInsertError ?? new Error("Could not create your Moment collection.");
              collectionId = collection.id;
              createdCollectionId = collection.id;
              if (detail.coverMedia) {
                createdCoverItem = await uploadSharedMedia({
                  type: "Moments", media: detail.coverMedia, mediaName: detail.coverMediaName || "moment-cover",
                  caption: "", audience: detail.audience, momentCollectionId: null, onProgress: detail.onProgress
                });
              }
            }
            if (detail.type === "Moments" && !collectionId) throw new Error("Choose a Moment collection before saving.");
            const postAlbumId = detail.type === "Post" && detail.additionalMedia?.length ? crypto.randomUUID() : null;
            const mediaDetail = { ...detail, momentCollectionId: collectionId, type: detail.type as "Moments" | "Post" | "Reel", onProgress: detail.onProgress };
            let shared: SharedMediaItem;
            if (detail.type === "Post") {
              const extraMedia = Array.isArray(detail.additionalMedia) ? detail.additionalMedia as Blob[] : [];
              const extraNames = Array.isArray(detail.additionalMediaNames) ? detail.additionalMediaNames as string[] : [];
              const totalPhotos = 1 + extraMedia.length;
              const progressForPhoto = (index: number) => ({
                progressStart: index / totalPhotos * 100,
                progressEnd: (index + 1) / totalPhotos * 100
              });
              shared = await uploadSharedMedia({ ...mediaDetail, postAlbumId, postAlbumPosition: 0, ...progressForPhoto(0) });
              uploadedPostAlbum.push(shared);
              for (let index = 0; index < extraMedia.length; index++) {
                const extra = await uploadSharedMedia({
                  ...mediaDetail, media: extraMedia[index],
                  mediaName: extraNames[index] || "post-photo-" + (index + 2),
                  postAlbumId, postAlbumPosition: index + 1, ...progressForPhoto(index + 1)
                });
                uploadedPostAlbum.push(extra);
              }
            } else {
              shared = await uploadSharedMedia(mediaDetail);
            }
            if (detail.selectedTrack) {
              const musicSurface = detail.type === "Post" ? "posts" : detail.type === "Reel" ? "reels" : "moments";
              try {
                await saveMusicAttachment(musicSurface, shared.id, {
                  trackId: detail.selectedTrack, startSeconds: detail.musicStart ?? 0,
                  endSeconds: Math.max((detail.musicStart ?? 0) + 1, detail.musicEnd ?? 30), musicVolume: 0.8
                });
              } catch (musicError) {
                console.error("Content published, but its selected music could not be attached:", musicError);
                window.alert("Your content was saved, but its selected music couldn't be attached. Please edit it and try again.");
              }
            }
            const chosenCoverId = createdCoverItem?.id ?? (detail.setAsCover ? shared.id : null);
            if (detail.type === "Moments" && collectionId) {
              const currentCollection = myMomentCollections.find(item => item.id === collectionId);
              if (chosenCoverId || (!createdCollectionId && !currentCollection?.cover_media_item_id)) {
                const coverId = chosenCoverId || shared.id;
                const { error: coverError } = await supabase.from("moment_collections").update({ cover_media_item_id: coverId, updated_at: new Date().toISOString() }).eq("id", collectionId);
                if (coverError) throw coverError;
              }
              setMyMomentCollections(current => {
                const existing = current.find(item => item.id === collectionId);
                const coverId = chosenCoverId || (!existing?.cover_media_item_id ? shared.id : existing.cover_media_item_id);
                const fresh: MomentCollection = existing
                  ? { ...existing, cover_media_item_id: coverId }
                  : { id: collectionId!, owner_id: shared.owner_id, title: detail.collectionTitle || "Moment", cover_media_item_id: coverId, privacy: (detail.audience || "Everyone") as MomentCollection["privacy"], sort_order: current.length, created_at: new Date().toISOString() };
                return existing ? current.map(item => item.id === collectionId ? fresh : item) : [fresh, ...current];
              });
            }
            setRemoteMedia(current => [...(uploadedPostAlbum.length ? uploadedPostAlbum : [shared]), ...(createdCoverItem ? [createdCoverItem] : []), ...current.filter(item => !uploadedPostAlbum.some(uploaded => uploaded.id === item.id) && item.id !== shared.id && item.id !== createdCoverItem?.id)]);
            if (detail.type === "Moments") {
              setMyMoments(current => [{ id: shared.id, owner: "@you", image: shared.mediaUrl, caption: shared.caption, createdAt: "Just now", mediaType: shared.media_mime_type, videoMuted: shared.video_muted, trimStart: shared.trim_start, trimEnd: shared.trim_end, collectionId }, ...(createdCoverItem ? [{ id: createdCoverItem.id, owner: "@you", image: createdCoverItem.mediaUrl, caption: "", createdAt: "Just now", mediaType: createdCoverItem.media_mime_type, collectionId: null }] : []), ...current.filter(item => item.id !== createdCoverItem?.id)]);
            } else {
              setMyCreations(current => [{ id: shared.id, type: detail.type as "Post" | "Reel", image: shared.mediaUrl, caption: shared.caption, mediaType: shared.media_mime_type }, ...current]);
            }
            detail.onComplete?.();
          } catch (error) {
            if (createdCollectionId) await supabase.from("moment_collections").delete().eq("id", createdCollectionId);
            for (const uploaded of uploadedPostAlbum) {
              await supabase.from("media_items").delete().eq("id", uploaded.id).eq("owner_id", uploaded.owner_id);
              if (!uploaded.media_path.startsWith("mux://")) await supabase.storage.from("passogram-media").remove([uploaded.media_path]);
            }
            if (createdCoverItem) {
              await supabase.from("media_items").delete().eq("id", createdCoverItem.id).eq("owner_id", createdCoverItem.owner_id);
              if (!createdCoverItem.media_path.startsWith("mux://")) await supabase.storage.from("passogram-media").remove([createdCoverItem.media_path]);
            }
            console.error("Passogram could not publish shared media:", error);
            detail.onComplete?.(error instanceof Error ? error : new Error("Your media couldn't sync to Passogram."));
            window.alert("Your media couldn't sync to Passogram. Please check your connection and try publishing again.");
          }
        })();
      }
    };
    window.addEventListener("passogram:creation-published", handleCreationPublished);
    return () => window.removeEventListener("passogram:creation-published", handleCreationPublished);
  }, [myProfileName, myProfileHandle, myProfileAvatarUrl, myMomentCollections]);


  useEffect(() => {
    if (!pendingSpotlight) return;
    let active = true;
    let timer: number | null = null;
    const check = async () => {
      try {
        const { data, error } = await supabase.from("spotlights")
          .select("processing_status, processing_error, playback_variants")
          .eq("id", pendingSpotlight.id).maybeSingle();
        if (error) throw error;
        if (!active || !data) return;
        let videoReady = data.processing_status === "ready" && Boolean(data.playback_variants?.hls_path);
        if (!videoReady && String(pendingSpotlight.mediaPath ?? "").startsWith("mux://")) {
          const { data: muxAsset, error: muxError } = await supabase.from("spotlight_mux_assets")
            .select("status").eq("spotlight_id", pendingSpotlight.id).maybeSingle();
          if (muxError) throw muxError;
          videoReady = muxAsset?.status === "ready";
        }
        if (videoReady) {
          const playbackUrl = await getMuxSpotlightPlaybackUrl(pendingSpotlight.id);
          if (active) {
            setPendingSpotlightProgress(100);
            setSpotlightUploadProgress(100);
            setSpotlightUploadStage(null);
            const readySpotlight = { ...pendingSpotlight, image: playbackUrl, processingStatus: "ready" as const };
            setMySpotlightContent(readySpotlight);
            setActiveSpotlight(readySpotlight);
            setPendingSpotlight(null);
            window.setTimeout(() => setSpotlightUploadProgress(null), 1200);
          }
        } else if (data.processing_status === "failed") {
          if (active) {
            setPendingSpotlightError(data.processing_error || "Spotlight preparation failed. Please try again.");
            setSpotlightUploadProgress(100);
            setSpotlightUploadStage(null);
            setPendingSpotlight(null);
            window.setTimeout(() => setSpotlightUploadProgress(null), 1800);
          }
        }
      } catch (error) {
        console.error("Passogram could not check Spotlight preparation:", error);
      }
    };
    void check();
    timer = window.setInterval(() => { void check(); }, 2500);
    return () => { active = false; if (timer !== null) window.clearInterval(timer); };
  }, [pendingSpotlight?.id]);

  useEffect(() => {
    let active = true;
    async function restoreMySpotlight() {
      try {
        const userId = await getOrCreatePassogramUserId();
        const { data, error } = await supabase.from("spotlights")
          .select("id, media_path, media_type, caption, trim_start, trim_end, video_muted, filter_style, transform_style, text_layers, stickers, drawing_data_url, expires_at, processing_status, playback_variants")
          .eq("owner_id", userId)
          .gt("expires_at", new Date().toISOString())
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        if (error) throw error;
        if (!active) return;
        if (!data) {
          setMySpotlightActive(false);
          setMySpotlightContent(null);
          return;
        }
        // Keep the Spotlight indicator visible while Mux playback is being prepared.
        setMySpotlightActive(true);
        const isVideo = String(data.media_type).startsWith("video/");
        let playbackUrl = "";
        let isVideoReady = false;
        if (isVideo) {
          if (data.processing_status === "ready" && data.playback_variants?.hls_path) {
            playbackUrl = await getMuxSpotlightPlaybackUrl(data.id);
            isVideoReady = true;
          } else if (String(data.media_path).startsWith("mux://")) {
            const { data: muxAsset, error: muxAssetError } = await supabase.from("spotlight_mux_assets")
              .select("status").eq("spotlight_id", data.id).maybeSingle();
            if (muxAssetError) throw muxAssetError;
            isVideoReady = muxAsset?.status === "ready";
            if (isVideoReady) playbackUrl = await getMuxSpotlightPlaybackUrl(data.id);
          }
        } else {
          const remainingSeconds = Math.max(1, Math.floor((new Date(data.expires_at).getTime() - Date.now()) / 1000));
          playbackUrl = await getSpotlightSignedUrl(data.media_path, remainingSeconds);
        }
        const restored: SpotlightContent = {
          id: data.id, mediaPath: data.media_path, ownerId: userId, owner: myProfileName, handle: myProfileHandle, image: playbackUrl,
          caption: data.caption, mediaType: data.media_type, trimStart: data.trim_start,
          trimEnd: data.trim_end, videoMuted: data.video_muted, filterStyle: data.filter_style,
          transformStyle: data.transform_style, textLayers: data.text_layers ?? [],
          stickers: data.stickers ?? [], drawingDataUrl: data.drawing_data_url,
          processingStatus: isVideo ? (isVideoReady ? "ready" : data.processing_status ?? "processing") : "ready",
          playbackVariants: {}, expiresAt: data.expires_at, ownerAvatar: myProfileAvatarUrl
        };
        setMySpotlightContent(restored);
        setMySpotlightActive(true);
        if (isVideo && !isVideoReady) {
          setPendingSpotlight(restored);
          setPendingSpotlightProgress(0);
          setPendingSpotlightError("");
        } else {
          setPendingSpotlight(null);
        }
      } catch (error) {
        console.error("Passogram could not restore Spotlight:", error);
      }
    }
    void restoreMySpotlight();
    return () => { active = false; };
  }, [myProfileName, myProfileHandle, myProfileAvatarUrl]);

  useEffect(() => {
    try {
      const saved = localStorage.getItem("passogram-my-profile");
      if (saved) {
        const profile = JSON.parse(saved) as { name?: string; handle?: string; bio?: string; avatarUrl?: string | null; themeId?: string };
        if (profile.name) setMyProfileName(profile.name);
        if (profile.handle) setMyProfileHandle(profile.handle);
        if (profile.bio) setMyProfileBio(profile.bio);
        if (profile.avatarUrl) setMyProfileAvatarUrl(profile.avatarUrl);
        if (profile.themeId) setMyProfileThemeId(profile.themeId);
      }
    } catch (error) {
      console.warn("Passogram profile details could not be loaded:", error);
    } finally {
      // Do not let the initial default React state overwrite an older custom
      // profile before the device's saved profile has been read.
      setProfileStorageReady(true);
    }
  }, []);

  useEffect(() => {
    if (!profileStorageReady) return;
    localStorage.setItem("passogram-my-profile", JSON.stringify({
      name: myProfileName, handle: myProfileHandle, bio: myProfileBio, avatarUrl: myProfileAvatarUrl, themeId: myProfileThemeId
    }));
  }, [myProfileName, myProfileHandle, myProfileBio, myProfileAvatarUrl, myProfileThemeId]);

  useEffect(() => {
    let active = true;
    let profileChannel: ReturnType<typeof supabase.channel> | null = null;
    let currentUserId: string | null = null;
    let profileLoadGeneration = 0;

    const applyCloudProfile = (data: {
      full_name?: string | null;
      username?: string | null;
      bio?: string | null;
      avatar_url?: string | null;
      profile_theme_id?: string | null;
      is_private?: boolean | null;
    }) => {
      if (!active) return;
      setAccountIsPrivate(Boolean(data.is_private));
      setMyProfileName(data.full_name || "Your Name");
      setMyProfileHandle(data.username ? "@" + data.username : "@yourusername");
      setMyProfileBio(data.bio || "");
      // A missing cloud avatar must not erase a locally saved profile photo.
      if (typeof data.avatar_url === "string" && data.avatar_url.trim()) setMyProfileAvatarUrl(data.avatar_url);
      setMyProfileThemeId(data.profile_theme_id || "midnight");
    };

    async function loadCloudProfile() {
      const loadGeneration = ++profileLoadGeneration;
      try {
        // Always resolve the current auth session. A cached ID can become stale
        // when the user signs into a different Passogram account in this tab.
        const userId = await getOrCreatePassogramUserId();
        if (currentUserId !== userId) {
          if (profileChannel) {
            void supabase.removeChannel(profileChannel);
            profileChannel = null;
          }
          currentUserId = userId;
        }
        const { data, error } = await supabase
          .from("profiles")
          .select("full_name, username, bio, avatar_url, profile_theme_id, is_private")
          .eq("id", userId)
          .maybeSingle();
        if (error) throw error;
        if (!active || loadGeneration !== profileLoadGeneration) return;
        if (data) {
          const isFallbackProfile =
            data.username === `member_${userId.replace(/-/g, "").slice(0, 8)}` &&
            data.full_name === "Passogram Member";

          // Earlier Passogram previews kept profile edits only in this device's
          // local storage. If the cloud still has the generated fallback, safely
          // migrate those custom details instead of replacing them with defaults.
          if (isFallbackProfile) {
            try {
              const saved = localStorage.getItem("passogram-my-profile");
              const localProfile = saved ? JSON.parse(saved) as {
                name?: string; handle?: string; bio?: string;
                avatarUrl?: string | null; themeId?: string;
              } : null;
              const localName = localProfile?.name?.trim() ?? "";
              const localUsername = localProfile?.handle?.trim().replace(/^@/, "").toLowerCase() ?? "";
              const hasCustomLocalProfile =
                Boolean(localName && localName !== "Your Name" && localName !== "Passogram Member") ||
                Boolean(localUsername && localUsername !== "yourusername" && localUsername !== data.username);

              if (hasCustomLocalProfile && /^[a-z0-9._]{3,25}$/.test(localUsername) && localName) {
                const { data: migrated, error: migrationError } = await supabase
                  .from("profiles")
                  .upsert({
                    id: userId,
                    username: localUsername,
                    full_name: localName,
                    bio: localProfile?.bio ?? "",
                    avatar_url: localProfile?.avatarUrl ?? null,
                    profile_theme_id: localProfile?.themeId ?? "midnight",
                    updated_at: new Date().toISOString()
                  }, { onConflict: "id" })
                  .select("full_name, username, bio, avatar_url, profile_theme_id, is_private")
                  .single();

                if (migrationError) throw migrationError;
                if (active && loadGeneration === profileLoadGeneration && migrated) applyCloudProfile(migrated);
              } else {
                applyCloudProfile(data);
              }
            } catch (migrationError) {
              console.warn("Passogram could not migrate this device's saved profile:", migrationError);
              if (active && loadGeneration === profileLoadGeneration) applyCloudProfile(data);
            }
          } else {
            applyCloudProfile(data);
          }
        }

        if (active && loadGeneration === profileLoadGeneration && !profileChannel) {
          profileChannel = supabase
            .channel("passogram-profile-" + userId)
            .on("postgres_changes", {
              event: "*",
              schema: "public",
              table: "profiles",
              filter: "id=eq." + userId
            }, payload => applyCloudProfile(payload.new as {
              full_name?: string | null;
              username?: string | null;
              bio?: string | null;
              avatar_url?: string | null;
              profile_theme_id?: string | null;
              is_private?: boolean | null;
            }))
            .subscribe();
        }
      } catch (error) {
        console.warn("Passogram cloud profile could not be loaded:", error);
      }
    }

    const refreshWhenVisible = () => {
      if (document.visibilityState === "visible") void loadCloudProfile();
    };
    const { data: authStateListener } = supabase.auth.onAuthStateChange(event => {
      if (event === "SIGNED_IN" || event === "USER_UPDATED") {
        // Defer Supabase queries until after the auth callback has completed.
        window.setTimeout(() => { if (active) void loadCloudProfile(); }, 0);
      }
    });
    window.addEventListener("focus", refreshWhenVisible);
    document.addEventListener("visibilitychange", refreshWhenVisible);
    void loadCloudProfile();

    return () => {
      active = false;
      window.removeEventListener("focus", refreshWhenVisible);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
      authStateListener.subscription.unsubscribe();
      if (profileChannel) void supabase.removeChannel(profileChannel);
    };
  }, []);

  function openProfileEditor() {
    setProfileEditOpen(true);
  }

  async function shareMyProfile() {
    const url = window.location.origin + window.location.pathname + "#my-page";
    try {
      const nativeShare = Reflect.get(navigator, "share");
      if (typeof nativeShare === "function") {
        await nativeShare.call(navigator, { title: "My Passogram profile", text: "Find me on Passogram", url });
      } else if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
        window.alert("Profile link copied: " + url);
      } else {
        window.alert("Sharing is not available in this browser.");
      }
    } catch (error) {
      if (!(error instanceof Error && error.name === "AbortError")) console.error("Profile sharing failed:", error);
    }
  }


  useEffect(() => {
    let active = true;

    async function loadSavedLikes() {
      let { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      if (sessionError) throw sessionError;

      let userId = sessionData.session?.user.id;
      if (!userId) {
        const { data, error } = await supabase.auth.signInAnonymously();
        if (error) throw error;
        userId = data.user?.id;
      }
      if (!userId) throw new Error("Passogram could not establish a user session.");

      const { data, error } = await supabase
        .from("post_likes")
        .select("post_id, user_id")
        .in("post_id", [...posts.map(post => post.id), ...remoteMedia.filter(item => item.content_type === "Post").map(item => item.id)]);
      if (error) throw error;

      if (active) {
        setLiked((data ?? [])
          .filter(like => like.user_id === userId)
          .map(like => like.post_id));
      }
    }

    loadSavedLikes().catch(error => {
      console.error("Passogram could not load saved likes:", error);
    });

    return () => {
      active = false;
    };
  }, [remoteMedia]);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [remoteAccountResults, setRemoteAccountResults] = useState<Profile[]>([]);
  const [accountSearchLoading, setAccountSearchLoading] = useState(false);
  const [accountSearchError, setAccountSearchError] = useState("");
  const [searchCategory, setSearchCategory] = useState<"Accounts" | "Reels" | "Posts" | "Verified users">("Accounts");
  const [selectedProfile, setSelectedProfile] = useState<Profile | null>(null);
  const [selectedProfileActivity, setSelectedProfileActivity] = useState<{ isOnline: boolean; lastActiveAt: string | null }>({ isOnline: false, lastActiveAt: null });
  const [profileFollowStats, setProfileFollowStats] = useState({ followers: 0, following: 0, isFollowing: false, isFollowedByViewer: false });
  const [profileFollowBusy, setProfileFollowBusy] = useState(false);
  const [profileFollowError, setProfileFollowError] = useState("");
  const [activeProfileMoment, setActiveProfileMoment] = useState<ProfileMoment | null>(null);
  const [momentMenuOpen, setMomentMenuOpen] = useState(false);
  const [momentPaused, setMomentPaused] = useState(false);
  const [momentProgress, setMomentProgress] = useState(0);
  const momentProgressRef = useRef(0);
  const [momentActionMessage, setMomentActionMessage] = useState("");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [accountIsPrivate, setAccountIsPrivate] = useState(false);
  const [privacyBusy, setPrivacyBusy] = useState(false);
  const [privacyError, setPrivacyError] = useState("");
  const [showOnlineStatus, setShowOnlineStatus] = useState(true);
  const [showLastActive, setShowLastActive] = useState(true);
  const [activityPrivacyBusy, setActivityPrivacyBusy] = useState(false);
  const [activityPrivacyError, setActivityPrivacyError] = useState("");

  useEffect(() => {
    let active = true;
    const applyMemberAccessibility = async () => {
      try {
        const { data: authData, error: authError } = await supabase.auth.getUser();
        if (authError || !authData.user) return;
        const { data: preferences, error: preferencesError } = await supabase.from("passogram_member_settings")
          .select("text_scale,reduced_motion,high_contrast")
          .eq("user_id", authData.user.id).maybeSingle();
        if (preferencesError) throw preferencesError;
        if (!active) return;
        const root = document.documentElement;
        root.dataset.passogramTextScale = preferences?.text_scale || "normal";
        root.classList.toggle("passogram-reduced-motion", Boolean(preferences?.reduced_motion));
        root.classList.toggle("passogram-high-contrast", Boolean(preferences?.high_contrast));
      } catch (error) {
        console.warn("Passogram accessibility preferences could not be applied:", error);
      }
    };
    const { data: authListener } = supabase.auth.onAuthStateChange(() => {
      window.setTimeout(() => { if (active) void applyMemberAccessibility(); }, 0);
    });
    void applyMemberAccessibility();
    return () => { active = false; authListener.subscription.unsubscribe(); };
  }, []);


  useEffect(() => {
    let active = true;
    let userId: string | null = null;
    let heartbeat: number | null = null;
    const setActivity = async (isOnline: boolean) => {
      if (!userId) return;
      const { error } = await supabase.rpc("set_profile_activity", { p_is_online: isOnline });
      if (error && active) console.warn("Passogram activity status could not sync:", error);
    };
    const syncVisibility = () => { void setActivity(document.visibilityState === "visible"); };
    const markOffline = () => { void setActivity(false); };
    async function startActivityTracking() {
      const { data, error } = await supabase.auth.getUser();
      if (error || !data.user || !active) return;
      userId = data.user.id;
      const { data: preferences, error: preferencesError } = await supabase
        .from("profile_activity_preferences")
        .select("show_online_status,show_last_active")
        .eq("user_id", userId).maybeSingle();
      if (preferencesError) console.warn("Passogram activity privacy could not load:", preferencesError);
      if (preferences && active) {
        setShowOnlineStatus(preferences.show_online_status);
        setShowLastActive(preferences.show_last_active);
      }
      syncVisibility();
      heartbeat = window.setInterval(syncVisibility, 45000);
      document.addEventListener("visibilitychange", syncVisibility);
      window.addEventListener("pagehide", markOffline);
    }
    void startActivityTracking();
    return () => {
      active = false;
      if (heartbeat !== null) window.clearInterval(heartbeat);
      document.removeEventListener("visibilitychange", syncVisibility);
      window.removeEventListener("pagehide", markOffline);
      if (userId) void supabase.rpc("set_profile_activity", { p_is_online: false });
    };
  }, []);
  const [followRequests, setFollowRequests] = useState<FollowRequestItem[]>([]);
  const [followRequestsLoading, setFollowRequestsLoading] = useState(false);
  const [followRequestActionId, setFollowRequestActionId] = useState("");
  const [appearance, setAppearance] = useState<UniversalAppearance>(() => {
    try {
      const saved = localStorage.getItem("passogram-universal-appearance");
      return saved ? { ...DEFAULT_APPEARANCE, ...JSON.parse(saved) } : DEFAULT_APPEARANCE;
    } catch { return DEFAULT_APPEARANCE; }
  });

  const [appearancePreferencesReady, setAppearancePreferencesReady] = useState(false);
  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const userId = await getOrCreatePassogramUserId();
        const { data, error } = await supabase.from("profiles")
          .select("appearance_preferences").eq("id", userId).maybeSingle();
        if (error) throw error;
        const saved = data?.appearance_preferences;
        if (active && saved && typeof saved === "object" && !Array.isArray(saved)) {
          setAppearance(current => ({ ...DEFAULT_APPEARANCE, ...current, ...saved }));
        }
      } catch (error) {
        console.warn("Passogram appearance preferences could not be loaded from the account:", error);
      } finally {
        if (active) setAppearancePreferencesReady(true);
      }
    })();
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!appearancePreferencesReady) return;
    let active = true;
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const userId = await getOrCreatePassogramUserId();
          const { error } = await supabase.from("profiles").update({
            appearance_preferences: appearance,
            updated_at: new Date().toISOString()
          }).eq("id", userId);
          if (error) throw error;
        } catch (error) {
          if (active) console.warn("Passogram appearance preferences could not be saved to the account:", error);
        }
      })();
    }, 450);
    return () => { active = false; window.clearTimeout(timer); };
  }, [appearance, appearancePreferencesReady]);

  useEffect(() => {
    let active = true;
    const profileId = selectedProfile?.id;
    if (!profileId) {
      setProfileFollowStats({ followers: 0, following: 0, isFollowing: false, isFollowedByViewer: false });
      setProfileFollowError("");
      return () => { active = false; };
    }
    const loadProfileFollowStats = async () => {
      try {
        const { data: authData, error: authError } = await supabase.auth.getUser();
        if (authError) throw authError;
        const viewerId = authData.user?.id;
        if (!viewerId) return;
        const [followersResult, followingResult, relationResult, followedByResult] = await Promise.all([
          supabase.from("follows").select("follower_id", { count: "exact", head: true }).eq("following_id", profileId),
          supabase.from("follows").select("following_id", { count: "exact", head: true }).eq("follower_id", profileId),
          supabase.from("follows").select("follower_id").eq("follower_id", viewerId).eq("following_id", profileId).maybeSingle(),
          supabase.from("follows").select("follower_id").eq("follower_id", profileId).eq("following_id", viewerId).maybeSingle()
        ]);
        if (followersResult.error) throw followersResult.error;
        if (followingResult.error) throw followingResult.error;
        if (relationResult.error) throw relationResult.error;
        if (followedByResult.error) throw followedByResult.error;
        if (active) setProfileFollowStats({
          followers: followersResult.count ?? 0,
          following: followingResult.count ?? 0,
          isFollowing: Boolean(relationResult.data),
          isFollowedByViewer: Boolean(followedByResult.data)
        });
      } catch (error) {
        if (active) setProfileFollowError(error instanceof Error ? error.message : "Follow information couldn't be loaded.");
      }
    };
    void loadProfileFollowStats();
    const channel = supabase.channel("profile-follow-stats-" + profileId)
      .on("postgres_changes", { event: "*", schema: "public", table: "follows" }, () => { void loadProfileFollowStats(); })
      .subscribe();
    return () => {
      active = false;
      void supabase.removeChannel(channel);
    };
  }, [selectedProfile?.id]);

  useEffect(() => {
    const profileId = selectedProfile?.id;
    if (!profileId || selectedProfile.handle === myProfileHandle) return;
    let active = true;
    void (async () => {
      try {
        const { data, error } = await supabase.from("profiles")
          .select("profile_theme_id")
          .eq("id", profileId)
          .maybeSingle();
        if (error) throw error;
        if (!active || !data) return;
        setSelectedProfile(current => current?.id === profileId
          ? { ...current, themeId: data.profile_theme_id || "midnight" }
          : current);
      } catch (error) {
        console.warn("Passogram visitor profile theme could not be loaded:", error);
      }
    })();
    return () => { active = false; };
  }, [selectedProfile?.id, selectedProfile?.handle, myProfileHandle]);

  useEffect(() => {
    const profileId = selectedProfile?.id;
    if (!profileId || selectedProfile?.handle === myProfileHandle) {
      setSelectedProfileActivity({ isOnline: false, lastActiveAt: null });
      return;
    }
    let active = true;
    const refreshSelectedProfileActivity = async () => {
      const { data, error } = await supabase.rpc("get_profile_activity", { p_user_ids: [profileId] });
      if (error || !active) return;
      const status = (data ?? []).find((item: { user_id: string }) => item.user_id === profileId);
      setSelectedProfileActivity({ isOnline: Boolean(status?.is_online), lastActiveAt: status?.last_active_at ?? null });
    };
    void refreshSelectedProfileActivity();
    const interval = window.setInterval(() => { void refreshSelectedProfileActivity(); }, 30000);
    return () => { active = false; window.clearInterval(interval); };
  }, [selectedProfile?.id, selectedProfile?.handle, myProfileHandle]);

  useEffect(() => {
    if (!activeProfileMoment || momentBackEntryRef.current) return;
    window.history.pushState({ ...(window.history.state ?? {}), passogramMomentViewer: true }, "", window.location.href);
    momentBackEntryRef.current = true;
    const handleMomentBack = () => {
      if (!momentBackEntryRef.current) return;
      momentBackEntryRef.current = false;
      setActiveProfileMoment(null);
      setMomentMenuOpen(false);
      setMomentActionMessage("");
    };
    window.addEventListener("popstate", handleMomentBack);
    return () => window.removeEventListener("popstate", handleMomentBack);
  }, [Boolean(activeProfileMoment)]);

  useEffect(() => {
    if (!activeMomentCollection || momentCollectionBackEntryRef.current) return;
    window.history.pushState({ ...(window.history.state ?? {}), passogramMomentCollectionMenu: true }, "", window.location.href);
    momentCollectionBackEntryRef.current = true;
    const handleCollectionBack = () => {
      if (!momentCollectionBackEntryRef.current) return;
      momentCollectionBackEntryRef.current = false;
      setActiveMomentCollection(null);
    };
    window.addEventListener("popstate", handleCollectionBack);
    return () => window.removeEventListener("popstate", handleCollectionBack);
  }, [Boolean(activeMomentCollection)]);

  function openMomentCollectionActions(collection: MomentCollection, tile: HTMLElement) {
    const rect = tile.getBoundingClientRect();
    const menuWidth = Math.min(250, window.innerWidth - 24);
    const menuHeight = 112;
    const rightSide = rect.right + 8;
    const left = rightSide + menuWidth <= window.innerWidth - 12
      ? rightSide
      : Math.max(12, rect.left - menuWidth - 8);
    const top = Math.max(12, Math.min(rect.top + rect.height / 2 - menuHeight / 2, window.innerHeight - menuHeight - 12));
    setMomentCollectionMenuPosition({ top, left });
    setActiveMomentCollection(collection);
  }

  function beginEditMomentCover(collection: MomentCollection) {
    setCoverEditCollection(collection);
    closeMomentCollectionActions();
    window.setTimeout(() => momentCoverFileInputRef.current?.click(), 0);
  }

  async function handleMomentCoverFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    const collection = coverEditCollection;
    event.currentTarget.value = "";
    if (!file || !collection) return;
    try {
      if (!file.type.startsWith("image/") && !file.type.startsWith("video/")) throw new Error("Choose an image or video for your Moment cover.");
      const ownerId = await getOrCreatePassogramUserId();
      const uploaded = await uploadSharedMedia({
        type: "Moments", media: file, mediaName: file.name || "moment-cover",
        caption: "", audience: collection.privacy, momentCollectionId: null
      });
      const { error } = await supabase.from("moment_collections")
        .update({ cover_media_item_id: uploaded.id, updated_at: new Date().toISOString() })
        .eq("id", collection.id).eq("owner_id", ownerId);
      if (error) {
        await supabase.from("media_items").delete().eq("id", uploaded.id).eq("owner_id", ownerId);
        if (!uploaded.media_path.startsWith("mux://")) await supabase.storage.from("passogram-media").remove([uploaded.media_path]);
        throw error;
      }
      const nextMoment: ProfileMoment = {
        id: uploaded.id, owner: "@you", image: uploaded.mediaUrl, caption: "",
        createdAt: "Cover", mediaType: uploaded.media_mime_type, collectionId: null
      };
      setRemoteMedia(current => [uploaded, ...current.filter(item => item.id !== uploaded.id)]);
      setMyMoments(current => [nextMoment, ...current.filter(item => item.id !== uploaded.id)]);
      setMyMomentCollections(current => current.map(item => item.id === collection.id ? { ...item, cover_media_item_id: uploaded.id } : item));
      setCoverEditCollection(null);
    } catch (error) {
      console.error("Passogram could not update this Moment cover:", error);
      window.alert(error instanceof Error ? error.message : "The Moment cover couldn't be updated. Please try again.");
    }
  }

  function closeMomentCollectionActions() {
    setActiveMomentCollection(null);
    setMomentCollectionMenuPosition(null);
    if (momentCollectionBackEntryRef.current) {
      momentCollectionBackEntryRef.current = false;
      window.history.back();
    }
  }

  function closeProfileMomentViewer() {
    setActiveProfileMoment(null);
    setMomentMenuOpen(false);
    setMomentPaused(false);
    updateMomentProgress(0);
    setMomentActionMessage("");
    if (momentBackEntryRef.current) {
      momentBackEntryRef.current = false;
      window.history.back();
    }
  }

  const activeAppearanceTheme = UNIVERSAL_THEMES.find(item => item.id === appearance.themeId) ?? UNIVERSAL_THEMES[0];
  const navigationDepthRef = useRef(0);
  const restoringNavigationRef = useRef(false);
  const navigationInitializedRef = useRef(false);

  useEffect(() => {
    const initialRoute = {
      activeTab, selectedProfile, searchOpen, settingsOpen,
      activeCollectionReel, profileEditOpen
    };
    window.history.replaceState({ ...(window.history.state ?? {}), passogramRoute: initialRoute }, "", window.location.href);
    const handleDeviceBack = (event: PopStateEvent) => {
      const route = event.state?.passogramRoute;
      navigationDepthRef.current = Math.max(0, navigationDepthRef.current - 1);
      if (!route) return;
      restoringNavigationRef.current = true;
      setActiveTab(route.activeTab ?? "Home");
      setSelectedProfile(route.selectedProfile ?? null);
      setSearchOpen(Boolean(route.searchOpen));
      setSettingsOpen(Boolean(route.settingsOpen));
      setActiveCollectionReel(route.activeCollectionReel ?? null);
      setProfileEditOpen(Boolean(route.profileEditOpen));
    };
    window.addEventListener("popstate", handleDeviceBack);
    return () => window.removeEventListener("popstate", handleDeviceBack);
  }, []);

  useEffect(() => {
    if (!navigationInitializedRef.current) {
      navigationInitializedRef.current = true;
      return;
    }
    const route = {
      activeTab, selectedProfile, searchOpen, settingsOpen,
      activeCollectionReel, profileEditOpen
    };
    if (restoringNavigationRef.current) {
      restoringNavigationRef.current = false;
      window.history.replaceState({ ...(window.history.state ?? {}), passogramRoute: route }, "", window.location.href);
      return;
    }
    window.history.pushState({ ...(window.history.state ?? {}), passogramRoute: route }, "", window.location.href);
    navigationDepthRef.current += 1;
  }, [activeTab, selectedProfile, searchOpen, settingsOpen, activeCollectionReel, profileEditOpen]);

  useEffect(() => {
    const root = document.documentElement;
    const media = window.matchMedia("(prefers-color-scheme: light)");
    const applyAppearance = () => {
      const light = appearance.mode === "light" || (appearance.mode === "system" && media.matches);
      const bg = light ? "#F7F6FB" : activeAppearanceTheme.bg;
      const surface = light ? "#FFFFFF" : activeAppearanceTheme.surface;
      const muted = light ? "#6F7082" : activeAppearanceTheme.muted;
      const gold = light ? "#A77C2D" : activeAppearanceTheme.gold;
      const accent = appearance.accent || activeAppearanceTheme.accent;
      root.dataset.passogramMode = light ? "light" : "dark";
      root.style.colorScheme = light ? "light" : "dark";
      root.style.color = light ? "#28263A" : "#F7FBFD";
      root.style.backgroundColor = light ? "#F7F6FB" : "#080D20";
      root.style.setProperty("--passogram-bg", bg);
      root.style.setProperty("--passogram-surface", surface);
      root.style.setProperty("--passogram-accent", accent);
      root.style.setProperty("--passogram-gold", gold);
      root.style.setProperty("--passogram-muted", muted);
      root.style.setProperty("--night", bg);
      root.style.setProperty("--purple", accent);
      root.style.setProperty("--gold", gold);
      root.style.setProperty("--muted", muted);
      root.style.setProperty("--pearl", light ? "#28263A" : "#F7FBFD");
      root.style.setProperty("--line", light ? "rgba(57,48,84,.15)" : "rgba(207,216,255,.12)");
      root.style.setProperty("--passogram-wallpaper", appearance.backgroundImage
        ? `linear-gradient(${light ? "rgba(247,246,251,.78),rgba(247,246,251,.84)" : "rgba(8,13,32,.76),rgba(8,13,32,.82)"}),url("${appearance.backgroundImage}")`
        : "none");
    };
    applyAppearance();
    if (appearance.mode === "system") media.addEventListener("change", applyAppearance);
    try { localStorage.setItem("passogram-universal-appearance", JSON.stringify(appearance)); } catch { /* Keep the current session appearance if storage is full. */ }
    return () => media.removeEventListener("change", applyAppearance);
  }, [appearance, activeAppearanceTheme]);

  async function logOutOfPassogram() {
    const { data, error: sessionError } = await supabase.auth.getSession();
    if (sessionError) {
      window.alert("Passogram couldn't check your account. Please try again.");
      return;
    }
    if (data.session?.user.is_anonymous) {
      window.alert("Secure your account with an email and password before logging out, so you can sign back in and keep access to this account.");
      return;
    }
    if (!window.confirm("Log out of Passogram on this device? Your profile, posts, messages and account will remain saved.")) return;
    if (data.session?.user.id) await unregisterPushDevice(data.session.user.id);
    const { error } = await supabase.auth.signOut({ scope: "local" });
    if (error) {
      window.alert("Passogram couldn't log you out. Please try again.");
    } else {
      clearEnginePlaybackCache();
    }
  }

  async function loadFollowRequests() {
    setFollowRequestsLoading(true);
    try {
      const userId = await getOrCreatePassogramUserId();
      const { data: rows, error } = await supabase.from("follow_requests")
        .select("id, requester_id, created_at")
        .eq("recipient_id", userId).eq("status", "pending")
        .order("created_at", { ascending: false });
      if (error) throw error;
      const requesterIds = [...new Set((rows ?? []).map(row => row.requester_id))];
      let requesterMap = new Map<string, FollowRequestItem["requester"]>();
      if (requesterIds.length) {
        const { data: people, error: peopleError } = await supabase.from("profiles")
          .select("id, username, full_name, avatar_url").in("id", requesterIds);
        if (peopleError) throw peopleError;
        requesterMap = new Map((people ?? []).map(person => [person.id, {
          username: person.username, full_name: person.full_name, avatar_url: person.avatar_url
        }]));
      }
      setFollowRequests((rows ?? []).map(row => ({
        id: row.id, requester_id: row.requester_id, created_at: row.created_at,
        requester: requesterMap.get(row.requester_id) ?? null
      })));
    } catch (error) {
      setPrivacyError(error instanceof Error ? error.message : "Follow requests couldn't be loaded.");
    } finally {
      setFollowRequestsLoading(false);
    }
  }

  async function updatePrivateAccount(nextPrivate: boolean) {
    if (privacyBusy || nextPrivate === accountIsPrivate) return;
    setPrivacyBusy(true);
    setPrivacyError("");
    try {
      const userId = await getOrCreatePassogramUserId();
      const { error } = await supabase.from("profiles")
        .update({ is_private: nextPrivate, updated_at: new Date().toISOString() })
        .eq("id", userId);
      if (error) throw error;
      setAccountIsPrivate(nextPrivate);
      await loadFollowRequests();
    } catch (error) {
      setPrivacyError(error instanceof Error ? error.message : "Your privacy setting couldn't be changed.");
    } finally {
      setPrivacyBusy(false);
    }
  }

  async function updateActivityPrivacy(nextOnline: boolean, nextLastActive: boolean) {
    if (activityPrivacyBusy) return;
    setActivityPrivacyBusy(true);
    setActivityPrivacyError("");
    try {
      const userId = await getOrCreatePassogramUserId();
      const { error } = await supabase.from("profile_activity_preferences").upsert({
        user_id: userId, show_online_status: nextOnline, show_last_active: nextLastActive,
        updated_at: new Date().toISOString()
      }, { onConflict: "user_id" });
      if (error) throw error;
      setShowOnlineStatus(nextOnline);
      setShowLastActive(nextLastActive);
    } catch (error) {
      setActivityPrivacyError(error instanceof Error ? error.message : "Activity privacy couldn't be updated.");
    } finally {
      setActivityPrivacyBusy(false);
    }
  }

  async function respondToFollowRequest(requestId: string, status: "accepted" | "declined") {
    if (followRequestActionId) return;
    setFollowRequestActionId(requestId);
    setPrivacyError("");
    try {
      const userId = await getOrCreatePassogramUserId();
      const { data, error } = await supabase.from("follow_requests")
        .update({ status, updated_at: new Date().toISOString() })
        .eq("id", requestId).eq("recipient_id", userId).eq("status", "pending")
        .select("id").maybeSingle();
      if (error) throw error;
      if (!data) throw new Error("This request has already been handled.");
      await loadFollowRequests();
    } catch (error) {
      setPrivacyError(error instanceof Error ? error.message : "The follow request couldn't be updated.");
    } finally {
      setFollowRequestActionId("");
    }
  }

  useEffect(() => {
    if (settingsOpen) {
      setPrivacyError("");
      void loadFollowRequests();
    }
  }, [settingsOpen]);

  useEffect(() => {
    if (!searchOpen || searchCategory !== "Accounts") return;
    let active = true;
    const query = searchQuery.trim().replace(/^@/, "").replace(/[%,_()]/g, " ").replace(/\s+/g, " ");
    const timer = window.setTimeout(() => {
      void (async () => {
        setAccountSearchLoading(true);
        setAccountSearchError("");
        try {
          let request = supabase.from("profiles")
            .select("id, username, full_name, bio, avatar_url, profile_theme_id");
          if (query) {
            request = request.or(`username.ilike.%${query}%,full_name.ilike.%${query}%`);
          } else {
            request = request.order("updated_at", { ascending: false });
          }
          const { data, error } = await request.order("full_name", { ascending: true }).limit(25);
          if (error) throw error;
          if (!active) return;
          const mapped = (data ?? []).map(profile => {
            const name = profile.full_name?.trim() || profile.username;
            return {
              id: profile.id,
              name,
              handle: "@" + profile.username,
              initials: name.trim().split(/\s+/).slice(0, 2).map((part: string) => part[0]).join("").toUpperCase() || "P",
              tone: "violet",
              bio: profile.bio || "",
              avatarUrl: profile.avatar_url,
              themeId: profile.profile_theme_id || "midnight"
            } satisfies Profile;
          });
          const normalized = query.toLowerCase();
          mapped.sort((a, b) => {
            const aName = a.name.toLowerCase();
            const aHandle = a.handle.toLowerCase();
            const bName = b.name.toLowerCase();
            const bHandle = b.handle.toLowerCase();
            const aStarts = Number(aName.startsWith(normalized) || aHandle.startsWith("@" + normalized));
            const bStarts = Number(bName.startsWith(normalized) || bHandle.startsWith("@" + normalized));
            return bStarts - aStarts || aName.localeCompare(bName);
          });
          setRemoteAccountResults(mapped);
        } catch (error) {
          if (active) setAccountSearchError(error instanceof Error ? error.message : "Accounts couldn't be loaded. Please try again.");
        } finally {
          if (active) setAccountSearchLoading(false);
        }
      })();
    }, query ? 140 : 0);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [searchOpen, searchCategory, searchQuery]);

  const filteredProfiles = remoteAccountResults;
  const filteredPosts = useMemo(() => posts.filter(post =>
    `${post.name} ${post.handle} ${post.caption} ${post.location}`.toLowerCase().includes(searchQuery.trim().toLowerCase())
  ), [searchQuery]);

  async function togglePostSave(id: string) {
    if (postSaveBusyIds.includes(id)) return;
    const wasSaved = savedPostIds.includes(id);
    setPostActionNotice("");
    setPostSaveBusyIds(current => [...current, id]);
    try {
      const userId = await getOrCreatePassogramUserId();
      if (wasSaved) {
        const { error } = await supabase.from("post_saves").delete().eq("post_id", id).eq("user_id", userId);
        if (error) throw error;
        setSavedPostIds(current => current.filter(item => item !== id));
        setPostActionNotice("Removed from Saved.");
      } else {
        // Upsert makes Save safe if the initial collection load is still in flight
        // or the same post was already saved in another open Passogram session.
        const { error } = await supabase.from("post_saves").upsert(
          { post_id: id, user_id: userId },
          { onConflict: "post_id,user_id", ignoreDuplicates: true }
        );
        if (error) throw error;
        setSavedPostIds(current => current.includes(id) ? current : [...current, id]);
        setPostActionNotice("Post saved to your profile.");
      }
    } catch (error) {
      console.error("Passogram could not update the saved post:", error);
      setPostActionNotice("Save couldn't be updated. Please try again.");
    } finally {
      setPostSaveBusyIds(current => current.filter(item => item !== id));
    }
  }

  async function togglePostRepost(id: string) {
    if (postRepostBusyIds.includes(id)) return;
    const wasReposted = repostedPostIds.includes(id);
    setPostActionNotice("");
    setPostRepostBusyIds(current => [...current, id]);
    try {
      const userId = await getOrCreatePassogramUserId();
      if (wasReposted) {
        const { error } = await supabase.from("post_reposts").delete().eq("post_id", id).eq("user_id", userId);
        if (error) throw error;
        setRepostedPostIds(current => current.filter(item => item !== id));
        setPostEngagementCounts(current => ({
          ...current,
          [id]: { likes: current[id]?.likes ?? 0, comments: current[id]?.comments ?? 0, reposts: Math.max(0, (current[id]?.reposts ?? 0) - 1) }
        }));
        setPostActionNotice("Repost removed.");
      } else {
        // Upsert prevents duplicate repost rows when local state is stale.
        const { error } = await supabase.from("post_reposts").upsert(
          { post_id: id, user_id: userId },
          { onConflict: "post_id,user_id", ignoreDuplicates: true }
        );
        if (error) throw error;
        setRepostedPostIds(current => current.includes(id) ? current : [...current, id]);
        setPostEngagementCounts(current => ({
          ...current,
          [id]: { likes: current[id]?.likes ?? 0, comments: current[id]?.comments ?? 0, reposts: (current[id]?.reposts ?? 0) + 1 }
        }));
        setPostActionNotice("Post added to your Reposts.");
      }
    } catch (error) {
      console.error("Passogram could not update the post repost:", error);
      setPostActionNotice("Repost couldn't be updated. Please try again.");
    } finally {
      setPostRepostBusyIds(current => current.filter(item => item !== id));
    }
  }

  async function toggleLike(id: string) {
    if (postLikeBusyIds.includes(id)) return;
    const wasLiked = liked.includes(id);
    setPostLikeBusyIds(current => [...current, id]);
    try {
      let { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      if (sessionError) throw sessionError;

      let userId = sessionData.session?.user.id;
      if (!userId) {
        const { data, error } = await supabase.auth.signInAnonymously();
        if (error) throw error;
        userId = data.user?.id;
      }
      if (!userId) throw new Error("Passogram could not establish a user session.");

      if (liked.includes(id)) {
        const { error } = await supabase
          .from("post_likes")
          .delete()
          .eq("post_id", id)
          .eq("user_id", userId);
        if (error) throw error;
        setLiked(current => current.filter(item => item !== id));
      } else {
        const { error } = await supabase
          .from("post_likes")
          .insert({ post_id: id, user_id: userId });
        if (error) throw error;
        setLiked(current => current.includes(id) ? current : [...current, id]);
      }
      setPostEngagementCounts(current => ({
        ...current,
        [id]: {
          likes: Math.max(0, (current[id]?.likes ?? 0) + (wasLiked ? -1 : 1)),
          comments: current[id]?.comments ?? 0,
          reposts: current[id]?.reposts ?? 0
        }
      }));
    } catch (error) {
      console.error("Passogram could not save this like:", error);
    } finally {
      setPostLikeBusyIds(current => current.filter(item => item !== id));
    }
  }

  function getActiveMomentSequence(moment: ProfileMoment) {
    if (moment.collectionId) return myMoments.filter(item => item.collectionId === moment.collectionId);
    return moment.owner === "@you"
      ? myMoments.filter(item => !item.collectionId && !myMomentCollections.some(collection => collection.cover_media_item_id === item.id))
      : profileMoments.filter(item => item.owner === moment.owner);
  }

  function advanceProfileMoment(direction: -1 | 1) {
    if (!activeProfileMoment) return;
    const sequence = getActiveMomentSequence(activeProfileMoment);
    const index = sequence.findIndex(item => item.id === activeProfileMoment.id);
    const next = sequence[index + direction];
    if (next) {
      momentProgressRef.current = 0;
      setMomentProgress(0);
      setMomentPaused(false);
      setActiveProfileMoment(next);
      setMomentMenuOpen(false);
      setMomentActionMessage("");
    }
  }

  function handleProfileMomentVideoEnded() {
    if (!activeProfileMoment) return;
    const sequence = getActiveMomentSequence(activeProfileMoment);
    const index = sequence.findIndex(item => item.id === activeProfileMoment.id);
    if (sequence[index + 1]) advanceProfileMoment(1);
    else closeProfileMomentViewer();
  }

  function updateMomentProgress(progress: number) {
    const safeProgress = Math.max(0, Math.min(1, progress));
    momentProgressRef.current = safeProgress;
    setMomentProgress(safeProgress);
  }

  useEffect(() => {
    if (!activeProfileMoment || activeProfileMoment.mediaType?.startsWith("video/") || momentPaused) return;
    const startedAt = Date.now() - momentProgressRef.current * 5000;
    const timer = window.setInterval(() => {
      const progress = Math.min(1, (Date.now() - startedAt) / 5000);
      updateMomentProgress(progress);
      if (progress >= 1) handleProfileMomentVideoEnded();
    }, 50);
    return () => window.clearInterval(timer);
  }, [activeProfileMoment?.id, momentPaused]);

  async function deleteMomentCollection(collection: MomentCollection, deleteContents: boolean) {
    closeMomentCollectionActions();
    try {
      const ownerId = await getOrCreatePassogramUserId();
      const cover = remoteMedia.find(item => item.id === collection.cover_media_item_id);
      const { data: collectionRows, error: rowsError } = await supabase.from("media_items")
        .select("id, media_path").eq("moment_collection_id", collection.id).eq("owner_id", ownerId);
      if (rowsError) throw rowsError;
      const collectionItems = myMoments.filter(item => item.collectionId === collection.id);
      const dedicatedCover = cover && !cover.moment_collection_id ? cover : null;
      if (deleteContents) {
        const ids = [...new Set([...(collectionRows ?? []).map(item => item.id), ...collectionItems.map(item => item.id), ...(dedicatedCover ? [dedicatedCover.id] : [])])];
        if (ids.length) {
          const { error } = await supabase.from("media_items").delete().in("id", ids).eq("owner_id", ownerId);
          if (error) throw error;
        }
        const { error: collectionError } = await supabase.from("moment_collections").delete().eq("id", collection.id).eq("owner_id", ownerId);
        if (collectionError) throw collectionError;
        const pathById = new Map((collectionRows ?? []).map(item => [item.id, item.media_path]));
        const paths = [...new Set(ids.map(id => remoteMedia.find(item => item.id === id)?.media_path ?? pathById.get(id)).filter((path): path is string => Boolean(path && !path.startsWith("mux://"))))];
        if (paths.length) {
          const { error: storageError } = await supabase.storage.from("passogram-media").remove(paths);
          if (storageError) console.warn("Moment collection deleted, but some media files remain in storage:", storageError);
        }
        setMyMoments(current => current.filter(item => item.collectionId !== collection.id && (!dedicatedCover || item.id !== dedicatedCover.id)));
        setRemoteMedia(current => current.filter(item => !ids.includes(item.id)));
        setMyMomentCollections(current => current.filter(item => item.id !== collection.id));
      } else {
        const { error } = await supabase.from("moment_collections").update({ cover_media_item_id: null, updated_at: new Date().toISOString() }).eq("id", collection.id).eq("owner_id", ownerId);
        if (error) throw error;
        if (dedicatedCover) {
          const { error: coverError } = await supabase.from("media_items").delete().eq("id", dedicatedCover.id).eq("owner_id", ownerId);
          if (coverError) throw coverError;
          if (!dedicatedCover.media_path.startsWith("mux://")) {
            const { error: storageError } = await supabase.storage.from("passogram-media").remove([dedicatedCover.media_path]);
            if (storageError) console.warn("Moment cover row deleted, but its media file remains:", storageError);
          }
          setMyMoments(current => current.filter(item => item.id !== dedicatedCover.id));
          setRemoteMedia(current => current.filter(item => item.id !== dedicatedCover.id));
        }
        setMyMomentCollections(current => current.map(item => item.id === collection.id ? { ...item, cover_media_item_id: null } : item));
      }
    } catch (error) {
      console.error("Passogram could not delete this Moment collection:", error);
      window.alert(error instanceof Error ? error.message : "The Moment collection couldn't be deleted. Please try again.");
    }
  }

  async function saveMomentEdits(changes: MomentEditChanges) {
    if (!studioEditMoment) throw new Error("The Moment being edited is no longer available.");
    const { error } = await supabase.from("media_items").update({
      caption: changes.caption,
      trim_start: changes.trimStart,
      trim_end: changes.trimEnd,
      video_muted: changes.videoMuted,
      filter_style: changes.filterStyle,
      transform_style: changes.transformStyle,
      text_layers: changes.textLayers,
      stickers: changes.stickers,
      drawing_data_url: changes.drawingDataUrl ?? studioEditMoment.drawingDataUrl ?? null
    }).eq("id", studioEditMoment.id).eq("owner_id", currentUserIdForFeed);
    if (error) throw error;
    setMyMoments(current => current.map(item => item.id === studioEditMoment.id ? { ...item, caption: changes.caption, trimStart: changes.trimStart, trimEnd: changes.trimEnd, videoMuted: changes.videoMuted } : item));
    setRemoteMedia(current => current.map(item => item.id === studioEditMoment.id ? {
      ...item, caption: changes.caption, trim_start: changes.trimStart, trim_end: changes.trimEnd,
      video_muted: changes.videoMuted, filter_style: changes.filterStyle, transform_style: changes.transformStyle,
      text_layers: changes.textLayers, stickers: changes.stickers, drawing_data_url: changes.drawingDataUrl ?? item.drawing_data_url
    } : item));
    setActiveProfileMoment(current => current?.id === studioEditMoment.id ? { ...current, caption: changes.caption, trimStart: changes.trimStart, trimEnd: changes.trimEnd, videoMuted: changes.videoMuted } : current);
  }

  async function handleMomentMenuAction(action: "edit" | "save" | "share" | "audience" | "delete") {
    if (!activeProfileMoment) return;
    const target = activeProfileMoment;
    const isOwner = target.owner === "@you";
    const isRemoteItem = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(target.id);

    if (action === "save") {
      try {
        const userId = await getOrCreatePassogramUserId();
        const wasSaved = savedPostIds.includes(target.id);
        if (wasSaved) {
          const { error } = await supabase.from("post_saves").delete().eq("post_id", target.id).eq("user_id", userId);
          if (error) throw error;
          setSavedPostIds(current => current.filter(id => id !== target.id));
          setMomentActionMessage("Removed from Saved.");
        } else {
          const { error } = await supabase.from("post_saves").upsert({ post_id: target.id, user_id: userId }, { onConflict: "post_id,user_id", ignoreDuplicates: true });
          if (error) throw error;
          setSavedPostIds(current => current.includes(target.id) ? current : [...current, target.id]);
          setMomentActionMessage("Moment saved.");
        }
      } catch (error) {
        console.error("Passogram could not save this Moment:", error);
        setMomentActionMessage("This Moment couldn't be saved. Please try again.");
      }
      setMomentMenuOpen(false);
      return;
    }

    if (action === "share") {
      const url = new URL(window.location.href);
      url.hash = target.id;
      try {
        const share = Reflect.get(navigator, "share");
        if (typeof share === "function") {
          await share.call(navigator, { title: "Passogram Moment", text: target.caption || "A Moment on Passogram", url: url.toString() });
          setMomentActionMessage("Share sheet opened.");
        } else if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(url.toString());
          setMomentActionMessage("Moment link copied.");
        } else {
          setMomentActionMessage("Sharing isn't available in this browser.");
        }
      } catch (error) {
        if (error instanceof Error && error.name === "AbortError") return;
        console.error("Passogram could not share this Moment:", error);
        setMomentActionMessage("This Moment couldn't be shared.");
      }
      setMomentMenuOpen(false);
      return;
    }

    if (!isOwner) {
      setMomentActionMessage("Only the owner can change or delete this Moment.");
      setMomentMenuOpen(false);
      return;
    }
    if (!isRemoteItem) {
      setMomentActionMessage("This Moment is not connected to your account yet.");
      setMomentMenuOpen(false);
      return;
    }

    if (action === "edit") {
      const media = remoteMedia.find(item => item.id === target.id);
      if (!media) {
        setMomentActionMessage("This Moment isn't ready to edit yet.");
        setMomentMenuOpen(false);
        return;
      }
      setStudioEditMoment({
        id: media.id, mediaUrl: media.mediaUrl, mediaType: media.media_mime_type, caption: media.caption,
        trimStart: media.trim_start, trimEnd: media.trim_end, videoMuted: media.video_muted,
        filterStyle: media.filter_style, transformStyle: media.transform_style,
        textLayers: media.text_layers ?? [], stickers: media.stickers ?? [], drawingDataUrl: media.drawing_data_url
      });
      setStudioType("Moments");
      setMomentMenuOpen(false);
      return;
    }

    if (action === "audience") {
      const audience = window.prompt("Who can see this Moment? Enter Everyone, Followers, or Only me:", "Everyone");
      if (audience === null) return;
      const normalized = ["Everyone", "Followers", "Only me"].find(value => value.toLowerCase() === audience.trim().toLowerCase());
      if (!normalized) {
        setMomentActionMessage("Choose Everyone, Followers, or Only me.");
        setMomentMenuOpen(false);
        return;
      }
      try {
        const { error } = await supabase.from("media_items").update({ audience: normalized }).eq("id", target.id).eq("owner_id", currentUserIdForFeed);
        if (error) throw error;
        setMomentActionMessage("Moment audience updated.");
      } catch (error) {
        console.error("Passogram could not update Moment audience:", error);
        setMomentActionMessage("Audience couldn't be updated. Please try again.");
      }
      setMomentMenuOpen(false);
      return;
    }

    if (action === "delete") {
      try {
        const media = remoteMedia.find(item => item.id === target.id);
        const { error } = await supabase.from("media_items").delete().eq("id", target.id).eq("owner_id", currentUserIdForFeed);
        if (error) throw error;
        if (media && !media.media_path.startsWith("mux://")) {
          const { error: storageError } = await supabase.storage.from("passogram-media").remove([media.media_path]);
          if (storageError) console.warn("Moment row deleted, but its media file could not be removed:", storageError);
        }
        setMyMoments(current => current.filter(item => item.id !== target.id));
        setRemoteMedia(current => current.filter(item => item.id !== target.id));
        closeProfileMomentViewer();
        setMomentActionMessage("Moment deleted.");
      } catch (error) {
        console.error("Passogram could not delete this Moment:", error);
        setMomentActionMessage("This Moment couldn't be deleted. Please try again.");
        setMomentMenuOpen(false);
      }
    }
  }

  async function openComments(post: (typeof posts)[number]) {
    setActiveCommentPost(post);
    setComments([]);
    setCommentDraft("");
    setReplyTo(null);
    setCommentError("");
    setCommentsLoading(true);
    try {
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      if (sessionError) throw sessionError;
      let userId = sessionData.session?.user.id;
      if (!userId) {
        const { data, error } = await supabase.auth.signInAnonymously();
        if (error) throw error;
        userId = data.user?.id;
      }
      if (!userId) throw new Error("Could not establish your Passogram session.");
      setCommentUserId(userId);
      const { data, error } = await supabase.from("comments")
        .select("id, post_id, user_id, parent_id, content, created_at")
        .eq("post_id", post.id).order("created_at", { ascending: true });
      if (error) throw error;
      setComments((data ?? []) as Comment[]);
      setPostEngagementCounts(current => ({
        ...current,
        [post.id]: { likes: current[post.id]?.likes ?? 0, comments: (data ?? []).length, reposts: current[post.id]?.reposts ?? 0 }
      }));
    } catch (error) {
      console.error("Passogram could not load comments:", error);
      setCommentError("Comments could not be loaded. Please try again.");
    } finally {
      setCommentsLoading(false);
    }
  }

  async function submitComment(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const content = commentDraft.trim();
    if (!content || !activeCommentPost) return;
    try {
      let userId = commentUserId;
      if (!userId) {
        const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
        if (sessionError) throw sessionError;
        userId = sessionData.session?.user.id ?? null;
      }
      if (!userId) {
        const { data, error } = await supabase.auth.signInAnonymously();
        if (error) throw error;
        userId = data.user?.id ?? null;
      }
      if (!userId) throw new Error("Could not establish your Passogram session.");
      setCommentUserId(userId);
      const { data, error } = await supabase.from("comments").insert({
        post_id: activeCommentPost.id,
        user_id: userId,
        parent_id: replyTo?.id ?? null,
        content
      }).select("id, post_id, user_id, parent_id, content, created_at").single();
      if (error) throw error;
      setComments(current => [...current, data as Comment]);
      setPostEngagementCounts(current => ({
        ...current,
        [activeCommentPost.id]: { likes: current[activeCommentPost.id]?.likes ?? 0, comments: (current[activeCommentPost.id]?.comments ?? 0) + 1, reposts: current[activeCommentPost.id]?.reposts ?? 0 }
      }));
      setCommentDraft("");
      setReplyTo(null);
    } catch (error) {
      console.error("Passogram could not save this comment:", error);
      setCommentError("Your comment couldn't be posted. Please try again.");
    }
  }

  async function publishPostSpotlight() {
    if (!spotlightPost || postSpotlightBusy || postSpotlightId) return;
    setPostSpotlightBusy(true);
    setPostSpotlightError("");
    try {
      const userId = await getOrCreatePassogramUserId();
      const { data, error } = await supabase
        .from("post_spotlights")
        .insert({ post_id: spotlightPost.id, user_id: userId })
        .select("id, expires_at")
        .single();
      if (error) throw error;
      setPostSpotlightId(data.id);
      setPostSpotlightExpiry(data.expires_at);
    } catch (error) {
      console.error("Passogram could not publish post Spotlight:", error);
      setPostSpotlightError("This post couldn't be added to Spotlight. Please try again.");
    } finally {
      setPostSpotlightBusy(false);
    }
  }

  async function removePostSpotlight() {
    if (!postSpotlightId || postSpotlightBusy) return;
    setPostSpotlightBusy(true);
    setPostSpotlightError("");
    try {
      const { error } = await supabase.from("post_spotlights").delete().eq("id", postSpotlightId);
      if (error) throw error;
      setPostSpotlightId(null);
      setPostSpotlightExpiry(null);
    } catch (error) {
      console.error("Passogram could not remove post Spotlight:", error);
      setPostSpotlightError("Spotlight couldn't be removed. Please try again.");
    } finally {
      setPostSpotlightBusy(false);
    }
  }

  function getPostShareUrl(post: (typeof posts)[number]) {
    const url = new URL(window.location.href);
    url.hash = post.id;
    return url.toString();
  }

  async function downloadSharedPost() {
    if (!sharePost) return;
    setShareMessage("Preparing download…");
    try {
      const response = await fetch(sharePost.image);
      if (!response.ok) throw new Error("Media download failed.");
      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      const extension = blob.type.includes("video") ? "mp4" : "jpg";
      anchor.href = objectUrl;
      anchor.download = `passogram-${sharePost.id}.${extension}`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
      setShareMessage("Download started.");
    } catch (error) {
      console.error("Passogram could not download this post:", error);
      setShareMessage("Download isn't available for this post.");
    }
  }

  async function handlePostMenuAction(action: "save" | "delete" | "report" | "edit") {
    if (!postMenu) return;
    const target = postMenu;
    if (action === "save") {
      await togglePostSave(target.id);
      setPostMenu(null);
      return;
    }
    if (action === "delete") {
      try {
        const { error } = await supabase.from("media_items").delete().eq("id", target.id).eq("owner_id", currentUserIdForFeed);
        if (error) throw error;
        setRemoteMedia(current => current.filter(item => item.id !== target.id));
        setPostMenuMessage("Post deleted.");
        setPostMenu(null);
      } catch (error) {
        console.error("Passogram could not delete this post:", error);
        setPostMenuMessage("This post couldn't be deleted. Please try again.");
      }
      return;
    }
    if (action === "report") {
      setPostMenuMessage("Reporting will be available when Passogram's reporting service is connected.");
      setPostMenu(null);
      return;
    }
    setPostMenuMessage("Post editing will be available from the post editor.");
    setPostMenu(null);
  }

  async function sharePostWithApps() {
    if (!sharePost) return;
    const shareData = {
      title: `Passogram · ${sharePost.name}'s post`,
      text: sharePost.caption,
      url: getPostShareUrl(sharePost)
    };
    try {
      const nativeShare = Reflect.get(navigator, "share");
      if (typeof nativeShare === "function") {
        await nativeShare.call(navigator, shareData);
        setShareMessage("Share sheet opened.");
      } else if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareData.url);
        setShareMessage("Post link copied.");
      } else {
        setShareMessage("Sharing isn't available in this browser.");
      }
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") return;
      console.error("Passogram could not share this post:", error);
      setShareMessage("Couldn't open sharing. Try copying the link instead.");
    }
  }

  async function copyPostLink() {
    if (!sharePost) return;
    try {
      await navigator.clipboard.writeText(getPostShareUrl(sharePost));
      setShareMessage("Post link copied. You can paste it anywhere.");
    } catch (error) {
      console.error("Passogram could not copy this post link:", error);
      setShareMessage("Copy isn't available here. Try Share with other apps.");
    }
  }

  function updateUniversalBackground(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) return;
    if (file.size > 1500000) {
      window.alert("Please choose an image smaller than 1.5 MB so it can be saved on this device.");
      event.target.value = "";
      return;
    }
    const reader = new FileReader();
    reader.onload = () => setAppearance(current => ({ ...current, backgroundImage: String(reader.result || "") }));
    reader.readAsDataURL(file);
  }

  async function markNotificationRead(id: string) {
    const userId = await getOrCreatePassogramUserId();
    const readAt = new Date().toISOString();
    const { error } = await supabase.from("notifications").update({ read_at: readAt })
      .eq("id", id).eq("recipient_id", userId).is("read_at", null);
    if (error) { setNotificationsError(error.message); return; }
    if (notifications.some(item => item.id === id && !item.read_at)) setUnreadNotificationCount(current => Math.max(0, current - 1));
    setNotifications(current => current.map(item => item.id === id ? { ...item, read_at: readAt } : item));
  }

  async function markAllNotificationsRead() {
    const userId = await getOrCreatePassogramUserId();
    const readAt = new Date().toISOString();
    const { error } = await supabase.from("notifications").update({ read_at: readAt })
      .eq("recipient_id", userId).is("read_at", null);
    if (error) { setNotificationsError(error.message); return; }
    setUnreadNotificationCount(0);
    setNotifications(current => current.map(item => item.read_at ? item : { ...item, read_at: readAt }));
  }

  async function openNotification(item: ActivityNotification) {
    void markNotificationRead(item.id);
    if (item.type === "announcement" && item.announcement) {
      setActiveAnnouncement(item.announcement);
      return;
    }
    if (item.type === "follow" && item.actor) {
      const actorName = item.actor.full_name || item.actor.username || "Passogram member";
      const initials = actorName.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join("").toUpperCase() || "P";
      setSelectedProfile({ id: item.actor.id, name: actorName, initials, tone: "plum", handle: "@" + (item.actor.username || "member"), bio: "", avatarUrl: item.actor.avatar_url });
      setActiveTab("My Page");
      return;
    }

    setSelectedProfile(null);
    setActiveAnnouncement(null);
    if (!item.entity_id) {
      setActiveTab("Home");
      return;
    }

    if (item.entity_type === "Post") {
      openHomePostById(item.entity_id);
      return;
    }
    if (item.entity_type === "Reel") {
      const reel = remoteMedia.find(media => media.id === item.entity_id && media.content_type === "Reel");
      if (reel) setActiveCollectionReel(reel);
      setActiveTab("Reels");
      return;
    }
    if (item.entity_type === "Moment") {
      try {
        const { data, error } = await supabase.from("media_items")
          .select("id,owner_id,media_path,media_mime_type,caption,created_at,trim_start,trim_end,video_muted,moment_collection_id")
          .eq("id", item.entity_id).eq("content_type", "Moments").maybeSingle();
        if (error) throw error;
        if (!data) throw new Error("This Moment is no longer available.");
        const [{ data: owner }, mediaUrl] = await Promise.all([
          supabase.from("profiles").select("username").eq("id", data.owner_id).maybeSingle(),
          createSharedMediaUrl(data.media_path)
        ]);
        setActiveProfileMoment({
          id: data.id,
          owner: data.owner_id === currentUserIdForFeed ? myProfileHandle : "@" + (owner?.username || "member"),
          image: mediaUrl,
          caption: data.caption || "",
          createdAt: notificationTime(data.created_at),
          mediaType: data.media_mime_type,
          videoMuted: data.video_muted ?? false,
          trimStart: data.trim_start,
          trimEnd: data.trim_end,
          collectionId: data.moment_collection_id
        });
      } catch (error) {
        setNotificationsError(error instanceof Error ? error.message : "This Moment could not be opened.");
        setActiveTab("Home");
      }
      return;
    }
    if (item.entity_type === "Spotlight") {
      try {
        const queue = await loadActiveSpotlightQueue();
        const index = queue.findIndex(spotlight => spotlight.id === item.entity_id);
        if (index < 0) throw new Error("This Spotlight has expired or is no longer available.");
        setSpotlightQueue(queue);
        setSpotlightQueueIndex(index);
        setActiveSpotlightKey(queue[index].handle);
        setActiveSpotlight(queue[index]);
      } catch (error) {
        setNotificationsError(error instanceof Error ? error.message : "This Spotlight could not be opened.");
        setActiveTab("Home");
      }
      return;
    }

    setActiveTab("Home");
  }

  async function toggleSelectedProfileFollow() {
    const targetId = selectedProfile?.id;
    if (!targetId || profileFollowBusy) return;
    setProfileFollowBusy(true); setProfileFollowError("");
    try {
      const { data: authData, error: authError } = await supabase.auth.getUser();
      if (authError) throw authError;
      const viewerId = authData.user?.id;
      if (!viewerId) throw new Error("Sign in to follow Passogram members.");
      if (viewerId === targetId) return;
      if (profileFollowStats.isFollowing) {
        const { data, error } = await supabase.from("follows").delete()
          .eq("follower_id", viewerId).eq("following_id", targetId).select("follower_id").maybeSingle();
        if (error) throw error;
        if (data) setProfileFollowStats(current => ({ ...current, followers: Math.max(0, current.followers - 1), isFollowing: false }));
      } else {
        const { data, error } = await supabase.from("follows")
          .upsert({ follower_id: viewerId, following_id: targetId }, { onConflict: "follower_id,following_id", ignoreDuplicates: true })
          .select("follower_id").maybeSingle();
        if (error) throw error;
        setProfileFollowStats(current => ({
          ...current,
          followers: data ? current.followers + 1 : current.followers,
          isFollowing: true
        }));
      }
    } catch (error) { setProfileFollowError(error instanceof Error ? error.message : "Your follow couldn't be updated."); }
    finally { setProfileFollowBusy(false); }
  }

  function messageSelectedProfile() {
    if (!selectedProfile?.id) return;
    setPendingMessageUserId(selectedProfile.id); setSelectedProfile(null); setSearchOpen(false); setActiveTab("Messages");
  }

  function openProfile(profile: Profile) {
    setSelectedProfile(profile);
    setSearchOpen(false);
    setActiveTab("My Page");
  }

  function openHomePostById(postId: string) {
    setActiveCollectionReel(null);
    setSelectedProfile(null);
    setSearchOpen(false);
    setSearchQuery("");
    setPendingHomePostId(postId);
    setActiveTab("Home");
  }

  useEffect(() => {
    if (activeTab !== "Home" || selectedProfile || !pendingHomePostId) return;
    const target = document.getElementById(pendingHomePostId);
    if (!target) return;
    target.scrollIntoView({ behavior: "smooth", block: "start" });
    target.classList.add("profile-origin-highlight");
    const removeHighlight = () => target.classList.remove("profile-origin-highlight");
    const timer = window.setTimeout(removeHighlight, 1800);
    setPendingHomePostId(null);
    return () => window.clearTimeout(timer);
  }, [activeTab, selectedProfile, pendingHomePostId, remoteMedia, posts]);

  function goHome() {
    setSelectedProfile(null);
    setSearchOpen(false);
    setSearchQuery("");
    setActiveTab("Home");
  }

  function goBack() {
    if (navigationDepthRef.current > 0) window.history.back();
    else goHome();
  }

  async function loadActiveSpotlightQueue() {
    const now = new Date().toISOString();
    const { data, error } = await supabase.from("spotlights")
      .select("id, owner_id, media_path, media_type, caption, trim_start, trim_end, video_muted, filter_style, transform_style, text_layers, stickers, drawing_data_url, expires_at, created_at, processing_status, playback_variants")
      .gt("expires_at", now)
      .order("created_at", { ascending: true });
    if (error) throw error;
    const rows = data ?? [];
    if (!rows.length) return [] as SpotlightContent[];
    const ownerIds = [...new Set(rows.map(row => row.owner_id))];
    const { data: owners, error: ownersError } = await supabase.from("profiles")
      .select("id, username, full_name, avatar_url").in("id", ownerIds);
    if (ownersError) throw ownersError;
    const ownerMap = new Map((owners ?? []).map(owner => [owner.id, owner]));
    return (await Promise.all(rows.map(async row => {
      let playbackUrl: string;
      const isVideo = String(row.media_type).startsWith("video/");
      try {
        if (isVideo) {
          if (row.processing_status === "ready" && row.playback_variants?.hls_path) {
            playbackUrl = await getMuxSpotlightPlaybackUrl(row.id);
          } else if (String(row.media_path).startsWith("mux://")) {
            const { data: muxAsset, error: muxError } = await supabase.from("spotlight_mux_assets")
              .select("status").eq("spotlight_id", row.id).maybeSingle();
            if (muxError || muxAsset?.status !== "ready") return null;
            playbackUrl = await getMuxSpotlightPlaybackUrl(row.id);
          } else {
            return null;
          }
        } else {
          const remainingSeconds = Math.max(1, Math.floor((new Date(row.expires_at).getTime() - Date.now()) / 1000));
          playbackUrl = await getSpotlightSignedUrl(row.media_path, remainingSeconds);
        }
      } catch (error) {
        console.warn("Passogram could not prepare a Spotlight playback link:", error);
        return null;
      }
      const owner = ownerMap.get(row.owner_id);
      return {
        id: row.id, mediaPath: row.media_path, ownerId: row.owner_id, owner: owner?.full_name || owner?.username || "Passogram member",
        handle: owner?.username ? `@${owner.username}` : row.owner_id,
        image: playbackUrl, caption: row.caption ?? "", mediaType: row.media_type,
        trimStart: row.trim_start, trimEnd: row.trim_end, videoMuted: row.video_muted,
        filterStyle: row.filter_style, transformStyle: row.transform_style,
        textLayers: row.text_layers ?? [], stickers: row.stickers ?? [],
        drawingDataUrl: row.drawing_data_url, expiresAt: row.expires_at,
        processingStatus: row.processing_status ?? "ready", playbackVariants: {},
        ownerAvatar: owner?.avatar_url ?? null
      } satisfies SpotlightContent;
    }))).filter((item): item is NonNullable<typeof item> => item !== null);
  }

  async function openSpotlightFor(profile: Profile, index: number) {
    setSpotlightOpenError("");
    const isMine = index === 0;
    const isActive = isMine ? mySpotlightActive : Boolean(profile.spotlight);
    if (!isActive) return;

    let spotlight: SpotlightContent | null = null;
    let loadedQueue: SpotlightContent[] = [];
    try {
      loadedQueue = await loadActiveSpotlightQueue();
      const currentUserId = isMine ? await getOrCreatePassogramUserId() : null;
      const matchedIndex = loadedQueue.findIndex(item => isMine
        ? item.ownerId === currentUserId
        : item.handle.toLowerCase() === profile.handle.toLowerCase());
      if (matchedIndex >= 0) {
        setSpotlightQueue(loadedQueue);
        setSpotlightQueueIndex(matchedIndex);
        setActiveSpotlightKey(loadedQueue[matchedIndex].handle);
        setActiveSpotlight(loadedQueue[matchedIndex]);
        return;
      }
    } catch (error) {
      console.warn("Passogram could not load the full active Spotlight queue:", error);
    }
    if (isMine) {
      spotlight = mySpotlightContent;
      if (!spotlight) {
        try {
          const userId = await getOrCreatePassogramUserId();
          const { data, error } = await supabase.from("spotlights")
            .select("id, media_path, media_type, caption, trim_start, trim_end, video_muted, filter_style, transform_style, text_layers, stickers, drawing_data_url, expires_at, processing_status, playback_variants")
            .eq("owner_id", userId).gt("expires_at", new Date().toISOString())
            .order("created_at", { ascending: false }).limit(1).maybeSingle();
          if (error) throw error;
          if (data) {
            const isVideo = String(data.media_type).startsWith("video/");
            let playbackUrl = "";
            let isVideoReady = false;
            if (isVideo) {
              if (data.processing_status === "ready" && data.playback_variants?.hls_path) {
                playbackUrl = await getMuxSpotlightPlaybackUrl(data.id);
                isVideoReady = true;
              } else if (String(data.media_path).startsWith("mux://")) {
                const { data: muxAsset, error: muxError } = await supabase.from("spotlight_mux_assets")
                  .select("status").eq("spotlight_id", data.id).maybeSingle();
                if (muxError) throw muxError;
                isVideoReady = muxAsset?.status === "ready";
                if (isVideoReady) playbackUrl = await getMuxSpotlightPlaybackUrl(data.id);
              }
            } else {
              const remainingSeconds = Math.max(1, Math.floor((new Date(data.expires_at).getTime() - Date.now()) / 1000));
              playbackUrl = await getSpotlightSignedUrl(data.media_path, remainingSeconds);
            }
            spotlight = { id: data.id, mediaPath: data.media_path, ownerId: userId, owner: myProfileName, handle: myProfileHandle, image: playbackUrl, caption: data.caption, mediaType: data.media_type, trimStart: data.trim_start, trimEnd: data.trim_end, videoMuted: data.video_muted, filterStyle: data.filter_style, transformStyle: data.transform_style, textLayers: data.text_layers ?? [], stickers: data.stickers ?? [], drawingDataUrl: data.drawing_data_url, processingStatus: isVideo ? (isVideoReady ? "ready" : "processing") : "ready", playbackVariants: {}, expiresAt: data.expires_at, ownerAvatar: myProfileAvatarUrl };
            setMySpotlightContent(spotlight);
            setMySpotlightActive(true);
            if (isVideo && !isVideoReady) {
              setPendingSpotlight(spotlight);
              setPendingSpotlightProgress(0);
              return;
            }
          } else {
            setMySpotlightActive(false);
          }
        } catch (error) {
          console.error("Passogram could not open Spotlight:", error);
          setSpotlightOpenError("Your Spotlight is saved, but it couldn't open. Check the Mux playback signing setup, then try again.");
        }
      }
    } else {
      const moment = profileMoments.find(item => item.owner === profile.handle);
      const post = posts.find(item => item.name === profile.name);
      const source = moment ?? (post ? { id: post.id, owner: profile.handle, image: post.image, caption: post.caption, createdAt: "Today" } : null);
      if (source) spotlight = { id: source.id, owner: profile.name, handle: profile.handle, image: source.image, caption: source.caption };
    }
    if (!spotlight || (spotlight.mediaType?.startsWith("video/") && !spotlight.image)) {
      if (isMine) {
        setMySpotlightActive(true);
        setSpotlightOpenError("Your Spotlight is saved but isn't ready to play yet. If it is a video, wait for Mux processing to finish and try again.");
        console.warn("Your Spotlight is saved, but Mux playback is not ready or its signing key needs attention.");
      }
      return;
    }
    const fallbackQueue = [spotlight];
    const fallbackIndex = 0;
    setSpotlightQueue(fallbackQueue);
    setSpotlightQueueIndex(fallbackIndex);
    setActiveSpotlightKey(isMine ? "@you" : profile.handle);
    setActiveSpotlight(spotlight);
  }

  function advanceSpotlight() {
    if (activeSpotlightKey) {
      setViewedSpotlights(current => {
        const next = { ...current, [activeSpotlightKey]: true };
        localStorage.setItem("passogram-viewed-spotlights", JSON.stringify(next));
        return next;
      });
    }
    const nextIndex = spotlightQueueIndex + 1;
    const next = spotlightQueue[nextIndex];
    if (!next) { closeSpotlight(); return; }
    setSpotlightQueueIndex(nextIndex);
    setActiveSpotlightKey(next.handle);
    setActiveSpotlight(next);
  }

  function retreatSpotlight() {
    const previousIndex = spotlightQueueIndex - 1;
    if (previousIndex < 0) return;
    const previous = spotlightQueue[previousIndex];
    if (!previous) return;
    setSpotlightQueueIndex(previousIndex);
    setActiveSpotlightKey(previous.handle);
    setActiveSpotlight(previous);
  }

  function closeSpotlight() {
    setActiveSpotlight(null);
    setSpotlightQueue([]);
    setSpotlightQueueIndex(0);
    if (activeSpotlightKey) {
      setViewedSpotlights(current => {
        const next = { ...current, [activeSpotlightKey]: true };
        localStorage.setItem("passogram-viewed-spotlights", JSON.stringify(next));
        return next;
      });
    }
    setActiveSpotlightKey(null);
    if (spotlightReturnScrollRef.current !== null) {
      const returnY = spotlightReturnScrollRef.current;
      spotlightReturnScrollRef.current = null;
      window.requestAnimationFrame(() => window.scrollTo({ top: returnY, behavior: "instant" as ScrollBehavior }));
    }
  }

  async function startSpotlightFromSource(sourceUrl: string, sourceName: string, caption: string) {
    try {
      const response = await fetch(sourceUrl);
      if (!response.ok) throw new Error("Media request failed (" + response.status + ").");
      const sourceBlob = await response.blob();
      if (!sourceBlob.type.startsWith("image/") && !sourceBlob.type.startsWith("video/")) throw new Error("Unsupported Spotlight source media.");
      spotlightReturnScrollRef.current = window.scrollY;
      setStudioInitialMedia(sourceBlob);
      setStudioInitialMediaName(sourceName);
      setStudioInitialCaption(caption);
      setStudioType("Spotlight");
    } catch (error) {
      console.error("Passogram could not open this content in Spotlight Studio:", error);
      window.alert("This content could not be loaded into Spotlight Studio. Please try again.");
    }
  }

  if (studioType) return <Suspense fallback={<ScreenLoading />}><CreationStudio momentCollections={myMomentCollections} initialType={studioType} initialMedia={studioInitialMedia} initialMediaName={studioInitialMediaName} initialCaption={studioInitialCaption} editMoment={studioEditMoment} onSaveMoment={studioEditMoment ? saveMomentEdits : undefined} onClose={() => {
    setStudioType(null);
    setStudioEditMoment(null);
    setStudioInitialMedia(null);
    setStudioInitialMediaName("");
    setStudioInitialCaption("");
    if (spotlightReturnScrollRef.current !== null) {
      const returnY = spotlightReturnScrollRef.current;
      window.requestAnimationFrame(() => window.scrollTo({ top: returnY, behavior: "instant" as ScrollBehavior }));
    }
  }} /></Suspense>;

  return (
    <main className={`app-shell ${searchOpen ? "search-mode" : ""} ${selectedProfile ? "profile-mode" : ""}`}>
      {currentUserIdForFeed && <WellnessReminders key={currentUserIdForFeed} userId={currentUserIdForFeed} />}
      {currentUserIdForFeed && <AsnoCompanion key={currentUserIdForFeed} userId={currentUserIdForFeed} />}
      {spotlightOpenError && (
        <div role="alert" style={{ position: "fixed", zIndex: 120, top: "calc(env(safe-area-inset-top, 0px) + 12px)", left: 16, right: 16, maxWidth: 520, margin: "0 auto", padding: "13px 16px", borderRadius: 14, background: "rgba(28, 24, 43, 0.97)", border: "1px solid rgba(217, 180, 95, 0.45)", color: "#F4EBDD", boxShadow: "0 12px 34px rgba(0,0,0,.35)", fontSize: 13, lineHeight: 1.45 }}>
          <strong style={{ display: "block", marginBottom: 4, color: "#E5C77D" }}>Spotlight couldn't open</strong>
          {spotlightOpenError}
          <button type="button" onClick={() => setSpotlightOpenError("")} aria-label="Dismiss Spotlight error" style={{ float: "right", marginLeft: 12, border: 0, background: "transparent", color: "inherit", fontSize: 18, lineHeight: 1 }}>×</button>
        </div>
      )}
      {!searchOpen && !selectedProfile && <header className="topbar">
        <a className="wordmark" href="/passogram/" onClick={event => { event.preventDefault(); goHome(); }} aria-label="Passogram home">Passogram</a>
        <div className="top-actions">
          <button className={`icon-button notifications-icon-button ${activeTab === "Notifications" ? "icon-button-selected" : ""}`} type="button" aria-label="Notifications" onClick={() => { setSelectedProfile(null); setSearchOpen(false); setActiveTab(activeTab === "Notifications" ? "Home" : "Notifications"); }}><Bell size={20}/>{unreadNotificationCount > 0 && <i className="notifications-badge" aria-label="Unread notifications">{unreadNotificationCount > 9 ? "9+" : unreadNotificationCount}</i>}</button>
          <button className={`icon-button search-icon-button ${searchOpen ? "icon-button-selected" : ""}`} type="button" aria-label={searchOpen ? "Close search" : "Search"} onClick={() => { if (searchOpen) { goBack(); setSearchQuery(""); } else { setSelectedProfile(null); setActiveTab("Home"); setSearchOpen(true); setSearchCategory("Accounts"); } }}><Search size={21} /></button>
        </div>
      </header>}

      {activeTab === "Users" && settingsOpen && currentUserIdForFeed === "02ed6195-94bc-4251-b87e-1fefa6639166" ? (
        <OfficialUsersScreen onBack={() => setActiveTab("Home")} />
      ) : activeTab === "Notifications" ? (
        <NotificationsScreen items={notifications} loading={notificationsLoading} error={notificationsError}
          onBack={() => { setActiveAnnouncement(null); setActiveTab("Home"); }} onMarkAllRead={() => void markAllNotificationsRead()}
          onOpen={openNotification} activeAnnouncement={activeAnnouncement}
          onCloseAnnouncement={() => setActiveAnnouncement(null)}/>
      ) : settingsOpen ? (
        <SettingsScreen
          onBack={goBack}
          accountIsPrivate={accountIsPrivate}
          privacyBusy={privacyBusy}
          privacyError={privacyError}
          updatePrivateAccount={value => void updatePrivateAccount(value)}
          showOnlineStatus={showOnlineStatus}
          showLastActive={showLastActive}
          activityPrivacyBusy={activityPrivacyBusy}
          activityPrivacyError={activityPrivacyError}
          updateActivityPrivacy={(online, lastActive) => void updateActivityPrivacy(online, lastActive)}
          appearance={appearance}
          setAppearance={setAppearance}
          themes={UNIVERSAL_THEMES}
          updateUniversalBackground={updateUniversalBackground}
          onLogout={() => void logOutOfPassogram()}
          onEditProfile={() => { setSettingsOpen(false); setProfileEditOpen(true); }}
          adminEntry={currentUserIdForFeed === "02ed6195-94bc-4251-b87e-1fefa6639166" ? (
            <button type="button" className="official-users-entry official-users-settings-entry" onClick={() => setActiveTab("Users")}>
              <span className="official-users-entry-icon"><Users size={17}/></span>
              <span><strong>Users</strong><small>Registered account overview</small></span>
              <ChevronDown size={17} className="official-users-entry-arrow"/>
            </button>
          ) : null}
          musicStudioContent={<div className="passogram-music-settings-content"><ArtistMusicSubmission/><AdminMusicReview/></div>}
          followRequestsContent={
            <section className="ps-detail-group">
              <h2>FOLLOW REQUESTS <span>{followRequests.length}</span></h2>
              {followRequestsLoading ? <p className="privacy-status">Loading requests…</p> : followRequests.length ? (
                <div className="privacy-request-list">
                  {followRequests.map(request => {
                    const personName = request.requester?.full_name || request.requester?.username || "Passogram member";
                    const personHandle = request.requester?.username ? "@" + request.requester.username : "@member";
                    return <div className="privacy-request-row" key={request.id}>
                      <Avatar profile={{ initials: personName.slice(0, 1).toUpperCase(), tone: "plum", avatarUrl: request.requester?.avatar_url }} />
                      <div className="privacy-request-person"><strong>{personName}</strong><small>{personHandle}</small></div>
                      <button type="button" className="privacy-request-accept" onClick={() => void respondToFollowRequest(request.id, "accepted")} disabled={Boolean(followRequestActionId)}>{followRequestActionId === request.id ? "…" : "Accept"}</button>
                      <button type="button" className="privacy-request-decline" onClick={() => void respondToFollowRequest(request.id, "declined")} disabled={Boolean(followRequestActionId)}>Decline</button>
                    </div>;
                  })}
                </div>
              ) : <p className="privacy-status">No pending follow requests.</p>}
            </section>
          }
        />
      ) : searchOpen ? (
        <section className="screen-section passogram-search-screen" aria-label={`${searchCategory} search`}>
          <button className="search-back-button" type="button" onClick={goBack} aria-label="Go back"><ArrowLeft size={22}/></button>
          <div className="screen-heading"><div><h1>Search</h1></div></div>
          <label className="passogram-search-field">
            <Search size={19}/>
            <input value={searchQuery} onChange={event => setSearchQuery(event.target.value)} autoFocus placeholder={searchCategory === "Accounts" ? "Search names or usernames" : searchCategory === "Reels" ? "Search Reels" : searchCategory === "Posts" ? "Search posts" : "Search verified users"} aria-label={`Search ${searchCategory}`}/>
            {searchQuery && <button type="button" onClick={() => setSearchQuery("")} aria-label="Clear search">×</button>}
          </label>
          <div className="search-category-bar" role="tablist" aria-label="Search categories">
            {(["Accounts", "Reels", "Posts", "Verified users"] as const).map(category => (
              <button key={category} type="button" role="tab" aria-selected={searchCategory === category}
                className={searchCategory === category ? "search-category active" : "search-category"}
                onClick={() => setSearchCategory(category)}>{category}</button>
            ))}
          </div>
          <div className="search-category-screen" key={searchCategory}>
            <div className="search-category-heading"><span className="section-kicker">SEARCHING IN</span><h2>{searchCategory}</h2></div>
            {searchCategory === "Accounts" ? (
              <div className="search-results">
                {accountSearchLoading ? <p className="empty-state" role="status">Searching accounts…</p> :
                  accountSearchError ? <p className="empty-state" role="alert">{accountSearchError}</p> :
                  filteredProfiles.length ? filteredProfiles.map(profile => (
                  <button className="search-account" type="button" key={profile.handle} onClick={() => openProfile(profile)}>
                    <Avatar profile={profile}/>
                    <span className="search-account-copy"><strong>{profile.name}</strong><small>{profile.handle}</small></span>
                    <span className="search-open-label">View profile</span>
                  </button>
                )) : <p className="empty-state">No accounts match “{searchQuery}”.</p>}
              </div>
            ) : searchCategory === "Reels" ? (
              <div className="search-results">
                {"A little colour, a little calm. Welcome to your For You feed. ✨".toLowerCase().includes(searchQuery.trim().toLowerCase()) || "passogram".includes(searchQuery.trim().toLowerCase()) ? (
                  <button className="search-reel-result" type="button" onClick={() => { setSearchOpen(false); setSearchQuery(""); setActiveTab("Reels"); }}>
                    <span className="search-reel-art"><Clapperboard size={28}/></span>
                    <span><strong>Passogram · For You</strong><small>A little colour, a little calm. Welcome to your For You feed.</small></span>
                    <Video size={19}/>
                  </button>
                ) : <p className="empty-state">No Reels match “{searchQuery}”.</p>}
              </div>
            ) : searchCategory === "Posts" ? (
              <div className="search-results">
                {filteredPosts.length ? filteredPosts.map(post => (
                  <button className="search-post" type="button" key={post.id} onClick={() => { setSearchOpen(false); setSearchQuery(""); setSelectedProfile(profiles.find(p => p.name === post.name) ?? null); }}>
                    <img src={post.image} alt="" loading="lazy" decoding="async"/><span><strong>{post.name}</strong><small>{post.caption}</small></span>
                  </button>
                )) : <p className="empty-state">No posts match “{searchQuery}”.</p>}
              </div>
            ) : (
              <div className="search-results">
                <div className="verified-search-note"><BadgeCheck size={22}/><span><strong>Verified accounts</strong><small>Accounts with Passogram's verified badge will appear here.</small></span></div>
                <p className="empty-state">No verified accounts to show yet.</p>
              </div>
            )}
          </div>
        </section>
      ) : activeCollectionReel ? (
        <ReelsScreen reels={remoteMedia.filter(item => item.content_type === "Reel" && item.media_mime_type.startsWith("video/"))} creatorProfiles={reelCreatorProfiles} selectedReelId={activeCollectionReel.id} onClose={goBack} onStartSpotlight={(url, name, caption) => void startSpotlightFromSource(url, name, caption)} />
      ) : activeTab === "Reels" ? (
        <ReelsScreen reels={remoteMedia.filter(item => item.content_type === "Reel" && item.media_mime_type.startsWith("video/"))} creatorProfiles={reelCreatorProfiles} onStartSpotlight={(url, name, caption) => void startSpotlightFromSource(url, name, caption)} />
      ) : activeTab === "Messages" ? (
        <MessagesScreen ownProfileName={myProfileName} ownProfileHandle={myProfileHandle} ownProfileBio={myProfileBio} ownProfileAvatarUrl={myProfileAvatarUrl} startMessageUserId={pendingMessageUserId} onStartMessageHandled={() => setPendingMessageUserId(null)} onOpenProfile={person => {
          const existing = profiles.find(profile => profile.handle === person.handle);
          openProfile(existing ?? {
            id: person.userId,
            name: person.name, handle: person.handle, initials: person.initials,
            tone: person.tone, bio: person.bio ?? "", avatarUrl: person.avatarUrl ?? null
          });
        }} />
      ) : selectedProfile ? (
        <>
        <section className="screen-section profile-page" aria-label={`${selectedProfile.name} profile`}>
          <button className="back-button" type="button" onClick={goBack}><ArrowLeft size={19} /> Back</button>
          {selectedProfile.handle === myProfileHandle ? (
            profileEditOpen ? (
              <Suspense fallback={<ScreenLoading />}><ProfileEditor
                name={myProfileName}
                handle={myProfileHandle}
                bio={myProfileBio}
                avatarUrl={myProfileAvatarUrl}
                themeId={myProfileThemeId}
                onBack={() => setProfileEditOpen(false)}
                onDraftSaved={profile => {
                  setMyProfileName(profile.name);
                  setMyProfileHandle(profile.handle);
                  setMyProfileBio(profile.bio);
                  setMyProfileAvatarUrl(profile.avatarUrl);
                  setMyProfileThemeId(profile.themeId);
                }}
                onSaved={profile => {
                  setMyProfileName(profile.name);
                  setMyProfileHandle(profile.handle);
                  setMyProfileBio(profile.bio);
                  setMyProfileAvatarUrl(profile.avatarUrl);
                  setMyProfileThemeId(profile.themeId);
                  setProfileEditOpen(false);
                }}
              /></Suspense>
            ) : (
              <>
                <div className="profile-hero profile-hero-own">
                  <div className="profile-theme-hero" style={{ background: getProfileTheme(myProfileThemeId).background }}>
                    <div className="profile-hero-avatar">
                      {myProfileAvatarUrl ? <img className="profile-avatar-image" src={myProfileAvatarUrl} alt="Your profile"/> : <Avatar profile={selectedProfile} large />}
                      {mySpotlightActive && <span className="spotlight-star">⭐</span>}
                      <button type="button" className="profile-spotlight-add" aria-label="Add a Spotlight" onClick={() => setStudioType("Spotlight")}><Plus size={17}/></button>
                    </div>
                    <h1>{myProfileName}</h1>
                    <p className="profile-handle">{myProfileHandle}</p>
                    <div className="profile-stats">
                      <span><strong>0</strong><small>Posts</small></span>
                      <span><strong>{ownFollowCounts.followers}</strong><small>Followers</small></span>
                      <span><strong>{ownFollowCounts.following}</strong><small>Following</small></span>
                    </div>
                    <p className="profile-bio profile-bio-centered">{myProfileBio || " "}</p>
                  </div>
                  <div className="profile-own-actions">
                    <button type="button" className="profile-edit-button" onClick={openProfileEditor}>Edit profile</button>
                    <button type="button" className="profile-share-button" onClick={() => void shareMyProfile()}>Share profile</button>
                    <button type="button" className="appearance-settings-trigger" onClick={() => setSettingsOpen(true)}><Settings size={16}/> Settings</button>
                  </div>
                  <div className="profile-moments">
                    <div className="profile-moments-heading">Moments</div>
                    <div className="profile-moments-row">
                      <button type="button" className="profile-moment-tile profile-moment-add" onClick={() => setStudioType("Moments")}>
                        <Plus size={21}/><span>Add Moment</span>
                      </button>
                      {myMomentCollections.map(collection => {
                        const items = myMoments.filter(moment => moment.collectionId === collection.id);
                        const cover = collection.cover_media_item_id ? myMoments.find(moment => moment.id === collection.cover_media_item_id) : undefined;
                        return <button type="button" className="profile-moment-tile profile-moment-image profile-moment-collection-tile" key={collection.id}
                          onPointerDown={event => {
                            momentCollectionLongPressRef.current = false;
                            const tile = event.currentTarget;
                            if (momentCollectionPressTimerRef.current !== null) window.clearTimeout(momentCollectionPressTimerRef.current);
                            momentCollectionPressTimerRef.current = window.setTimeout(() => {
                              momentCollectionLongPressRef.current = true;
                              openMomentCollectionActions(collection, tile);
                            }, 550);
                          }}
                          onPointerUp={() => { if (momentCollectionPressTimerRef.current !== null) window.clearTimeout(momentCollectionPressTimerRef.current); momentCollectionPressTimerRef.current = null; }}
                          onPointerLeave={() => { if (momentCollectionPressTimerRef.current !== null) window.clearTimeout(momentCollectionPressTimerRef.current); momentCollectionPressTimerRef.current = null; }}
                          onPointerCancel={() => { if (momentCollectionPressTimerRef.current !== null) window.clearTimeout(momentCollectionPressTimerRef.current); momentCollectionPressTimerRef.current = null; }}
                          onContextMenu={event => { event.preventDefault(); momentCollectionLongPressRef.current = true; openMomentCollectionActions(collection, event.currentTarget); }}
                          onClick={() => { if (momentCollectionLongPressRef.current) { momentCollectionLongPressRef.current = false; return; } if (items[0]) { setActiveProfileMoment(items[0]); setMomentMenuOpen(false); setMomentActionMessage(""); } }}
                          aria-label={"Open " + collection.title + " Moment. Long press for options."}>
                          {cover ? (cover.mediaType?.startsWith("video/") ? <video src={cover.image} muted playsInline preload="metadata"/> : <img src={cover.image} alt={collection.title} loading="lazy" decoding="async"/>) : <span className="profile-moment-cover-empty"><ImagePlus size={22}/></span>}
                          <span className="profile-moment-collection-title">{collection.title}</span><span className="profile-moment-view"><Eye size={14}/></span>
                        </button>;
                      })}
                      {myMoments.filter(moment => !moment.collectionId && !myMomentCollections.some(collection => collection.cover_media_item_id === moment.id)).map(moment => <button type="button" className="profile-moment-tile profile-moment-image" key={moment.id} onClick={() => setActiveProfileMoment(moment)}>{moment.mediaType?.startsWith("video/") ? <video src={moment.image} muted playsInline preload="metadata" /> : <img src={moment.image} alt="Your Moment" loading="lazy" decoding="async"/>}<span className="profile-moment-view"><Eye size={14}/></span></button>)}
                      {!myMomentCollections.length && !myMoments.length && <div className="profile-moment-tile profile-moment-empty"><span>Your Moments</span></div>}
                    </div>
                  </div>
                </div>
                <div className="profile-content-tabs" role="tablist" aria-label="Profile content">
                  {(["Post", "Reels", "Saved", "Repost"] as const).map(tab => (
                    <button key={tab} type="button" role="tab" aria-selected={profileContentTab === tab}
                      className={profileContentTab === tab ? "profile-content-tab active" : "profile-content-tab"}
                      onClick={() => setProfileContentTab(tab)}>
                      {tab === "Post" ? <ImagePlus size={19}/> : tab === "Reels" ? <Clapperboard size={19}/> : tab === "Saved" ? <Bookmark size={19}/> : <Repeat2 size={19}/>}
                      <span>{tab === "Repost" ? "Reposted" : tab}</span>
                    </button>
                  ))}
                </div>
                {profileContentTab === "Post" ? (
                  myCreations.filter(item => item.type === "Post").length ? <div className="profile-post-grid">{myCreations.filter(item => item.type === "Post").map(item => { return <button type="button" className="profile-grid-preview" key={item.id} onClick={() => openHomePostById(item.id)} aria-label={"Open original post in Home: " + (item.caption || "Your post")}>{item.mediaType.startsWith("video/") ? <video src={item.image} muted playsInline/> : <img src={item.image} alt={item.caption || "Your post"}/>}</button>; })}</div> :
                    <div className="profile-empty-grid" aria-label="Empty posts grid">{Array.from({ length: 6 }, (_, index) => <span key={index}/>)}</div>
                ) : profileContentTab === "Reels" ? (
                  myCreations.filter(item => item.type === "Reel").length ? <div className="profile-post-grid">{myCreations.filter(item => item.type === "Reel").map(item => { const media = remoteMedia.find(row => row.id === item.id && row.content_type === "Reel"); return <button type="button" className="profile-reel-placeholder profile-grid-preview" key={item.id} onClick={() => media && setActiveCollectionReel(media)} aria-label={"Open Reel: " + (item.caption || "Your Reel")}>{item.mediaType.startsWith("video/") ? <video src={item.image} muted playsInline/> : <img src={item.image} alt={item.caption || "Your Reel"}/>}<Video size={20}/></button>; })}</div> :
                    <div className="profile-empty-grid" aria-label="Empty Reels grid">{Array.from({ length: 6 }, (_, index) => <span key={index}/>)}</div>
                ) : profileContentTab === "Saved" ? (
                  <>
                    <div className="profile-collection-switch" role="tablist" aria-label="Saved content type">
                      <button type="button" role="tab" aria-label="Saved Posts" aria-selected={profileCollectionKind === "Post"} className={profileCollectionKind === "Post" ? "is-active" : ""} onClick={() => setProfileCollectionKind("Post")}><ImagePlus size={19}/></button>
                      <button type="button" role="tab" aria-label="Saved Reels" aria-selected={profileCollectionKind === "Reels"} className={profileCollectionKind === "Reels" ? "is-active" : ""} onClick={() => setProfileCollectionKind("Reels")}><Clapperboard size={19}/></button>
                    </div>
                    {profileCollectionKind === "Post" ? (
                      posts.filter(post => savedPostIds.includes(post.id)).length || remoteMedia.some(item => item.content_type === "Post" && savedPostIds.includes(item.id)) ? (
                        <div className="profile-post-grid profile-collection-grid">
                          {posts.filter(post => savedPostIds.includes(post.id)).map(post => <button type="button" className="profile-collection-thumb profile-grid-preview" key={post.id} onClick={() => openHomePostById(post.id)} aria-label="Open original saved post in Home"><img src={post.image} alt={post.caption || "Saved post"} loading="lazy"/><span className="profile-collection-bookmark"><Bookmark size={13} fill="currentColor"/></span></button>)}
                          {remoteMedia.filter(item => item.content_type === "Post" && savedPostIds.includes(item.id)).map(item => <button type="button" className="profile-collection-thumb profile-grid-preview" key={item.id} onClick={() => openHomePostById(item.id)} aria-label={"Open original saved post in Home: " + (item.caption || item.media_name)}>{item.media_mime_type.startsWith("video/") ? <video src={item.mediaUrl} muted playsInline preload="metadata"/> : <img src={item.mediaUrl} alt={item.caption || "Saved post"} loading="lazy"/>}<span className="profile-collection-bookmark"><Bookmark size={13} fill="currentColor"/></span></button>)}
                        </div>
                      ) : <div className="profile-empty-grid" aria-label="No saved posts">{Array.from({ length: 6 }, (_, index) => <span key={index}/>)}</div>
                    ) : (
                      remoteMedia.some(item => item.content_type === "Reel" && savedReelIds.includes(item.id)) ? (
                        <div className="profile-post-grid profile-collection-grid">{remoteMedia.filter(item => item.content_type === "Reel" && savedReelIds.includes(item.id)).map(item => <button type="button" className="profile-collection-thumb profile-reel-placeholder" key={item.id} onClick={() => setActiveCollectionReel(item)} aria-label={`Open saved Reel: ${item.caption || item.media_name}`} >{item.media_mime_type.startsWith("video/") ? <video src={item.mediaUrl} muted playsInline preload="metadata"/> : <img src={item.mediaUrl} alt={item.caption || "Saved Reel"}/>}<Video size={20}/><span className="profile-collection-bookmark"><Bookmark size={13} fill="currentColor"/></span></button>)}</div>
                      ) : <div className="profile-empty-grid" aria-label="No saved Reels">{Array.from({ length: 6 }, (_, index) => <span key={index}/>)}</div>
                    )}
                  </>
                ) : (
                  <>
                    <div className="profile-collection-switch" role="tablist" aria-label="Reposted content type">
                      <button type="button" role="tab" aria-label="Reposted Posts" aria-selected={profileCollectionKind === "Post"} className={profileCollectionKind === "Post" ? "is-active" : ""} onClick={() => setProfileCollectionKind("Post")}><ImagePlus size={19}/></button>
                      <button type="button" role="tab" aria-label="Reposted Reels" aria-selected={profileCollectionKind === "Reels"} className={profileCollectionKind === "Reels" ? "is-active" : ""} onClick={() => setProfileCollectionKind("Reels")}><Clapperboard size={19}/></button>
                    </div>
                    {profileCollectionKind === "Post" ? (
                      posts.filter(post => repostedPostIds.includes(post.id)).length || remoteMedia.some(item => item.content_type === "Post" && repostedPostIds.includes(item.id)) ? (
                        <div className="profile-repost-grid">
                          {posts.filter(post => repostedPostIds.includes(post.id)).map(post => {
                            const creator = profiles.find(profile => profile.handle === post.handle) ?? ownProfile;
                            return <article className="profile-repost-tile" key={post.id} role="button" tabIndex={0} onClick={() => openHomePostById(post.id)} onKeyDown={event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); openHomePostById(post.id); } }} aria-label={"Open original reposted post in Home by " + post.name}><div className="profile-repost-media"><img src={post.image} alt={post.caption || "Reposted post"} loading="lazy"/><span className="profile-repost-mark"><Repeat2 size={13}/></span></div><div className="profile-repost-creator"><Avatar profile={creator}/><span><strong>{post.name}</strong><small>{post.handle}</small></span></div></article>;
                          })}
                          {remoteMedia.filter(item => item.content_type === "Post" && repostedPostIds.includes(item.id)).map(item => {
                            const creator = reelCreatorProfiles[item.owner_id];
                            const isMine = item.owner_id === currentUserIdForFeed;
                            const creatorName = isMine ? myProfileName : creator?.full_name || creator?.username || "Passogram Member";
                            const creatorHandle = isMine ? myProfileHandle : creator?.username ? "@" + creator.username : "@member";
                            return <article className="profile-repost-tile" key={item.id} role="button" tabIndex={0} onClick={() => openHomePostById(item.id)} onKeyDown={event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); openHomePostById(item.id); } }} aria-label={"Open original reposted post in Home by " + creatorName}><div className="profile-repost-media">{item.media_mime_type.startsWith("video/") ? <video src={item.mediaUrl} muted playsInline preload="metadata"/> : <img src={item.mediaUrl} alt={item.caption || "Reposted post"} loading="lazy"/>}<span className="profile-repost-mark"><Repeat2 size={13}/></span></div><div className="profile-repost-creator"><Avatar profile={{initials: creatorName.slice(0,1).toUpperCase(), tone:"violet", avatarUrl: isMine ? myProfileAvatarUrl : creator?.avatar_url}}/><span><strong>{creatorName}</strong><small>{creatorHandle}</small></span></div></article>;
                          })}
                        </div>
                      ) : <div className="profile-empty-grid" aria-label="No reposted posts">{Array.from({ length: 6 }, (_, index) => <span key={index}/>)}</div>
                    ) : (
                      remoteMedia.some(item => item.content_type === "Reel" && repostedReelIds.includes(item.id)) ? (
                        <div className="profile-repost-grid">{remoteMedia.filter(item => item.content_type === "Reel" && repostedReelIds.includes(item.id)).map(item => {
                          const creator = reelCreatorProfiles[item.owner_id];
                          const isMine = item.owner_id === currentUserIdForFeed;
                          const creatorName = isMine ? myProfileName : creator?.full_name || creator?.username || "Passogram Member";
                          const creatorHandle = isMine ? myProfileHandle : creator?.username ? "@" + creator.username : "@member";
                          return <article className="profile-repost-tile" key={item.id} role="button" tabIndex={0} onClick={() => setActiveCollectionReel(item)} onKeyDown={event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); setActiveCollectionReel(item); } }} aria-label={`Open reposted Reel by ${creatorName}`}><div className="profile-repost-media">{item.media_mime_type.startsWith("video/") ? <video src={item.mediaUrl} muted playsInline preload="metadata"/> : <img src={item.mediaUrl} alt={item.caption || "Reposted Reel"}/>}<Video size={18}/><span className="profile-repost-mark"><Repeat2 size={13}/></span></div><div className="profile-repost-creator"><Avatar profile={{initials: creatorName.slice(0,1).toUpperCase(), tone:"violet", avatarUrl: isMine ? myProfileAvatarUrl : creator?.avatar_url}}/><span><strong>{creatorName}</strong><small>{creatorHandle}</small></span></div></article>;
                        })}</div>
                      ) : <div className="profile-empty-grid" aria-label="No reposted Reels">{Array.from({ length: 6 }, (_, index) => <span key={index}/>)}</div>
                    )}
                  </>
                )}
              </>
            )
          ) : (
            <>
              <div className="profile-hero">
                <div className="profile-theme-hero" style={{ background: getProfileTheme(selectedProfile.themeId || "midnight").background }}>
                <div className="profile-hero-avatar">
                  {selectedProfile.avatarUrl ? <img className="profile-avatar-image" src={selectedProfile.avatarUrl} alt={selectedProfile.name}/> : <Avatar profile={selectedProfile} large />}
                  {selectedProfileActivity.isOnline && <i className="profile-activity-online-dot"/>}
                  {selectedProfile.spotlight && <span className="spotlight-star">⭐</span>}
                </div>
                <h1>{selectedProfile.name}</h1>
                <p className="profile-handle">{selectedProfile.handle}</p>
                {selectedProfileActivity.isOnline ? <p className="profile-activity-label is-online"><i/>Active now</p> : selectedProfileActivity.lastActiveAt ? <p className="profile-activity-label">{formatActivityLabel(selectedProfileActivity.lastActiveAt)}</p> : null}
                <p className="profile-bio">{selectedProfile.bio}</p>
                {selectedProfile.id ? (
                  <>
                    <div className="profile-stats">
                      <span><strong>{remoteMedia.filter(item => item.owner_id === selectedProfile.id && item.content_type === "Post").length}</strong> Posts</span>
                      <span><strong>{profileFollowStats.followers}</strong> Followers</span>
                      <span><strong>{profileFollowStats.following}</strong> Following</span>
                    </div>
                    {profileFollowStats.isFollowedByViewer && <p className="profile-follows-you" aria-label="This person follows you">Follows you</p>}
                    <div className="profile-follow-actions">
                      <button className="follow-button" type="button" disabled={profileFollowBusy} onClick={() => void toggleSelectedProfileFollow()}>{profileFollowBusy ? "Please wait…" : profileFollowStats.isFollowing ? "Following" : profileFollowStats.isFollowedByViewer ? "Follow Back" : "Follow"}</button>
                      {profileFollowStats.isFollowing && <button className="profile-message-button" type="button" onClick={messageSelectedProfile}><MessageCircle size={16}/> Message</button>}
                    </div>
                    {profileFollowError && <p className="profile-follow-error" role="alert">{profileFollowError}</p>}
                  </>
                ) : (
                  <>
                    <div className="profile-stats"><span><strong>2</strong> Posts</span><span><strong>0</strong> Followers</span><span><strong>0</strong> Following</span></div>
                    <button className="follow-button" type="button" onClick={event => { const button = event.currentTarget; const following = button.dataset.following === "true"; button.dataset.following = String(!following); button.textContent = following ? "Follow" : "Following"; }}>Follow</button>
                  </>
                )}
                </div>
              </div>
              <div className="profile-moments profile-moments-other">
                <div className="profile-moments-heading">Moments</div>
                <div className="profile-moments-row">
                  {selectedProfile.id ? (
                    remoteMedia.filter(item => item.owner_id === selectedProfile.id && item.content_type === "Moments").map(item => (
                      <button className="profile-moment-tile profile-moment-image" type="button" key={item.id}
                        onClick={() => setActiveProfileMoment({
                          id: item.id, owner: selectedProfile.handle, image: item.mediaUrl,
                          caption: item.caption, createdAt: new Date(item.created_at).toLocaleDateString(),
                          mediaType: item.media_mime_type, videoMuted: item.video_muted,
                          trimStart: item.trim_start, trimEnd: item.trim_end
                        })} aria-label={`View ${selectedProfile.name}'s moment`}>
                        {item.media_mime_type.startsWith("video/") ? <video src={item.mediaUrl} muted playsInline preload="metadata"/> : <img src={item.mediaUrl} alt="" loading="lazy"/>}
                        <span className="profile-moment-view"><Eye size={14}/></span>
                      </button>
                    ))
                  ) : profileMoments.filter(moment => moment.owner === selectedProfile.handle).map(moment => (
                    <button className="profile-moment-tile profile-moment-image" type="button" key={moment.id}
                      onClick={() => setActiveProfileMoment(moment)} aria-label={`View ${selectedProfile.name}'s moment`}>
                      <img src={moment.image} alt="" loading="lazy"/>
                      <span className="profile-moment-view"><Eye size={14}/></span>
                    </button>
                  ))}
                  {selectedProfile.id
                    ? !remoteMedia.some(item => item.owner_id === selectedProfile.id && item.content_type === "Moments") && <div className="profile-moment-tile profile-moment-empty"><span>No Moments yet</span></div>
                    : !profileMoments.some(moment => moment.owner === selectedProfile.handle) && <div className="profile-moment-tile profile-moment-empty"><span>No Moments yet</span></div>}
                </div>
              </div>
              <div className="profile-posts-heading">Posts</div>
              {selectedProfile.id ? (
                remoteMedia.filter(item => item.owner_id === selectedProfile.id && item.content_type === "Post").length ? (
                  <div className="profile-post-grid">{remoteMedia.filter(item => item.owner_id === selectedProfile.id && item.content_type === "Post").map(item => (
                    <div className="profile-grid-preview" key={item.id}>{item.media_mime_type.startsWith("video/") ? <video src={item.mediaUrl} muted playsInline preload="metadata"/> : <img src={item.mediaUrl} alt={item.caption || "Post"} loading="lazy" decoding="async"/>}</div>
                  ))}</div>
                ) : <p className="empty-state">Posts will appear here when shared.</p>
              ) : posts.filter(post => post.name === selectedProfile.name).length ? (
                <div className="profile-post-grid">{posts.filter(post => post.name === selectedProfile.name).map(post => <img key={post.id} src={post.image} alt={post.alt} loading="lazy" decoding="async"/>)}</div>
              ) : <p className="empty-state">Posts will appear here when shared.</p>}
            </>
          )}
        </section>
        </>
      ) : (
        <>
          <div className="profiles-dashboard-control-wrap">
            <button
              className={`profiles-dashboard-toggle ${profilesDashboardOpen ? "is-open" : ""}`}
              type="button"
              aria-label={profilesDashboardOpen ? "Hide profiles" : "Show profiles"}
              aria-expanded={profilesDashboardOpen}
              aria-controls="home-profiles-dashboard"
              onClick={() => setProfilesDashboardOpen(open => !open)}
            >
              <Avatar profile={ownProfile} />
              {!profilesDashboardOpen && <span>Profiles</span>}
              <ChevronDown size={16} aria-hidden="true" />
            </button>
          </div>
          <section id="home-profiles-dashboard" className={`profiles-section ${profilesDashboardOpen ? "is-open" : "is-collapsed"}`} aria-label="Profiles" aria-hidden={!profilesDashboardOpen}>
            <div className="profile-strip">
              {profiles.map((profile, index) => {
                const shownProfile = index === 0
                  ? { ...profile, name: myProfileName, handle: myProfileHandle, initials: myProfileName.trim().charAt(0).toUpperCase() || "Y", avatarUrl: myProfileAvatarUrl }
                  : profile;
                const isActive = index === 0 ? mySpotlightActive : Boolean(profile.spotlight);
                const isViewed = Boolean(viewedSpotlights[index === 0 ? "@you" : profile.handle]);
                return (
                  <div className={`profile-item ${index === 0 ? "own-profile-item" : ""}`} key={profile.handle}>
                    <span className={`profile-frame ${index === 0 ? "own-profile-frame " : ""}${isActive ? (isViewed ? "spotlight-viewed" : "spotlight-unviewed") : "spotlight-inactive"}`}>
                      <button className="profile-avatar-trigger" type="button" aria-label={isActive ? `Open ${shownProfile.name}'s Spotlight` : `Open ${shownProfile.name} profile`} onClick={() => isActive ? void openSpotlightFor(profile, index) : openProfile(shownProfile)}>
                        <Avatar profile={shownProfile} large />
                      </button>
                      {index === 0 && spotlightUploadProgress !== null && <span className="spotlight-upload-ring" style={{ "--upload-progress": spotlightUploadProgress + "%" } as React.CSSProperties} role="progressbar" aria-label={spotlightUploadStage === "uploading" ? "Uploading Spotlight" : "Preparing Spotlight"} aria-valuemin={0} aria-valuemax={100} aria-valuenow={spotlightUploadProgress} title={spotlightUploadStage === "uploading" ? "Uploading Spotlight: " + spotlightUploadProgress + "%" : "Preparing Spotlight for playback"}><span /></span>}
                      {profile.online && <span className="online-dot" aria-label="Online" />}
                      <button
                        className={isActive ? "spotlight-star is-active" : "spotlight-star is-inactive"}
                        type="button"
                        aria-label={isActive ? `Open ${shownProfile.name}'s Spotlight` : `${shownProfile.name} has no active Spotlight`}
                        disabled={!isActive}
                        onClick={() => openSpotlightFor(profile, index)}
                      >★</button>
                    </span>
                    <span className="profile-name">{shownProfile.name}</span>
                  </div>
                );
              })}
            </div>
          </section>

          <div className="home-discover-bar">
            <div className="home-discover-heading">Discover</div>
            <div className="home-discover-tabs" role="tablist" aria-label="Discover">
              {(["For You", "Popular", "Snaps"] as const).map(tab => (
                <button key={tab} type="button" role="tab" aria-selected={homeDiscoverTab === tab}
                  className={homeDiscoverTab === tab ? "is-active" : ""}
                  onClick={() => setHomeDiscoverTab(tab)}>{tab}</button>
              ))}
            </div>
          </div>
          {homeDiscoverTab === "Snaps" ? (
            <SnapsScreen userId={currentUserIdForFeed} username={myProfileHandle} fullName={myProfileName} avatarUrl={myProfileAvatarUrl}/>
          ) : <section className="feed-section" aria-label="Your feed">
            <div className="posts-list">
              {[...Array.from(remoteMedia.filter(item => item.content_type === "Post").reduce((groups, item) => {
                const key = item.post_album_id || item.id;
                groups.set(key, [...(groups.get(key) ?? []), item]);
                return groups;
              }, new Map<string, SharedMediaItem[]>()).values()).map(items => {
                const orderedItems = [...items].sort((a, b) => (a.post_album_position ?? 0) - (b.post_album_position ?? 0));
                const item = orderedItems[0];
                const creator = reelCreatorProfiles[item.owner_id];
                const isMine = item.owner_id === currentUserIdForFeed;
                const creatorName = isMine ? myProfileName : creator?.full_name || creator?.username || "Passogram Member";
                const creatorHandle = isMine ? myProfileHandle : creator?.username ? "@" + creator.username : "@member";
                return {
                  id: item.id, ownerId: item.owner_id, name: creatorName, handle: creatorHandle,
                  initials: creatorName.trim().charAt(0).toUpperCase() || "P", tone: "violet",
                  avatarUrl: isMine ? myProfileAvatarUrl : creator?.avatar_url ?? null,
                  location: item.location || "", image: item.mediaUrl, alt: item.caption || "Passogram post",
                  caption: item.caption, track: item.selected_track || "", mediaType: item.media_mime_type, videoMuted: item.video_muted,
                  trimStart: item.trim_start, trimEnd: item.trim_end, processingStatus: item.processing_status, mediaItem: item,
                  albumItems: orderedItems.map(photo => ({ id: photo.id, image: photo.mediaUrl, alt: photo.caption || "Post photo" }))
                };
              }), ...posts].filter(post => !post.mediaType?.startsWith("video/")).sort((a, b) => {
                if (homeDiscoverTab !== "Popular") return 0;
                const scoreA = (postEngagementCounts[a.id]?.likes ?? 0) + (postEngagementCounts[a.id]?.comments ?? 0) + (postEngagementCounts[a.id]?.reposts ?? 0);
                const scoreB = (postEngagementCounts[b.id]?.likes ?? 0) + (postEngagementCounts[b.id]?.comments ?? 0) + (postEngagementCounts[b.id]?.reposts ?? 0);
                return scoreB - scoreA;
              }).map(post => (
                <article className="post-card" id={post.id} key={post.id}>
                  <div className="post-author-row">
                    <button className="post-author post-author-button" type="button" onClick={() => openProfile(post.ownerId ? {
                      id: post.ownerId, name: post.name, handle: post.handle, initials: post.initials ?? "P",
                      tone: post.tone ?? "violet", bio: "", avatarUrl: post.avatarUrl ?? null
                    } : profiles.find(profile => profile.name === post.name) ?? ownProfile)}>
                      <Avatar profile={{ initials: post.initials ?? "P", tone: post.tone ?? "violet", avatarUrl: post.avatarUrl ?? null }} />
                      <span className="author-copy"><strong>{post.name}</strong><span>{post.handle} · {post.location}</span></span>
                    </button>
                    <button className="post-more-trigger" type="button" aria-label="Post options" aria-haspopup="menu" onClick={() => { setPostMenu(post); setPostMenuMessage(""); }}><MoreHorizontal size={21} /></button>
                  </div>
                  <div className="post-media">
                    {(post.albumItems?.length ?? 0) > 1 ? <PostPhotoCarousel photos={post.albumItems ?? []}/> : post.mediaType?.startsWith("video/") ? ((post.processingStatus === "processing" || post.processingStatus === "failed") && !("mediaItem" in post && post.mediaItem?.media_path && !post.mediaItem.media_path.startsWith("mux://")) ? <div className="post-video-preparing"><Video size={30}/><strong>{post.processingStatus === "failed" ? "Video needs attention" : "Preparing video…"}</strong><span>{post.processingStatus === "failed" ? "Your post is saved, but video processing failed." : "Your post is published. Playback will appear here when ready."}</span></div> : <PostVideo src={post.image} mediaItem={"mediaItem" in post ? post.mediaItem : undefined} muted={post.videoMuted} label={post.alt} trimStart={post.trimStart} trimEnd={post.trimEnd} />) : <img src={post.image} alt={post.alt} loading="lazy" />}
                    {post.image && <button className="sound-control" type="button" aria-label="Sound is off"><Volume2 size={17} /></button>}
                    <div className="media-caption"><CaptionPreview caption={post.caption} className="media-caption-copy" /><span>♫ {post.track}</span>{post.ownerId !== currentUserIdForFeed && <button type="button" className="post-follow-inline" onClick={() => openProfile({ id: post.ownerId, name: post.name, handle: post.handle, initials: post.initials ?? "P", tone: post.tone ?? "violet", bio: "", avatarUrl: post.avatarUrl ?? null })}>Follow</button>}</div>
                    <RepostersDisplay kind="post" itemId={post.id} count={postEngagementCounts[post.id]?.reposts ?? 0} className="post-reposters-float" />
                  </div>
                  <div className="post-actions">
                    <div className="post-actions-left">
                      <button className={`action-button ${liked.includes(post.id) ? "liked" : ""}`} type="button" onClick={() => void toggleLike(post.id)} disabled={postLikeBusyIds.includes(post.id)} aria-label={`${liked.includes(post.id) ? "Unlike" : "Like"} post, ${postEngagementCounts[post.id]?.likes ?? 0} likes`}><Heart size={22} fill={liked.includes(post.id) ? "currentColor" : "none"} /><span className="action-count">{postEngagementCounts[post.id]?.likes ?? 0}</span></button>
                      <button className="action-button" type="button" aria-label={`Comments, ${postEngagementCounts[post.id]?.comments ?? 0} comments`} onClick={() => openComments(post)}><MessageCircle size={22} /><span className="action-count">{postEngagementCounts[post.id]?.comments ?? 0}</span></button>
                      <button className={repostedPostIds.includes(post.id) ? "action-button is-active" : "action-button"} type="button" aria-label={`${repostedPostIds.includes(post.id) ? "Undo repost" : "Repost post"}, ${postEngagementCounts[post.id]?.reposts ?? 0} reposts`} aria-pressed={repostedPostIds.includes(post.id)} aria-busy={postRepostBusyIds.includes(post.id)} disabled={postRepostBusyIds.includes(post.id)} onClick={() => void togglePostRepost(post.id)}><Repeat2 size={20}/><span className="action-count">{postEngagementCounts[post.id]?.reposts ?? 0}</span></button>
                      <button className="action-button" type="button" aria-label="Share post" onClick={() => { setSharePost(post); setShareMessage(""); }}><Send size={21} /></button>
                    </div>
                    <div className="post-actions-right">
                      <button className={savedPostIds.includes(post.id) ? "action-button is-active" : "action-button"} type="button" aria-label={savedPostIds.includes(post.id) ? "Remove post from Saved" : "Save post"} aria-pressed={savedPostIds.includes(post.id)} aria-busy={postSaveBusyIds.includes(post.id)} disabled={postSaveBusyIds.includes(post.id)} onClick={() => void togglePostSave(post.id)}><Bookmark size={20} fill={savedPostIds.includes(post.id) ? "currentColor" : "none"}/></button>
                      <button className="action-button spotlight-post-button" type="button" aria-label="Add post to Spotlight" onClick={() => void startSpotlightFromSource(post.image, post.id + ".jpg", post.caption)}><Star size={21} /></button>
                    </div>
                    {postActionNotice && <span className="post-action-notice" role="status">{postActionNotice}</span>}
                  </div>
                </article>
              ))}
            </div>
          </section>
          }
        </>
      )}

      {spotlightPost && (
        <div className="share-backdrop" onClick={() => setSpotlightPost(null)}>
          <section className="share-sheet post-spotlight-editor" onClick={event => event.stopPropagation()} aria-label="Post Spotlight editor">
            <div className="share-sheet-heading">
              <div><span className="section-kicker">SPOTLIGHT STUDIO</span><h2>{postSpotlightId ? "Post is in Spotlight" : "Prepare for Spotlight"}</h2></div>
              <button className="comments-close" type="button" aria-label="Close Spotlight editor" onClick={() => setSpotlightPost(null)}>×</button>
            </div>
            <div className="post-spotlight-preview">
              <img src={spotlightPost.image} alt={spotlightPost.alt} decoding="async" />
              <div><strong>{spotlightPost.name}</strong><p>{spotlightPost.caption}</p></div>
            </div>
            <p className="spotlight-editor-note">{postSpotlightId ? "Your post is visible in Spotlight and will expire automatically after 24 hours." : "Review your post preview. Publishing adds it to Spotlight for 24 hours."}</p>
            {postSpotlightExpiry && <p className="spotlight-expiry">Expires {new Date(postSpotlightExpiry).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}</p>}
            {postSpotlightError && <p className="comments-error" role="status">{postSpotlightError}</p>}
            {postSpotlightId ? (
              <button type="button" className="follow-button" onClick={() => void removePostSpotlight()} disabled={postSpotlightBusy}>{postSpotlightBusy ? "Please wait…" : "Remove Spotlight"}</button>
            ) : (
              <button type="button" className="follow-button" onClick={() => void publishPostSpotlight()} disabled={postSpotlightBusy}>{postSpotlightBusy ? "Publishing…" : "Publish Spotlight"}</button>
            )}
          </section>
        </div>
      )}

      {createOpen && (
        <div className="create-backdrop" onClick={() => setCreateOpen(false)}>
          <section className="create-sheet" onClick={event => event.stopPropagation()} aria-label="Create menu">
            <div className="create-sheet-heading">
              <div><span className="section-kicker">MAKE IT YOURS</span><h2>Create something</h2></div>
              <button className="comments-close" type="button" aria-label="Close create menu" onClick={() => setCreateOpen(false)}>×</button>
            </div>
            <div className="create-options">
              <button className="create-option create-option-spotlight" type="button" onClick={() => { setCreateOpen(false); setStudioType("Spotlight"); }}>
                <span className="create-option-icon"><Sparkles size={29} strokeWidth={1.8} /></span><strong>Spotlight</strong>
              </button>
              <button className="create-option create-option-moments" type="button" onClick={() => { setCreateOpen(false); setStudioType("Moments"); }}>
                <span className="create-option-icon"><Camera size={29} strokeWidth={1.8} /></span><strong>Moment</strong>
              </button>
              <button className="create-option create-option-post" type="button" onClick={() => { setCreateOpen(false); setStudioType("Post"); }}>
                <span className="create-option-icon"><ImagePlus size={29} strokeWidth={1.8} /></span><strong>Post</strong>
              </button>
              <button className="create-option create-option-reel" type="button" onClick={() => { setCreateOpen(false); setStudioType("Reel"); }}>
                <span className="create-option-icon"><Clapperboard size={29} strokeWidth={1.8} /></span><strong>Reel</strong>
              </button>
            </div>
            <button type="button" className="create-drafts-option" onClick={() => { setCreateOpen(false); setStudioType("Drafts"); }}>
              <span className="create-option-icon"><ImagePlus size={23} strokeWidth={1.8} /></span><strong>Drafts</strong><span aria-hidden="true">›</span>
            </button>
          </section>
        </div>
      )}

      <input ref={momentCoverFileInputRef} type="file" accept="image/*,video/*" hidden onChange={handleMomentCoverFileChange} />

      {activeMomentCollection && momentCollectionMenuPosition && createPortal(
        <div className="moment-collection-actions-backdrop" onClick={closeMomentCollectionActions}>
          <section
            className="moment-collection-actions"
            role="menu"
            aria-label={activeMomentCollection.title + " actions"}
            style={{ top: momentCollectionMenuPosition.top, left: momentCollectionMenuPosition.left }}
            onClick={event => event.stopPropagation()}
          >
            <button type="button" role="menuitem" onClick={() => beginEditMomentCover(activeMomentCollection)}><Edit3 size={17}/> Edit cover</button>
            <button type="button" role="menuitem" onClick={() => void deleteMomentCollection(activeMomentCollection, false)}><ImagePlus size={17}/> Delete cover only</button>
            <button type="button" role="menuitem" className="danger" onClick={() => void deleteMomentCollection(activeMomentCollection, true)}><Trash2 size={17}/> Delete cover and all contents</button>
          </section>
        </div>,
        document.body
      )}

      {activeProfileMoment && (
        <div className="profile-moment-viewer-backdrop" onClick={closeProfileMomentViewer}>
          <section
            className="profile-moment-viewer"
            role="dialog"
            aria-modal="true"
            aria-label="Moment"
            onClick={event => event.stopPropagation()}
            onPointerDown={event => { if (!(event.target as HTMLElement).closest("button,[role=menu]")) setMomentPaused(true); }}
            onPointerUp={() => setMomentPaused(false)}
            onPointerCancel={() => setMomentPaused(false)}
            onPointerLeave={() => setMomentPaused(false)}
            onTouchStart={event => { (event.currentTarget as HTMLElement).dataset.touchX = String(event.touches[0]?.clientX ?? 0); }}
            onTouchEnd={event => {
              const startX = Number((event.currentTarget as HTMLElement).dataset.touchX || 0);
              const endX = event.changedTouches[0]?.clientX ?? startX;
              const deltaX = endX - startX;
              if (deltaX < -55) advanceProfileMoment(1);
              else if (deltaX > 55) advanceProfileMoment(-1);
            }}
          >
            <div className="profile-moment-progress-track" aria-label="Moment progress" role="group">
              {getActiveMomentSequence(activeProfileMoment).map((moment, index) => {
                const activeIndex = getActiveMomentSequence(activeProfileMoment).findIndex(item => item.id === activeProfileMoment.id);
                const fill = index < activeIndex ? 1 : index === activeIndex ? momentProgress : 0;
                return <span className="profile-moment-progress-segment" key={moment.id}><i style={{ transform: `scaleX(${fill})` }} /></span>;
              })}
            </div>
            {activeProfileMoment.mediaType?.startsWith("video/") ? <MomentVideoPlayer src={activeProfileMoment.image} muted={activeProfileMoment.videoMuted ?? false} mediaItemId={activeProfileMoment.id} trimStart={activeProfileMoment.trimStart} trimEnd={activeProfileMoment.trimEnd} onEnded={handleProfileMomentVideoEnded} paused={momentPaused} onProgress={updateMomentProgress} /> : <img src={activeProfileMoment.image} alt="Moment shared on Passogram" decoding="async"/>}
            <button className="profile-moment-viewer-close" type="button" onClick={closeProfileMomentViewer} aria-label="Close moment">×</button>
            <button className="profile-moment-more-trigger" type="button" aria-label="Moment options" aria-haspopup="menu" aria-expanded={momentMenuOpen} onClick={() => setMomentMenuOpen(open => !open)}><MoreHorizontal size={23}/></button>
            {momentMenuOpen && (
              <div className="profile-moment-menu" role="menu" aria-label="Moment options" onClick={event => event.stopPropagation()}>
                {activeProfileMoment.owner === "@you" && <>
                  <button type="button" role="menuitem" onClick={() => void handleMomentMenuAction("edit")}><Edit3 size={17}/> Edit</button>
                  <button type="button" role="menuitem" onClick={() => void handleMomentMenuAction("audience")}><Users size={17}/> Manage audience</button>
                </>}
                <button type="button" role="menuitem" onClick={() => void handleMomentMenuAction("save")}><Bookmark size={17}/> {savedPostIds.includes(activeProfileMoment.id) ? "Remove from Saved" : "Save"}</button>
                <button type="button" role="menuitem" onClick={() => void handleMomentMenuAction("share")}><Share2 size={17}/> Share</button>
                {activeProfileMoment.owner === "@you" && <button type="button" className="is-danger" role="menuitem" onClick={() => void handleMomentMenuAction("delete")}><Trash2 size={17}/> Delete</button>}
              </div>
            )}
            <div className="profile-moment-viewer-meta">
              <span>{activeProfileMoment.owner === "@you" ? myProfileName : profiles.find(profile => profile.handle === activeProfileMoment.owner)?.name ?? "Passogram user"}</span>
              <small>{activeProfileMoment.createdAt}</small>
              <p>{activeProfileMoment.caption}</p>
            </div>
            { /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(activeProfileMoment.id) && (
              <MomentEngagement
                mediaItemId={activeProfileMoment.id}
                isOwner={activeProfileMoment.owner === "@you"}
                caption={activeProfileMoment.caption}
              />
            )}
            {momentActionMessage && <div className="profile-moment-action-toast" role="status">{momentActionMessage}<button type="button" aria-label="Dismiss" onClick={() => setMomentActionMessage("")}>×</button></div>}
          </section>
        </div>
      )}

      {sharePost && (
        <div className="share-backdrop" onClick={() => setSharePost(null)}>
          <section className="share-sheet" onClick={event => event.stopPropagation()} aria-label="Share post">
            <div className="share-sheet-heading">
              <div><span className="section-kicker">PASS IT ALONG</span><h2>Share post</h2></div>
              <button className="comments-close" type="button" aria-label="Close share options" onClick={() => setSharePost(null)}>×</button>
            </div>
            <div className="share-preview">
              <img src={sharePost.image} alt="" loading="lazy" decoding="async" />
              <div><strong>{sharePost.name}</strong><p>{sharePost.caption}</p></div>
            </div>
            <div className="share-action-grid">
              <button className="share-option" type="button" onClick={() => { setShareMessage("Open Messages to choose a Passogram conversation."); setActiveTab("Messages"); setSharePost(null); }}><MessageSquare size={19} /> Chats</button>
              <button className="share-option" type="button" onClick={() => { setShareMessage("Choose Friends from your Passogram contacts to share."); }}><Users size={19} /> Friends</button>
              <button className="share-option" type="button" onClick={copyPostLink}><Share2 size={19} /> Copy link</button>
              <button className="share-option" type="button" onClick={sharePostWithApps}><Send size={19} /> More</button>
              <button className="share-option" type="button" onClick={() => void downloadSharedPost()}><Download size={19} /> Download</button>
            </div>
            {shareMessage && <p className="share-status" role="status">{shareMessage}</p>}
          </section>
        </div>
      )}

      {postMenu && (
        <div className="post-menu-backdrop" onClick={() => setPostMenu(null)}>
          <section className="post-menu-sheet" role="menu" aria-label="Post options" onClick={event => event.stopPropagation()}>
            <div className="post-menu-heading"><strong>Post options</strong><button type="button" className="comments-close" aria-label="Close post options" onClick={() => setPostMenu(null)}>×</button></div>
            {(postMenu.ownerId === currentUserIdForFeed || postMenu.handle === myProfileHandle) ? <>
              <button type="button" className="post-menu-option" role="menuitem" onClick={() => void handlePostMenuAction("edit")}><Edit3 size={18}/> Edit post</button>
              <button type="button" className="post-menu-option" role="menuitem" onClick={() => void handlePostMenuAction("save")}><FolderPlus size={18}/> Add to collection</button>
              <button type="button" className="post-menu-option is-danger" role="menuitem" onClick={() => void handlePostMenuAction("delete")}><Trash2 size={18}/> Delete post</button>
            </> : <>
              <button type="button" className="post-menu-option" role="menuitem" onClick={() => void handlePostMenuAction("save")}><FolderPlus size={18}/> Add to collection</button>
              <button type="button" className="post-menu-option" role="menuitem" onClick={() => void handlePostMenuAction("report")}><Flag size={18}/> Report post</button>
            </>}
          </section>
        </div>
      )}
      {postMenuMessage && <div className="post-action-toast" role="status">{postMenuMessage}<button type="button" onClick={() => setPostMenuMessage("")}>×</button></div>}

      {activeCommentPost && (
        <div className="comments-backdrop" onClick={() => setActiveCommentPost(null)}>
          <section className="comments-sheet" onClick={event => event.stopPropagation()} aria-label="Post comments">
            <div className="comments-sheet-heading">
              <div><span className="section-kicker">THE CONVERSATION</span><h2>Comments</h2></div>
              <button className="comments-close" type="button" aria-label="Close comments" onClick={() => setActiveCommentPost(null)}>×</button>
            </div>
            <div className="comments-list">
              {commentsLoading ? <p className="comments-status">Loading comments…</p> :
                comments.filter(comment => !comment.parent_id).length === 0 ? <p className="comments-status">No comments yet. Start the conversation.</p> :
                comments.filter(comment => !comment.parent_id).map(comment => (
                  <div className="comment-thread" key={comment.id}>
                    <div className="comment-row">
                      <Avatar profile={comment.user_id === commentUserId ? ownProfile : { initials: "P", tone: "plum" }} />
                      <div className="comment-copy">
                        <strong>{comment.user_id === commentUserId ? "You" : "Passogram member"}</strong>
                        <p>{comment.content}</p>
                        <button type="button" className="reply-link" onClick={() => setReplyTo(comment)}>Reply</button>
                      </div>
                    </div>
                    {comments.filter(reply => reply.parent_id === comment.id).map(reply => (
                      <div className="comment-row comment-reply" key={reply.id}>
                        <Avatar profile={reply.user_id === commentUserId ? ownProfile : { initials: "P", tone: "plum" }} />
                        <div className="comment-copy">
                          <strong>{reply.user_id === commentUserId ? "You" : "Passogram member"}</strong>
                          <p>{reply.content}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                ))}
              {commentError && <p className="comments-error">{commentError}</p>}
            </div>
            {replyTo && <div className="replying-to">Replying to a comment <button type="button" onClick={() => setReplyTo(null)}>Cancel</button></div>}
            <form className="comment-composer" onSubmit={submitComment}>
              <input value={commentDraft} onChange={event => setCommentDraft(event.target.value)} maxLength={2000} placeholder={replyTo ? "Write a reply…" : "Add a comment…"} aria-label="Write a comment" />
              <button type="submit" disabled={!commentDraft.trim()}>Send</button>
            </form>
          </section>
        </div>
      )}


      {activeSpotlight && <Suspense fallback={<ScreenLoading />}><SpotlightViewer key={activeSpotlight.id} spotlight={activeSpotlight} onClose={closeSpotlight} onNext={advanceSpotlight} onPrevious={retreatSpotlight} onDeleted={(id) => { const remaining = spotlightQueue.filter(item => item.id !== id); setSpotlightQueue(remaining); const ownerId = activeSpotlight?.ownerId; const nextMine = remaining.find(item => item.ownerId === ownerId); setMySpotlightContent(nextMine ?? null); setMySpotlightActive(Boolean(nextMine)); closeSpotlight(); }} queueIndex={spotlightQueueIndex} queueLength={spotlightQueue.length || 1} /></Suspense>}

      <nav className={`dock ${dockExpanded ? "dock-expanded" : "dock-dormant"}`} aria-label="Main navigation">
        {!dockExpanded ? (
          <button
            className="dock-orb"
            type="button"
            aria-label="Reveal navigation"
            onClick={() => {
              setDockLastInteraction(Date.now());
              setDockExpanded(true);
            }}
          >
            <span className="dock-orb-core" aria-hidden="true" />
          </button>
        ) : (
          <>
            <div className="dock-energy" aria-hidden="true" />
            {navigation.map(({ label, icon: Icon }) => (
              <button
                className={`dock-item ${label === "Add" ? "dock-add" : ""} ${activeTab === label || (label === "Add" && createOpen) ? "active" : ""}`}
                key={label}
                type="button"
                aria-label={label}
                onClick={() => {
                  setDockLastInteraction(Date.now());
                  if (label === "Home") goHome();
                  else if (label === "Add") { setCreateOpen(true); }
                  else if (label === "My Page") { setSelectedProfile(ownProfile); setSearchOpen(false); setSearchQuery(""); setProfileEditOpen(false); setActiveTab("My Page"); }
                  else { setSelectedProfile(null); setActiveTab(label); }
                }}
              >
                <Icon size={label === "Add" ? 22 : 21} strokeWidth={label === "Add" ? 2 : 1.9} />
              </button>
            ))}
          </>
        )}
      </nav>
    </main>
  );
}