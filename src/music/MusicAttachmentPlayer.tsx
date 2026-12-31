import { useEffect, useRef, useState } from "react";
import { Music2 } from "lucide-react";
import { supabase } from "../lib/supabase";
import type { PassogramMusicSurface } from "./musicCatalog";
import "./music-picker.css";

type AttachedTrack = {
  id: string;
  title: string;
  artist_name: string;
  audio_url: string;
  attribution_text: string;
  start_seconds: number;
  end_seconds: number;
  music_volume: number;
};

export function MusicAttachmentPlayer({ surface, contentId }: { surface: PassogramMusicSurface; contentId: string }) {
  const [track, setTrack] = useState<AttachedTrack | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    let active = true;
    setTrack(null);
    setError("");
    setLoading(true);
    void (async () => {
      try {
        const { data: attachment, error: attachmentError } = await supabase
          .from("music_attachments")
          .select("track_id,start_seconds,end_seconds,music_volume")
          .eq("content_type", surface)
          .eq("content_id", contentId)
          .maybeSingle();
        if (attachmentError) throw attachmentError;
        if (!attachment) return;
        const { data: source, error: trackError } = await supabase
          .from("music_tracks")
          .select("id,title,artist_name,audio_url,attribution_text,status")
          .eq("id", attachment.track_id)
          .eq("status", "approved")
          .maybeSingle();
        if (trackError) throw trackError;
        if (!source) return;
        if (active) setTrack({ ...source, start_seconds: attachment.start_seconds, end_seconds: attachment.end_seconds, music_volume: attachment.music_volume });
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : "Soundtrack information couldn't load.");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
      audioRef.current?.pause();
      audioRef.current = null;
    };
  }, [surface, contentId]);

  if (loading || !track) return error ? <p className="passogram-attached-music-error" role="status">{error}</p> : null;

  return (
    <div className="passogram-attached-music">
      <span className="passogram-attached-music-icon"><Music2 size={16}/></span>
      <div className="passogram-attached-music-copy"><strong>{track.title}</strong><small>{track.artist_name} · Licensed soundtrack</small></div>
      <audio
        ref={audioRef}
        controls
        preload="none"
        src={track.audio_url}
        aria-label={`Play ${track.title} by ${track.artist_name}`}
        onLoadedMetadata={event => {
          const audio = event.currentTarget;
          audio.volume = Math.max(0, Math.min(1, track.music_volume));
          audio.currentTime = Math.min(track.start_seconds, Math.max(0, audio.duration - 0.1));
        }}
        onTimeUpdate={event => {
          const audio = event.currentTarget;
          if (audio.currentTime >= track.end_seconds) {
            audio.pause();
            audio.currentTime = track.start_seconds;
          }
        }}
      />
      <small className="passogram-attached-music-credit">{track.attribution_text}</small>
    </div>
  );
}
