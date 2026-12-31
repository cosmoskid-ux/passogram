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
    const escaped = query.trim().replace(/[^\p{L}\p{N}\s-]/gu, " ").replace(/\s+/g, " ").trim();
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
  contentId: string,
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


function getSubmissionObjectPath(url: string, bucket: string) {
  const marker = `/object/public/${bucket}/`;
  const index = url.indexOf(marker);
  if (index < 0) throw new Error("The stored music upload path is invalid.");
  return decodeURIComponent(url.slice(index + marker.length).split("?")[0]);
}

export async function isPassogramMusicAdmin() {
  const { data, error } = await supabase.rpc("is_sticker_moderator");
  if (error) throw error;
  return data === true;
}

export type PendingMusicReview = {
  id: string;
  title: string;
  artist_name: string;
  duration_seconds: number;
  audio_url: string;
  artwork_url: string | null;
  license_name: string;
  license_url: string;
  permitted_territories: string[];
  attribution_text: string;
  created_at: string;
};

export async function getPendingMusicReviews(): Promise<PendingMusicReview[]> {
  if (!(await isPassogramMusicAdmin())) {
    throw new Error("You are not authorized to review music submissions.");
  }
  const { data, error } = await supabase
    .from("music_tracks")
    .select("id,title,artist_name,duration_seconds,audio_url,artwork_url,license_name,license_url,permitted_territories,attribution_text,created_at")
    .eq("status", "pending")
    .order("created_at", { ascending: true })
    .limit(100);
  if (error) throw error;
  const tracks = (data ?? []) as PendingMusicReview[];
  return Promise.all(tracks.map(async track => {
    const audioPath = getSubmissionObjectPath(track.audio_url, "passogram-music-submissions");
    const { data: signed, error: signedError } = await supabase.storage
      .from("passogram-music-submissions").createSignedUrl(audioPath, 15 * 60);
    if (signedError || !signed?.signedUrl) throw signedError ?? new Error("Could not prepare the private review preview.");
    return { ...track, audio_url: signed.signedUrl };
  }));
}

export async function reviewMusicSubmission(trackId: string, decision: "approved" | "rejected", note = "") {
  if (!(await isPassogramMusicAdmin())) {
    throw new Error("You are not authorized to review music submissions.");
  }
  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError) throw authError;
  const user = auth.user;
  if (!user) throw new Error("Sign in to review music submissions.");
  const { data: track, error: trackError } = await supabase.from("music_tracks")
    .select("id,audio_url,artwork_url,status")
    .eq("id", trackId).eq("status", "pending").single();
  if (trackError || !track) throw trackError ?? new Error("This submission is no longer pending.");

  if (decision === "rejected") {
    const { error } = await supabase.from("music_tracks").update({
      status: "rejected", moderation_note: note.trim() || null,
      reviewed_by: user.id, reviewed_at: new Date().toISOString(), updated_at: new Date().toISOString()
    }).eq("id", trackId).eq("status", "pending");
    if (error) throw error;
    const rejectedPaths = [getSubmissionObjectPath(track.audio_url, "passogram-music-submissions")];
    if (track.artwork_url) rejectedPaths.push(getSubmissionObjectPath(track.artwork_url, "passogram-music-submissions"));
    const { error: cleanupError } = await supabase.storage.from("passogram-music-submissions").remove(rejectedPaths);
    if (cleanupError) console.warn("Rejected music was recorded, but private upload cleanup needs retry:", cleanupError);
    return;
  }

  const audioPath = getSubmissionObjectPath(track.audio_url, "passogram-music-submissions");
  const { data: audioBlob, error: audioDownloadError } = await supabase.storage
    .from("passogram-music-submissions").download(audioPath);
  if (audioDownloadError || !audioBlob) throw audioDownloadError ?? new Error("Could not read the original audio.");
  const extension = audioPath.split(".").pop()?.toLowerCase().replace(/[^a-z0-9]/g, "") || "audio";
  const publishedAudioPath = `${trackId}/original.${extension}`;
  const { error: audioUploadError } = await supabase.storage.from("passogram-music-library")
    .upload(publishedAudioPath, audioBlob, { contentType: audioBlob.type || "application/octet-stream", upsert: false });
  if (audioUploadError) throw audioUploadError;

  let publishedArtworkPath: string | null = null;
  try {
    let artworkUrl: string | null = null;
    if (track.artwork_url) {
      const artworkPath = getSubmissionObjectPath(track.artwork_url, "passogram-music-submissions");
      const { data: artworkBlob, error: artworkDownloadError } = await supabase.storage
        .from("passogram-music-submissions").download(artworkPath);
      if (artworkDownloadError || !artworkBlob) throw artworkDownloadError ?? new Error("Could not read the submitted artwork.");
      const artworkExtension = artworkPath.split(".").pop()?.toLowerCase().replace(/[^a-z0-9]/g, "") || "image";
      publishedArtworkPath = `${trackId}/artwork.${artworkExtension}`;
      const { error: artworkUploadError } = await supabase.storage.from("passogram-music-library")
        .upload(publishedArtworkPath, artworkBlob, { contentType: artworkBlob.type || "application/octet-stream", upsert: false });
      if (artworkUploadError) throw artworkUploadError;
      artworkUrl = supabase.storage.from("passogram-music-library").getPublicUrl(publishedArtworkPath).data.publicUrl;
    }
    const audioUrl = supabase.storage.from("passogram-music-library").getPublicUrl(publishedAudioPath).data.publicUrl;
    const { error: updateError } = await supabase.from("music_tracks").update({
      status: "approved", audio_url: audioUrl, artwork_url: artworkUrl,
      moderation_note: note.trim() || null, reviewed_by: user.id,
      reviewed_at: new Date().toISOString(), updated_at: new Date().toISOString()
    }).eq("id", trackId).eq("status", "pending");
    if (updateError) throw updateError;
    const privatePaths = [audioPath];
    if (track.artwork_url) privatePaths.push(getSubmissionObjectPath(track.artwork_url, "passogram-music-submissions"));
    const { error: cleanupError } = await supabase.storage.from("passogram-music-submissions").remove(privatePaths);
    if (cleanupError) console.warn("Approved music was published, but private upload cleanup needs retry:", cleanupError);
  } catch (error) {
    const cleanup = [publishedAudioPath, ...(publishedArtworkPath ? [publishedArtworkPath] : [])];
    await supabase.storage.from("passogram-music-library").remove(cleanup);
    throw error;
  }
}

export async function getApprovedMusicTrackById(trackId: string, surface: PassogramMusicSurface) {
  const { data, error } = await supabase.from("music_tracks")
    .select("id,title,artist_name,duration_seconds,audio_url,preview_url,artwork_url,attribution_text,license_name,license_url,permitted_uses")
    .eq("id", trackId).eq("status", "approved").single();
  if (error) throw error;
  const track = data as MusicTrack;
  if (!track.permitted_uses.includes(surface)) throw new Error("This track is no longer licensed for this content type.");
  return track;
}

export type ArtistMusicSubmissionRecord = {
  id: string;
  title: string;
  artist_name: string;
  status: "pending" | "approved" | "rejected" | "withdrawn";
  moderation_note: string | null;
  created_at: string;
  reviewed_at: string | null;
};

export async function listMyMusicSubmissions(): Promise<ArtistMusicSubmissionRecord[]> {
  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError) throw authError;
  if (!auth.user) throw new Error("Sign in to view your music submissions.");
  const { data, error } = await supabase.from("music_tracks")
    .select("id,title,artist_name,status,moderation_note,created_at,reviewed_at")
    .eq("artist_id", auth.user.id)
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) throw error;
  return (data ?? []) as ArtistMusicSubmissionRecord[];
}
