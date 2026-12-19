import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Heart, MessageCircle, Send, Share2, X, Trash2, Reply } from "lucide-react";
import { supabase } from "./lib/supabase";
import "./moment-engagement.css";

type MomentComment = {
  id: string; media_item_id: string; user_id: string; content: string;
  created_at: string; parent_id: string | null; username: string;
  avatar_url: string | null;
};

export function MomentEngagement({ mediaItemId, isOwner, caption }: {
  mediaItemId: string; isOwner: boolean; caption: string;
}) {
  const [userId, setUserId] = useState("");
  const [liked, setLiked] = useState(false);
  const [likeCount, setLikeCount] = useState(0);
  const [comments, setComments] = useState<MomentComment[]>([]);
  const [floating, setFloating] = useState<MomentComment[]>([]);
  const [draft, setDraft] = useState("");
  const [replyingTo, setReplyingTo] = useState<MomentComment | null>(null);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");

  async function loadComments() {
    const { data, error } = await supabase.from("moment_item_comments")
      .select("id, media_item_id, user_id, content, created_at, parent_id")
      .eq("media_item_id", mediaItemId).order("created_at", { ascending: true });
    if (error) { setNotice("Comments couldn't load. Please try again."); return; }
    const rows = data ?? [];
    const ids = [...new Set(rows.map(row => row.user_id))];
    const profiles = ids.length ? await supabase.from("profiles")
      .select("id, username, avatar_url").in("id", ids) : { data: [], error: null };
    const profileMap = new Map((profiles.data ?? []).map(profile => [profile.id, profile]));
    setComments(rows.map(row => ({
      ...row, username: profileMap.get(row.user_id)?.username ?? "Passogram member",
      avatar_url: profileMap.get(row.user_id)?.avatar_url ?? null
    })));
  }

  useEffect(() => {
    let active = true;
    let channel: ReturnType<typeof supabase.channel> | null = null;
    async function initialise() {
      const { data: auth } = await supabase.auth.getUser();
      const id = auth.user?.id ?? "";
      if (!active) return;
      setUserId(id);
      const [mine, count] = await Promise.all([
        id ? supabase.from("moment_item_likes").select("user_id").eq("media_item_id", mediaItemId).eq("user_id", id).maybeSingle() : Promise.resolve({ data: null, error: null }),
        supabase.from("moment_item_likes").select("user_id", { count: "exact", head: true }).eq("media_item_id", mediaItemId)
      ]);
      if (!active) return;
      setLiked(Boolean(mine.data));
      setLikeCount(count.count ?? 0);
      await loadComments();
      if (!active) return;
      channel = supabase.channel("moment-engagement-" + mediaItemId)
        .on("postgres_changes", { event: "*", schema: "public", table: "moment_item_likes", filter: "media_item_id=eq." + mediaItemId }, async () => {
          const result = await supabase.from("moment_item_likes").select("user_id", { count: "exact", head: true }).eq("media_item_id", mediaItemId);
          if (active) setLikeCount(result.count ?? 0);
        })
        .on("postgres_changes", { event: "INSERT", schema: "public", table: "moment_item_comments", filter: "media_item_id=eq." + mediaItemId }, async payload => {
          const row = payload.new as { id: string; user_id: string };
          const { data: profile } = await supabase.from("profiles").select("username, avatar_url").eq("id", row.user_id).maybeSingle();
          const { data: comment } = await supabase.from("moment_item_comments").select("id, media_item_id, user_id, content, created_at, parent_id").eq("id", row.id).maybeSingle();
          if (!active || !comment) return;
          const next = { ...comment, username: profile?.username ?? "Passogram member", avatar_url: profile?.avatar_url ?? null };
          setComments(current => current.some(item => item.id === next.id) ? current : [...current, next]);
          setFloating(current => [...current, next].slice(-3));
          window.setTimeout(() => setFloating(current => current.filter(item => item.id !== row.id)), 5200);
        })
        .subscribe();
    }
    void initialise();
    return () => { active = false; if (channel) void supabase.removeChannel(channel); };
  }, [mediaItemId]);

  async function toggleLike() {
    if (!userId || busy) return;
    setBusy(true);
    const previous = liked;
    setLiked(!previous);
    setLikeCount(value => Math.max(0, value + (previous ? -1 : 1)));
    const result = previous
      ? await supabase.from("moment_item_likes").delete().eq("media_item_id", mediaItemId).eq("user_id", userId)
      : await supabase.from("moment_item_likes").insert({ media_item_id: mediaItemId, user_id: userId });
    if (result.error) {
      setLiked(previous);
      setLikeCount(value => Math.max(0, value + (previous ? 1 : -1)));
      setNotice("Your like couldn't be saved. Please try again.");
    }
    setBusy(false);
  }

  async function sendComment(event: FormEvent) {
    event.preventDefault();
    const content = draft.trim();
    if (!content || !userId || busy) return;
    setBusy(true);
    const { error } = await supabase.from("moment_item_comments").insert({
      media_item_id: mediaItemId, user_id: userId, content, parent_id: replyingTo?.id ?? null
    });
    if (error) setNotice("Your comment couldn't be sent. Please try again.");
    else { setDraft(""); setReplyingTo(null); setNotice(""); await loadComments(); }
    setBusy(false);
  }

  async function removeComment(commentId: string) {
    const { error } = await supabase.from("moment_item_comments").delete().eq("id", commentId);
    if (error) setNotice("Comment couldn't be deleted.");
    else setComments(current => current.filter(comment => comment.id !== commentId));
  }

  async function shareItem() {
    const url = new URL(window.location.href);
    url.searchParams.set("moment", mediaItemId);
    try {
      if (navigator.share) await navigator.share({ title: "Passogram Moment", text: caption, url: url.toString() });
      else if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url.toString());
        setNotice("Moment link copied.");
      } else setNotice("Sharing isn't available on this device.");
    } catch (error) {
      if (error instanceof Error && error.name !== "AbortError") setNotice("Couldn't share this Moment.");
    }
  }

  const recentFloating = useMemo(() => floating.slice(-3), [floating]);
  return <div className="moment-engagement" onClick={event => event.stopPropagation()}>
    <div className="moment-live-comments" aria-live="polite">
      {recentFloating.map(comment => <div className="moment-live-comment" key={comment.id}>
        <span className="moment-live-avatar">{comment.avatar_url ? <img src={comment.avatar_url} alt="" /> : comment.username.slice(0,1).toUpperCase()}</span>
        <span><strong>{comment.username}</strong> {comment.content}</span>
      </div>)}
    </div>
    <div className="moment-engagement-actions">
      <button type="button" className={liked ? "moment-action liked" : "moment-action"} onClick={() => void toggleLike()} disabled={busy} aria-label={liked ? "Unlike Moment" : "Like Moment"}>
        <Heart size={21} fill={liked ? "currentColor" : "none"}/><span>{likeCount}</span>
      </button>
      <button type="button" className="moment-action" onClick={() => { setCommentsOpen(true); void loadComments(); }} aria-label="Open comments">
        <MessageCircle size={21}/><span>{comments.length}</span>
      </button>
      <button type="button" className="moment-action" onClick={() => void shareItem()} aria-label="Share Moment"><Share2 size={21}/></button>
    </div>
    {notice && <div className="moment-engagement-notice" role="status">{notice}</div>}
    {commentsOpen && <div className="moment-comments-backdrop" onClick={() => setCommentsOpen(false)}>
      <section className="moment-comments-sheet" role="dialog" aria-modal="true" aria-label="Moment comments" onClick={event => event.stopPropagation()}>
        <header><div><span className="moment-comments-kicker">LIVE DISCUSSION</span><h3>Comments <small>{comments.length}</small></h3></div>
          <button type="button" aria-label="Close comments" onClick={() => setCommentsOpen(false)}><X size={20}/></button></header>
        <div className="moment-comments-list">
          {comments.map(comment => <article className="moment-comment" key={comment.id}>
            <span className="moment-comment-avatar">{comment.avatar_url ? <img src={comment.avatar_url} alt="" /> : comment.username.slice(0,1).toUpperCase()}</span>
            <div className={comment.parent_id ? "moment-comment-copy is-reply" : "moment-comment-copy"}><strong>{comment.username}</strong><p>{comment.content}</p><time>{new Date(comment.created_at).toLocaleString()}</time><button className="moment-comment-reply" type="button" onClick={() => setReplyingTo(comment)}><Reply size={13}/> Reply</button></div>
            {(comment.user_id === userId || isOwner) && <button className="moment-comment-delete" type="button" aria-label="Delete comment" onClick={() => void removeComment(comment.id)}><Trash2 size={15}/></button>}
          </article>)}
          {!comments.length && <p className="moment-comments-empty">Start the conversation.</p>}
        </div>
        <form className="moment-comment-form" onSubmit={sendComment}>
          <div className="moment-comment-compose">
            {replyingTo && <div className="moment-replying-to">Replying to {replyingTo.username}<button type="button" onClick={() => setReplyingTo(null)} aria-label="Cancel reply"><X size={13}/></button></div>}
            <input value={draft} onChange={event => setDraft(event.target.value)} maxLength={2000} placeholder={replyingTo ? "Write a reply…" : "Add a comment…"} aria-label={replyingTo ? "Write a reply" : "Add a comment"}/>
          </div>
          <button type="submit" disabled={!draft.trim() || busy} aria-label="Send comment"><Send size={19}/></button>
        </form>
      </section>
    </div>}
  </div>;
}
