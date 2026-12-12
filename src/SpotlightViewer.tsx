import { useEffect, useRef, useState, type CSSProperties } from "react";
import Hls from "hls.js";
import { X, Heart, MessageCircle, Eye, Sparkles, Send, Star, Volume2, VolumeX, MoreVertical } from "lucide-react";
import { supabase } from "./lib/supabase";

export type SpotlightContent = {
  id: string;
  mediaPath?: string;
  expiresAt?: string;
  owner: string;
  ownerId?: string;
  handle: string;
  image: string;
  caption: string;
  mediaType?: string;
  ownerAvatar?: string | null;
  trimStart?: number;
  trimEnd?: number;
  videoMuted?: boolean;
  filterStyle?: string;
  transformStyle?: string;
  textLayers?: Array<{ id:string; text:string; color:string; font:string; size:number; align:"left"|"center"|"right"; background:boolean; x:number; y:number; weight?:"normal"|"bold"; italic?:boolean; underline?:boolean; backgroundColor?:string; backgroundOpacity?:number; backgroundRadius?:number; gradient?:string|null; backgroundGradient?:string|null; outlineColor?:string; outlineWidth?:number; shadowColor?:string; shadowBlur?:number; shadowDistance?:number; rotation?:number; scale?:number; start?:number; end?:number }>;
  stickers?: string[];
  drawingDataUrl?: string;
  processingStatus?: "processing" | "ready" | "failed" | string;
  playbackVariants?: { hls_path?: string; low?: string; medium?: string; high?: string };
};

type SpotlightComment = {
  id: string;
  spotlight_id: string;
  user_id: string;
  content: string;
  created_at: string;
  parent_id: string | null;
  username: string;
  full_name: string;
  avatar_url: string | null;
  likes_count: number;
  liked_by_me: boolean;
};

export function SpotlightViewer({ spotlight, onClose, onNext, onDeleted, queueIndex = 0, queueLength = 1 }: { spotlight: SpotlightContent; onClose: () => void; onNext: () => void; onDeleted: (id: string) => void; queueIndex?: number; queueLength?: number }) {
  const [userId, setUserId] = useState<string | null>(null);
  const userIdRef = useRef<string | null>(null);
  const [liked, setLiked] = useState(false);
  const [likeCount, setLikeCount] = useState(0);
  const [draft, setDraft] = useState("");
  const [typing, setTyping] = useState(false);
  const [comments, setComments] = useState<SpotlightComment[]>([]);
  const [floatingComments, setFloatingComments] = useState<SpotlightComment[]>([]);
  const [floatingHearts, setFloatingHearts] = useState<number[]>([]);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [commentsLoading, setCommentsLoading] = useState(false);
  const [commentSending, setCommentSending] = useState(false);
  const [commentError, setCommentError] = useState("");
  const [likeBusy, setLikeBusy] = useState(false);
  const [reactionsOpen, setReactionsOpen] = useState(false);
  const [viewsOpen, setViewsOpen] = useState(false);
  const [ownerMenuOpen, setOwnerMenuOpen] = useState(false);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const videoRef = useRef<HTMLVideoElement>(null);
  const loopSeekPending = useRef(false);
  const playbackRecoveryTimer = useRef<number | null>(null);
  const playbackStartPending = useRef(false);
  const playbackHasStarted = useRef(false);
  const adaptiveUrlRequested = useRef(false);
  const [muted, setMuted] = useState(spotlight.videoMuted ?? false);
  const [videoTime, setVideoTime] = useState(spotlight.trimStart ?? 0);
  const [videoDuration, setVideoDuration] = useState(0);
  const [photoProgress, setPhotoProgress] = useState(0);
  const [soundNeedsTap, setSoundNeedsTap] = useState(false);
  const [videoBuffering, setVideoBuffering] = useState(false);
  const [processingState, setProcessingState] = useState("checking");
  const [, setProcessingProgress] = useState(0);
  const [adaptiveManifestUrl, setAdaptiveManifestUrl] = useState<string | null>(null);
  const [playbackSourceSelected, setPlaybackSourceSelected] = useState(false);
  const [adaptivePlaybackFailed, setAdaptivePlaybackFailed] = useState(false);
  const advancedRef = useRef(false);
  const onNextRef = useRef(onNext);
  onNextRef.current = onNext;
  const trimStart = Math.max(0, spotlight.trimStart ?? 0);
  const trimEnd = spotlight.trimEnd && spotlight.trimEnd > trimStart ? spotlight.trimEnd : Number.POSITIVE_INFINITY;
  useEffect(() => {
    let active = true;
    let timer: number | null = null;
    const refreshProcessing = async () => {
      try {
        const { data, error } = await supabase.from("spotlights")
          .select("processing_status, playback_variants, expires_at")
          .eq("id", spotlight.id).maybeSingle();
        if (error) throw error;
        if (!active || !data) return;
        const status = data.processing_status ?? "ready";
        setProcessingState(status);
        if (status === "processing") {
          const { data: job } = await supabase.from("spotlight_processing_jobs")
            .select("progress").eq("spotlight_id", spotlight.id).maybeSingle();
          if (active && job) setProcessingProgress(job.progress ?? 0);
        }

        // Prefer a ready, signed Mux stream. The existing Supabase HLS/MP4
        // path remains the fallback if Mux is unavailable or playback signing fails.
        const { data: muxAsset } = await supabase.from("spotlight_mux_assets")
          .select("status").eq("spotlight_id", spotlight.id).maybeSingle();
        // Never replace a source after playback has begun. Switching from the
        // original MP4 to HLS mid-playback can interrupt every viewer, especially
        // on mobile connections. HLS is selected only before the first frame plays.
        const videoHasStarted = playbackHasStarted.current || Boolean(videoRef.current && videoRef.current.currentTime > 0.15);
        if (active && !videoHasStarted && muxAsset?.status === "ready" && !adaptiveUrlRequested.current) {
          adaptiveUrlRequested.current = true;
          const { data: muxPlayback, error: muxPlaybackError } = await supabase.functions.invoke("mux-playback-token", {
            body: { spotlightId: spotlight.id }
          });
          const startedDuringTokenRequest = playbackHasStarted.current || Boolean(videoRef.current && videoRef.current.currentTime > 0.15);
          if (muxPlaybackError || !muxPlayback?.playbackUrl || startedDuringTokenRequest) {
            adaptiveUrlRequested.current = false;
            if (muxPlaybackError) console.warn("Passogram Mux playback is unavailable; using the existing video fallback:", muxPlaybackError);
          } else if (active) {
            setAdaptiveManifestUrl(muxPlayback.playbackUrl);
            setPlaybackSourceSelected(true);
            setVideoBuffering(true);
            return;
          }
        }

        const hlsPath = data.playback_variants?.hls_path;
        if (status === "ready" && hlsPath && !videoHasStarted && !adaptiveUrlRequested.current) {
          // Select HLS only before playback. Never swap the media source under
          // a playing video, which causes repeated stalls on mobile.
          adaptiveUrlRequested.current = true;
          const remaining = Math.max(60, Math.floor((new Date(data.expires_at).getTime() - Date.now()) / 1000));
          const { data: signed, error: signedError } = await supabase.storage
            .from("spotlight-media").createSignedUrl(hlsPath, remaining);
          const startedDuringSigning = playbackHasStarted.current || Boolean(videoRef.current && videoRef.current.currentTime > 0.15);
          if (signedError) {
            adaptiveUrlRequested.current = false;
            throw signedError;
          }
          if (active && signed?.signedUrl && !startedDuringSigning) {
            setAdaptiveManifestUrl(signed.signedUrl);
            setPlaybackSourceSelected(true);
            setVideoBuffering(true);
          } else {
            adaptiveUrlRequested.current = false;
          }
        }
        // Do not start the original MP4 while its adaptive version is still
        // being prepared. Once processing is complete (or Mux is ready),
        // select HLS above or deliberately fall back to the original file.
        if (status !== "processing" || muxAsset?.status === "ready") {
          if (active) setPlaybackSourceSelected(true);
        }
      } catch (error) {
        console.error("Passogram could not check Spotlight processing:", error);
        if (active) setPlaybackSourceSelected(true);
      }
    };
    void refreshProcessing();
    if (spotlight.mediaType?.startsWith("video/")) {
      timer = window.setInterval(() => { void refreshProcessing(); }, 4000);
    }
    return () => { active = false; if (timer !== null) window.clearInterval(timer); };
  }, [spotlight.id, spotlight.processingStatus]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !adaptiveManifestUrl || adaptivePlaybackFailed) return;
    let hls: Hls | null = null;
    if (Hls.isSupported()) {
      hls = new Hls({
        enableWorker: true,
        lowLatencyMode: false,
        // Start with the smallest rendition so the first frame arrives sooner,
        // then let HLS.js raise quality as bandwidth is measured.
        startLevel: 0,
        capLevelToPlayerSize: true,
        abrEwmaDefaultEstimate: 500000,
        testBandwidth: false,
        startFragPrefetch: true,
        backBufferLength: 20,
        maxBufferLength: 30,
        maxMaxBufferLength: 60,
        maxBufferHole: 0.5
      });
      hls.attachMedia(video);
      hls.on(Hls.Events.MEDIA_ATTACHED, () => hls?.loadSource(adaptiveManifestUrl));
      // Wait for the browser to decode the first video frame before starting
      // playback. Starting at manifest-parse can let audio lead the picture.
      hls.on(Hls.Events.ERROR, (_event, data) => {
        if (!data.fatal) return;
        // The original MP4 is the guaranteed backup. Do not leave the viewer
        // attached to a failed adaptive stream or trapped in endless retries.
        setVideoBuffering(false);
        setAdaptivePlaybackFailed(true);
      });
    } else if (video.canPlayType("application/vnd.apple.mpegurl")) {
      video.src = adaptiveManifestUrl;
      video.load();
      video.addEventListener("error", () => {
        setVideoBuffering(false);
        setAdaptivePlaybackFailed(true);
      }, { once: true });
    } else {
      setVideoBuffering(false);
      setAdaptivePlaybackFailed(true);
    }
    return () => {
      if (hls) hls.destroy();
      if (video.src === adaptiveManifestUrl) {
        video.pause();
        video.removeAttribute("src");
        video.load();
      }
    };
  }, [adaptiveManifestUrl, adaptivePlaybackFailed, spotlight.id]);

  const visibleTextLayers = (spotlight.textLayers ?? []).filter(layer => !spotlight.mediaType?.startsWith("video/") || (videoTime >= (layer.start ?? 0) && videoTime <= (layer.end ?? Number.POSITIVE_INFINITY)));
  const overlayTextStyle = (layer: NonNullable<SpotlightContent["textLayers"]>[number]): CSSProperties => ({
    left: `${layer.x}%`, top: `${layer.y}%`,
    transform: `translate(-50%,-50%) rotate(${layer.rotation ?? 0}deg) scale(${layer.scale ?? 1})`,
    color: layer.gradient ? "transparent" : layer.color,
    fontFamily: layer.font, fontSize: `${layer.size}px`, textAlign: layer.align,
    fontWeight: layer.weight ?? "bold", fontStyle: layer.italic ? "italic" : "normal",
    textDecoration: layer.underline ? "underline" : "none",
    background: layer.background ? `${layer.backgroundColor ?? "#111827"}${Math.round((layer.backgroundOpacity ?? 72) * 2.55).toString(16).padStart(2,"0")}` : "transparent",
    backgroundImage: layer.gradient ?? (layer.backgroundGradient || undefined),
    backgroundClip: layer.gradient ? "text" : undefined,
    WebkitBackgroundClip: layer.gradient ? "text" : undefined,
    WebkitTextFillColor: layer.gradient ? "transparent" : undefined,
    borderRadius: `${layer.backgroundRadius ?? 12}px`,
    padding: layer.background ? "6px 10px" : "2px",
    WebkitTextStroke: layer.outlineWidth ? `${layer.outlineWidth}px ${layer.outlineColor ?? "#161616"}` : "0 transparent",
    textShadow: layer.shadowBlur ? `0 0 ${layer.shadowBlur}px ${layer.shadowColor ?? "#000"}, 0 ${layer.shadowDistance ?? 2}px ${layer.shadowBlur}px ${layer.shadowColor ?? "#000"}` : undefined
  });

  async function loadComments(showLoading = false, viewerId: string | null = userId) {
    if (showLoading) setCommentsLoading(true);
    setCommentError("");
    try {
      const { data, error } = await supabase.from("spotlight_comments")
        .select("id, spotlight_id, user_id, content, created_at, parent_id")
        .eq("spotlight_id", spotlight.id)
        .order("created_at", { ascending: true });
      if (error) throw error;
      const rows = data ?? [];
      const ids = [...new Set(rows.map(row => row.user_id))];
      const profileResult = ids.length
        ? await supabase.from("profiles").select("id, username, full_name, avatar_url").in("id", ids)
        : { data: [], error: null };
      if (profileResult.error) throw profileResult.error;
      const likeResult = rows.length
        ? await supabase.from("spotlight_comment_likes").select("comment_id, user_id").in("comment_id", rows.map(row => row.id))
        : { data: [], error: null };
      if (likeResult.error) throw likeResult.error;
      const profileMap = new Map((profileResult.data ?? []).map(profile => [profile.id, profile]));
      const likesByComment = new Map<string, { count: number; mine: boolean }>();
      (likeResult.data ?? []).forEach(like => {
        const current = likesByComment.get(like.comment_id) ?? { count: 0, mine: false };
        current.count += 1;
        if (like.user_id === viewerId) current.mine = true;
        likesByComment.set(like.comment_id, current);
      });
      setComments(rows.map(row => {
        const profile = profileMap.get(row.user_id);
        const likes = likesByComment.get(row.id) ?? { count: 0, mine: false };
        return { ...row, username: profile?.username ?? "Passogram member", full_name: profile?.full_name ?? "", avatar_url: profile?.avatar_url ?? null, likes_count: likes.count, liked_by_me: likes.mine };
      }));
    } catch (error) {
      console.error("Passogram could not load Spotlight comments:", error);
      setCommentError("Comments couldn't load. Please try again.");
    } finally {
      if (showLoading) setCommentsLoading(false);
    }
  }

  async function fetchComment(commentId: string) {
    const { data, error } = await supabase.from("spotlight_comments")
      .select("id, spotlight_id, user_id, content, created_at, parent_id")
      .eq("id", commentId).maybeSingle();
    if (error || !data) return;
    const { data: profile } = await supabase.from("profiles")
      .select("id, username, full_name, avatar_url").eq("id", data.user_id).maybeSingle();
    const { data: likes } = await supabase.from("spotlight_comment_likes").select("user_id").eq("comment_id", commentId);
    const comment: SpotlightComment = {
      ...data, username: profile?.username ?? "Passogram member",
      full_name: profile?.full_name ?? "", avatar_url: profile?.avatar_url ?? null,
      likes_count: likes?.length ?? 0, liked_by_me: Boolean(likes?.some(like => like.user_id === userId))
    };
    setComments(current => current.some(item => item.id === comment.id) ? current : [...current, comment].sort((a,b) => a.created_at.localeCompare(b.created_at)));
    setFloatingComments(current => [...current.filter(item => item.id !== comment.id), comment].slice(-3));
    window.setTimeout(() => setFloatingComments(current => current.filter(item => item.id !== comment.id)), 4800);
  }

  useEffect(() => {
    let active = true;
    async function initialise() {
      try {
        const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
        if (sessionError) throw sessionError;
        let id = sessionData.session?.user.id;
        if (!id) {
          const { data, error } = await supabase.auth.signInAnonymously();
          if (error) throw error;
          id = data.user?.id;
        }
        if (!id) throw new Error("No Passogram user session.");
        if (!active) return;
        setUserId(id);
        userIdRef.current = id;
        const [likeRows, ownLike, countResult] = await Promise.all([
          supabase.from("spotlight_likes").select("user_id").eq("spotlight_id", spotlight.id),
          supabase.from("spotlight_likes").select("user_id").eq("spotlight_id", spotlight.id).eq("user_id", id).maybeSingle(),
          supabase.from("spotlight_likes").select("user_id", { count: "exact", head: true }).eq("spotlight_id", spotlight.id)
        ]);
        if (likeRows.error) throw likeRows.error;
        if (ownLike.error) throw ownLike.error;
        if (countResult.error) throw countResult.error;
        if (active) {
          setLiked(Boolean(ownLike.data));
          setLikeCount(countResult.count ?? likeRows.data?.length ?? 0);
        }
        await loadComments(false, id);
      } catch (error) {
        console.error("Passogram could not initialise Spotlight engagement:", error);
        if (active) setCommentError("Spotlight interactions couldn't load. Please try again.");
      }
    }
    void initialise();
    const channel = supabase.channel(`spotlight-engagement-${spotlight.id}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "spotlight_likes", filter: `spotlight_id=eq.${spotlight.id}` }, payload => {
        if (payload.eventType === "INSERT" && payload.new.user_id !== userIdRef.current) {
          const key = Date.now() + Math.random();
          setFloatingHearts(current => [...current, key]);
          window.setTimeout(() => setFloatingHearts(current => current.filter(item => item !== key)), 1900);
        }
        void supabase.from("spotlight_likes").select("user_id", { count: "exact", head: true }).eq("spotlight_id", spotlight.id)
          .then(({ count }) => setLikeCount(count ?? 0));
      })
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "spotlight_comments", filter: `spotlight_id=eq.${spotlight.id}` }, payload => {
        if (payload.new.user_id !== userId) void fetchComment(payload.new.id);
      })
      .subscribe();
    return () => {
      active = false;
      if (playbackRecoveryTimer.current !== null) {
        window.clearTimeout(playbackRecoveryTimer.current);
        playbackRecoveryTimer.current = null;
      }
      void supabase.removeChannel(channel);
    };
  }, [spotlight.id]);

  useEffect(() => {
    if (spotlight.mediaType?.startsWith("video/")) return;
    const startedAt = Date.now();
    const interval = window.setInterval(() => {
      const elapsed = Math.min(5000, Date.now() - startedAt);
      setPhotoProgress(elapsed / 5000);
      if (elapsed >= 5000) {
        window.clearInterval(interval);
        onNextRef.current();
      }
    }, 50);
    return () => window.clearInterval(interval);
  }, [spotlight.id, spotlight.mediaType]);

  useEffect(() => {
    if (!spotlight.expiresAt) return;
    const remaining = new Date(spotlight.expiresAt).getTime() - Date.now();
    if (remaining <= 0) {
      onClose();
      return;
    }
    const expiryTimer = window.setTimeout(onClose, remaining);
    return () => window.clearTimeout(expiryTimer);
  }, [spotlight.expiresAt, onClose]);

  function startVideoWhenFrameReady(video: HTMLVideoElement) {
    // Wait until the viewer has selected HLS or the safe MP4 fallback.
    if (!playbackSourceSelected) return;
    // HAVE_CURRENT_DATA means the first frame is available to present.
    // Do not start audio while the video is still waiting for that frame.
    if (!video.isConnected || video.ended || video.seeking || loopSeekPending.current) return;
    if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA || !video.paused || playbackStartPending.current) return;
    playbackStartPending.current = true;
    void video.play().then(() => {
      playbackStartPending.current = false;
    }).catch(() => {
      playbackStartPending.current = false;
      setSoundNeedsTap(true);
    });
  }

  function keepVideoInsideTrim(video: HTMLVideoElement) {
    setVideoTime(video.currentTime);
    if (Number.isFinite(video.duration) && video.duration > 0) setVideoDuration(video.duration);
    const actualEnd = Number.isFinite(trimEnd)
      ? Math.min(trimEnd, video.duration || trimEnd)
      : video.duration;
    if (Number.isFinite(actualEnd) && actualEnd > trimStart && video.currentTime >= actualEnd - 0.12 && !video.seeking && !advancedRef.current) {
      advancedRef.current = true;
      onNextRef.current();
    }
  }
  function resumeAfterTrimSeek(video: HTMLVideoElement) {
    if (!loopSeekPending.current) return;
    loopSeekPending.current = false;
    setVideoTime(video.currentTime);
    if (video.paused) startVideoWhenFrameReady(video);
  }
  function restartSpotlightAfterEnded(_video: HTMLVideoElement) {
    // Advance the queue when the clip reaches its natural end.
    if (advancedRef.current) return;
    advancedRef.current = true;
    onNextRef.current();
  }
  function recoverUnexpectedSpotlightPause(video: HTMLVideoElement) {
    // There is no pause control in the Spotlight viewer. Recover only genuine
    // in-viewer pauses; do not fight trim seeks, ended clips, or background tabs.
    if (playbackRecoveryTimer.current !== null) {
      window.clearTimeout(playbackRecoveryTimer.current);
      playbackRecoveryTimer.current = null;
    }
    if (video.ended || video.seeking || loopSeekPending.current || document.visibilityState !== "visible") return;
    if (video.readyState < HTMLMediaElement.HAVE_FUTURE_DATA) {
      setVideoBuffering(true);
      return;
    }
    playbackRecoveryTimer.current = window.setTimeout(() => {
      playbackRecoveryTimer.current = null;
      if (!video.isConnected || video.ended || video.seeking || loopSeekPending.current || document.visibilityState !== "visible") return;
      if (video.paused) void video.play().catch(() => setSoundNeedsTap(true));
    }, 140);
  }
  function enableOrToggleSound() {
    const video = videoRef.current;
    if (!video) return;
    if (video.muted) {
      video.muted = false;
      setMuted(false);
      setSoundNeedsTap(false);
      void video.play().catch(() => setSoundNeedsTap(true));
    } else if (video.paused) {
      void video.play().catch(() => setSoundNeedsTap(true));
    } else {
      video.muted = true;
      setMuted(true);
    }
  }

  async function deleteSpotlight() {
    if (!userId || spotlight.ownerId !== userId || deleteBusy) return;
    if (!window.confirm("Are you sure you want to delete this Spotlight? This cannot be undone.")) return;
    setDeleteBusy(true);
    setDeleteError("");
    try {
      const paths = spotlight.mediaPath ? [spotlight.mediaPath] : [];
      if (spotlight.mediaPath) {
        const base = spotlight.mediaPath.replace(/\\.[^/.]+$/, "");
        for (const folder of ["adaptive", "adaptive/low", "adaptive/medium", "adaptive/high"]) {
          const { data, error: listError } = await supabase.storage.from("spotlight-media").list(base + "/" + folder, { limit: 1000 });
          if (listError) throw listError;
          for (const item of data ?? []) if (item.id) paths.push(base + "/" + folder + "/" + item.name);
        }
      }
      const { error } = await supabase.from("spotlights").delete().eq("id", spotlight.id).eq("owner_id", userId);
      if (error) throw error;
      if (paths.length) {
        const { error: storageError } = await supabase.storage.from("spotlight-media").remove(paths);
        if (storageError) console.warn("Spotlight deleted, but media cleanup needs retry:", storageError);
      }
      onDeleted(spotlight.id);
    } catch (error) {
      console.error("Passogram could not delete Spotlight:", error);
      setDeleteError("Spotlight could not be deleted. Please try again.");
    } finally {
      setDeleteBusy(false);
    }
  }

  async function toggleLike() {
    if (!userId || likeBusy) return;
    setLikeBusy(true);
    try {
      if (liked) {
        const { error } = await supabase.from("spotlight_likes").delete().eq("spotlight_id", spotlight.id).eq("user_id", userId);
        if (error) throw error;
        setLiked(false);
        setLikeCount(count => Math.max(0, count - 1));
      } else {
        const { error } = await supabase.from("spotlight_likes").insert({ spotlight_id: spotlight.id, user_id: userId });
        if (error) throw error;
        setLiked(true);
        setLikeCount(count => count + 1);
        const key = Date.now() + Math.random();
        setFloatingHearts(current => [...current, key]);
        window.setTimeout(() => setFloatingHearts(current => current.filter(item => item !== key)), 1900);
      }
    } catch (error) {
      console.error("Passogram could not update Spotlight like:", error);
    } finally {
      setLikeBusy(false);
    }
  }

  async function toggleCommentLike(commentId: string) {
    if (!userId) return;
    const current = comments.find(comment => comment.id === commentId) ?? floatingComments.find(comment => comment.id === commentId);
    if (!current) return;
    const nextLiked = !current.liked_by_me;
    const update = (items: SpotlightComment[]) => items.map(item => item.id === commentId
      ? { ...item, liked_by_me: nextLiked, likes_count: Math.max(0, item.likes_count + (nextLiked ? 1 : -1)) }
      : item);
    setComments(update);
    setFloatingComments(update);
    const result = nextLiked
      ? await supabase.from("spotlight_comment_likes").insert({ comment_id: commentId, user_id: userId })
      : await supabase.from("spotlight_comment_likes").delete().eq("comment_id", commentId).eq("user_id", userId);
    if (result.error) {
      console.error("Passogram could not update Spotlight comment like:", result.error);
      void loadComments(false);
    }
  }

  async function sendReply(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const message = draft.trim();
    if (!message || !userId || commentSending) return;
    setCommentSending(true);
    setCommentError("");
    try {
      const { data, error } = await supabase.from("spotlight_comments")
        .insert({ spotlight_id: spotlight.id, user_id: userId, content: message })
        .select("id").single();
      if (error) throw error;
      setDraft("");
      setTyping(false);
      if (data?.id) await fetchComment(data.id);
    } catch (error) {
      console.error("Passogram could not save Spotlight comment:", error);
      setCommentError("Your comment couldn't be posted. Please try again.");
    } finally {
      setCommentSending(false);
    }
  }

  return (
    <section className="spotlight-viewer" role="dialog" aria-modal="true" aria-label={`${spotlight.owner}'s Spotlight`}>
      {spotlight.mediaType?.startsWith("video/") ? (
        <>
          <video ref={videoRef} className="spotlight-media" src={playbackSourceSelected && (!adaptiveManifestUrl || adaptivePlaybackFailed) ? spotlight.image : undefined} style={{ filter: spotlight.filterStyle, transform: spotlight.transformStyle, transformOrigin: "center" }} muted={muted} playsInline
            preload="auto"
            onLoadedMetadata={event => { const video = event.currentTarget; if (Number.isFinite(video.duration)) setVideoDuration(video.duration); if (trimStart > 0 && trimStart < video.duration) { loopSeekPending.current = true; video.currentTime = trimStart; } setVideoTime(video.currentTime); }}
            onLoadedData={event => startVideoWhenFrameReady(event.currentTarget)}
            onCanPlay={event => { const video = event.currentTarget; if (video.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA) setVideoBuffering(false); if (video.paused && !video.ended && !loopSeekPending.current) startVideoWhenFrameReady(video); }}
            onError={() => {
              if (adaptiveManifestUrl && !adaptivePlaybackFailed) {
                setVideoBuffering(false);
                setAdaptivePlaybackFailed(true);
              }
            }}
            onWaiting={() => setVideoBuffering(true)}
            onStalled={() => setVideoBuffering(true)}
            onPlaying={() => setVideoBuffering(false)}
            onTimeUpdate={event => keepVideoInsideTrim(event.currentTarget)}
            onSeeked={event => resumeAfterTrimSeek(event.currentTarget)}
            onEnded={event => restartSpotlightAfterEnded(event.currentTarget)}
            onPause={event => recoverUnexpectedSpotlightPause(event.currentTarget)}
            onPlay={() => { playbackHasStarted.current = true; setVideoBuffering(false); if (playbackRecoveryTimer.current !== null) { window.clearTimeout(playbackRecoveryTimer.current); playbackRecoveryTimer.current = null; } }}
            onVolumeChange={event => setMuted(event.currentTarget.muted)}
            onClick={event => { if (event.currentTarget.paused) startVideoWhenFrameReady(event.currentTarget); }} />
          
          {(processingState === "failed" || adaptivePlaybackFailed) && <div className="spotlight-buffering" role="status" aria-live="polite">Using original video quality</div>}
          {!playbackSourceSelected && processingState === "processing" && <div className="spotlight-buffering" role="status" aria-live="polite"><span className="spotlight-buffering-spinner" />Preparing video…</div>}
          {videoBuffering && processingState !== "processing" && <div className="spotlight-buffering" role="status" aria-live="polite"><span className="spotlight-buffering-spinner" />Buffering…</div>}
          <button type="button" className="spotlight-sound-toggle" onClick={enableOrToggleSound} aria-label={muted ? "Enable Spotlight sound" : "Mute Spotlight sound"}><span>{muted ? <VolumeX size={19}/> : <Volume2 size={19}/>}</span>{soundNeedsTap && <small>Tap for sound</small>}</button>
        </>
      ) : (
        <img className="spotlight-media" src={spotlight.image} style={{ filter: spotlight.filterStyle, transform: spotlight.transformStyle, transformOrigin: "center" }} alt={spotlight.caption || `${spotlight.owner}'s Spotlight`} />
      )}
      <div className="spotlight-edit-overlay" aria-hidden="true">
        {visibleTextLayers.map(layer => <span key={layer.id} className="spotlight-text-layer" style={overlayTextStyle(layer)}>{layer.text}</span>)}
        {(spotlight.stickers ?? []).map((sticker,index) => <span key={index} className="spotlight-sticker-layer" style={{left:`${22+(index%4)*18}%`,top:`${28+Math.floor(index/4)*15}%`}}>{sticker}</span>)}
        {spotlight.drawingDataUrl && <img className="spotlight-drawing-overlay" src={spotlight.drawingDataUrl} alt=""/>}
      </div>
      <div className="spotlight-progress" role="progressbar" aria-label={`Spotlight ${Math.min(queueIndex + 1, queueLength)} of ${queueLength}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round((spotlight.mediaType?.startsWith("video/") && Number.isFinite(trimEnd) ? Math.max(0, Math.min(1, (videoTime - trimStart) / Math.max(0.01, trimEnd - trimStart))) : spotlight.mediaType?.startsWith("video/") && videoDuration > trimStart ? Math.max(0, Math.min(1, (videoTime - trimStart) / (videoDuration - trimStart))) : photoProgress) * 100)} style={{ position: "absolute", top: "max(8px, env(safe-area-inset-top))", left: 12, right: 12, zIndex: 30, display: "flex", gap: 4, height: 3, pointerEvents: "none" }}>
        {Array.from({ length: Math.max(1, queueLength) }, (_, index) => {
          const currentProgress = spotlight.mediaType?.startsWith("video/")
            ? (Number.isFinite(trimEnd) ? (videoTime - trimStart) / Math.max(0.01, trimEnd - trimStart) : videoDuration > trimStart ? (videoTime - trimStart) / (videoDuration - trimStart) : 0)
            : photoProgress;
          const fill = index < queueIndex ? 1 : index > queueIndex ? 0 : Math.max(0, Math.min(1, currentProgress));
          return <span key={index} style={{ flex: 1, height: "100%", borderRadius: 99, background: "rgba(255,255,255,.38)", overflow: "hidden" }}><span style={{ display: "block", width: `${fill * 100}%`, height: "100%", borderRadius: 99, background: "#fff", transition: "width 100ms linear" }} /></span>;
        })}
      </div>
      <div className="spotlight-shade"/>
      <header className="spotlight-viewer-top">
        <button className="spotlight-close" type="button" onClick={onClose} aria-label="Close Spotlight"><X size={22}/></button>
        <div className="spotlight-owner">
          {spotlight.ownerAvatar ? <img className="spotlight-owner-avatar-image" src={spotlight.ownerAvatar} alt=""/> : <span className="spotlight-owner-avatar">{spotlight.owner.slice(0,1).toUpperCase()}</span>}
          <span><strong>{spotlight.owner}</strong><small>{spotlight.handle}</small></span>
          <Star className="spotlight-owner-star" size={17} fill="currentColor"/>
        </div>
      </header>
      <button className="spotlight-reactions-trigger" type="button" onClick={() => setReactionsOpen(value => !value)} aria-label="Open reactions"><Sparkles size={22}/><small>Reactions</small></button>
      {reactionsOpen && <div className="spotlight-reaction-tray" aria-label="Choose a reaction">{["❤️","👏","🔥","✨","😍"].map(reaction => <button key={reaction} type="button" onClick={() => setReactionsOpen(false)} aria-label={`React ${reaction}`}>{reaction}</button>)}</div>}
      <div className="spotlight-caption">{spotlight.caption}</div>

      <div className="spotlight-floating-comments" aria-live="polite">
        {floatingComments.map(comment => (
          <div className="spotlight-floating-comment" key={comment.id}>
            {comment.avatar_url ? <img src={comment.avatar_url} alt=""/> : <span className="spotlight-floating-avatar">{comment.username.slice(0,1).toUpperCase()}</span>}
            <span className="spotlight-floating-text">{comment.content}</span>
            <button type="button" aria-label={comment.liked_by_me ? "Unlike comment" : "Like comment"} onClick={() => void toggleCommentLike(comment.id)}><Heart size={14} fill={comment.liked_by_me ? "currentColor" : "none"}/>{comment.likes_count > 0 && <small>{comment.likes_count}</small>}</button>
          </div>
        ))}
      </div>
      <div className="spotlight-floating-hearts" aria-hidden="true">
        {floatingHearts.map(key => <span key={key} className="spotlight-floating-heart">♥</span>)}
      </div>

      {spotlight.ownerId && userId === spotlight.ownerId && (
        <div style={{ position: "absolute", left: 14, bottom: "max(92px, calc(env(safe-area-inset-bottom) + 82px))", zIndex: 45 }}>
          <button type="button" onClick={() => setOwnerMenuOpen(value => !value)} aria-label="Spotlight options"
            style={{ width: 42, height: 42, borderRadius: "50%", border: "1px solid rgba(255,255,255,.28)", background: "rgba(10,12,22,.58)", color: "#fff", display: "grid", placeItems: "center", backdropFilter: "blur(12px)" }}>
            <MoreVertical size={21}/>
          </button>
          {ownerMenuOpen && <div style={{ position: "absolute", bottom: 50, left: 0, minWidth: 174, padding: 7, borderRadius: 14, background: "rgba(17,19,31,.96)", border: "1px solid rgba(255,255,255,.14)", boxShadow: "0 12px 36px rgba(0,0,0,.35)" }}>
            <button type="button" onClick={() => void deleteSpotlight()} disabled={deleteBusy}
              style={{ width: "100%", border: 0, borderRadius: 9, padding: "12px 13px", background: "transparent", color: "#ff7777", textAlign: "left", font: "inherit", fontWeight: 650 }}>
              {deleteBusy ? "Deleting…" : "Delete Spotlight"}
            </button>
            {deleteError && <small role="alert" style={{ display: "block", color: "#ffaaaa", padding: "4px 10px 8px" }}>{deleteError}</small>}
          </div>}
        </div>
      )}
      <div className="spotlight-bottom-row">
        <button className="spotlight-side-action" type="button" onClick={() => { setCommentsOpen(true); void loadComments(true); }} aria-label="Comments">
          <MessageCircle size={22}/><small>Comments</small>
        </button>
        <form className={typing || draft ? "spotlight-reply-dock is-typing" : "spotlight-reply-dock"} onSubmit={sendReply}>
          {!draft && <button className={liked ? "spotlight-like is-liked" : "spotlight-like"} type="button" onClick={toggleLike} disabled={likeBusy} aria-label={liked ? "Unlike Spotlight" : "Like Spotlight"}><Heart size={22} fill={liked ? "currentColor" : "none"}/><small className="spotlight-like-count">{likeCount}</small></button>}
          <input value={draft} onFocus={() => setTyping(true)} onBlur={() => { if (!draft.trim()) setTyping(false); }} onChange={event => setDraft(event.target.value)} placeholder="Write a comment..." aria-label="Write a comment" maxLength={2000}/>
          <button className="spotlight-send" type="submit" disabled={!draft.trim() || commentSending} aria-label="Send comment"><Send size={20}/></button>
        </form>
        <button className="spotlight-side-action" type="button" onClick={() => setViewsOpen(value => !value)} aria-label="Views"><Eye size={22}/><small>Views</small></button>
      </div>
      {viewsOpen && <div className="spotlight-views-note">Spotlight views</div>}
      {commentsOpen && (
        <div className="spotlight-comments-panel">
          <div className="spotlight-panel-heading"><strong>Comments</strong><button type="button" onClick={() => setCommentsOpen(false)} aria-label="Close comments"><X size={19}/></button></div>
          <div className="spotlight-comments-list">
            {commentsLoading ? <p className="spotlight-comments-empty">Loading comments…</p> : comments.length ? comments.map(comment => (
              <article className="spotlight-full-comment" key={comment.id}>
                {comment.avatar_url ? <img src={comment.avatar_url} alt=""/> : <span className="spotlight-comment-avatar">{comment.username.slice(0,1).toUpperCase()}</span>}
                <div className="spotlight-full-comment-body"><strong>{comment.username}</strong><p>{comment.content}</p><time>{new Date(comment.created_at).toLocaleString()}</time></div>
                <button className={comment.liked_by_me ? "spotlight-comment-like is-liked" : "spotlight-comment-like"} type="button" onClick={() => void toggleCommentLike(comment.id)} aria-label={comment.liked_by_me ? "Unlike comment" : "Like comment"}><Heart size={15} fill={comment.liked_by_me ? "currentColor" : "none"}/>{comment.likes_count > 0 && <small>{comment.likes_count}</small>}</button>
              </article>
            )) : <p className="spotlight-comments-empty">No comments yet. Start the conversation.</p>}
          </div>
          {commentError && <p className="spotlight-comment-error">{commentError}</p>}
        </div>
      )}
    </section>
  );
}
