import { memberName, type Member } from "./api";

export function PlayerAvatar({ member, colour }: { member?: Member; colour?: string }) {
  return <span className="game-avatar" style={colour ? { borderColor: colour } : undefined} aria-hidden="true">
    {member?.avatar_url ? <img src={member.avatar_url} alt="" /> : memberName(member).slice(0, 1).toUpperCase()}
  </span>;
}
