import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Music2, Pause, Play, Search, X } from "lucide-react";
import { searchApprovedMusic, type MusicTrack, type PassogramMusicSurface } from "./musicCatalog";
import "./music-picker.css";

type Props = {
  surface: PassogramMusicSurface;
  selectedTrackId?: string | null;
  onSelect: (track: MusicTrack | null) => void;
  onClose?: () => void;
};

export function MusicPicker({ surface, selectedTrackId, onSelect, onClose }: Props) {
  const [query, setQuery] = useState("");
  const [tracks, setTracks] = useState<MusicTrack[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [playingId, setPlayingId] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    searchApprovedMusic(query, surface)
      .then(items => { if (active) setTracks(items); })
      .catch(() => { if (active) setError("Music catalogue is not ready yet. Please try again later."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [query, surface]);

  useEffect(() => () => {
    audioRef.current?.pause();
    audioRef.current = null;
  }, []);

  const selected = useMemo(() => tracks.find(track => track.id === selectedTrackId) ?? null, [tracks, selectedTrackId]);

  const togglePreview = (track: MusicTrack) => {
    if (playingId === track.id) {
      audioRef.current?.pause();
      setPlayingId(null);
      return;
    }
    audioRef.current?.pause();
    const audio = new Audio(track.preview_url || track.audio_url);
    audio.preload = "none";
    audioRef.current = audio;
    setPlayingId(track.id);
    audio.onended = () => setPlayingId(null);
    audio.onerror = () => { setPlayingId(null); setError("This preview could not be played."); };
    void audio.play().catch(() => { setPlayingId(null); setError("Tap play again to preview this track."); });
  };

  return (
    <section className="passogram-music-picker" role="dialog" aria-modal="true" aria-label="Passogram Music Studio">
      <header className="passogram-music-header">
        <div><span>PASSOGRAM MUSIC</span><h2>Choose a soundtrack</h2></div>
        {onClose && <button type="button" aria-label="Close music picker" onClick={onClose}><X size={20}/></button>}
      </header>
      <label className="passogram-music-search">
        <Search size={17}/>
        <input value={query} onChange={event => setQuery(event.target.value)} placeholder="Search tracks or artists"/>
      </label>
      <div className="passogram-music-results" aria-live="polite">
        {loading ? <p className="passogram-music-message">Loading licensed music…</p> :
          error ? <p className="passogram-music-message" role="status">{error}</p> :
          tracks.length === 0 ? <div className="passogram-music-empty"><Music2 size={30}/><strong>No approved tracks yet</strong><p>Artist-submitted music will appear here after its usage rights are reviewed.</p></div> :
          tracks.map(track => (
            <article className={selectedTrackId === track.id ? "passogram-track is-selected" : "passogram-track"} key={track.id}>
              {track.artwork_url ? <img src={track.artwork_url} alt="" loading="lazy"/> : <span className="passogram-track-art"><Music2 size={20}/></span>}
              <div className="passogram-track-info"><strong>{track.title}</strong><span>{track.artist_name} · {Math.floor(track.duration_seconds / 60)}:{String(track.duration_seconds % 60).padStart(2, "0")}</span><small>{track.attribution_text}</small></div>
              <button type="button" aria-label={playingId === track.id ? "Pause preview" : "Play preview"} onClick={() => togglePreview(track)}>{playingId === track.id ? <Pause size={18}/> : <Play size={18}/>}</button>
              <button type="button" className="passogram-track-select" onClick={() => onSelect(track)}>{selectedTrackId === track.id ? <Check size={18}/> : "Use"}</button>
            </article>
          ))
        }
      </div>
      {selected && <p className="passogram-music-selected">Selected: {selected.title} · {selected.artist_name}</p>}
    </section>
  );
}
