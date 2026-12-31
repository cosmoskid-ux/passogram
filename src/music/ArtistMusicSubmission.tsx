import { useCallback, useEffect, useState } from "react";
import { Music2, UploadCloud } from "lucide-react";
import { listMyMusicSubmissions, submitArtistTrack } from "./musicCatalog";
import "./music-picker.css";

const MAX_AUDIO_BYTES = 30 * 1024 * 1024;

export function ArtistMusicSubmission() {
  const [title, setTitle] = useState("");
  const [artistName, setArtistName] = useState("");
  const [licenseName, setLicenseName] = useState("");
  const [licenseUrl, setLicenseUrl] = useState("");
  const [territories, setTerritories] = useState("Worldwide");
  const [attribution, setAttribution] = useState("");
  const [audio, setAudio] = useState<File | null>(null);
  const [artwork, setArtwork] = useState<File | null>(null);
  const [duration, setDuration] = useState(0);
  const [rightsConfirmed, setRightsConfirmed] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState("");
  const [mySubmissions, setMySubmissions] = useState<Awaited<ReturnType<typeof listMyMusicSubmissions>>>([]);
  const [loadingSubmissions, setLoadingSubmissions] = useState(true);

  const refreshSubmissions = useCallback(async () => {
    setLoadingSubmissions(true);
    try { setMySubmissions(await listMyMusicSubmissions()); }
    catch (error) { console.warn("Artist submission history could not load:", error); }
    finally { setLoadingSubmissions(false); }
  }, []);

  useEffect(() => { void refreshSubmissions(); }, [refreshSubmissions]);

  const chooseAudio = (file?: File) => {
    setAudio(null); setDuration(0);
    if (!file) return;
    if (file.size > MAX_AUDIO_BYTES) { setMessage("Audio must be 30 MB or smaller."); return; }
    // Android document providers sometimes return an empty or generic MIME type
    // for valid audio files, so use the filename extension as a safe fallback.
    const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
    const supportedExtensions = new Set(["mp3", "m4a", "aac", "wav", "ogg", "oga", "opus", "flac", "webm"]);
    if (!file.type.startsWith("audio/") && !supportedExtensions.has(extension)) {
      setMessage("Choose an MP3, M4A, AAC, WAV, OGG, Opus, FLAC or WebM audio file.");
      return;
    }
    const objectUrl = URL.createObjectURL(file);
    const probe = document.createElement("audio");
    probe.preload = "metadata";
    const cleanup = () => {
      probe.removeAttribute("src");
      probe.load();
      URL.revokeObjectURL(objectUrl);
    };
    probe.onloadedmetadata = () => {
      const trackDuration = probe.duration;
      cleanup();
      if (!Number.isFinite(trackDuration) || trackDuration <= 0 || trackDuration > 3600) {
        setMessage("Track duration must be between 1 second and 60 minutes. If this is a valid file, try exporting it as MP3 or M4A.");
        return;
      }
      setDuration(Math.ceil(trackDuration));
      setAudio(file);
      setMessage("");
    };
    probe.onerror = () => {
      cleanup();
      setMessage("Chrome couldn't read this audio format. Try an MP3 or M4A file.");
    };
    probe.src = objectUrl;
    probe.load();
  };

  const chooseArtwork = (file?: File) => {
    setArtwork(null);
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      setMessage("Cover artwork must be JPG, PNG or WebP.");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setMessage("Cover artwork must be 5 MB or smaller.");
      return;
    }
    setArtwork(file);
    setMessage("");
  };

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setMessage("");
    if (!audio || !duration) { setMessage("Choose an audio file before submitting."); return; }
    if (!rightsConfirmed) { setMessage("Please confirm that you have the rights to license this track."); return; }
    if (!territories.split(",").map(value => value.trim()).filter(Boolean).length) {
      setMessage("List at least one permitted territory.");
      return;
    }
    setSubmitting(true);
    try {
      await submitArtistTrack({
        title, artistName, durationSeconds: duration, licenseName, licenseUrl,
        permittedTerritories: territories.split(",").map(value => value.trim().toLowerCase()).filter(Boolean),
        attributionText: attribution, audioFile: audio, artworkFile: artwork
      });
      setMessage("Submission received. Your track is pending Passogram's rights review and won't appear in the music library until approved.");
      setTitle(""); setArtistName(""); setLicenseName(""); setLicenseUrl("");
      setTerritories("Worldwide"); setAttribution(""); setAudio(null); setArtwork(null); setDuration(0); setRightsConfirmed(false);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Music submission failed. Please try again.");
    } finally { setSubmitting(false); }
  };

  return (
    <form className="passogram-music-picker passogram-artist-form" onSubmit={submit}>
      <header className="passogram-music-header">
        <div><span>PASSOGRAM ARTIST PROGRAM</span><h2>Submit your music</h2></div><Music2 size={25}/>
      </header>
      <p className="passogram-artist-intro">Share an original track with the Passogram community. Every submission is reviewed before it can be used in published content.</p>
      <label className="passogram-artist-field">Track title<input required maxLength={120} value={title} onChange={e=>setTitle(e.target.value)} placeholder="Track name"/></label>
      <label className="passogram-artist-field">Artist name<input required maxLength={120} value={artistName} onChange={e=>setArtistName(e.target.value)} placeholder="Your artist or stage name"/></label>
      <label className="passogram-artist-field">Audio file <span>Supported audio · up to 30 MB</span><input required type="file" accept="audio/*" onChange={e=>chooseAudio(e.currentTarget.files?.[0])}/>{audio && <small>{audio.name} · {Math.floor(duration/60)}:{String(duration%60).padStart(2,"0")}</small>}</label>
      <label className="passogram-artist-field">Cover artwork <span>Optional · JPG, PNG or WebP, up to 5 MB</span><input type="file" accept="image/jpeg,image/png,image/webp" onChange={e=>chooseArtwork(e.currentTarget.files?.[0])}/>{artwork && <small>{artwork.name}</small>}</label>
      <label className="passogram-artist-field">Licence name<input required maxLength={120} value={licenseName} onChange={e=>setLicenseName(e.target.value)} placeholder="Direct licence granted to Passogram"/></label>
      <label className="passogram-artist-field">Licence document URL<input required type="url" value={licenseUrl} onChange={e=>setLicenseUrl(e.target.value)} placeholder="https://…"/></label>
      <label className="passogram-artist-field">Permitted territories <span>For launch, tracks must be licensed worldwide. Regional-only licences can be supported after territory restrictions are built.</span><input required value={territories} onChange={e=>setTerritories(e.target.value)} placeholder="Worldwide"/></label>
      <label className="passogram-artist-field">Required attribution<input required maxLength={240} value={attribution} onChange={e=>setAttribution(e.target.value)} placeholder="Credit text Passogram should display"/></label>
      <label className="passogram-artist-consent"><input type="checkbox" checked={rightsConfirmed} onChange={e=>setRightsConfirmed(e.target.checked)}/><span>I own or control the necessary rights and have authority to grant Passogram permission to host, stream, and let users synchronize this track with Thoughts, Reels, Posts, Spotlight, Moments and the Passogram Editor in the territories listed above. I have disclosed any co-writers, samples, performers, publishers or other rights holders whose permission is required.</span></label>
      <button className="passogram-artist-submit" type="submit" disabled={submitting || !rightsConfirmed}>{submitting ? "Submitting…" : <><UploadCloud size={17}/> Submit for review</>}</button>
      {message && <p className="passogram-music-message" role="status">{message}</p>}
      <section className="passogram-artist-submissions" aria-label="Your music submissions">
        <header><strong>My submissions</strong><span>{mySubmissions.length}</span></header>
        {loadingSubmissions ? <p className="passogram-music-message">Loading your submissions…</p> :
          mySubmissions.length === 0 ? <p className="passogram-music-message">Your submitted tracks will appear here.</p> :
          mySubmissions.map(item => <article key={item.id}>
            <div><strong>{item.title}</strong><small>{item.artist_name} · {new Date(item.created_at).toLocaleDateString()}</small>{item.moderation_note && <small>{item.moderation_note}</small>}</div>
            <span className={`passogram-submission-status is-${item.status}`}>{item.status}</span>
          </article>)
        }
      </section>
    </form>
  );
}
