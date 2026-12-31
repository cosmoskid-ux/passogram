import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Camera, Heart, Send, X, RefreshCw, Sparkles, Eye, Clock, ImagePlus, Share2 } from "lucide-react";
import { StickerLibrary } from "./StickerLibrary";
import { supabase } from "./lib/supabase";
import "./snaps.css";

type SnapSticker = { id:string; name:string; url:string; x:number; y:number; scale:number; rotation:number };
type SnapRow = { id: string; owner_id: string; media_path: string; created_at: string; expires_at: string; theme_id: string; background_colors: string[]; sticker_overlays?: SnapSticker[] | null; mediaUrl: string };
type SnapProfile = { id: string; username: string | null; full_name: string | null; avatar_url: string | null };
type SnapReply = { id: string; sender_id: string; content: string; created_at: string };
type SnapGroup = { owner: SnapProfile; snaps: SnapRow[] };

const SNAP_THEMES = [
  { id: "adaptive", label: "Adaptive", detail: "Natural colour blend" },
  { id: "dreamscape", label: "Dreamscape", detail: "Soft luminous finish" },
  { id: "golden-hour", label: "Golden Hour", detail: "Warm golden light" },
  { id: "neon-flow", label: "Neon Flow", detail: "Electric colour" },
  { id: "petal-bloom", label: "Petal Bloom", detail: "Gentle pastel finish" },
  { id: "cinematic", label: "Cinematic", detail: "Deep contrast" },
  { id: "warm", label: "Warm", detail: "Soft warmth" },
  { id: "cool", label: "Cool", detail: "Cool clarity" },
  { id: "monochrome", label: "Black & white", detail: "Classic monochrome" }
] as const;

function timeRemaining(value: string) {
  const ms = Math.max(0, new Date(value).getTime() - Date.now());
  const hours = Math.floor(ms / 3600000), minutes = Math.floor((ms % 3600000) / 60000);
  return hours > 0 ? hours + "h " + minutes + "m remaining" : minutes + "m remaining";
}

async function extractBackgroundColors(file: File): Promise<string[]> {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    await new Promise<void>((resolve, reject) => { image.onload = () => resolve(); image.onerror = () => reject(new Error("Photo preview failed.")); image.src = url; });
    const canvas = document.createElement("canvas"); canvas.width = 24; canvas.height = 24;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error("Canvas unavailable.");
    context.drawImage(image, 0, 0, 24, 24);
    const pixels = context.getImageData(0, 0, 24, 24).data;
    let r=0,g=0,b=0,n=0;
    for(let i=0;i<pixels.length;i+=16){if(pixels[i+3]<32)continue;r+=pixels[i];g+=pixels[i+1];b+=pixels[i+2];n++;}
    if(!n) throw new Error("No photo colours found.");
    r=Math.round(r/n);g=Math.round(g/n);b=Math.round(b/n);
    const hex=(values:number[])=>"#"+values.map(v=>Math.max(0,Math.min(255,Math.round(v))).toString(16).padStart(2,"0")).join("");
    return [hex([r+24,g+24,b+24]),hex([r*.72,g*.72,b*.72]),hex([r+58,g+58,b+58])];
  } catch { return ["#59428b","#263b72","#17152f"]; }
  finally { URL.revokeObjectURL(url); }
}

function relativeTime(value: string) {
  const elapsed = Math.max(0, Date.now() - new Date(value).getTime());
  const minutes = Math.floor(elapsed / 60000);
  if (minutes < 1) return "Just now";
  if (minutes < 60) return minutes + " minutes ago";
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? hours + (hours === 1 ? " hour ago" : " hours ago") : "Expired";
}

function initials(profile: SnapProfile) {
  return (profile.full_name || profile.username || "P").trim().slice(0, 1).toUpperCase();
}

export function SnapsScreen({ userId, username, fullName, avatarUrl }: {
  userId: string; username: string; fullName: string; avatarUrl: string | null;
}) {
  const [groups, setGroups] = useState<SnapGroup[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [creating, setCreating] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [creationStep, setCreationStep] = useState<"camera" | "theme">("camera");
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraFacing, setCameraFacing] = useState<"environment" | "user">("environment");
  const [capturedFile, setCapturedFile] = useState<File | null>(null);
  const [capturedPreview, setCapturedPreview] = useState("");
  const [selectedTheme, setSelectedTheme] = useState("adaptive");
  const [backgroundColors, setBackgroundColors] = useState(["#59428b","#263b72","#17152f"]);
  const [stickerOverlays, setStickerOverlays] = useState<SnapSticker[]>([]);
  const [stickerDrawerOpen, setStickerDrawerOpen] = useState(false);
  const [stickerDragId, setStickerDragId] = useState<string | null>(null);
  const viewerTapTimer = useRef<number | null>(null);
  const viewerPointerStart = useRef<number | null>(null);
  const previewStageRef = useRef<HTMLDivElement>(null);
  const [viewerCounts, setViewerCounts] = useState<Record<string,number>>({});
  const [floatingReaction, setFloatingReaction] = useState<string | null>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [activeOwnerId, setActiveOwnerId] = useState<string | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const [likedIds, setLikedIds] = useState<string[]>([]);
  const [likeCounts, setLikeCounts] = useState<Record<string, number>>({});
  const [replyDraft, setReplyDraft] = useState("");
  const [replies, setReplies] = useState<SnapReply[]>([]);
  const [replyBusy, setReplyBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);
  const [slideAway, setSlideAway] = useState(false);
  const [feedOwnerIds, setFeedOwnerIds] = useState<string[] | null>(null);
  const viewerOpen = activeOwnerId !== null;
  const activeGroup = groups.find(group => group.owner.id === activeOwnerId) ?? null;
  const activeSnap = activeGroup?.snaps[activeIndex] ?? null;
  const nextSnapInStack = activeGroup?.snaps[activeIndex + 1] ?? null;
  const previousSnapInStack = activeGroup?.snaps[activeIndex - 1] ?? null;

  const loadSnaps = useCallback(async () => {
    if (!userId) return;
    setLoading(true);
    setError("");
    try {
      const now = new Date().toISOString();
      // Expired-media cleanup is non-blocking: it must not delay opening the Snaps feed.
      void (async () => {
        const { data: expiredRows, error: expiredError } = await supabase.from("snaps").select("id,media_path")
          .eq("owner_id", userId).lte("expires_at", now);
        if (expiredError || !expiredRows?.length) return;
        const { error: storageCleanupError } = await supabase.storage.from("passogram-media").remove(expiredRows.map(row => row.media_path));
        if (!storageCleanupError) {
          const { error: deleteError } = await supabase.from("snaps").delete().in("id", expiredRows.map(row => row.id)).eq("owner_id", userId);
          if (deleteError) console.warn("Expired Snap records could not be cleaned up:", deleteError);
        }
      })().catch(error => console.warn("Expired Snap cleanup could not run:", error));
      const { data, error: snapError } = await supabase.from("snaps").select("id,owner_id,media_path,created_at,expires_at,theme_id,background_colors,sticker_overlays")
        .gt("expires_at", now).order("created_at", { ascending: false }).limit(150);
      if (snapError) throw snapError;
      const rows = data ?? [];
      const ownerIds = [...new Set(rows.map(row => row.owner_id))];
      const ownSnapIds = rows.filter(row => row.owner_id === userId).map(row => row.id);
      const [profileResult, likeResult, viewResult] = await Promise.all([
        ownerIds.length ? supabase.from("profiles").select("id,username,full_name,avatar_url").in("id", ownerIds) : Promise.resolve({ data: [], error: null }),
        rows.length ? supabase.from("snap_likes").select("snap_id,user_id").in("snap_id", rows.map(row => row.id)) : Promise.resolve({ data: [], error: null }),
        ownSnapIds.length ? supabase.from("snap_views").select("snap_id").in("snap_id", ownSnapIds) : Promise.resolve({ data: [], error: null })
      ]);
      if (profileResult.error) throw profileResult.error;
      if (likeResult.error) throw likeResult.error;
      if (viewResult.error) throw viewResult.error;
      const profileMap = new Map((profileResult.data ?? []).map(profile => [profile.id, profile as SnapProfile]));
      // Sign all visible Snap media paths in one Storage request instead of
      // opening up to 150 separate network requests during feed startup.
      const signedResult = rows.length
        ? await supabase.storage.from("passogram-media").createSignedUrls(rows.map(row => row.media_path), 60 * 60)
        : { data: [], error: null };
      if (signedResult.error) throw signedResult.error;
      const signedByPath = new Map((signedResult.data ?? []).map(item => [item.path, item.signedUrl]));
      const hydrated = rows.map(row => {
        const signedUrl = signedByPath.get(row.media_path);
        return signedUrl ? { ...row, mediaUrl: signedUrl } as SnapRow : null;
      });
      const validRows = hydrated.filter((row): row is SnapRow => Boolean(row));
      const grouped = new Map<string, SnapRow[]>();
      validRows.forEach(row => grouped.set(row.owner_id, [...(grouped.get(row.owner_id) ?? []), row]));
      const nextGroups: SnapGroup[] = [];
      grouped.forEach((snaps, ownerId) => {
        const owner = profileMap.get(ownerId);
        if (owner) nextGroups.push({ owner, snaps: snaps.sort((a,b) => b.created_at.localeCompare(a.created_at)) });
      });
      nextGroups.sort((a,b) => a.owner.id === userId ? -1 : b.owner.id === userId ? 1 : b.snaps[0].created_at.localeCompare(a.snaps[0].created_at));
      setGroups(nextGroups);
      const counts: Record<string, number> = {};
      (likeResult.data ?? []).forEach(row => { counts[row.snap_id] = (counts[row.snap_id] ?? 0) + 1; });
      setLikeCounts(counts);
      setLikedIds((likeResult.data ?? []).filter(row => row.user_id === userId).map(row => row.snap_id));
      const views: Record<string,number> = {};
      (viewResult.data ?? []).forEach(row => { views[row.snap_id] = (views[row.snap_id] ?? 0) + 1; });
      setViewerCounts(views);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Snaps couldn't be loaded.");
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => { void loadSnaps(); }, [loadSnaps]);

  useEffect(() => {
    if (!viewerOpen) return;
    window.history.pushState({ passogramSnapViewer: true }, "", window.location.pathname + window.location.search + "#snaps");
    const handleBack = () => setActiveOwnerId(null);
    const handleKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") closeViewer(); };
    window.addEventListener("popstate", handleBack);
    window.addEventListener("keydown", handleKeyDown);
    return () => { window.removeEventListener("popstate", handleBack); window.removeEventListener("keydown", handleKeyDown); };
  }, [viewerOpen]);

  const ownProfile: SnapProfile = useMemo(() => ({
    id: userId, username: username.replace(/^@/, ""), full_name: fullName, avatar_url: avatarUrl
  }), [userId, username, fullName, avatarUrl]);

  function stopCamera() {
    cameraStreamRef.current?.getTracks().forEach(track => track.stop());
    cameraStreamRef.current = null; setCameraActive(false);
  }

  async function openCamera(facing: "environment" | "user" = cameraFacing) {
    setCameraFacing(facing); setCreationStep("camera"); setPickerOpen(true);
    if (!navigator.mediaDevices?.getUserMedia) {
      setNotice("Live camera isn't available here. Choose a photo from your gallery instead.");
      window.setTimeout(() => cameraInputRef.current?.click(), 100); return;
    }
    try {
      stopCamera();
      const stream = await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:facing},width:{ideal:1920},height:{ideal:1080}}});
      cameraStreamRef.current = stream; setCameraActive(true); setNotice("");
    } catch { setNotice("Camera permission wasn't available. You can still choose a photo from your gallery."); }
  }

  useEffect(() => {
    if (!cameraActive || !videoRef.current || !cameraStreamRef.current) return;
    videoRef.current.srcObject = cameraStreamRef.current;
    void videoRef.current.play().catch(() => undefined);
  }, [cameraActive]);

  useEffect(() => () => { cameraStreamRef.current?.getTracks().forEach(track => track.stop()); }, []);

  async function selectSnapPhoto(file?: File | null) {
    if (!file || !userId) return;
    if (!file.type.startsWith("image/")) { setNotice("Snaps only support photos."); return; }
    stopCamera();
    if (capturedPreview) URL.revokeObjectURL(capturedPreview);
    setCapturedFile(file); setCapturedPreview(URL.createObjectURL(file)); setStickerOverlays([]);
    setSelectedTheme("adaptive"); setBackgroundColors(await extractBackgroundColors(file));
    setCreationStep("theme"); setPickerOpen(true); setNotice("");
  }

  async function capturePhoto() {
    const video=videoRef.current;
    if(!video || !video.videoWidth || !video.videoHeight) return;
    const canvas=document.createElement("canvas"); canvas.width=video.videoWidth; canvas.height=video.videoHeight;
    const context=canvas.getContext("2d"); if(!context) return;
    if(cameraFacing==="user"){context.translate(canvas.width,0);context.scale(-1,1);}
    context.drawImage(video,0,0,canvas.width,canvas.height);
    canvas.toBlob(blob=>{
      if(!blob){setNotice("The photo couldn't be captured. Please try again.");return;}
      void selectSnapPhoto(new File([blob],"passogram-snap-"+Date.now()+".jpg",{type:"image/jpeg",lastModified:Date.now()}));
    },"image/jpeg",.94);
  }

  function moveSnapSticker(event: React.PointerEvent<HTMLDivElement>) {
    if (!stickerDragId || !previewStageRef.current) return;
    const bounds = previewStageRef.current.getBoundingClientRect();
    const x = Math.max(4, Math.min(96, ((event.clientX - bounds.left) / bounds.width) * 100));
    const y = Math.max(4, Math.min(96, ((event.clientY - bounds.top) / bounds.height) * 100));
    setStickerOverlays(current => current.map(item => item.id === stickerDragId ? { ...item, x, y } : item));
  }

  function addSnapSticker(sticker: {id:string;name:string;url:string}) {
    setStickerOverlays(current => {
      if (current.length >= 30) {
        setNotice("A Snap can contain up to 30 stickers.");
        return current;
      }
      return [...current, { ...sticker, x:50, y:50, scale:1, rotation:0 }];
    });
    setStickerDrawerOpen(false);
  }

  async function shareActiveSnap() {
    if (!activeSnap) return;
    try {
      if (navigator.share) await navigator.share({ title: "Passogram Quick Snaps", text: "Open Passogram to view Quick Snaps.", url: window.location.origin + window.location.pathname + "#snaps" });
      else if (navigator.clipboard) { await navigator.clipboard.writeText(activeSnap.mediaUrl); setNotice("Snap link copied."); }
      else setNotice("Sharing isn't available on this device.");
    } catch (cause) { if (!(cause instanceof Error && cause.name === "AbortError")) setNotice("This Snap couldn't be shared right now."); }
  }

  async function submitSnap() {
    if(!capturedFile || !userId) return;
    setCreating(true); setNotice("");
    try {
      const extension=capturedFile.type==="image/png"?"png":capturedFile.type==="image/webp"?"webp":"jpg";
      const id=crypto.randomUUID(), path=userId+"/snaps/"+id+"."+extension;
      const {error:uploadError}=await supabase.storage.from("passogram-media").upload(path,capturedFile,{contentType:capturedFile.type,upsert:false});
      if(uploadError) throw uploadError;
      const {error:insertError}=await supabase.from("snaps").insert({id,owner_id:userId,media_path:path,theme_id:selectedTheme,background_colors:backgroundColors,sticker_overlays:stickerOverlays});
      if(insertError){await supabase.storage.from("passogram-media").remove([path]);throw insertError;}
      setPickerOpen(false);stopCamera();
      if(capturedPreview)URL.revokeObjectURL(capturedPreview);
      setCapturedPreview("");setCapturedFile(null);setStickerOverlays([]);
      await loadSnaps();setNotice("Snap submitted to your collection. It expires 24 hours from now.");
    } catch(cause){setNotice(cause instanceof Error?cause.message:"Your Snap couldn't be submitted.");}
    finally{setCreating(false);if(cameraInputRef.current)cameraInputRef.current.value="";if(galleryInputRef.current)galleryInputRef.current.value="";}
  }

  function closeCreation() {
    stopCamera();setPickerOpen(false);
    if(capturedPreview)URL.revokeObjectURL(capturedPreview);
    setCapturedPreview("");setCapturedFile(null);setStickerOverlays([]);setStickerDragId(null);setStickerDrawerOpen(false);
  }

  async function recordSnapView(snap: SnapRow) {
    if(snap.owner_id===userId)return;
    const {error:viewError}=await supabase.from("snap_views").insert({snap_id:snap.id,viewer_id:userId});
    if(viewError && !/duplicate key|unique constraint/i.test(viewError.message))console.warn("Snap view could not be recorded:",viewError.message);
  }

  function closeViewer() {
    if (viewerTapTimer.current) {
      window.clearTimeout(viewerTapTimer.current);
      viewerTapTimer.current = null;
    }
    if (window.history.state?.passogramSnapViewer) window.history.back();
    else setActiveOwnerId(null);
  }

  async function openGroup(group: SnapGroup, feedIds: string[] | null = null) {
    setFeedOwnerIds(feedIds);
    setActiveOwnerId(group.owner.id);
    setActiveIndex(0);
    setSlideAway(false);
    setReplyDraft("");
    const first = group.snaps[0];
    if (first) void recordSnapView(first);
    if (first) {
      const { data } = await supabase.from("snap_replies").select("id,sender_id,content,created_at").eq("snap_id", first.id).order("created_at", { ascending: true }).limit(30);
      setReplies((data ?? []) as SnapReply[]);
    }
  }

  async function advanceSnap() {
    if (!activeGroup || slideAway) return;
    const atEnd = activeIndex >= activeGroup.snaps.length - 1;
    const feedPosition = feedOwnerIds?.indexOf(activeGroup.owner.id) ?? -1;
    const nextOwner = atEnd && feedOwnerIds && feedPosition >= 0 ? groups.find(group => group.owner.id === feedOwnerIds[feedPosition + 1]) : null;
    if (atEnd && !nextOwner) { closeViewer(); return; }
    const nextSnap = atEnd ? nextOwner?.snaps[0] : activeGroup.snaps[activeIndex + 1];
    setSlideAway(true);
    window.setTimeout(async () => {
      if (atEnd && nextOwner) { setActiveOwnerId(nextOwner.owner.id); setActiveIndex(0); }
      else setActiveIndex(index => index + 1);
      setSlideAway(false); setReplyDraft("");
      if (nextSnap) {
        void recordSnapView(nextSnap);
        const { data } = await supabase.from("snap_replies").select("id,sender_id,content,created_at").eq("snap_id", nextSnap.id).order("created_at", { ascending: true }).limit(30);
        setReplies((data ?? []) as SnapReply[]);
      }
    }, 260);
  }

  async function retreatSnap() {
    if (!activeGroup || activeIndex <= 0 || slideAway) return;
    const previousSnap = activeGroup.snaps[activeIndex - 1];
    setSlideAway(true);
    window.setTimeout(async () => {
      setActiveIndex(index => Math.max(0, index - 1));
      setSlideAway(false);
      setReplyDraft("");
      if (previousSnap) {
        void recordSnapView(previousSnap);
        const { data } = await supabase.from("snap_replies").select("id,sender_id,content,created_at").eq("snap_id", previousSnap.id).order("created_at", { ascending: true }).limit(30);
        setReplies((data ?? []) as SnapReply[]);
      }
    }, 260);
  }

  async function toggleLike() {
    if (!activeSnap) return;
    const alreadyLiked = likedIds.includes(activeSnap.id);
    setLikedIds(current => alreadyLiked ? current.filter(id => id !== activeSnap.id) : [...current, activeSnap.id]);
    setLikeCounts(current => ({ ...current, [activeSnap.id]: Math.max(0, (current[activeSnap.id] ?? 0) + (alreadyLiked ? -1 : 1)) }));
    const result = alreadyLiked
      ? await supabase.from("snap_likes").delete().eq("snap_id", activeSnap.id).eq("user_id", userId)
      : await supabase.from("snap_likes").insert({ snap_id: activeSnap.id, user_id: userId });
    if (result.error) { setNotice("Your Like couldn't be saved. Refresh and try again."); await loadSnaps(); }
  }

  async function sendReply(event: FormEvent) {
    event.preventDefault();
    if (!activeSnap || !activeGroup || !replyDraft.trim()) return;
    setReplyBusy(true);
    const { data, error: replyError } = await supabase.from("snap_replies").insert({
      snap_id: activeSnap.id, sender_id: userId, owner_id: activeGroup.owner.id, content: replyDraft.trim()
    }).select("id,sender_id,content,created_at").single();
    if (replyError) setNotice("Your reply couldn't be sent. Please try again.");
    else { setReplies(current => [...current, data as SnapReply]); setReplyDraft(""); setNotice("Reply sent to @" + (activeGroup.owner.username || "member") + "."); }
    setReplyBusy(false);
  }

  async function react(emoji: string) {
    if (!activeSnap || !activeGroup) return;
    setFloatingReaction(emoji);
    window.setTimeout(() => setFloatingReaction(current => current === emoji ? null : current), 900);
    const { error: reactionError } = await supabase.from("snap_replies").insert({
      snap_id: activeSnap.id, sender_id: userId, owner_id: activeGroup.owner.id, content: emoji
    });
    setNotice(reactionError ? "Reaction couldn't be sent." : "Reaction sent.");
  }

  return <section className="snaps-screen" aria-label="Passogram Snaps">
    <header className="snaps-heading"><span>SNAPS</span><button type="button" onClick={() => void loadSnaps()} aria-label="Refresh Snaps">↻</button></header>
    {error && <p className="snaps-status is-error" role="alert">{error}</p>}
    {loading ? <p className="snaps-status">Loading Snaps…</p> : <div className="snaps-grid">
      <div className="snap-tile snap-create-tile"><button type="button" className="snap-create-camera" onClick={() => void openCamera()} disabled={creating} aria-label="Add Snap"><Camera size={30}/><strong>Add Snap</strong></button></div>
      {(() => { const mine = groups.find(group => group.owner.id === userId); const latest = mine?.snaps[0]; return <button type="button" className="snap-tile snap-collection-tile" onClick={() => mine && void openGroup(mine)} disabled={!mine} style={latest ? { backgroundImage: "linear-gradient(180deg,rgba(5,7,20,.08),rgba(5,7,20,.72)),url(" + JSON.stringify(latest.mediaUrl) + ")" } : undefined}><span className="snap-tile-owner">{avatarUrl ? <img src={avatarUrl} alt=""/> : <i>{initials(ownProfile)}</i>}<strong>{ownProfile.username ? "@" + ownProfile.username : ownProfile.full_name || "You"}</strong></span>{mine && <span className="snap-count">{mine.snaps.length}</span>}<span className="snap-tile-caption">Your Snaps</span>{!mine && <small>No Snaps yet</small>}</button>; })()}
      {(() => { const people = groups.filter(group => group.owner.id !== userId); const first = people[0]; const cover = first?.snaps[0]; return <button type="button" className="snap-tile snap-people-tile" onClick={() => first && void openGroup(first, people.map(group => group.owner.id))} disabled={!first} style={cover ? { backgroundImage: "linear-gradient(180deg,rgba(5,7,20,.08),rgba(5,7,20,.72)),url(" + JSON.stringify(cover.mediaUrl) + ")" } : undefined}><span className="snap-tile-owner">{first?.owner.avatar_url ? <img src={first.owner.avatar_url} alt=""/> : <i>{first ? initials(first.owner) : "P"}</i>}<strong>{first?.owner.username ? "@" + first.owner.username : first?.owner.full_name || "Passogram"}</strong></span>{people.length > 0 && <span className="snap-count">{people.reduce((sum, group) => sum + group.snaps.length, 0)}</span>}<span className="snap-tile-caption">People's Snaps</span>{!first && <small>Friends' Snaps appear here</small>}</button>; })()}
    </div>}
    {notice && <p className="snaps-status" role="status">{notice}</p>}
    {pickerOpen && <div className="snaps-creation-backdrop"><section className="snaps-creation-panel"><header><span>{creationStep === "camera" ? "QUICK SNAPS CAMERA" : "STYLE YOUR SNAP"}</span><button type="button" onClick={closeCreation} aria-label="Close"><X size={20}/></button></header>{creationStep === "camera" ? <div className="snap-camera-stage">{cameraActive ? <video ref={videoRef} autoPlay playsInline muted/> : <div className="snap-camera-fallback"><Camera size={38}/><strong>Camera ready</strong><small>Allow camera access or choose a photo.</small></div>}<div className="snap-camera-controls"><button type="button" onClick={() => {stopCamera();void openCamera(cameraFacing==="environment"?"user":"environment");}} aria-label="Switch camera"><RefreshCw size={21}/></button><button type="button" className="snap-shutter" onClick={() => void capturePhoto()} disabled={!cameraActive} aria-label="Take Snap"><i/></button><button type="button" onClick={() => galleryInputRef.current?.click()} aria-label="Choose from gallery"><ImagePlus size={21}/></button></div><small className="snap-camera-hint">Capture a photo, then choose its theme.</small></div> : <div className="snap-theme-stage">{capturedPreview && <div ref={previewStageRef} onPointerMove={moveSnapSticker} onPointerUp={()=>setStickerDragId(null)} onPointerCancel={()=>setStickerDragId(null)} className={"snap-theme-preview theme-"+selectedTheme} style={{background:"linear-gradient(135deg,"+backgroundColors[0]+","+backgroundColors[1]+","+backgroundColors[2]+")"}}><img src={capturedPreview} alt="Snap preview"/>{stickerOverlays.map(sticker=><img key={sticker.id} className="snap-preview-sticker" src={sticker.url} alt={sticker.name} onPointerDown={event=>{event.stopPropagation();setStickerDragId(sticker.id);}} style={{left:sticker.x+"%",top:sticker.y+"%",transform:"translate(-50%,-50%) scale("+sticker.scale+") rotate("+sticker.rotation+"deg)"}}/>)}<span className="snap-preview-rim" style={{boxShadow:"0 0 18px "+backgroundColors[0]+"66, inset 0 0 18px "+backgroundColors[1]+"44"}}/></div>}<div className="snap-theme-heading"><Sparkles size={17}/><span>Choose a theme</span><small>Swipe to explore. Colours adapt automatically to your photo.</small></div><div className="snap-theme-options">{SNAP_THEMES.map(theme=><button type="button" key={theme.id} className={selectedTheme===theme.id?"is-selected":""} onClick={()=>setSelectedTheme(theme.id)}><i className="snap-theme-swatch" style={{background:"linear-gradient(135deg,"+backgroundColors[0]+","+backgroundColors[1]+","+backgroundColors[2]+")"}}/><strong>{theme.label}</strong></button>)}</div><button type="button" className="snap-open-stickers" onClick={()=>setStickerDrawerOpen(true)}>＋ Add stickers</button><div className="snap-submit-actions"><button type="button" className="snap-theme-back" onClick={()=>void openCamera(cameraFacing)} disabled={creating}>Retake</button><button type="button" className="snap-submit-button" onClick={()=>void submitSnap()} disabled={creating||!capturedFile}>{creating?"Submitting…":"Submit"}</button></div></div>}</section></div>}
    <input ref={cameraInputRef} type="file" accept="image/*" capture={cameraFacing} hidden onChange={event=>void selectSnapPhoto(event.target.files?.[0])}/>
    <input ref={galleryInputRef} type="file" accept="image/*" hidden onChange={event=>void selectSnapPhoto(event.target.files?.[0])}/>
    {stickerDrawerOpen && <div className="snap-sticker-drawer-backdrop"><section className="snap-sticker-drawer"><header><strong>Add stickers</strong><button type="button" onClick={()=>setStickerDrawerOpen(false)} aria-label="Close stickers"><X/></button></header><StickerLibrary mode="editor" onSelect={addSnapSticker} onClose={()=>setStickerDrawerOpen(false)}/></section></div>}
    {activeSnap && activeGroup && <div className="snap-viewer-backdrop">
      <section className="snap-viewer" aria-label={activeGroup.owner.username ? "Snap by @" + activeGroup.owner.username : "Snap"}>
        <header><button type="button" className="snap-viewer-back" onClick={event => { event.stopPropagation(); closeViewer(); }} aria-label="Back from Snaps"><X size={22}/><span>Back</span></button><span>{activeGroup.owner.avatar_url ? <img src={activeGroup.owner.avatar_url} alt=""/> : initials(activeGroup.owner)}<strong>{activeGroup.owner.username ? "@" + activeGroup.owner.username : activeGroup.owner.full_name || "Passogram member"}</strong></span><small>{activeIndex + 1}/{activeGroup.snaps.length}</small></header>
        <div key={activeSnap.id} className="snap-evolving-background" style={{background:"radial-gradient(ellipse at 18% 20%,"+(activeSnap.background_colors?.[0]||"#59428b")+" 0%,transparent 58%),radial-gradient(ellipse at 82% 75%,"+(activeSnap.background_colors?.[1]||"#263b72")+" 0%,transparent 60%),linear-gradient(145deg,"+(activeSnap.background_colors?.[2]||"#17152f")+",#080a18)"}}/>
        <div className={"snap-carousel-stage"+(slideAway?" is-rotating":"")} onClick={event=>event.stopPropagation()} aria-label="Three-dimensional Snap gallery">
          {previousSnapInStack && <button type="button" className={"snap-carousel-card snap-carousel-previous theme-"+(previousSnapInStack.theme_id||"adaptive")} style={{background:"linear-gradient(135deg,"+(previousSnapInStack.background_colors?.[0]||"#59428b")+","+(previousSnapInStack.background_colors?.[1]||"#263b72")+")"}} onClick={()=>void retreatSnap()} aria-label="Previous Snap"><img src={previousSnapInStack.mediaUrl} alt="Previous Snap"/><span/></button>}
          {nextSnapInStack && <button type="button" className={"snap-carousel-card snap-carousel-next theme-"+(nextSnapInStack.theme_id||"adaptive")} style={{background:"linear-gradient(135deg,"+(nextSnapInStack.background_colors?.[0]||"#59428b")+","+(nextSnapInStack.background_colors?.[1]||"#263b72")+")"}} onClick={()=>void advanceSnap()} aria-label="Next Snap"><img src={nextSnapInStack.mediaUrl} alt="Next Snap"/><span/></button>}
          <button type="button" key={activeSnap.id} className={"snap-viewer-photo snap-carousel-current theme-"+(activeSnap.theme_id||"adaptive")} style={{background:"linear-gradient(135deg,"+(activeSnap.background_colors?.[0]||"#59428b")+","+(activeSnap.background_colors?.[1]||"#263b72")+","+(activeSnap.background_colors?.[2]||"#17152f")+")"}} aria-label="Swipe left or right to rotate the Snap gallery" onPointerDown={event=>{event.stopPropagation();viewerPointerStart.current=event.clientX;}} onPointerUp={event=>{event.stopPropagation();const startX=viewerPointerStart.current;viewerPointerStart.current=null;if(startX!==null&&Math.abs(event.clientX-startX)>42){if(viewerTapTimer.current)window.clearTimeout(viewerTapTimer.current);viewerTapTimer.current=null;if(event.clientX<startX)void advanceSnap();else void retreatSnap();return;}if(viewerTapTimer.current)window.clearTimeout(viewerTapTimer.current);viewerTapTimer.current=window.setTimeout(()=>{void advanceSnap();viewerTapTimer.current=null;},280);}} onPointerCancel={()=>{viewerPointerStart.current=null;}} onDoubleClick={event=>{event.stopPropagation();if(viewerTapTimer.current)window.clearTimeout(viewerTapTimer.current);viewerTapTimer.current=null;setFloatingReaction("❤️");window.setTimeout(()=>setFloatingReaction(current=>current==="❤️"?null:current),900);void toggleLike();}}><img src={activeSnap.mediaUrl} alt="Photo Snap"/>{(activeSnap.sticker_overlays??[]).map(sticker=><img key={sticker.id} className="snap-viewer-sticker" src={sticker.url} alt={sticker.name} style={{left:sticker.x+"%",top:sticker.y+"%",transform:"translate(-50%,-50%) scale("+sticker.scale+") rotate("+sticker.rotation+"deg)"}}/>)}<span className="snap-viewer-rim" style={{boxShadow:"0 0 18px "+(activeSnap.background_colors?.[0]||"#9b7bf0")+"66, inset 0 0 18px "+(activeSnap.background_colors?.[1]||"#263b72")+"44"}}/></button>
        </div>
        {floatingReaction && <div className="snap-ambient-reaction" aria-hidden="true">{floatingReaction}</div>}
        <div className="snap-viewer-meta" onClick={event => event.stopPropagation()}><span className="snap-timeline"><Clock size={14}/><time>{relativeTime(activeSnap.created_at)} · {timeRemaining(activeSnap.expires_at)}</time></span><button type="button" className={likedIds.includes(activeSnap.id) ? "is-liked" : ""} onClick={() => void toggleLike()}><Heart size={19} fill={likedIds.includes(activeSnap.id) ? "currentColor" : "none"}/><span>{likeCounts[activeSnap.id] ?? 0}</span></button><button type="button" className="snap-share-button" onClick={()=>void shareActiveSnap()} aria-label="Share Snap"><Share2 size={18}/><span>Share</span></button>{activeGroup.owner.id === userId && <span className="snap-view-count"><Eye size={15}/>{viewerCounts[activeSnap.id] ?? 0}</span>}</div>
        <div className="snap-reaction-row" onClick={event => event.stopPropagation()}><span>React</span>{["❤️","😂","🔥","😍","👏"].map(emoji => <button type="button" key={emoji} onClick={() => void react(emoji)}>{emoji}</button>)}</div>
        <form className="snap-reply-form" onClick={event => event.stopPropagation()} onSubmit={sendReply}><input value={replyDraft} onChange={event => setReplyDraft(event.target.value)} maxLength={1000} placeholder="Reply to this Snap…" aria-label="Reply to Snap"/><button type="submit" disabled={!replyDraft.trim() || replyBusy} aria-label="Send reply"><Send size={18}/></button></form>
        {replies.length > 0 && <div className="snap-replies-list" onClick={event => event.stopPropagation()} aria-label="Snap replies">{replies.map(reply => <p key={reply.id}><strong>{reply.sender_id === userId ? "You" : "Reply"}</strong><span>{reply.content}</span></p>)}</div>}
      </section>
    </div>}
  </section>;
}
