import { supabase } from "../lib/supabase";

export type GameId = "tic-tac-toe" | "connect-four" | "reversi" | "dots-and-boxes";

// Add a new game here, in boards.tsx and in the games migration functions.
export const GAMES: Array<{ id: GameId; name: string; tagline: string; rules: string; icon: string; max: number; hue: string }> = [
  { id: "tic-tac-toe", name: "Tic-Tac-Toe", tagline: "Three in a row", rules: "Take turns. The first to line up three wins.", icon: "✕○", max: 2, hue: "#8060d5" },
  { id: "connect-four", name: "Connect Four", tagline: "Drop, stack, connect", rules: "Drop discs into columns. Line up four to win.", icon: "●●", max: 2, hue: "#d9746c" },
  { id: "reversi", name: "Reversi", tagline: "Flip the board", rules: "Trap your rival's discs to flip them. Most discs wins.", icon: "◐", max: 2, hue: "#2f9e7a" },
  { id: "dots-and-boxes", name: "Dots & Boxes", tagline: "2 to 4 players", rules: "Draw lines. Close a box to score it and play again.", icon: "▣", max: 4, hue: "#d9b45f" }
];
export const gameById = (id: string) => GAMES.find(game => game.id === id);

export const SEAT_COLOURS = ["#a98bff", "#f0c56a", "#4fd1b5", "#ff8a8a"];

export const ACHIEVEMENTS: Record<string, { name: string; detail: string; icon: string }> = {
  first_game: { name: "First Move", detail: "Finish your first game", icon: "🎮" },
  first_win: { name: "First Victory", detail: "Win a game", icon: "🏆" },
  streak_3: { name: "On Fire", detail: "Win 3 in a row in one game", icon: "🔥" },
  streak_5: { name: "Unstoppable", detail: "Win 5 in a row in one game", icon: "⚡" },
  games_10: { name: "Regular", detail: "Finish 10 games", icon: "🎯" },
  wins_25: { name: "Champion", detail: "Win 25 games", icon: "👑" },
  all_rounder: { name: "All-Rounder", detail: "Win at 3 different games", icon: "🌟" },
  group_champion: { name: "Group Champion", detail: "Win a game with 3 or more players", icon: "🥇" }
};

export type GameState = { board?: number[]; h?: number[]; v?: number[]; boxes?: number[]; out?: number[]; last?: number | string };
export type Match = {
  id: string; game_id: GameId; host_id: string; players: string[]; accepted: string[];
  status: "pending" | "active" | "finished" | "declined" | "cancelled";
  state: GameState; turn: number; winners: string[]; is_draw: boolean;
  end_reason: "played" | "resigned" | "timeout" | null; version: number;
  created_at: string; updated_at: string; turn_started_at: string | null; finished_at: string | null;
};
export type Stats = { user_id: string; game_id: GameId; played: number; wins: number; losses: number; draws: number; rating: number; streak: number; best_streak: number };
export type Member = { id: string; username: string | null; full_name: string | null; avatar_url: string | null };

export const memberName = (member?: Member) => member?.full_name || member?.username || "Passogram member";

export async function currentUserId() {
  const { data } = await supabase.auth.getSession();
  return data.session?.user.id ?? null;
}

async function unwrap<T>(query: PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T> {
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return data as T;
}

export async function loadMatches(): Promise<Match[]> {
  const [open, done] = await Promise.all([
    unwrap<Match[]>(supabase.from("passogram_game_matches").select("*").in("status", ["pending", "active"]).order("updated_at", { ascending: false }).limit(100)),
    unwrap<Match[]>(supabase.from("passogram_game_matches").select("*").eq("status", "finished").order("updated_at", { ascending: false }).limit(50))
  ]);
  return [...open, ...done];
}
export const loadMatch = (id: string) =>
  unwrap<Match | null>(supabase.from("passogram_game_matches").select("*").eq("id", id).maybeSingle());

export async function loadMembers(ids: string[]): Promise<Record<string, Member>> {
  if (!ids.length) return {};
  const rows = await unwrap<Member[]>(supabase.from("profiles").select("id,username,full_name,avatar_url").in("id", [...new Set(ids)]));
  return Object.fromEntries(rows.map(row => [row.id, row]));
}

/** People you follow and people who follow you. */
export async function loadFriends(userId: string): Promise<Member[]> {
  const [following, followers] = await Promise.all([
    unwrap<Array<{ following_id: string }>>(supabase.from("follows").select("following_id").eq("follower_id", userId).limit(500)),
    unwrap<Array<{ follower_id: string }>>(supabase.from("follows").select("follower_id").eq("following_id", userId).limit(500))
  ]);
  const ids = [...following.map(row => row.following_id), ...followers.map(row => row.follower_id)];
  return Object.values(await loadMembers(ids)).sort((a, b) => memberName(a).localeCompare(memberName(b)));
}

export async function searchMembers(term: string, userId: string): Promise<Member[]> {
  const safe = term.toLowerCase().replace(/[^a-z0-9._]/g, "");
  if (safe.length < 2) return [];
  return unwrap<Member[]>(supabase.from("profiles").select("id,username,full_name,avatar_url")
    .ilike("username", `%${safe.replace(/_/g, "\\_")}%`).neq("id", userId).limit(20));
}

export const loadRankings = (gameId: GameId, onlyIds?: string[]) => {
  let query = supabase.from("passogram_game_stats").select("*").eq("game_id", gameId);
  if (onlyIds) query = query.in("user_id", onlyIds);
  return unwrap<Stats[]>(query.order("rating", { ascending: false }).order("wins", { ascending: false }).limit(50));
};
export const loadStats = (userId: string) =>
  unwrap<Stats[]>(supabase.from("passogram_game_stats").select("*").eq("user_id", userId));
export const loadAchievements = (userId: string) =>
  unwrap<Array<{ code: string; earned_at: string }>>(supabase.from("passogram_game_achievements").select("code,earned_at").eq("user_id", userId));

export const challenge = (game: GameId, opponents: string[]) =>
  unwrap<string>(supabase.rpc("passogram_game_challenge", { p_game: game, p_opponents: opponents }));
export const respond = (id: string, accept: boolean) =>
  unwrap<null>(supabase.rpc("passogram_game_respond", { p_match: id, p_accept: accept }));
export const cancelChallenge = (id: string) => unwrap<null>(supabase.rpc("passogram_game_cancel", { p_match: id }));
export const playMove = (match: Match, move: object) =>
  unwrap<null>(supabase.rpc("passogram_game_move", { p_match: match.id, p_move: move, p_version: match.version }));
export const resign = (id: string) => unwrap<null>(supabase.rpc("passogram_game_resign", { p_match: id }));
export const claimTimeout = (id: string) => unwrap<null>(supabase.rpc("passogram_game_claim_timeout", { p_match: id }));

/** Calls onChange whenever one of the signed-in player's matches changes. */
export function watchMatches(onChange: () => void) {
  const channel = supabase.channel(`passogram-games:${crypto.randomUUID()}`)
    .on("postgres_changes", { event: "*", schema: "public", table: "passogram_game_matches" }, onChange)
    .subscribe();
  // Fallback for phones that drop the realtime socket in the background.
  const timer = window.setInterval(() => { if (document.visibilityState === "visible") onChange(); }, 10000);
  document.addEventListener("visibilitychange", onChange);
  return () => {
    window.clearInterval(timer);
    document.removeEventListener("visibilitychange", onChange);
    void supabase.removeChannel(channel);
  };
}

/** Squares a Reversi player may use. Mirrors the database rule, for hints only. */
export function reversiMoves(board: number[], value: number): number[] {
  return board.map((_, cell) => cell).filter(cell => {
    if (board[cell]) return false;
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
      if (!dr && !dc) continue;
      let r = Math.floor(cell / 8) + dr, c = (cell % 8) + dc, seen = 0;
      while (r >= 0 && r < 8 && c >= 0 && c < 8 && board[r * 8 + c]) {
        if (board[r * 8 + c] === value) { if (seen) return true; break; }
        seen++; r += dr; c += dc;
      }
    }
    return false;
  });
}
