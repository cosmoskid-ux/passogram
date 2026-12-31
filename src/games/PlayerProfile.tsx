import { useEffect, useState } from "react";
import * as api from "./api";
import { PlayerAvatar } from "./shared";

/** Scores, rankings and achievements for one player. */
export function PlayerProfile({ memberId, onLoaded }: { memberId: string; onLoaded?: (member?: api.Member) => void }) {
  const [data, setData] = useState<{ member?: api.Member; stats: api.Stats[]; earned: Set<string> } | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    setData(null); setFailed(false);
    Promise.all([api.loadMembers([memberId]), api.loadStats(memberId), api.loadAchievements(memberId)])
      .then(([members, stats, achievements]) => {
        if (!active) return;
        setData({ member: members[memberId], stats, earned: new Set(achievements.map(item => item.code)) });
        onLoaded?.(members[memberId]);
      })
      .catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [memberId, onLoaded]);

  if (!data) return <p className="game-empty" role="status">{failed ? "This player profile couldn't be loaded." : "Loading player…"}</p>;
  const total = (key: "played" | "wins") => data.stats.reduce((sum, row) => sum + row[key], 0);

  return <>
    <div className="games-profile-card">
      <PlayerAvatar member={data.member} />
      <strong>{api.memberName(data.member)}</strong>
      <dl>
        <div><dt>Played</dt><dd>{total("played")}</dd></div>
        <div><dt>Wins</dt><dd>{total("wins")}</dd></div>
        <div><dt>Win rate</dt><dd>{total("played") ? Math.round(100 * total("wins") / total("played")) : 0}%</dd></div>
      </dl>
    </div>
    <h2>Scores</h2>
    {data.stats.length ? <ul className="games-list">{data.stats.map(row => <li key={row.game_id}><div className="games-row">
      <span><b>{api.gameById(row.game_id)?.name}</b><small>{row.wins}W · {row.losses}L · {row.draws}D · best streak {row.best_streak}</small></span>
      <strong>{row.rating}</strong>
    </div></li>)}</ul> : <p className="game-empty">No finished games yet.</p>}
    <h2>Achievements</h2>
    <ul className="games-achievements">{Object.entries(api.ACHIEVEMENTS).map(([code, item]) => <li key={code} className={data.earned.has(code) ? "is-earned" : ""}>
      <span aria-hidden="true">{item.icon}</span><b>{item.name}</b><small>{item.detail}</small><em className="games-visually-hidden">{data.earned.has(code) ? "Earned" : "Locked"}</em>
    </li>)}</ul>
  </>;
}
