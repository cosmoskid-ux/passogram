import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft } from "lucide-react";
import * as api from "./api";
import { MatchView } from "./MatchView";
import { ChallengeSheet } from "./ChallengeSheet";
import { PlayerProfile } from "./PlayerProfile";
import { PlayerAvatar } from "./shared";
import "./games.css";

type Tab = "Play" | "Rankings" | "History" | "Me";

export function GamesScreen({ matchId, onOpenMatch, onCloseMatch, onBack }: {
  matchId: string | null; onOpenMatch: (id: string) => void; onCloseMatch: () => void; onBack: () => void;
}) {
  const [userId, setUserId] = useState<string | null | undefined>(undefined);
  const [tab, setTab] = useState<Tab>("Play");
  const [matches, setMatches] = useState<api.Match[] | null>(null);
  const [members, setMembers] = useState<Record<string, api.Member>>({});
  const [error, setError] = useState("");
  const [challengeGame, setChallengeGame] = useState<{ gameId: api.GameId; member?: api.Member } | null>(null);
  const [playerId, setPlayerId] = useState<string | null>(null);
  const [playerMember, setPlayerMember] = useState<api.Member | undefined>();
  const refreshRequest = useRef(0);

  useEffect(() => { void api.currentUserId().then(setUserId); }, []);

  const refresh = useCallback(async () => {
    const request = ++refreshRequest.current;
    try {
      const rows = await api.loadMatches();
      if (request !== refreshRequest.current) return;
      setMatches(rows);
      setError("");
      const found = await api.loadMembers(rows.flatMap(row => row.players));
      if (request === refreshRequest.current) setMembers(found);
    } catch {
      if (request === refreshRequest.current) setError("Games couldn't be loaded. Check your connection and try again.");
    }
  }, []);
  useEffect(() => {
    if (!userId || matchId) return;
    void refresh();
    return api.watchMatches(() => void refresh());
  }, [userId, matchId, refresh]);
  useEffect(() => { window.scrollTo(0, 0); }, [matchId, playerId, tab]);

  if (userId === undefined) return <section className="games-screen"><p className="game-empty">Opening Games…</p></section>;
  if (!userId) return <section className="games-screen"><p className="game-empty">Sign in to play Passogram Games.</p></section>;

  if (matchId) return <section className="games-screen">
    <MatchView key={matchId} matchId={matchId} userId={userId} onBack={onCloseMatch} onOpenMatch={onOpenMatch}
      onOpenPlayer={id => { setPlayerId(id); onCloseMatch(); }} />
  </section>;

  if (playerId) return <section className="games-screen">
    <header className="games-header">
      <button type="button" className="games-icon-button" onClick={() => setPlayerId(null)} aria-label="Back to Games"><ArrowLeft size={20} /></button>
      <h1>Player</h1>
    </header>
    <PlayerProfile memberId={playerId} onLoaded={setPlayerMember} />
    {playerId !== userId && playerMember?.id === playerId && <>
      <h2>Challenge</h2>
      <div className="game-actions">{api.GAMES.map(game => <button type="button" key={game.id} onClick={() => setChallengeGame({ gameId: game.id, member: playerMember })}>{game.name}</button>)}</div>
    </>}
    {challengeGame && <ChallengeSheet {...challengeGame} preselected={challengeGame.member} userId={userId} onClose={() => setChallengeGame(null)}
      onCreated={id => { setChallengeGame(null); setPlayerId(null); onOpenMatch(id); }} />}
  </section>;

  const opponents = (match: api.Match) => match.players.filter(id => id !== userId).map(id => api.memberName(members[id])).join(", ");
  const row = (match: api.Match, note: string, urgent = false) => <li key={match.id}>
    <button type="button" className={`games-row ${urgent ? "is-urgent" : ""}`} onClick={() => onOpenMatch(match.id)}>
      <PlayerAvatar member={members[match.players.find(id => id !== userId) ?? userId]} />
      <span><b>{api.gameById(match.game_id)?.name}</b><small>with {opponents(match)}</small></span>
      <em>{note}</em>
    </button>
  </li>;
  const mine = (match: api.Match) => match.players.indexOf(userId);
  const all = matches ?? [];
  const invites = all.filter(match => match.status === "pending" && !match.accepted.includes(userId));
  const yourTurn = all.filter(match => match.status === "active" && match.turn === mine(match) && !match.state.out?.includes(mine(match)));
  const waiting = all.filter(match => (match.status === "active" && !yourTurn.includes(match) && !match.state.out?.includes(mine(match)))
    || (match.status === "pending" && match.accepted.includes(userId)));
  const history = all.filter(match => match.status === "finished");

  return <section className="games-screen">
    <header className="games-header">
      <button type="button" className="games-icon-button" onClick={onBack} aria-label="Back to Messages"><ArrowLeft size={20} /></button>
      <div><span className="games-kicker">PASSOGRAM</span><h1>Games</h1></div>
    </header>
    <div className="games-tabs" role="tablist">
      {(["Play", "Rankings", "History", "Me"] as Tab[]).map(item => <button type="button" role="tab" key={item}
        aria-selected={tab === item} className={tab === item ? "is-active" : ""} onClick={() => setTab(item)}>
        {item}{item === "Play" && invites.length + yourTurn.length > 0 ? <i>{invites.length + yourTurn.length}</i> : null}
      </button>)}
    </div>
    {error && <p className="games-error" role="alert">{error} <button type="button" onClick={() => void refresh()}>Retry</button></p>}

    {tab === "Play" && <>
      {invites.length > 0 && <><h2>Challenges for you</h2><ul className="games-list">{invites.map(match => row(match, "Respond", true))}</ul></>}
      {yourTurn.length > 0 && <><h2>Your turn</h2><ul className="games-list">{yourTurn.map(match => row(match, "Play", true))}</ul></>}
      <h2>Library</h2>
      <div className="games-library">
        {api.GAMES.map(game => <button type="button" key={game.id} style={{ ["--hue" as string]: game.hue }} onClick={() => setChallengeGame({ gameId: game.id })}>
          <span className="games-art" aria-hidden="true">{game.icon}</span>
          <b>{game.name}</b><small>{game.tagline}</small>
        </button>)}
      </div>
      {waiting.length > 0 && <><h2>Waiting</h2><ul className="games-list">{waiting.map(match => row(match, match.status === "pending" ? "Invited" : "Their turn"))}</ul></>}
      {matches === null && !error && <p className="game-empty">Loading your games…</p>}
    </>}

    {tab === "Rankings" && <Rankings userId={userId} onOpenPlayer={setPlayerId} />}

    {tab === "History" && (history.length
      ? <ul className="games-list">{history.map(match => row(match, match.is_draw ? "Draw" : match.winners.includes(userId) ? "Won" : "Lost"))}</ul>
      : <p className="game-empty">{matches === null ? "Loading…" : "Your finished games will appear here."}</p>)}

    {tab === "Me" && <PlayerProfile memberId={userId} />}

    {challengeGame && <ChallengeSheet gameId={challengeGame.gameId} userId={userId} onClose={() => setChallengeGame(null)}
      onCreated={id => { setChallengeGame(null); onOpenMatch(id); }} />}
  </section>;
}

function Rankings({ userId, onOpenPlayer }: { userId: string; onOpenPlayer: (id: string) => void }) {
  const [gameId, setGameId] = useState<api.GameId>("tic-tac-toe");
  const [friendsOnly, setFriendsOnly] = useState(false);
  const [data, setData] = useState<{ rows: api.Stats[]; members: Record<string, api.Member> } | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    setData(null); setFailed(false);
    void (async () => {
      const ids = friendsOnly ? [userId, ...(await api.loadFriends(userId)).map(member => member.id)] : undefined;
      const rows = await api.loadRankings(gameId, ids);
      const members = await api.loadMembers(rows.map(row => row.user_id));
      if (active) setData({ rows, members });
    })().catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [gameId, friendsOnly, userId]);

  return <>
    <div className="games-filters">
      <select value={gameId} onChange={event => setGameId(event.target.value as api.GameId)} aria-label="Game">
        {api.GAMES.map(game => <option key={game.id} value={game.id}>{game.name}</option>)}
      </select>
      <button type="button" aria-pressed={friendsOnly} className={friendsOnly ? "is-active" : ""} onClick={() => setFriendsOnly(value => !value)}>Friends only</button>
    </div>
    {!data ? <p className="game-empty">{failed ? "Rankings couldn't be loaded." : "Loading rankings…"}</p>
      : !data.rows.length ? <p className="game-empty">No ranked players yet. Finish a game to take the top spot.</p>
      : <ol className="games-list">{data.rows.map((entry, index) => <li key={entry.user_id}>
        <button type="button" className={`games-row ${entry.user_id === userId ? "is-urgent" : ""}`} onClick={() => onOpenPlayer(entry.user_id)}>
          <strong className="games-rank">{["🥇", "🥈", "🥉"][index] ?? index + 1}</strong>
          <PlayerAvatar member={data.members[entry.user_id]} />
          <span><b>{api.memberName(data.members[entry.user_id])}</b><small>{entry.wins} wins · {entry.played} played</small></span>
          <em>{entry.rating}</em>
        </button>
      </li>)}</ol>}
  </>;
}
