import { useEffect, useState } from "react";
import { Check, X } from "lucide-react";
import * as api from "./api";
import { PlayerAvatar } from "./shared";

export function ChallengeSheet({ gameId, userId, preselected, onClose, onCreated }: {
  gameId: api.GameId; userId: string; preselected?: api.Member; onClose: () => void; onCreated: (matchId: string) => void;
}) {
  const game = api.gameById(gameId)!;
  const [friends, setFriends] = useState<api.Member[] | null>(null);
  const [found, setFound] = useState<api.Member[]>([]);
  const [term, setTerm] = useState("");
  const [chosen, setChosen] = useState<api.Member[]>(preselected ? [preselected] : []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => { void api.loadFriends(userId).then(setFriends).catch(() => { setFriends([]); setError("Your friends couldn't be loaded."); }); }, [userId]);
  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(() => { void api.searchMembers(term, userId).then(rows => { if (active) setFound(rows); }).catch(() => undefined); }, 250);
    return () => { active = false; window.clearTimeout(timer); };
  }, [term, userId]);

  const max = game.max - 1;
  const toggle = (member: api.Member) => setChosen(current =>
    current.some(item => item.id === member.id) ? current.filter(item => item.id !== member.id)
      : max === 1 ? [member] : current.length < max ? [...current, member] : current);

  const list = term.trim().length >= 2 ? found : friends ?? [];
  const rows = [...chosen.filter(member => !list.some(item => item.id === member.id)), ...list];

  async function send() {
    setBusy(true); setError("");
    try { onCreated(await api.challenge(gameId, chosen.map(member => member.id))); }
    catch (problem) { setError(problem instanceof Error ? problem.message : "The challenge couldn't be sent."); setBusy(false); }
  }

  return <div className="games-sheet-backdrop" onClick={onClose}>
    <section className="games-sheet" role="dialog" aria-modal="true" aria-label={`Challenge to ${game.name}`} onClick={event => event.stopPropagation()}>
      <header><strong>{game.name}</strong><button type="button" className="games-icon-button" onClick={onClose} aria-label="Close"><X size={18} /></button></header>
      <p>{max === 1 ? "Choose who to challenge." : `Choose up to ${max} players.`} They get an invitation in your private chat.</p>
      <input type="search" value={term} onChange={event => setTerm(event.target.value)} placeholder="Search by username" aria-label="Search by username" />
      <div className="games-sheet-list">
        {rows.map(member => {
          const selected = chosen.some(item => item.id === member.id);
          return <button type="button" key={member.id} className={selected ? "is-selected" : ""} aria-pressed={selected} onClick={() => toggle(member)}>
            <PlayerAvatar member={member} /><span>{api.memberName(member)}<small>@{member.username}</small></span>{selected && <Check size={17} />}
          </button>;
        })}
        {!rows.length && <p className="game-empty">{friends === null ? "Loading friends…" : term.trim().length >= 2 ? "No members found." : "Follow people to see them here, or search by username."}</p>}
      </div>
      {error && <p className="games-error" role="alert">{error}</p>}
      <button type="button" className="games-primary" disabled={!chosen.length || busy} onClick={() => void send()}>{busy ? "Sending…" : "Send challenge"}</button>
    </section>
  </div>;
}
