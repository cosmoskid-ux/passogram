import { useState } from "react";
import { X, Heart, MessageCircle, Eye, Sparkles, Send, Star } from "lucide-react";

export type SpotlightContent = {
  id: string;
  owner: string;
  handle: string;
  image: string;
  caption: string;
  mediaType?: string;
};

export function SpotlightViewer({ spotlight, onClose }: { spotlight: SpotlightContent; onClose: () => void }) {
  const [liked, setLiked] = useState(false);
  const [draft, setDraft] = useState("");
  const [typing, setTyping] = useState(false);
  const [replies, setReplies] = useState<string[]>([]);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [reactionsOpen, setReactionsOpen] = useState(false);
  const [viewsOpen, setViewsOpen] = useState(false);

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
        <video className="spotlight-media" src={spotlight.image} autoPlay muted loop playsInline />
      ) : (
        <img className="spotlight-media" src={spotlight.image} alt={spotlight.caption || `${spotlight.owner}'s Spotlight`} />
      )}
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
