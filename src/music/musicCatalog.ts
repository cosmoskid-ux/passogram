import { supabase } from "../lib/supabase";

export type PassogramMusicSurface =
  | "thoughts" | "reels" | "posts" | "spotlight" | "moments" | "editor";

export type MusicTrack = {
  id: string;
  title: string;
  artist_name: string;
  duration_seconds: number;
  audio_url: string;
  preview_url: string | null;
  artwork_url: string | null;
  attribution_text: string;
  license_name: string;
  license_url: string;
  permitted_uses: PassogramMusicSurface[];
};

export type MusicAttachmentDraft = {
  trackId: string;
  startSeconds: number;
  endSeconds: number;
  musicVolume: number;
};

export async function searchApprovedMusic(query = "", surface?: PassogramMusicSurface) {
  let request = supabase
    .from("music_tracks")
    .select("id,title,artist_name,duration_seconds,audio_url,preview_url,artwork_url,attribution_text,license_name,license_url,permitted_uses")
    .eq("status", "approved")
    .order("created_at", { ascending: false })
    .limit(60);

  if (query.trim()) {
    const escaped = query.trim().replace(/[,%_]/g, " ");
    request = request.or(`title.ilike.%${escaped}%,artist_name.ilike.%${escaped}%`);
  }

  const { data, error } = await request;
  if (error) throw error;

  return ((data ?? []) as MusicTrack[]).filter(track =>
    !surface || track.permitted_uses.includes(surface)
  );
}

export async function saveMusicAttachment(
  surface: PassogramMusicSurface,
  contentId: string | null,
  draft: MusicAttachmentDraft
) {
  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError) throw userError;
  if (!userData.user) throw new Error("Sign in to add music to your content.");

  const { data, error } = await supabase
    .from("music_attachments")
    .insert({
      user_id: userData.user.id,
      track_id: draft.trackId,
      content_type: surface,
      content_id: contentId,
      start_seconds: draft.startSeconds,
      end_seconds: draft.endSeconds,
      music_volume: Math.max(0, Math.min(1, draft.musicVolume))
    })
    .select("id")
    .single();

  if (error) throw error;
  return data.id as string;
}
