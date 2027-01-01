import { useEffect, useState } from "react";
import { Gamepad2 } from "lucide-react";
import * as api from "./api";
import "./games.css";

export const GAME_INVITE_PREFIX = "[[PASSOGRAM_GAME_INVITE]]";

export function decodeGameInvite(body: string): { matchId: string; gameId: string; label: string } | null {
  if (!body.startsWith(GAME_INVITE_PREFIX)) return null;
  try {
    const payload = JSON.parse(body.slice(GAME_INVITE_PREFIX.length)) as { matchId?: unknown; gameId?: unknown };
    if (typeof payload.matchId !== "string" || !/^[0-9a-f-]{36}$/i.test(payload.matchId) || typeof payload.gameId !== "string") return null;
    return { matchId: payload.matchId, gameId: payload.gameId, label: `🎮 Game invitation: ${api.gameById(payload.gameId)?.name ?? "Passogram Games"}` };
  } catch { return null; }
}

export const openGame = (matchId: string) => window.dispatchEvent(new CustomEvent("passogram-open-game", { detail: matchId }));

export function GameInviteCard({ matchId, gameId }: { matchId: string; gameId: string }) {
  const [status, setStatus] = useState("");
  useEffect(() => {
    let active = true;
    void api.loadMatch(matchId).then(match => {
      if (!active) return;
      setStatus(!match ? "No longer available" : ({ pending: "Waiting to start", active: "In play", finished: "Finished", declined: "Declined", cancelled: "Cancelled" })[match.status]);
    }).catch(() => undefined);
    return () => { active = false; };
  }, [matchId]);
  return <button type="button" className="game-invite-card" onClick={() => openGame(matchId)}>
    <Gamepad2 size={22} />
    <span><b>{api.gameById(gameId)?.name ?? "Passogram Games"}</b><small>{status || "Game invitation"}</small></span>
    <em>Open</em>
  </button>;
}
