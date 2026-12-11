import { useRef, useState, type CSSProperties } from "react";
import { X, Heart, MessageCircle, Eye, Sparkles, Send, Star, Volume2, VolumeX } from "lucide-react";

export type SpotlightContent = {
  id: string;
  owner: string;
  handle: string;
  image: string;
  caption: string;
  mediaType?: string;
  trimStart?: number;
  trimEnd?: number;
  videoMuted?: boolean;
  filterStyle?: string;
  transformStyle?: string;
  textLayers?: Array<{ id:string; text:string; color:string; font:string; size:number; align:"left"|"center"|"right"; background:boolean; x:number; y:number; weight?:"normal"|"bold"; italic?:boolean; underline?:boolean; backgroundColor?:string; backgroundOpacity?:number; backgroundRadius?:number; gradient?:string|null; backgroundGradient?:string|null; outlineColor?:string; outlineWidth?:number; shadowColor?:string; shadowBlur?:number; shadowDistance?:number; rotation?:number; scale?:number; start?:number; end?:number }>;
  stickers?: string[];
  drawingDataUrl?: string;
};

export function SpotlightViewer({ spotlight, onClose }: { spotlight: SpotlightContent; onClose: () => void }) {
  const [liked, setLiked] = useState(false);
  const [draft, setDraft] = useState("");
  const [typing, setTyping] = useState(false);
  const [replies, setReplies] = useState<string[]>([]);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [reactionsOpen, setReactionsOpen] = useState(false);
  const [viewsOpen, setViewsOpen] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const loopSeekPending = useRef(false);
  const [muted, setMuted] = useState(spotlight.videoMuted ?? false);
  const [videoTime, setVideoTime] = useState(spotlight.trimStart ?? 0);
  const [soundNeedsTap, setSoundNeedsTap] = useState(false);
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
  function keepVideoInsideTrim(video: HTMLVideoElement) {
    setVideoTime(video.currentTime);
    if (Number.isFinite(trimEnd) && video.currentTime >= trimEnd - 0.08 && !loopSeekPending.current) {
      // Seek back to the chosen in-point without deliberately pausing playback.
      // Browsers normally continue playback through a seek; on devices that pause,
      // the seeked handler below resumes only if the video is actually paused.
      loopSeekPending.current = true;
      video.currentTime = Math.min(trimStart, Math.max(0, video.duration - 0.1));
    }
  }
  function resumeAfterTrimSeek(video: HTMLVideoElement) {
    if (!loopSeekPending.current) return;
    loopSeekPending.current = false;
    setVideoTime(video.currentTime);
    if (video.paused) void video.play().catch(() => setSoundNeedsTap(true));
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

  function sendReply(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const message = draft.trim();
    if (!message) return;
    setReplies(current => [...current, message]);
    setDraft("");
    setTyping(false);
  }

  return (
    <section className="spotlight-viewer" role="dialog" aria-modal="true" aria-label={`${spotlight.owner}'s Spotlight`}>
      {spotlight.mediaType?.startsWith("video/") ? (
        <>
          <video ref={videoRef} className="spotlight-media" src={spotlight.image} style={{ filter: spotlight.filterStyle, transform: spotlight.transformStyle, transformOrigin: "center" }} autoPlay muted={muted} playsInline
            onLoadedMetadata={event => { const video = event.currentTarget; if (trimStart > 0 && trimStart < video.duration) video.currentTime = trimStart; setVideoTime(video.currentTime); void video.play().catch(() => setSoundNeedsTap(true)); }}
            onCanPlay={event => { void event.currentTarget.play().catch(() => setSoundNeedsTap(true)); }}
            onTimeUpdate={event => keepVideoInsideTrim(event.currentTarget)}
            onSeeking={() => { /* keep the selected trim loop stable while seeking */ }}
            onSeeked={event => resumeAfterTrimSeek(event.currentTarget)}
            onVolumeChange={event => setMuted(event.currentTarget.muted)}
            onClick={event => { if (event.currentTarget.paused) void event.currentTarget.play().catch(() => setSoundNeedsTap(true)); }} />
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
      <div className="spotlight-shade" />
      <header className="spotlight-viewer-top">
        <button className="spotlight-close" type="button" onClick={onClose} aria-label="Close Spotlight"><X size={22}/></button>
        <div className="spotlight-owner">
          <span className="spotlight-owner-avatar">{spotlight.owner.slice(0, 1).toUpperCase()}</span>
          <span><strong>{spotlight.owner}</strong><small>{spotlight.handle}</small></span>
          <Star className="spotlight-owner-star" size={17} fill="currentColor"/>
        </div>
      </header>

      <button className="spotlight-reactions-trigger" type="button" onClick={() => setReactionsOpen(value => !value)} aria-label="Open reactions">
        <Sparkles size={22}/><small>Reactions</small>
      </button>
      {reactionsOpen && (
        <div className="spotlight-reaction-tray" aria-label="Choose a reaction">
          {["❤️", "👏", "🔥", "✨", "😍"].map(reaction => (
            <button key={reaction} type="button" onClick={() => setReactionsOpen(false)} aria-label={`React ${reaction}`}>{reaction}</button>
          ))}
        </div>
      )}

      <div className="spotlight-caption">{spotlight.caption}</div>

      <div className="spotlight-bottom-row">
        <button className="spotlight-side-action" type="button" onClick={() => setCommentsOpen(true)} aria-label="Comments">
          <MessageCircle size={22}/><small>Comments</small>
        </button>
        <form className={typing || draft ? "spotlight-reply-dock is-typing" : "spotlight-reply-dock"} onSubmit={sendReply}>
          {!draft && <button className={liked ? "spotlight-like is-liked" : "spotlight-like"} type="button" onClick={() => setLiked(value => !value)} aria-label={liked ? "Unlike Spotlight" : "Like Spotlight"}><Heart size={22} fill={liked ? "currentColor" : "none"}/></button>}
          <input value={draft} onFocus={() => setTyping(true)} onBlur={() => { if (!draft.trim()) setTyping(false); }} onChange={event => setDraft(event.target.value)} placeholder="Write a reply..." aria-label="Write a reply"/>
          <button className="spotlight-send" type="submit" disabled={!draft.trim()} aria-label="Send reply"><Send size={20}/></button>
        </form>
        <button className="spotlight-side-action" type="button" onClick={() => setViewsOpen(value => !value)} aria-label="Views">
          <Eye size={22}/><small>Views</small>
        </button>
      </div>

      {viewsOpen && <div className="spotlight-views-note">Spotlight views</div>}

      {commentsOpen && (
        <div className="spotlight-comments-panel">
          <div className="spotlight-panel-heading"><strong>Comments</strong><button type="button" onClick={() => setCommentsOpen(false)} aria-label="Close comments"><X size={19}/></button></div>
          <div className="spotlight-comments-empty">{replies.length ? replies.map((reply, index) => <p key={index}>{reply}</p>) : "No comments yet. Start the conversation."}</div>
        </div>
      )}
    </section>
  );
}
