import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft } from "lucide-react";
import * as api from "./api";
import { GameBoard } from "./boards";
import { PlayerAvatar } from "./shared";

export function MatchView({ matchId, userId, onBack, onOpenMatch, onOpenPlayer }: {
  matchId: string; userId: string; onBack: () => void; onOpenMatch: (id: string) => void; onOpenPlayer: (id: string) => void;
}) {
  const [match, setMatch] = useState<api.Match | null | undefined>(undefined);
  const [members, setMembers] = useState<Record<string, api.Member>>({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmResign, setConfirmResign] = useState(false);
  const refreshRequest = useRef(0);

  const refresh = useCallback(async () => {
    const request = ++refreshRequest.current;
    try {
      const next = await api.loadMatch(matchId);
      // Ignore out-of-order responses so an older fetch never rolls the board back.
      if (request !== refreshRequest.current) return;
      setMatch(current => next && current && current.id === next.id && current.version > next.version ? current : next);
      setError("");
    } catch (problem) {
      if (request === refreshRequest.current) setError(problem instanceof Error ? problem.message : "This game couldn't be loaded.");
    }
  }, [matchId]);

  useEffect(() => { setMatch(undefined); setError(""); void refresh(); return api.watchMatches(() => void refresh()); }, [refresh]);
  const playerKey = match?.players.join(",") ?? "";
  useEffect(() => { if (playerKey) void api.loadMembers(playerKey.split(",")).then(setMembers).catch(() => undefined); }, [playerKey]);

  async function act(action: () => Promise<unknown>) {
    setBusy(true); setError("");
    try { await action(); } catch (problem) { setError(problem instanceof Error ? problem.message : "That didn't work. Please try again."); }
    await refresh();
    setBusy(false);
  }

  const header = <header className="games-header">
    <button type="button" className="games-icon-button" onClick={onBack} aria-label="Back to Games"><ArrowLeft size={20} /></button>
    <h1>{match ? api.gameById(match.game_id)?.name ?? "Game" : "Game"}</h1>
  </header>;

  if (!match) return <>{header}<p className="game-empty" role="status">{error || (match === null ? "This game is no longer available." : "Loading game…")}</p></>;

  const mySeat = match.players.indexOf(userId);
  const out = match.state.out ?? [];
  const myTurn = match.status === "active" && match.turn === mySeat && !out.includes(mySeat);
  const name = (id: string) => id === userId ? "You" : api.memberName(members[id]);
  const score = (seat: number) => {
    if (match.game_id === "reversi") return match.state.board?.filter(value => value === seat + 1).length;
    if (match.game_id === "dots-and-boxes") return match.state.boxes?.filter(value => value === seat + 1).length;
    return undefined;
  };
  const stale = match.status === "active" && !myTurn && !out.includes(mySeat) && match.turn_started_at !== null
    && Date.now() - Date.parse(match.turn_started_at) > 72 * 3600 * 1000;

  let headline = "";
  if (match.status === "active") headline = out.includes(mySeat) ? "You left this game" : myTurn ? "Your turn" : `Waiting for ${name(match.players[match.turn])}`;
  if (match.status === "pending") headline = match.accepted.includes(userId) ? "Waiting for players to accept" : `${name(match.host_id)} challenged you`;
  if (match.status === "declined") headline = "Challenge declined";
  if (match.status === "cancelled") headline = "Challenge cancelled";
  if (match.status === "finished") headline = match.is_draw ? "It's a draw" : match.winners.includes(userId) ? "You win! 🏆" : `${match.winners.map(name).join(" & ")} won`;

  return <>
    {header}
    <ul className="game-players">
      {match.players.map((id, seat) => <li key={id} className={`${match.status === "active" && match.turn === seat ? "is-turn" : ""} ${out.includes(seat) ? "is-out" : ""}`}
        style={{ ["--seat" as string]: api.SEAT_COLOURS[seat] }}>
        <button type="button" onClick={() => onOpenPlayer(id)}>
          <PlayerAvatar member={members[id]} colour={api.SEAT_COLOURS[seat]} />
          <span>{name(id)}</span>
          <small>{match.status === "pending" ? (match.accepted.includes(id) ? "Ready" : "Invited")
            : match.game_id === "tic-tac-toe" ? (seat === 0 ? "✕" : "○")
            : score(seat) ?? `Player ${seat + 1}`}</small>
        </button>
      </li>)}
    </ul>
    <p className={`game-status ${myTurn ? "is-you" : ""} ${match.status === "finished" && match.winners.includes(userId) ? "is-win" : ""}`} role="status">
      {headline}
      {match.end_reason === "resigned" ? <small>By resignation</small> : match.end_reason === "timeout" ? <small>On time</small> : null}
    </p>
    {error && <p className="games-error" role="alert">{error}</p>}
    {(match.status === "active" || match.status === "finished") &&
      <GameBoard match={match} canPlay={myTurn && !busy} onMove={move => void act(() => api.playMove(match, move))} />}
    <p className="game-rules">{api.gameById(match.game_id)?.rules}</p>
    <div className="game-actions">
      {match.status === "pending" && !match.accepted.includes(userId) && <>
        <button type="button" className="games-primary" disabled={busy} onClick={() => void act(() => api.respond(match.id, true))}>Accept</button>
        <button type="button" disabled={busy} onClick={() => void act(() => api.respond(match.id, false))}>Decline</button>
      </>}
      {match.status === "pending" && match.host_id === userId &&
        <button type="button" disabled={busy} onClick={() => void act(() => api.cancelChallenge(match.id))}>Cancel challenge</button>}
      {stale && <button type="button" className="games-primary" disabled={busy} onClick={() => void act(() => api.claimTimeout(match.id))}>Claim turn (idle 3 days)</button>}
      {match.status === "active" && !out.includes(mySeat) && (confirmResign
        ? <><button type="button" className="games-danger" disabled={busy} onClick={() => { setConfirmResign(false); void act(() => api.resign(match.id)); }}>Yes, resign</button>
            <button type="button" onClick={() => setConfirmResign(false)}>Keep playing</button></>
        : <button type="button" onClick={() => setConfirmResign(true)}>Resign</button>)}
      {match.status === "finished" && <button type="button" className="games-primary" disabled={busy} onClick={() => void act(async () => {
        onOpenMatch(await api.challenge(match.game_id, match.players.filter(id => id !== userId)));
      })}>Rematch</button>}
    </div>
  </>;
}
