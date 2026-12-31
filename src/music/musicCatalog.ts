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


export type MusicSubmission = {
  title: string;
  artistName: string;
  durationSeconds: number;
  licenseName: string;
  licenseUrl: string;
  permittedTerritories: string[];
  attributionText: string;
  audioFile: File;
  artworkFile?: File | null;
};

export async function submitArtistTrack(submission: MusicSubmission) {
  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError) throw authError;
  if (!auth.user) throw new Error("Sign in to submit music.");

  const userId = auth.user.id;
  const safeAudioName = submission.audioFile.name.replace(/[^a-zA-Z0-9._-]/g, "_");
  const audioPath = `${userId}/${crypto.randomUUID()}-${safeAudioName}`;
  const { error: uploadError } = await supabase.storage
    .from("passogram-music-submissions")
    .upload(audioPath, submission.audioFile, { contentType: submission.audioFile.type, upsert: false });
  if (uploadError) throw uploadError;

  let artworkUrl: string | null = null;
  if (submission.artworkFile) {
    const safeArtworkName = submission.artworkFile.name.replace(/[^a-zA-Z0-9._-]/g, "_");
    const artworkPath = `${userId}/art-${crypto.randomUUID()}-${safeArtworkName}`;
    const { error: artworkError } = await supabase.storage
      .from("passogram-music-submissions")
      .upload(artworkPath, submission.artworkFile, { contentType: submission.artworkFile.type, upsert: false });
    if (artworkError) {
      await supabase.storage.from("passogram-music-submissions").remove([audioPath]);
      throw artworkError;
    }
    artworkUrl = supabase.storage.from("passogram-music-submissions").getPublicUrl(artworkPath).data.publicUrl;
  }

  const audioUrl = supabase.storage.from("passogram-music-submissions").getPublicUrl(audioPath).data.publicUrl;
  const { error } = await supabase.from("music_tracks").insert({
    artist_id: userId,
    title: submission.title.trim(),
    artist_name: submission.artistName.trim(),
    duration_seconds: submission.durationSeconds,
    audio_url: audioUrl,
    artwork_url: artworkUrl,
    license_name: submission.licenseName.trim(),
    license_url: submission.licenseUrl.trim(),
    rights_confirmation: true,
    permitted_uses: ["thoughts","reels","posts","spotlight","moments","editor"],
    permitted_territories: submission.permittedTerritories,
    attribution_text: submission.attributionText.trim(),
    status: "pending"
  });
  if (error) {
    await supabase.storage.from("passogram-music-submissions").remove([audioPath]);
    if (artworkUrl) {
      const artworkPath = artworkUrl.split("/passogram-music-submissions/")[1];
      if (artworkPath) await supabase.storage.from("passogram-music-submissions").remove([decodeURIComponent(artworkPath)]);
    }
    throw error;
  }
}


export async function getPendingMusicReviews() {
  const { data: auth } = await supabase.auth.getUser();
  const role = auth.user?.app_metadata?.role;
  const isAdmin = role === "admin" || role === "super_admin" || auth.user?.app_metadata?.is_admin === true;
  if (!isAdmin) throw new Error("You are not authorized to review music submissions.");
  const { data, error } = await supabase
    .from("music_tracks")
    .select("id,title,artist_name,duration_seconds,audio_url,license_name,license_url,permitted_territories,attribution_text,created_at")
    .eq("status", "pending")
    .order("created_at", { ascending: true })
    .limit(100);
  if (error) throw error;
  return data ?? [];
}

export async function reviewMusicSubmission(trackId: string, decision: "approved" | "rejected", note = "") {
  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError) throw authError;
  const user = auth.user;
  const role = user?.app_metadata?.role;
  if (!user || !(role === "admin" || role === "super_admin" || user.app_metadata?.is_admin === true)) {
    throw new Error("You are not authorized to review music submissions.");
  }
  const { error } = await supabase.from("music_tracks").update({
    status: decision,
    moderation_note: note.trim() || null,
    reviewed_by: user.id,
    reviewed_at: new Date().toISOString(),
    updated_at: new Date().toISOString()
  }).eq("id", trackId).eq("status", "pending");
  if (error) throw error;
}
