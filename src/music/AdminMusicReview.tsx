import { useCallback, useEffect, useState } from "react";
import { Check, RefreshCw, ShieldCheck, X } from "lucide-react";
import { getPendingMusicReviews, isPassogramMusicAdmin, reviewMusicSubmission } from "./musicCatalog";
import "./music-picker.css";

type PendingTrack = Awaited<ReturnType<typeof getPendingMusicReviews>>[number];

export function AdminMusicReview() {
  const [tracks, setTracks] = useState<PendingTrack[]>([]);
  const [authorized, setAuthorized] = useState<boolean | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmedIds, setConfirmedIds] = useState<string[]>([]);

  const refresh = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const isAdmin = await isPassogramMusicAdmin();
      setAuthorized(isAdmin);
      if (!isAdmin) { setTracks([]); return; }
      setTracks(await getPendingMusicReviews());
    }
    catch (e) { setError(e instanceof Error ? e.message : "Could not load submissions."); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  const decide = async (track: PendingTrack, decision: "approved" | "rejected") => {
    let note = "";
    if (decision === "rejected") {
      const response = window.prompt("Reason for rejection (optional):");
      if (response === null) return;
      note = response;
    }
    setBusyId(track.id); setError("");
    try {
      await reviewMusicSubmission(track.id, decision, note);
      setTracks(current => current.filter(item => item.id !== track.id));
      setConfirmedIds(current => current.filter(id => id !== track.id));
    } catch (e) { setError(e instanceof Error ? e.message : "Review action failed."); }
    finally { setBusyId(null); }
  };

  if (authorized === false) return null;

  return (
    <section className="passogram-music-picker passogram-admin-review">
      <header className="passogram-music-header"><div><span>PASSOGRAM MODERATION</span><h2>Music submissions</h2></div><button type="button" aria-label="Refresh submissions" onClick={()=>void refresh()}><RefreshCw size={18}/></button></header>
      <p className="passogram-artist-intro"><ShieldCheck size={15}/> Review the artist's licence evidence and confirm all required rights before approving a track.</p>
      {error && <p className="passogram-music-message" role="alert">{error}</p>}
      {loading ? <p className="passogram-music-message">Loading submissions…</p> :
        tracks.length === 0 ? <p className="passogram-music-message">No pending music submissions.</p> :
        tracks.map(track => <article className="passogram-admin-track" key={track.id}>
          <div className="passogram-track-info"><strong>{track.title}</strong><span>{track.artist_name} · {Math.floor(track.duration_seconds/60)}:{String(track.duration_seconds%60).padStart(2,"0")}</span><small>{track.license_name} · {track.permitted_territories.join(", ")}</small><small>Attribution: {track.attribution_text}</small><a href={track.license_url} target="_blank" rel="noreferrer">Open licence evidence</a></div>
          <audio controls preload="none" src={track.audio_url}/>
          {track.permitted_territories.some(value => value.trim().toLowerCase() === "worldwide") ? (
            <label className="passogram-admin-rights-check"><input type="checkbox" checked={confirmedIds.includes(track.id)} onChange={event => setConfirmedIds(current => event.target.checked ? [...current, track.id] : current.filter(id => id !== track.id))}/><span>I reviewed the licence evidence and confirm it covers worldwide distribution and all six Passogram content surfaces.</span></label>
          ) : <p className="passogram-music-message" role="alert">Cannot approve: this submission does not grant worldwide rights. Request an updated licence from the artist.</p>}
          <div className="passogram-admin-actions"><button type="button" disabled={busyId===track.id || !confirmedIds.includes(track.id) || !track.permitted_territories.some(value => value.trim().toLowerCase() === "worldwide")} onClick={()=>void decide(track,"approved")}><Check size={16}/> Approve</button><button type="button" disabled={busyId===track.id} onClick={()=>void decide(track,"rejected")}><X size={16}/> Reject</button></div>
        </article>)
      }
    </section>
  );
}
