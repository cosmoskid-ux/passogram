import { useEffect, useRef, useState, type CSSProperties } from "react";
import { X, Heart, MessageCircle, Sparkles, Send, Volume2, VolumeX, MoreVertical, Download, Share2, Play } from "lucide-react";
import { supabase } from "./lib/supabase";
import Hls from "hls.js";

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
  const [floatingReactions, setFloatingReactions] = useState<Array<{ id: number; emoji: string }>>([]);
  const [isPaused, setIsPaused] = useState(false);
  const [commentsExpanded, setCommentsExpanded] = useState(false);
  const [replyingTo, setReplyingTo] = useState<SpotlightComment | null>(null);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [commentsLoading, setCommentsLoading] = useState(false);
  const [commentSending, setCommentSending] = useState(false);
  const [commentError, setCommentError] = useState("");
  const [likeBusy, setLikeBusy] = useState(false);
  const [reactionsOpen, setReactionsOpen] = useState(false);
  const [ownerMenuOpen, setOwnerMenuOpen] = useState(false);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [creatorProfile, setCreatorProfile] = useState<{ username: string; full_name: string | null; avatar_url: string | null } | null>(null);
  const [menuNotice, setMenuNotice] = useState("");
  const [selectedReaction, setSelectedReaction] = useState<string | null>(null);
  const replyInputRef = useRef<HTMLTextAreaElement>(null);
  const commentsInputRef = useRef<HTMLTextAreaElement>(null);
  const pausedRef = useRef(false);
  const commentsOpenRef = useRef(false);
  const photoElapsedRef = useRef(0);
  const panelTouchStart = useRef(0);
  const viewerTouchStart = useRef<{ x: number; y: number } | null>(null);
  const engagementChannelRef = useRef<any>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const loopSeekPending = useRef(false);
  const playbackRecoveryTimer = useRef<number | null>(null);
  const [muted, setMuted] = useState(spotlight.videoMuted ?? false);
  const [videoTime, setVideoTime] = useState(spotlight.trimStart ?? 0);
  const [videoDuration, setVideoDuration] = useState(0);
  const [photoProgress, setPhotoProgress] = useState(0);
  const [soundNeedsTap, setSoundNeedsTap] = useState(false);
  const [videoBuffering, setVideoBuffering] = useState(false);
  const advancedRef = useRef(false);
  const onNextRef = useRef(onNext);
  onNextRef.current = onNext;
  const trimStart = Math.max(0, spotlight.trimStart ?? 0);
  const trimEnd = spotlight.trimEnd && spotlight.trimEnd > trimStart ? spotlight.trimEnd : Number.POSITIVE_INFINITY;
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
    async function loadCreatorProfile() {
      if (!spotlight.ownerId) return;
      const { data, error } = await supabase.from("profiles")
        .select("username, full_name, avatar_url")
        .eq("id", spotlight.ownerId)
        .maybeSingle();
      if (error) {
        console.warn("Passogram could not load Spotlight creator profile:", error);
        return;
      }
      if (active && data) setCreatorProfile(data);
    }
    async function initialise() {
      try {
        // Establish the Supabase session before querying profiles. The previous
        // version started this request before anonymous/session auth completed.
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
        // Repair a missing profile for the current creator without overwriting
        // an existing username, name, or avatar.
        if (spotlight.ownerId === id) {
          const { error: profileError } = await supabase.from("profiles").upsert(
            {
              id,
              username: `member_${id.replace(/-/g, "").slice(0, 8)}`,
              full_name: "Passogram Member"
            },
            { onConflict: "id", ignoreDuplicates: true }
          );
          if (profileError) throw profileError;
        }
        await loadCreatorProfile();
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
          addFloatingReaction("❤️");
          window.setTimeout(() => setFloatingHearts(current => current.filter(item => item !== key)), 1900);
        }
        void supabase.from("spotlight_likes").select("user_id", { count: "exact", head: true }).eq("spotlight_id", spotlight.id)
          .then(({ count }) => setLikeCount(count ?? 0));
      })
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "spotlight_comments", filter: `spotlight_id=eq.${spotlight.id}` }, payload => {
        if (payload.new.user_id !== userIdRef.current) void fetchComment(payload.new.id);
      })
      .on("broadcast", { event: "reaction" }, ({ payload }) => {
        if (payload?.userId !== userIdRef.current && typeof payload?.emoji === "string") addFloatingReaction(payload.emoji);
      })
      .subscribe();
    engagementChannelRef.current = channel;
    return () => {
      active = false;
      if (playbackRecoveryTimer.current !== null) {
        window.clearTimeout(playbackRecoveryTimer.current);
        playbackRecoveryTimer.current = null;
      }
      engagementChannelRef.current = null;
      void supabase.removeChannel(channel);
    };
  }, [spotlight.id]);

  useEffect(() => {
    if (!spotlight.mediaType?.startsWith("video/") || !spotlight.image) return;
    const video = videoRef.current;
    if (!video) return;
    let hls: Hls | null = null;
    let refreshed = false;
    const playbackUrl = spotlight.image;
    if (Hls.isSupported()) {
      hls = new Hls({
        enableWorker: true,
        lowLatencyMode: false,
        backBufferLength: 30,
        maxBufferLength: 30,
        maxMaxBufferLength: 60
      });
      hls.attachMedia(video);
      hls.on(Hls.Events.MEDIA_ATTACHED, () => hls?.loadSource(playbackUrl));
      hls.on(Hls.Events.ERROR, async (_event, data) => {
        if (!data.fatal || !hls) return;
        if (data.type === Hls.ErrorTypes.NETWORK_ERROR && !refreshed) {
          refreshed = true;
          try {
            const { data: tokenData, error } = await supabase.functions.invoke("mux-playback-token", {
              body: { spotlightId: spotlight.id }
            });
            if (error || !tokenData?.playbackUrl) throw error ?? new Error("Mux playback token refresh failed.");
            hls.loadSource(String(tokenData.playbackUrl));
            hls.startLoad();
          } catch (error) {
            console.error("Passogram could not refresh the Mux playback link:", error);
            setVideoBuffering(false);
          }
        } else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
          hls.recoverMediaError();
        } else {
          setVideoBuffering(false);
          hls.destroy();
          hls = null;
        }
      });
    } else if (video.canPlayType("application/vnd.apple.mpegurl")) {
      video.src = playbackUrl;
    } else {
      console.error("This browser does not support HLS playback.");
    }
    return () => {
      if (hls) hls.destroy();
      video.removeAttribute("src");
      video.load();
    };
  }, [spotlight.id, spotlight.image, spotlight.mediaType]);

  useEffect(() => {
    if (spotlight.mediaType?.startsWith("video/")) return;
    const interval = window.setInterval(() => {
      if (pausedRef.current || commentsOpenRef.current) return;
      photoElapsedRef.current = Math.min(5000, photoElapsedRef.current + 50);
      setPhotoProgress(photoElapsedRef.current / 5000);
      if (photoElapsedRef.current >= 5000) { window.clearInterval(interval); onNextRef.current(); }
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

  function setPlaybackPaused(nextPaused: boolean) {
    pausedRef.current = nextPaused; setIsPaused(nextPaused);
    const video = videoRef.current;
    if (video) { if (nextPaused) video.pause(); else void video.play().catch(() => setSoundNeedsTap(true)); }
  }
  function openComments() { commentsOpenRef.current = true; setCommentsOpen(true); setCommentsExpanded(false); setPlaybackPaused(true); void loadComments(true); }
  function closeComments() { commentsOpenRef.current = false; setCommentsOpen(false); setCommentsExpanded(false); setReplyingTo(null); setPlaybackPaused(false); }
  function addFloatingReaction(emoji: string) {
    const id = Date.now() + Math.random(); setFloatingReactions(current => [...current, { id, emoji }].slice(-12));
    window.setTimeout(() => setFloatingReactions(current => current.filter(item => item.id !== id)), 2200);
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
    if (video.paused && !pausedRef.current && !commentsOpenRef.current) void video.play().catch(() => setSoundNeedsTap(true));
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
      if (video.paused && !pausedRef.current && !commentsOpenRef.current) void video.play().catch(() => setSoundNeedsTap(true));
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

  async function shareSpotlight() {
    setMenuNotice("");
    const creator = creatorProfile?.username ? "@" + creatorProfile.username : spotlight.owner;
    const shareData = { title: "Passogram Spotlight", text: "Watch " + creator + " on Passogram.", url: window.location.href };
    try {
      if (navigator.share) await navigator.share(shareData);
      else if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(shareData.url); setMenuNotice("Passogram link copied."); }
      else setMenuNotice("Sharing is not available in this browser.");
    } catch (error) { if (error instanceof Error && error.name !== "AbortError") setMenuNotice("Could not share this Spotlight."); }
  }

  async function downloadSpotlight() {
    setMenuNotice("");
    try {
      if (spotlight.mediaPath?.startsWith("mux://")) { setMenuNotice("Download is not available for this processed video yet."); return; }
      let downloadUrl = spotlight.image;
      if (spotlight.mediaPath) {
        const { data, error } = await supabase.storage.from("spotlight-media").createSignedUrl(spotlight.mediaPath, 60, { download: true });
        if (error || !data?.signedUrl) throw error ?? new Error("Could not prepare download.");
        downloadUrl = data.signedUrl;
      }
      const anchor = document.createElement("a");
      anchor.href = downloadUrl; anchor.download = "passogram-spotlight-" + spotlight.id; anchor.rel = "noopener";
      document.body.appendChild(anchor); anchor.click(); anchor.remove(); setMenuNotice("Download started.");
    } catch (error) { console.error("Passogram could not download Spotlight:", error); setMenuNotice("Download failed. Please try again."); }
  }

  async function deleteSpotlight() {
    if (!userId || spotlight.ownerId !== userId || deleteBusy) return;
    if (!window.confirm("Are you sure you want to delete this Spotlight? This cannot be undone.")) return;
    setDeleteBusy(true);
    setDeleteError("");
    try {
      const paths = spotlight.mediaPath && !spotlight.mediaPath.startsWith("mux://") ? [spotlight.mediaPath] : [];
      if (spotlight.mediaPath && !spotlight.mediaPath.startsWith("mux://")) {
        const base = spotlight.mediaPath.replace(/\\.[^/.]+$/, "");
        for (const folder of ["adaptive", "adaptive/low", "adaptive/medium", "adaptive/high"]) {
          const { data, error: listError } = await supabase.storage.from("spotlight-media").list(base + "/" + folder, { limit: 1000 });
          if (listError) throw listError;
          for (const item of data ?? []) if (item.id) paths.push(base + "/" + folder + "/" + item.name);
        }
      }
      if (spotlight.mediaType?.startsWith("video/") && spotlight.mediaPath?.startsWith("mux://")) {
        const { error: muxDeleteError } = await supabase.functions.invoke("mux-delete-spotlight", {
          body: { spotlightId: spotlight.id }
        });
        if (muxDeleteError) throw muxDeleteError;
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
        .insert({ spotlight_id: spotlight.id, user_id: userId, content: message, parent_id: replyingTo?.id ?? null })
        .select("id").single();
      if (error) throw error;
      setDraft("");
      setTyping(false); setReplyingTo(null);
      if (replyInputRef.current) replyInputRef.current.style.height = "auto";
      if (data?.id) await fetchComment(data.id);
    } catch (error) {
      console.error("Passogram could not save Spotlight comment:", error);
      setCommentError("Your comment couldn't be posted. Please try again.");
    } finally {
      setCommentSending(false);
    }
  }

  return (
    <section className="spotlight-viewer" role="dialog" aria-modal="true" onTouchStart={event => { const touch = event.touches[0]; viewerTouchStart.current = { x: touch.clientX, y: touch.clientY }; }} onTouchEnd={event => { const start = viewerTouchStart.current; const touch = event.changedTouches[0]; viewerTouchStart.current = null; if (!start || commentsOpenRef.current) return; const dx = touch.clientX - start.x; const dy = touch.clientY - start.y; if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.2) { if (dx < 0) onPrevious(); else onNextRef.current(); } }} aria-label={`${spotlight.owner}'s Spotlight`}>
      {spotlight.mediaType?.startsWith("video/") ? (
        <>
          <video ref={videoRef} className="spotlight-media" style={{ filter: spotlight.filterStyle, transform: spotlight.transformStyle, transformOrigin: "center" }} muted={muted} playsInline
            autoPlay
            preload="metadata"
            onLoadedMetadata={event => { const video = event.currentTarget; if (Number.isFinite(video.duration)) setVideoDuration(video.duration); if (trimStart > 0 && trimStart < video.duration) video.currentTime = trimStart; setVideoTime(video.currentTime); if (video.paused) void video.play().catch(() => setSoundNeedsTap(true)); }}
            onCanPlay={event => { const video = event.currentTarget; if (video.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA) setVideoBuffering(false); if (video.paused && !pausedRef.current && !commentsOpenRef.current && !video.ended && !loopSeekPending.current && video.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA) void video.play().catch(() => setSoundNeedsTap(true)); }}
            onWaiting={() => setVideoBuffering(true)}
            onStalled={() => setVideoBuffering(true)}
            onPlaying={() => setVideoBuffering(false)}
            onTimeUpdate={event => keepVideoInsideTrim(event.currentTarget)}
            onSeeked={event => resumeAfterTrimSeek(event.currentTarget)}
            onEnded={event => restartSpotlightAfterEnded(event.currentTarget)}
            onPause={() => { if (!commentsOpenRef.current) { pausedRef.current = true; setIsPaused(true); } }}
            onPlay={() => { setVideoBuffering(false); if (playbackRecoveryTimer.current !== null) { window.clearTimeout(playbackRecoveryTimer.current); playbackRecoveryTimer.current = null; } }}
            onVolumeChange={event => setMuted(event.currentTarget.muted)}
            onClick={() => setPlaybackPaused(!pausedRef.current)} />
          
          {videoBuffering && <div className="spotlight-buffering" role="status" aria-live="polite"><span className="spotlight-buffering-spinner" />Buffering…</div>}
          <button type="button" className="spotlight-sound-toggle" onClick={enableOrToggleSound} aria-label={muted ? "Enable Spotlight sound" : "Mute Spotlight sound"}><span>{muted ? <VolumeX size={19}/> : <Volume2 size={19}/>}</span>{soundNeedsTap && <small>Tap for sound</small>}</button>
        </>
      ) : (
        <img className="spotlight-media" src={spotlight.image} style={{ filter: spotlight.filterStyle, transform: spotlight.transformStyle, transformOrigin: "center" }} alt={spotlight.caption || `${spotlight.owner}'s Spotlight`} />
      )}
      <button type="button" className="spotlight-playback-toggle" onClick={() => setPlaybackPaused(!pausedRef.current)} aria-label={isPaused ? "Play Spotlight" : "Pause Spotlight"}>{isPaused && <Play size={34} fill="currentColor" />}</button>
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
          {(creatorProfile?.avatar_url || spotlight.ownerAvatar) ? <img className="spotlight-owner-avatar-image" src={creatorProfile?.avatar_url || spotlight.ownerAvatar || ""} alt=""/> : <span className="spotlight-owner-avatar">{(creatorProfile?.username || spotlight.owner || "P").slice(0,1).toUpperCase()}</span>}
          <span><strong>{creatorProfile?.username ? "@" + creatorProfile.username : (spotlight.handle && !spotlight.handle.toLowerCase().includes("passogram user") ? spotlight.handle : (spotlight.owner.toLowerCase() === "passogram user" ? "Passogram creator" : spotlight.owner))}</strong><small>{creatorProfile?.full_name || (spotlight.owner.toLowerCase() !== "passogram user" ? spotlight.owner : "Creator")}</small></span>
        </div>
      </header>
      <div className="spotlight-menu-anchor">
        <button className="spotlight-menu-trigger" type="button" onClick={() => { setOwnerMenuOpen(value => !value); setMenuNotice(""); }} aria-label="More Spotlight options"><MoreVertical size={21}/></button>
        {ownerMenuOpen && <div className="spotlight-options-menu" role="menu">
          <button type="button" onClick={() => void shareSpotlight()}><Share2 size={17}/>Share Spotlight</button>
          <button type="button" onClick={() => void downloadSpotlight()}><Download size={17}/>Download to device</button>
          {spotlight.ownerId && userId === spotlight.ownerId && <button type="button" className="is-danger" onClick={() => void deleteSpotlight()} disabled={deleteBusy}><X size={17}/>{deleteBusy ? "Deleting…" : "Delete Spotlight"}</button>}
          {menuNotice && <small role="status">{menuNotice}</small>}
          {deleteError && <small role="alert">{deleteError}</small>}
        </div>}
      </div>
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
      <div className="spotlight-floating-reactions" aria-live="off">
        {floatingReactions.map(item => <span key={item.id} className="spotlight-floating-reaction">{item.emoji}</span>)}
      </div>

      <div className="spotlight-bottom-row">
        <button className="spotlight-side-action" type="button" onClick={openComments} aria-label="Comments">
          <MessageCircle size={22}/><small>Comments</small>
        </button>
        <form className={typing || draft ? "spotlight-reply-dock is-typing" : "spotlight-reply-dock"} onSubmit={sendReply}>
          {!draft && <button className={liked ? "spotlight-like is-liked" : "spotlight-like"} type="button" onClick={toggleLike} disabled={likeBusy} aria-label={liked ? "Unlike Spotlight" : "Like Spotlight"}><Heart size={22} fill={liked ? "currentColor" : "none"}/><small className="spotlight-like-count">{likeCount}</small></button>}
          <textarea ref={replyInputRef} value={draft} rows={1} onFocus={() => setTyping(true)} onBlur={() => { if (!draft.trim()) setTyping(false); }} onChange={event => { setDraft(event.target.value); event.currentTarget.style.height = "auto"; event.currentTarget.style.height = Math.min(event.currentTarget.scrollHeight, 120) + "px"; }} placeholder="Reply to Spotlight..." aria-label="Reply to Spotlight" maxLength={2000}/>
          <button className="spotlight-send" type="submit" disabled={!draft.trim() || commentSending} aria-label="Send reply"><Send size={20}/></button>
        </form>
        <button className="spotlight-side-action spotlight-reaction-bottom" type="button" onClick={() => setReactionsOpen(value => !value)} aria-label="Open reactions">{selectedReaction ? <span className="spotlight-selected-reaction">{selectedReaction}</span> : <Sparkles size={22}/>}<small>Reactions</small></button>
      </div>
      {reactionsOpen && <div className="spotlight-reaction-tray spotlight-reaction-tray-bottom" aria-label="Choose a reaction">{["❤️","👏","🔥","✨","😍"].map(reaction => <button key={reaction} type="button" className={selectedReaction === reaction ? "is-selected" : ""} onClick={() => { setSelectedReaction(reaction); setReactionsOpen(false); addFloatingReaction(reaction); void engagementChannelRef.current?.send({ type: "broadcast", event: "reaction", payload: { emoji: reaction, userId } }); }} aria-label={"React " + reaction}>{reaction}</button>)}</div>}
      {commentsOpen && (
        <div className={"spotlight-comments-panel " + (commentsExpanded ? "is-expanded" : "")}
          onTouchStart={event => { panelTouchStart.current = event.touches[0]?.clientY ?? 0; }}
          onTouchEnd={event => { const delta = (event.changedTouches[0]?.clientY ?? panelTouchStart.current) - panelTouchStart.current; if (delta < -45) setCommentsExpanded(true); if (delta > 55) { if (commentsExpanded) setCommentsExpanded(false); else closeComments(); } }}>
          <div className="spotlight-panel-drag-handle" onClick={() => setCommentsExpanded(value => !value)}><span/></div>
          <div className="spotlight-panel-heading"><strong>Comments <small>{comments.length}</small></strong><button type="button" onClick={closeComments} aria-label="Close comments"><X size={19}/></button></div>
          <div className="spotlight-comments-list">
            {commentsLoading ? <p className="spotlight-comments-empty">Loading comments…</p> : comments.length ? comments.filter(comment => !comment.parent_id).map(comment => (
              <div className="spotlight-comment-thread" key={comment.id}>
                <article className="spotlight-full-comment">
                  {comment.avatar_url ? <img src={comment.avatar_url} alt=""/> : <span className="spotlight-comment-avatar">{comment.username.slice(0,1).toUpperCase()}</span>}
                  <div className="spotlight-full-comment-body"><strong>{comment.username}</strong><p>{comment.content}</p><time>{new Date(comment.created_at).toLocaleString()}</time><button className="spotlight-reply-action" type="button" onClick={() => { setReplyingTo(comment); commentsInputRef.current?.focus(); }}>Reply</button></div>
                  <button className={comment.liked_by_me ? "spotlight-comment-like is-liked" : "spotlight-comment-like"} type="button" onClick={() => void toggleCommentLike(comment.id)} aria-label="Like comment"><Heart size={15} fill={comment.liked_by_me ? "currentColor" : "none"}/>{comment.likes_count > 0 && <small>{comment.likes_count}</small>}</button>
                </article>
                {comments.filter(reply => reply.parent_id === comment.id).map(reply => <article className="spotlight-full-comment spotlight-comment-reply" key={reply.id}>
                  {reply.avatar_url ? <img src={reply.avatar_url} alt=""/> : <span className="spotlight-comment-avatar">{reply.username.slice(0,1).toUpperCase()}</span>}
                  <div className="spotlight-full-comment-body"><strong>{reply.username}</strong><p>{reply.content}</p><time>{new Date(reply.created_at).toLocaleString()}</time></div>
                  <button className={reply.liked_by_me ? "spotlight-comment-like is-liked" : "spotlight-comment-like"} type="button" onClick={() => void toggleCommentLike(reply.id)} aria-label="Like reply"><Heart size={15} fill={reply.liked_by_me ? "currentColor" : "none"}/>{reply.likes_count > 0 && <small>{reply.likes_count}</small>}</button>
                </article>)}
              </div>
            )) : <p className="spotlight-comments-empty">No comments yet. Start the conversation.</p>}
          </div>
          {commentError && <p className="spotlight-comment-error">{commentError}</p>}
          <form className="spotlight-comment-composer" onSubmit={sendReply}>
            {replyingTo && <div className="spotlight-replying-to">Replying to {replyingTo.username}<button type="button" onClick={() => setReplyingTo(null)} aria-label="Cancel reply"><X size={14}/></button></div>}
            <textarea ref={commentsInputRef} value={draft} rows={1} onChange={event => setDraft(event.target.value)} placeholder={replyingTo ? "Write a reply…" : "Add a comment…"} aria-label="Add a comment" maxLength={2000}/>
            <button type="submit" disabled={!draft.trim() || commentSending} aria-label="Send comment"><Send size={19}/></button>
          </form>
        </div>
      )}
    </section>
  );
}
