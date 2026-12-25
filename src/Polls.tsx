import { useCallback, useEffect, useRef, useState, type CSSProperties, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, Clock3, Plus, Trash2, Vote, X } from "lucide-react";
import { supabase } from "./lib/supabase";
import "./polls.css";

type PollContext = "private_chat" | "group" | "post";
type PollProfile = { id: string; username: string | null; full_name: string | null; avatar_url: string | null };
type PollOption = { id: string; label: string };
type PollVote = { id: string; poll_id: string; user_id: string; option_id: string | null; };
type PollRow = {
  id: string; creator_id: string; context_type: PollContext; context_id: string;
  question: string; options: PollOption[]; colour: string; created_at: string;
  expires_at: string; last_activity_at: string;
};
type PollView = PollRow & { creator: PollProfile | null; votes: PollVote[]; voters: Record<string, PollProfile> };

const POLL_COLOURS = ["#8060D5", "#D9B45F", "#FF718F", "#63C9B2", "#56A8FF", "#E58B4B", "#A77BD6", "#E8E5F2"];

export function PollsPanel({ contextType, contextId, onOpenProfile, compact = false, hideHeading = false, hideEmptyState = false, openComposer = false, onComposerOpened, timelineMode = false, onTimelineChange }: {
  contextType: PollContext;
  contextId: string;
  onOpenProfile?: (profile: PollProfile) => void;
  compact?: boolean;
  hideHeading?: boolean;
  hideEmptyState?: boolean;
  openComposer?: boolean;
  onComposerOpened?: () => void;
  timelineMode?: boolean;
  onTimelineChange?: (items: Array<{ id: string; createdAt: number; activityAt: number }>) => void;
}) {
  const [userId, setUserId] = useState("");
  const [polls, setPolls] = useState<PollView[]>([]);
  const [loading, setLoading] = useState(true);
  const [composerOpen, setComposerOpen] = useState(false);
  const [question, setQuestion] = useState("");
  const [options, setOptions] = useState(["", ""]);
  const [colour, setColour] = useState(POLL_COLOURS[0]);
  const [expiryHours, setExpiryHours] = useState(24);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [now, setNow] = useState(Date.now());
  const [portalReady, setPortalReady] = useState(false);
  const pendingActivityPollId = useRef<string | null>(null);

  useEffect(() => {
    if (!openComposer) return;
    setComposerOpen(true);
    setError("");
    onComposerOpened?.();
  }, [openComposer, onComposerOpened]);

  useEffect(() => {
    let active = true;
    void supabase.auth.getSession().then(({ data }) => {
      if (active) setUserId(data.session?.user.id ?? "");
    });
    return () => { active = false; };
  }, []);

  const loadPolls = useCallback(async () => {
    if (!userId || !contextId) { setLoading(false); return; }
    setLoading(true);
    try {
      let query = supabase.from("passogram_polls").select("*").eq("context_type", contextType);
      if (contextType === "private_chat") {
        query = query.or(`and(creator_id.eq.${userId},context_id.eq.${contextId}),and(creator_id.eq.${contextId},context_id.eq.${userId})`);
      } else {
        query = query.eq("context_id", contextId);
      }
      const { data: pollRows, error: pollError } = await query.order("last_activity_at", { ascending: true });
      if (pollError) throw pollError;
      const rows = (pollRows ?? []) as PollRow[];
      if (!rows.length) { setPolls([]); return; }
      const ids = rows.map(row => row.id);
      const { data: voteRows, error: voteError } = await supabase.from("passogram_poll_votes")
        .select("id,poll_id,user_id,option_id").in("poll_id", ids);
      if (voteError) throw voteError;
      const votes = (voteRows ?? []) as PollVote[];
      const profileIds = [...new Set([...rows.map(row => row.creator_id), ...votes.map(vote => vote.user_id)])];
      const { data: profileRows, error: profileError } = await supabase.from("profiles")
        .select("id,username,full_name,avatar_url").in("id", profileIds);
      if (profileError) throw profileError;
      const profileMap = Object.fromEntries(((profileRows ?? []) as PollProfile[]).map(profile => [profile.id, profile]));
      setPolls(rows.map(row => ({
        ...row,
        creator: profileMap[row.creator_id] ?? null,
        votes: votes.filter(vote => vote.poll_id === row.id),
        voters: profileMap
      })));
    } catch (cause) {
      console.error("Passogram polls could not be loaded:", cause);
      setError("Polls couldn't be loaded. Check your connection and try again.");
    } finally {
      setLoading(false);
    }
  }, [contextId, contextType, userId]);

  useEffect(() => { void loadPolls(); }, [loadPolls]);
  useEffect(() => { onTimelineChange?.(polls.map(poll => ({ id: poll.id, createdAt: new Date(poll.created_at).getTime(), activityAt: new Date(poll.last_activity_at).getTime() }))); }, [polls, onTimelineChange]);
  useEffect(() => {
    if (!timelineMode) { setPortalReady(false); return; }
    setPortalReady(false);
    const frame = window.requestAnimationFrame(() => setPortalReady(true));
    return () => window.cancelAnimationFrame(frame);
  }, [polls, timelineMode]);
  useEffect(() => {
    const pollId = pendingActivityPollId.current;
    if (!pollId) return;
    const frame = window.requestAnimationFrame(() => {
      document.querySelector(`[data-poll-id="${pollId}"]`)?.scrollIntoView({ behavior: "smooth", block: "end" });
      pendingActivityPollId.current = null;
    });
    return () => window.cancelAnimationFrame(frame);
  }, [polls]);
  useEffect(() => {
    if (!userId) return;
    const channel = supabase.channel("passogram-polls-" + contextType + "-" + contextId + "-" + userId)
      .on("postgres_changes", { event: "*", schema: "public", table: "passogram_polls" }, () => void loadPolls())
      .on("postgres_changes", { event: "*", schema: "public", table: "passogram_poll_votes" }, () => void loadPolls())
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [contextId, contextType, loadPolls, userId]);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30000);
    return () => window.clearInterval(timer);
  }, []);

  async function createPoll(event: FormEvent) {
    event.preventDefault();
    const cleanQuestion = question.trim();
    const cleanOptions = options.map(value => value.trim()).filter(Boolean);
    if (!cleanQuestion || cleanOptions.length < 2 || cleanOptions.length > 8 || !userId || saving) return;
    setSaving(true); setError("");
    try {
      const expiresAt = new Date(Date.now() + expiryHours * 60 * 60 * 1000).toISOString();
      const payload = {
        creator_id: userId, context_type: contextType, context_id: contextId,
        question: cleanQuestion,
        options: cleanOptions.map(label => ({ id: crypto.randomUUID(), label })),
        colour, expires_at: expiresAt
      };
      const { error: insertError } = await supabase.from("passogram_polls").insert(payload);
      if (insertError) throw insertError;
      setQuestion(""); setOptions(["", ""]); setColour(POLL_COLOURS[0]);
      setExpiryHours(24); setComposerOpen(false);
      await loadPolls();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Your poll couldn't be published.");
    } finally { setSaving(false); }
  }

  async function chooseVote(poll: PollView, optionId: string) {
    if (new Date(poll.expires_at).getTime() <= Date.now() || !userId) return;
    try {
      const { error: voteError } = await supabase.from("passogram_poll_votes")
        .upsert(
          { poll_id: poll.id, user_id: userId, option_id: optionId },
          { onConflict: "poll_id,user_id" }
        );
      if (voteError) throw voteError;
      pendingActivityPollId.current = poll.id;
      await loadPolls();
    } catch (cause) {
      pendingActivityPollId.current = null;
      const message = cause && typeof cause === "object" && "message" in cause && typeof cause.message === "string"
        ? cause.message
        : "Your vote couldn't be saved.";
      console.error("Passogram vote could not be saved:", cause);
      setError(message);
    }
  }

  async function withdrawVote(poll: PollView) {
    const current = poll.votes.find(vote => vote.user_id === userId);
    if (!current || new Date(poll.expires_at).getTime() <= Date.now()) return;
    const { error: updateError } = await supabase.from("passogram_poll_votes")
      .update({ option_id: null }).eq("id", current.id).eq("user_id", userId);
    if (updateError) setError(updateError.message);
    else { pendingActivityPollId.current = poll.id; await loadPolls(); }
  }

  async function deletePoll(poll: PollView) {
    if (poll.creator_id !== userId) return;
    const { error: deleteError } = await supabase.from("passogram_polls").delete().eq("id", poll.id).eq("creator_id", userId);
    if (deleteError) setError(deleteError.message);
    else await loadPolls();
  }

  const toggle = (key: string) => setExpanded(current => ({ ...current, [key]: !current[key] }));
  const profileButton = (profile: PollProfile | null, label: string) => profile ? (
    <button type="button" className="poll-profile-link" onClick={() => onOpenProfile?.(profile)} disabled={!onOpenProfile}>
      <span className="poll-avatar">{profile.avatar_url ? <img src={profile.avatar_url} alt="" /> : (profile.username || profile.full_name || "?").slice(0, 1).toUpperCase()}</span>
      <span>{label}</span>
    </button>
  ) : <span className="poll-profile-link"><span className="poll-avatar">P</span><span>Passogram member</span></span>;

  return <section className={`passogram-polls ${compact ? "is-compact" : ""} ${timelineMode ? "is-timeline" : ""}`} aria-label="Polls">
    {!hideHeading && <div className="polls-heading">
      <div><span className="polls-kicker">PASSOGRAM POLLS</span><strong>Polls</strong></div>
      <button type="button" className="poll-create-trigger" onClick={() => { setComposerOpen(value => !value); setError(""); }}>
        {composerOpen ? <X size={16}/> : <Plus size={16}/>} {composerOpen ? "Cancel" : "New poll"}
      </button>
    </div>}
    {composerOpen && <form className="poll-composer" onSubmit={createPoll}>
      <label>Question<input value={question} onChange={event => setQuestion(event.target.value)} maxLength={240} placeholder="Ask your question…" required /></label>
      <div className="poll-option-editor"><strong>Answer options</strong>{options.map((value, index) => <div className="poll-option-input" key={index}><input value={value} onChange={event => setOptions(current => current.map((item, i) => i === index ? event.target.value : item))} maxLength={100} placeholder={`Option ${index + 1}`} required={index < 2}/>{options.length > 2 && <button type="button" onClick={() => setOptions(current => current.filter((_, i) => i !== index))} aria-label="Remove option"><X size={15}/></button>}</div>)}{options.length < 8 && <button type="button" className="poll-add-option" onClick={() => setOptions(current => [...current, ""])}><Plus size={14}/> Add option</button>}</div>
      <div className="poll-composer-row"><label>Voting duration<select value={expiryHours} onChange={event => setExpiryHours(Number(event.target.value))}><option value={1}>1 hour</option><option value={6}>6 hours</option><option value={12}>12 hours</option><option value={24}>24 hours</option></select></label><div className="poll-colour-picker"><strong>Poll colour</strong><div>{POLL_COLOURS.map(value => <button type="button" key={value} className={colour === value ? "selected" : ""} style={{ background: value }} onClick={() => setColour(value)} aria-label={`Choose ${value}`}/>)}</div></div></div>
      <button type="submit" className="poll-publish-button" disabled={saving || !question.trim() || options.filter(value => value.trim()).length < 2}>{saving ? "Publishing…" : "Publish poll"}</button>
    </form>}
    {error && <p className="poll-error" role="alert">{error}</p>}
    {loading ? <p className="poll-empty">Loading polls…</p> : !polls.length ? (hideEmptyState ? null : <p className="poll-empty">No polls here yet.</p>) : polls.map(poll => {
      const open = new Date(poll.expires_at).getTime() > now;
      const activeVotes = poll.votes.filter(vote => vote.option_id);
      const myVote = poll.votes.find(vote => vote.user_id === userId)?.option_id ?? null;
      const remaining = Math.max(0, new Date(poll.expires_at).getTime() - now);
      const hours = Math.floor(remaining / 3600000);
      const minutes = Math.floor((remaining % 3600000) / 60000);
      const card = <article className="poll-card" key={poll.id} data-poll-id={poll.id} style={{ "--poll-colour": poll.colour } as CSSProperties}>
        <header className="poll-card-header">{profileButton(poll.creator, "@" + (poll.creator?.username || "member"))}<div className="poll-card-tools"><span><Clock3 size={13}/> {open ? (hours ? hours + "h " + minutes + "m left" : minutes + "m left") : "Ended"}</span>{poll.creator_id === userId && <button type="button" onClick={() => void deletePoll(poll)} aria-label="Delete poll"><Trash2 size={15}/></button>}</div></header>
        <h3>{poll.question}</h3>
        <div className="poll-answers">{poll.options.map(option => {
          const optionVotes = activeVotes.filter(vote => vote.option_id === option.id);
          const percent = activeVotes.length ? Math.round(optionVotes.length / activeVotes.length * 100) : 0;
          const selected = myVote === option.id;
          const voterKey = poll.id + ":" + option.id;
          return <div className={`poll-answer ${selected ? "is-selected" : ""}`} key={option.id}>
            <button type="button" className="poll-answer-button" disabled={!open} onClick={() => void chooseVote(poll, option.id)}>
              <span className="poll-answer-fill" style={{ width: percent + "%" }}/>
              <span className="poll-answer-label">{option.label}</span><strong>{optionVotes.length}</strong>{selected && <Check size={15}/>}
            </button>
            <button type="button" className="poll-voter-toggle" onClick={() => toggle(voterKey)} aria-expanded={Boolean(expanded[voterKey])}>{optionVotes.length} {optionVotes.length === 1 ? "voter" : "voters"} <ChevronDown size={13}/></button>
            {expanded[voterKey] && <div className="poll-voter-strip">{optionVotes.map(vote => {
              const voter = poll.voters[vote.user_id];
              return <div className="poll-voter" key={vote.user_id}>{profileButton(voter, "@" + (voter?.username || "member"))}</div>;
            })}</div>}
          </div>;
        })}</div>
        <footer className="poll-card-footer"><button type="button" className="poll-total-voters" onClick={() => toggle(poll.id + ":all")} aria-expanded={Boolean(expanded[poll.id + ":all"])}><Vote size={14}/> {activeVotes.length} people voted <ChevronDown size={13}/></button>{myVote && open && <button type="button" className="poll-withdraw" onClick={() => void withdrawVote(poll)}>Withdraw vote</button>}</footer>
        {expanded[poll.id + ":all"] && <div className="poll-voter-strip poll-all-voters">{activeVotes.map(vote => {
          const voter = poll.voters[vote.user_id];
          return <div className="poll-voter" key={vote.user_id}>{profileButton(voter, "@" + (voter?.username || "member"))}</div>;
        })}</div>}
      </article>;
      if (!timelineMode) return card;
      const slot = portalReady ? document.getElementById("group-poll-slot-" + poll.id) : null;
      return slot ? createPortal(card, slot, poll.id) : null;
    })}
  </section>;
}
