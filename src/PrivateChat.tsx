import { useEffect, useMemo, useRef, useState, type ChangeEvent, type CSSProperties, type FormEvent, type PointerEvent as ReactPointerEvent } from "react";
import { PhotoQuickEditor } from "./PhotoQuickEditor";
import { AsnoMeetUp } from "./AsnoMeetUp";
import { supabase } from "./lib/supabase";
import AgoraRTC, { type IAgoraRTCClient, type IMicrophoneAudioTrack, type IRemoteAudioTrack } from "agora-rtc-sdk-ng";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { StickerLibrary } from "./StickerLibrary";
import {
  ArrowLeft, Phone, Video, Gamepad2, MoreHorizontal, Search, Pin, Image,
  Camera, RefreshCw, Mic, Send, PlusCircle, Play, Pause, Square, RotateCcw,
  ChevronRight, BellOff, Palette, Clock, ShieldCheck, UserRound, X, Check,
  Copy, Forward, Trash2, Reply, Sticker, Smile, Paintbrush, Sparkles,
  Bookmark, Languages, Info, Pencil, ListChecks, Flag, MoreVertical,
  PhoneOff, UserPlus, Volume2, VolumeX, MicOff, Maximize2, Undo2
} from "lucide-react";

export type ChatPerson = {
  userId?: string;
  name: string;
  handle: string;
  initials: string;
  tone: string;
  avatarUrl?: string | null;
  online?: boolean;
  lastActiveAt?: string | null;
  bio?: string;
  displayName?: string;
  joinedDate?: string;
  followers?: string;
  posts?: string;
  gender?: string;
  verified?: boolean;
  mutualConnections?: string;
};

type ChatMessage = {
  id: string;
  text: string;
  thoughtCard?: { content: string; background?: string; textColor?: string; textSize?: string; textAlign?: "left" | "center" | "right"; fontStyle?: string };
  fromMe: boolean;
  time: string;
  imageUrl?: string;
  videoUrl?: string;
  mediaPath?: string;
  mediaIsVideo?: boolean;
  mediaIsAudio?: boolean;
  replyToId?: string;
  kind?: "sticker" | "drawing" | "voice";
  audioUrl?: string;
  duration?: number;
  readAt?: string | null;
  persisted?: boolean;
  gameInvite?: { matchId: string; gameId: string };
};

import { decodeGameInvite, GameInviteCard } from "./games/GameInviteCard";
import { challenge, GAMES, type GameId } from "./games/api";
const GIPHY_MESSAGE_PREFIX = "[[PASSOGRAM_GIPHY]]";
const STICKER_MESSAGE_PREFIX = "[[PASSOGRAM_STICKER]]";
const DIRECT_MEDIA_MESSAGE_PREFIX = "[[PASSOGRAM_DIRECT_MEDIA]]";
const THOUGHT_REPLY_MESSAGE_PREFIX = "[[PASSOGRAM_THOUGHT_REPLY]]";
function decodeChatMessageBody(body: string): { text: string; imageUrl?: string; kind?: "sticker" | "voice"; mediaPath?: string; mediaIsVideo?: boolean; mediaIsAudio?: boolean; duration?: number; thoughtCard?: ChatMessage["thoughtCard"]; gameInvite?: ChatMessage["gameInvite"] } {
  const invite = decodeGameInvite(body);
  if (invite) return { text: invite.label, gameInvite: { matchId: invite.matchId, gameId: invite.gameId } };
  if (body.startsWith(THOUGHT_REPLY_MESSAGE_PREFIX)) {
    try {
      const payload = JSON.parse(body.slice(THOUGHT_REPLY_MESSAGE_PREFIX.length)) as {
        reply?: string;
        thought?: { content?: string; background?: string; textColor?: string; textSize?: string; textAlign?: string; fontStyle?: string };
      };
      if (typeof payload.reply === "string" && payload.thought && typeof payload.thought.content === "string") {
        const reply = payload.reply;
        const thought = payload.thought;
        const safeColor = (value?: string) => value && /^#[0-9a-f]{3,8}$/i.test(value) ? value : undefined;
        const safeSize = (value?: string) => value && /^(?:\d+(?:\.\d+)?)(?:px|rem|em|%)$/.test(value) ? value : undefined;
        const safeAlign = thought.textAlign === "left" || thought.textAlign === "right" ? thought.textAlign : "center";
        const safeFont: string = ["elegant-serif", "modern-sans", "handwritten", "classic", "minimal"].includes(thought.fontStyle || "") ? (thought.fontStyle || "classic") : "classic";
        return {
          text: reply,
          thoughtCard: {
            content: payload.thought.content,
            background: safeColor(thought.background),
            textColor: safeColor(thought.textColor),
            textSize: safeSize(thought.textSize),
            textAlign: safeAlign,
            fontStyle: safeFont
          }
        };
      }
    } catch { /* Keep malformed legacy content readable as text. */ }
  }
  if (body.startsWith(DIRECT_MEDIA_MESSAGE_PREFIX)) {
    try {
      const payload = JSON.parse(body.slice(DIRECT_MEDIA_MESSAGE_PREFIX.length)) as { path?: string; video?: boolean; audio?: boolean; duration?: number };
      if (typeof payload.path === "string" && payload.path.length < 1024 && !payload.path.startsWith("/") && !payload.path.includes("..")) {
        if (payload.audio === true) return { text: "Voice message", mediaPath: payload.path, mediaIsAudio: true, kind: "voice", duration: Number.isFinite(payload.duration) ? Math.max(0, Number(payload.duration)) : 0 };
        return { text: payload.video ? "Video" : "Photo", mediaPath: payload.path, mediaIsVideo: payload.video === true };
      }
    } catch { /* Keep malformed legacy content readable as text. */ }
  }
  if (body.startsWith(STICKER_MESSAGE_PREFIX)) {
    try {
      const payload = JSON.parse(body.slice(STICKER_MESSAGE_PREFIX.length)) as { name?: string; url?: string };
      if (typeof payload.url === "string" && /^https:\/\//i.test(payload.url)) {
        return { text: typeof payload.name === "string" && payload.name.trim() ? payload.name : "Sticker", imageUrl: payload.url, kind: "sticker" };
      }
    } catch { /* Keep malformed legacy content readable as text. */ }
  }
  if (body.startsWith(GIPHY_MESSAGE_PREFIX)) {
    try {
      const payload = JSON.parse(body.slice(GIPHY_MESSAGE_PREFIX.length)) as { url?: string };
      if (typeof payload.url === "string" && /^https:\/\//i.test(payload.url)) return { text: "GIF", imageUrl: payload.url };
    } catch { /* Keep malformed legacy content readable as text. */ }
  }
  return { text: body };
}

function getReplyPreviewText(message: ChatMessage): string {
  if (message.mediaIsAudio || message.kind === "voice") return "Voice message";
  if (message.mediaIsVideo || message.videoUrl) return "Video";
  if (message.kind === "sticker") return "Sticker";
  if (message.text === "GIF") return "GIF";
  if (message.imageUrl) return message.kind === "drawing" ? "Drawing" : "Photo";
  return message.text || "Message";
}

async function resolveDirectChatMedia(message: ChatMessage): Promise<ChatMessage> {
  if (!message.mediaPath) return message;
  const { data, error } = await supabase.storage.from("passogram-media").createSignedUrl(message.mediaPath, 7 * 24 * 60 * 60);
  if (error || !data?.signedUrl) throw error ?? new Error("The shared attachment could not be opened.");
  if (message.mediaIsAudio) return { ...message, audioUrl: data.signedUrl };
  return message.mediaIsVideo ? { ...message, videoUrl: data.signedUrl } : { ...message, imageUrl: data.signedUrl };
}

async function resolveDirectChatMediaBatch(messages: ChatMessage[]): Promise<ChatMessage[]> {
  const mediaMessages = messages.filter(message => Boolean(message.mediaPath));
  if (!mediaMessages.length) return messages;
  const { data, error } = await supabase.storage.from("passogram-media")
    .createSignedUrls(mediaMessages.map(message => message.mediaPath!), 7 * 24 * 60 * 60);
  if (error) throw error;
  const urls = new Map((data ?? []).map(item => [item.path, item.signedUrl]));
  return messages.map(message => {
    if (!message.mediaPath) return message;
    const signedUrl = urls.get(message.mediaPath);
    if (!signedUrl) return {
      ...message,
      text: message.mediaIsVideo ? "Video unavailable" : "Photo unavailable",
      mediaPath: undefined
    };
    if (message.mediaIsAudio) return { ...message, audioUrl: signedUrl };
    return message.mediaIsVideo
      ? { ...message, videoUrl: signedUrl }
      : { ...message, imageUrl: signedUrl };
  });
}

type PrivateChatProps = {
  person: ChatPerson;
  initialPreview?: string;
  onBack: () => void;
  onOpenProfile: (person: ChatPerson) => void;
  onMessageSent: (text: string, time: string) => void;
  contacts: ChatPerson[];
  onForwardMessage: (recipient: ChatPerson, text: string, time: string) => void;
  ownProfileName: string;
  ownProfileAvatarUrl?: string | null;
};

const chatThemes = [
  { id: "midnight", name: "Midnight Purple", bg: "var(--passogram-bg, #080D20)", incoming: "var(--passogram-surface, #151B32)", outgoing: "var(--passogram-accent, #8060D5)", accent: "var(--passogram-accent, #8060D5)" },
  { id: "gold", name: "Golden Hour", bg: "#111522", incoming: "#292a35", outgoing: "#66502f", accent: "#e8c879" },
  { id: "ocean", name: "Ocean Glass", bg: "#0b1822", incoming: "#203440", outgoing: "#326b76", accent: "#9bd7dc" },
  { id: "velvet", name: "Velvet", bg: "#1a1023", incoming: "#35243d", outgoing: "#75466e", accent: "#e0a8d4" }
];

const privateChatBackgrounds = [
  { id: "midnight", name: "Midnight", value: "linear-gradient(145deg,#11182d 0%,#20203d 52%,#111d2c 100%)" },
  { id: "violet", name: "Violet Haze", value: "linear-gradient(145deg,#28203d 0%,#3b2b50 52%,#1c2339 100%)" },
  { id: "ocean", name: "Quiet Ocean", value: "linear-gradient(145deg,#142c39 0%,#1e4650 52%,#172b3c 100%)" },
  { id: "gold", name: "Warm Gold", value: "linear-gradient(145deg,#302a28 0%,#51402e 52%,#252638 100%)" },
  { id: "rose", name: "Rose Dusk", value: "linear-gradient(145deg,#302231 0%,#4a3044 52%,#22243a 100%)" }
];

const composerColours = ["#191e32", "#24233d", "#292f45", "#263b48", "#493047", "#49352b", "#315044", "#3b294b"];

function TinyAvatar({ initials, tone, own = false, avatarUrl }: { initials: string; tone: string; own?: boolean; avatarUrl?: string | null }) {
  return <span className={`private-chat-avatar ${own ? "private-chat-avatar-own" : `avatar-${tone}`}`}>{avatarUrl ? <img src={avatarUrl} alt=""/> : initials}</span>;
}


async function readFunctionErrorMessage(error: unknown): Promise<string | null> {
  if (!error || typeof error !== "object") return error instanceof Error ? error.message : null;
  const context = "context" in error ? (error as { context?: unknown }).context : null;
  if (context instanceof Response) {
    try {
      const payload: unknown = await context.clone().json();
      if (payload && typeof payload === "object" && "error" in payload) {
        const message = (payload as { error?: unknown }).error;
        if (typeof message === "string" && message.trim()) return message;
      }
    } catch {
      // Fall back to the SDK error message when the response is not JSON.
    }
  }
  return error instanceof Error ? error.message : null;
}

function formatVoiceTime(seconds: number) {
  const safe = Math.max(0, Math.floor(seconds));
  return `${Math.floor(safe / 60)}:${String(safe % 60).padStart(2, "0")}`;
}

function VoiceMessageBubble({ src, duration, initials, tone, fromMe, avatarUrl, senderName }: {
  src: string; duration: number; initials: string; tone: string; fromMe: boolean; avatarUrl?: string | null; senderName: string;
}) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [speed, setSpeed] = useState(1);
  const bars = [9,16,22,13,25,18,11,21,15,24,10,19,14,23,9,17,22,12,20,8,18,13,23,11];
  function togglePlayback() {
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.paused) void audio.play().then(() => setPlaying(true)).catch(() => setPlaying(false));
    else { audio.pause(); setPlaying(false); }
  }
  function changeSpeed() {
    const next = speed === 1 ? 1.5 : speed === 1.5 ? 2 : 1;
    setSpeed(next);
    if (audioRef.current) audioRef.current.playbackRate = next;
  }
  return <div className={`private-voice-bubble ${fromMe ? "is-own" : ""}`}>
    <div className={`private-voice-avatar ${playing ? "is-playing" : ""}`}><TinyAvatar initials={initials} tone={tone} own={fromMe} avatarUrl={avatarUrl}/></div>
    <div className="private-voice-content">
      <div className="private-voice-topline"><strong>{senderName}'s voice note</strong><span>{formatVoiceTime(currentTime)} / {formatVoiceTime(duration)}</span></div>
      <div className="private-voice-controls">
        <div className="private-voice-wave-wrap">
          <div className="private-voice-wave" aria-label="Voice message waveform">{bars.map((height, index) => <i key={index} className={currentTime / Math.max(duration, 1) >= index / bars.length ? "heard" : ""} style={{height: `${height}px`}}/>)}</div>
          <div className="private-voice-progress"><span style={{width: `${Math.min(100, currentTime / Math.max(duration, 1) * 100)}%`}}/></div>
        </div>
        <button type="button" className="private-voice-play" onClick={togglePlayback} aria-label={playing ? "Pause voice message" : "Play voice message"}>{playing ? <Pause size={16}/> : <Play size={16}/>}</button>
      </div>
      <div className="private-voice-bottom"><span>Voice note</span><button type="button" onClick={changeSpeed} aria-label={`Playback speed ${speed} times`}>{speed}×</button></div>
    </div>
    <audio ref={audioRef} src={src} preload="metadata" onTimeUpdate={event => setCurrentTime(event.currentTarget.currentTime)} onEnded={() => { setPlaying(false); setCurrentTime(0); if (audioRef.current) audioRef.current.currentTime = 0; }}/>
  </div>;
}


type LiveEmotion = "love" | "appreciation" | "missing" | "happiness" | "encouragement" | "comfort" | "sadness" | "excitement" | "gratitude" | "surprise" | "laughter" | "apology" | "respect" | "hope" | "nostalgia" | "reunion";
function detectLiveEmotion(raw: string): LiveEmotion | null {
  const text = raw.toLowerCase().replace(/[’]/g, "'").replace(/[^a-z0-9\s']/g, " ").replace(/\s+/g, " ").trim();
  const negatesEmotion = /\b(?:don't|do not|doesn't|does not|didn't|did not|never|not|can't|cannot|won't|wouldn't|isn't|aren't|no longer)\b(?:\s+\w+){0,4}\s+\b(?:love|loved|adore|miss|happy|excited|grateful|appreciate|proud|sorry|hope|want|like|respect)\b/.test(text);
  if (!text || negatesEmotion) return null;
  if (/\b(?:i (?:just |really |truly |honestly )?love (?:you|u)|love (?:you|u) so much|i adore you|you stole my heart|you're my favourite person|you are my favorite person|you make me smile|you mean everything to me)\b/.test(text)) return "love";
  if (/\b(?:i miss you|miss you so much|wish you were here|thinking about you|remember those days|miss those memories)\b/.test(text)) return /\bremember those days|miss those memories\b/.test(text) ? "nostalgia" : "missing";
  if (/\b(?:i'm sorry|i am sorry|please forgive me|i apologize|my apologies)\b/.test(text)) return "apology";
  if (/\b(?:i appreciate you|thank you so much|so grateful|thanks for being there)\b/.test(text)) return "gratitude";
  if (/\b(?:i'm proud of you|i am proud of you|congratulations|we did it|you did it)\b/.test(text)) return "appreciation";
  if (/\b(?:i believe in you|you can do this|never give up|you've got this)\b/.test(text)) return "encouragement";
  if (/\b(?:i'm here for you|i am here for you|you're not alone|you are not alone|i've got your back|i have got your back)\b/.test(text)) return "comfort";
  if (/\b(?:i'm feeling sad|i am feeling sad|i feel sad|rough day|feeling down)\b/.test(text)) return "sadness";
  if (/\b(?:i'm so happy|i am so happy|this made my day|so happy for you)\b/.test(text)) return "happiness";
  if (/\b(?:i can't wait|i am excited|i'm excited|this is amazing|so excited)\b/.test(text)) return "excitement";
  if (/\b(?:i respect you|you inspire me|i look up to you)\b/.test(text)) return "respect";
  if (/\b(?:better days are coming|things will get better|there is hope|keep hoping)\b/.test(text)) return "hope";
  if (/\b(?:finally seeing you|you're back|you are back|welcome back)\b/.test(text)) return "reunion";
  if (/\b(?:i'm dying laughing|i am dying laughing|that's hilarious|that is hilarious|lol|lmao)\b/.test(text)) return "laughter";
  if (/\b(?:no way|you've got to be kidding me|you have got to be kidding me|i can't believe it|i cannot believe it|seriously)\b/.test(text)) return "surprise";
  if (/\b(?:you're amazing|you are amazing|you're wonderful|you are wonderful|you're special to me|you are special to me)\b/.test(text)) return "appreciation";
  return null;
}
function LiveEmotionOverlay({ emotion, onDone }: { emotion: LiveEmotion; onDone: () => void }) {
  const palettes: Record<LiveEmotion, string> = { love:"#f28bb8", appreciation:"#e8c879", missing:"#9caee9", happiness:"#e8c879", encouragement:"#d9b45f", comfort:"#b7a5e8", sadness:"#86b8dc", excitement:"#e8a0cf", gratitude:"#e8c879", surprise:"#c7a4f5", laughter:"#f2c56e", apology:"#b7a5e8", respect:"#9fc9c2", hope:"#e8c879", nostalgia:"#a9a5dc", reunion:"#eaa5c5" };
  const colour = palettes[emotion];
  return <div className={`live-emotion-overlay emotion-${emotion}`} role="status" aria-label="Live chat effect" style={{ color: colour }} onAnimationEnd={event => { if (event.currentTarget === event.target) onDone(); }}>
    <svg viewBox="0 0 320 190" aria-hidden="true" focusable="false">
      <defs><radialGradient id="emotionGlow"><stop offset="0" stopColor={colour} stopOpacity=".72"/><stop offset="1" stopColor={colour} stopOpacity="0"/></radialGradient></defs>
      <circle cx="160" cy="92" r="104" fill="url(#emotionGlow)"/>
      {Array.from({length:12},(_,i)=>{const a=i*Math.PI/6;const x=160+Math.cos(a)*72;const y=88+Math.sin(a)*58;return <g key={i} className="emotion-particle" style={{animationDelay:`${i*35}ms`}} transform={`translate(${x} ${y})`} fill={colour}><path d={emotion==="love"?"M0 7 C-17 -4 -8 -17 0 -8 C8 -17 17 -4 0 7Z":emotion==="sadness"?"M0 -9 C-8 1 -7 8 0 9 C7 8 8 1 0 -9Z":emotion==="surprise"?"M0 -8 L2 -2 L8 0 L2 2 L0 8 L-2 2 L-8 0 L-2 -2Z":"M0 -8 L2 -2 L8 0 L2 2 L0 8 L-2 2 L-8 0 L-2 -2Z"}/></g>;})}
      {emotion==="love" ? <g className="emotion-heart" fill={colour}><path d="M160 124 C139 106 111 87 124 64 C135 45 154 53 160 68 C168 49 191 47 201 65 C214 88 184 110 160 124Z"/></g> : <g className="emotion-center" fill="none" stroke={colour} strokeWidth="3" strokeLinecap="round"><circle cx="160" cy="88" r="29"/><path d="M147 88 Q160 103 173 88"/></g>}
    </svg>
  </div>;
}

type VaultGif = { id: string; name: string; blob: Blob };
const GIF_VAULT_DB = "passogram-personal-gif-vault";
const GIF_VAULT_STORE = "owned-gifs";
function openGifVault(): Promise<IDBDatabase> { return new Promise((resolve, reject) => { const req = indexedDB.open(GIF_VAULT_DB, 1); req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains(GIF_VAULT_STORE)) req.result.createObjectStore(GIF_VAULT_STORE, { keyPath: "id" }); }; req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); }); }
async function readGifVault(): Promise<VaultGif[]> { const db = await openGifVault(); return new Promise((resolve, reject) => { const req = db.transaction(GIF_VAULT_STORE, "readonly").objectStore(GIF_VAULT_STORE).getAll(); req.onsuccess = () => { db.close(); resolve(req.result as VaultGif[]); }; req.onerror = () => { db.close(); reject(req.error); }; }); }
async function writeGifVault(item: VaultGif): Promise<void> { const db = await openGifVault(); return new Promise((resolve, reject) => { const tx = db.transaction(GIF_VAULT_STORE, "readwrite"); tx.objectStore(GIF_VAULT_STORE).put(item); tx.oncomplete = () => { db.close(); resolve(); }; tx.onerror = () => { db.close(); reject(tx.error); }; }); }
async function deleteGifVault(id: string): Promise<void> { const db = await openGifVault(); return new Promise((resolve, reject) => { const tx = db.transaction(GIF_VAULT_STORE, "readwrite"); tx.objectStore(GIF_VAULT_STORE).delete(id); tx.oncomplete = () => { db.close(); resolve(); }; tx.onerror = () => { db.close(); reject(tx.error); }; }); }

function timeNow() {
  return new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function formatLastActiveLabel(timestamp: string) {
  const elapsed = Math.max(0, Date.now() - new Date(timestamp).getTime());
  const minutes = Math.floor(elapsed / 60000);
  if (minutes < 1) return "Active just now";
  if (minutes < 60) return `Active ${minutes} minute${minutes === 1 ? "" : "s"} ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `Active ${hours} hour${hours === 1 ? "" : "s"} ago`;
  const days = Math.floor(hours / 24);
  return `Active ${days} day${days === 1 ? "" : "s"} ago`;
}

export function NewMessageScreen({
  contacts, existingHandles, onBack, onSelect, onOpenProfile
}: {
  contacts: ChatPerson[];
  existingHandles: string[];
  onBack: () => void;
  onSelect: (person: ChatPerson, hasHistory: boolean) => void;
  onOpenProfile: (person: ChatPerson) => void;
}) {
  const [query, setQuery] = useState("");
  const filtered = useMemo(() => contacts.filter(person =>
    `${person.name} ${person.handle}`.toLowerCase().includes(query.trim().toLowerCase())
  ), [contacts, query]);

  return (
    <section className="private-chat-screen new-message-screen" aria-label="New message">
      <header className="private-chat-header">
        <button type="button" className="private-icon-button" onClick={onBack} aria-label="Back"><ArrowLeft size={21}/></button>
        <div className="private-chat-heading"><strong>New message</strong><span>Choose someone to message</span></div>
      </header>
      <label className="private-chat-search"><Search size={17}/><input value={query} onChange={event => setQuery(event.target.value)} placeholder="Search people" aria-label="Search people"/></label>
      <div className="new-message-list">
        {filtered.map(person => (
          <div className="new-message-person" key={person.handle}>
            <button type="button" className="new-message-person-main" onClick={() => onSelect(person, existingHandles.includes(person.handle))}>
              <TinyAvatar initials={person.initials} tone={person.tone} avatarUrl={person.avatarUrl}/>
              <span><strong>{person.name}</strong><small>{person.handle}</small></span>
            </button>
            <button type="button" className="new-message-profile-link" onClick={() => onOpenProfile(person)}>Profile</button>
          </div>
        ))}
        {!filtered.length && <p className="private-chat-muted">No people found.</p>}
      </div>
    </section>
  );
}

export function PrivateChatScreen({ person, initialPreview, onBack, onOpenProfile, onMessageSent, contacts, onForwardMessage, ownProfileName, ownProfileAvatarUrl }: PrivateChatProps) {
  const [showFirstContactIntro, setShowFirstContactIntro] = useState(() => !initialPreview);
  const [messages, setMessages] = useState<ChatMessage[]>(() => initialPreview ? [{
    id: "opening-message",
    text: initialPreview.replace(/^You:\s*/, ""),
    fromMe: initialPreview.startsWith("You:"),
    time: "10:42"
  }] : []);
  const [hasOlderMessages, setHasOlderMessages] = useState(false);
  const [loadingOlderMessages, setLoadingOlderMessages] = useState(false);
  const loadOlderMessagesRef = useRef<(() => void) | null>(null);
  const historyPagingRef = useRef({ hasMore: false, loading: false });
  const [draft, setDraft] = useState("");
  const messageInputRef = useRef<HTMLTextAreaElement>(null);
  const historyRef = useRef<HTMLDivElement>(null);
  const shouldAutoScrollRef = useRef(true);
  const pendingOwnMessageScrollRef = useRef(false);
  const hasInitialChatScrollRef = useRef(false);
  const [voiceRecording, setVoiceRecording] = useState(false);
  const [voicePaused, setVoicePaused] = useState(false);
  const [voiceSeconds, setVoiceSeconds] = useState(0);
  const [voicePreview, setVoicePreview] = useState<{ url: string; duration: number; waveform: number[] } | null>(null);
  useEffect(() => {
    const input = messageInputRef.current;
    if (!input) return;
    input.style.height = "auto";
    const maxHeight = Number.parseFloat(window.getComputedStyle(input).maxHeight) || 112;
    const nextHeight = Math.min(input.scrollHeight, maxHeight);
    input.style.height = `${nextHeight}px`;
    input.style.overflowY = input.scrollHeight > maxHeight ? "auto" : "hidden";
  }, [draft, voicePreview]);

  useEffect(() => {
    hasInitialChatScrollRef.current = false;
    shouldAutoScrollRef.current = true;
    pendingOwnMessageScrollRef.current = false;
  }, [person.handle]);
  useEffect(() => {
    setHasOlderMessages(false);
    setLoadingOlderMessages(false);
    historyPagingRef.current = { hasMore: false, loading: false };
    loadOlderMessagesRef.current = null;
  }, [person.handle]);

  useEffect(() => {
    const history = historyRef.current;
    if (!history || !messages.length) return;
    const firstLoad = !hasInitialChatScrollRef.current;
    if (firstLoad) {
      hasInitialChatScrollRef.current = true;
      shouldAutoScrollRef.current = true;
    }
    if (!firstLoad && !shouldAutoScrollRef.current && !pendingOwnMessageScrollRef.current) return;
    const frame = window.requestAnimationFrame(() => {
      history.scrollTo({ top: history.scrollHeight, behavior: firstLoad ? "auto" : "smooth" });
      pendingOwnMessageScrollRef.current = false;
    });
    return () => window.cancelAnimationFrame(frame);
  }, [messages, person.handle]);
  const [voicePreviewPlaying, setVoicePreviewPlaying] = useState(false);
  const [voicePreviewSpeed, setVoicePreviewSpeed] = useState(1);
  const [voiceWaveform, setVoiceWaveform] = useState<number[]>(Array(36).fill(3));
  const [voicePreviewCurrentTime, setVoicePreviewCurrentTime] = useState(0);
  const voiceWaveformRef = useRef<number[]>(Array(36).fill(3));
  const voiceAnalyserRef = useRef<AnalyserNode | null>(null);
  const voiceAudioContextRef = useRef<AudioContext | null>(null);
  const voiceAnalyserFrameRef = useRef<number | null>(null);
  const voiceRecorderRef = useRef<MediaRecorder | null>(null);
  const voiceStreamRef = useRef<MediaStream | null>(null);
  const voiceChunksRef = useRef<Blob[]>([]);
  const voiceSecondsRef = useRef(0);
  const voiceUrlsRef = useRef<string[]>([]);
  const voiceCancelRef = useRef(false);
  const voicePreviewAudioRef = useRef<HTMLAudioElement>(null);
  type CallKind = "voice" | "video";
  type CallStage = "idle" | "outgoing" | "active" | "mini";
  const [callKind, setCallKind] = useState<CallKind>("voice");
  const [callStage, setCallStage] = useState<CallStage>("idle");
  const [callSeconds, setCallSeconds] = useState(0);
  const [callControlsVisible, setCallControlsVisible] = useState(true);
  const [callMicMuted, setCallMicMuted] = useState(false);
  const [callSpeakerMuted, setCallSpeakerMuted] = useState(false);
  const [callVolume, setCallVolume] = useState(72);
  const [callProfileSwapped, setCallProfileSwapped] = useState(false);
  const [callHistory, setCallHistory] = useState<Array<{id:string;kind:CallKind;duration:number;time:string;status:"completed"|"cancelled"}>>([]);
  const callBackArmed = useRef(false);
  const callActionLockRef = useRef(false);
  const [callActionPending, setCallActionPending] = useState(false);
  const [voiceRemoteReady, setVoiceRemoteReady] = useState(false);
  const [voicePlaybackBlocked, setVoicePlaybackBlocked] = useState(false);
  const voiceAutoplayBlockedRef = useRef(false);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [messagePeerId, setMessagePeerId] = useState<string | null>(null);
  const [peerActivity, setPeerActivity] = useState<{ isOnline: boolean; lastActiveAt: string | null }>({
    isOnline: Boolean(person.online), lastActiveAt: person.lastActiveAt ?? null
  });
  const [incomingCall, setIncomingCall] = useState<{ id: string; callerId: string; kind: CallKind; callerName: string } | null>(null);
  const [callId, setCallId] = useState<string | null>(null);
  const [callPerson, setCallPerson] = useState<ChatPerson | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const peerConnectionRef = useRef<RTCPeerConnection | null>(null);
  const pendingIceCandidatesRef = useRef<RTCIceCandidateInit[]>([]);
  const callChannelRef = useRef<RealtimeChannel | null>(null);
  const agoraClientRef = useRef<IAgoraRTCClient | null>(null);
  const agoraLocalAudioTrackRef = useRef<IMicrophoneAudioTrack | null>(null);
  const agoraRemoteAudioTrackRef = useRef<IRemoteAudioTrack | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement>(null);
  const remoteVideoRef = useRef<HTMLVideoElement>(null);
  const localVideoRef = useRef<HTMLVideoElement>(null);
  const callDisplayPerson = callPerson ?? person;

  useEffect(() => {
    let userChannel: RealtimeChannel | null = null;
    let disposed = false;
    void supabase.auth.getSession().then(async ({ data, error }) => {
      if (error || disposed) return;
      const userId = data.session?.user.id;
      if (!userId) return;
      setCurrentUserId(userId);
      userChannel = supabase.channel(`user:${userId}`, { config: { private: true } })
        .on("broadcast", { event: "invite" }, async ({ payload }) => {
          if (!payload?.call_id || payload.callee_id !== userId) return;
          const { data: call } = await supabase.from("call_sessions")
            .select("id,caller_id,call_kind,status,expires_at")
            .eq("id", payload.call_id).eq("callee_id", userId).eq("status", "ringing").maybeSingle();
          if (!call || new Date(call.expires_at).getTime() <= Date.now()) return;
          const { data: caller } = await supabase.from("profiles")
            .select("username,full_name,avatar_url").eq("id", call.caller_id).maybeSingle();
          const callerName = caller?.full_name || caller?.username || "Passogram member";
          setCallPerson({
            name: callerName, displayName: callerName,
            handle: caller?.username ? "@" + caller.username : "@member",
            initials: callerName.slice(0, 1).toUpperCase(), tone: "violet",
            avatarUrl: caller?.avatar_url ?? null
          });
          setIncomingCall({
            id: call.id, callerId: call.caller_id,
            kind: call.call_kind === "video" ? "video" : "voice", callerName
          });
        })
        .subscribe();
    });
    return () => {
      disposed = true;
      if (userChannel) void supabase.removeChannel(userChannel);
    };
  }, []);

  useEffect(() => {
    if (!currentUserId) return;
    let active = true;
    let channel: RealtimeChannel | null = null;
    let markUnreadAsViewed: (() => void) | null = null;
    async function loadDirectConversation() {
      try {
        setMessagePeerId(null);
        // Keep the inbox preview visible until the saved conversation has
        // loaded successfully. A transient network/auth failure must not make
        // an existing conversation look as though its messages were erased.
        const username = person.handle.replace(/^@/, "").trim();
        let peerId = person.userId || null;
        if (!peerId) {
          const { data: peer, error: peerError } = await supabase.from("profiles")
            .select("id").eq("username", username).maybeSingle();
          if (peerError) throw peerError;
          peerId = peer?.id ?? null;
        }
        if (!peerId || peerId === currentUserId) {
          if (active) {
            setMessagePeerId(null);
            showToast("We couldn't identify this conversation member. Please reopen the chat.");
          }
          return;
        }
        if (!active) return;
        setMessagePeerId(peerId);

        // Load the newest 100 messages per direction first. Older history is
        // fetched only when the user asks for it, so opening a long chat stays fast.
        const pageSize = 100;
        const fetchMessageDirection = async (senderId: string, recipientId: string, offset = 0) => {
          const { data: page, error } = await supabase.from("direct_messages")
            .select("id,sender_id,recipient_id,body,created_at,read_at,reply_to_id")
            .eq("sender_id", senderId)
            .eq("recipient_id", recipientId)
            .order("created_at", { ascending: false })
            .order("id", { ascending: false })
            .range(offset, offset + pageSize - 1);
          if (error) throw error;
          return page ?? [];
        };
        const [sentRows, receivedRows] = await Promise.all([
          fetchMessageDirection(currentUserId!, peerId),
          fetchMessageDirection(peerId, currentUserId!)
        ]);
        if (!active) return;
        let sentOffset = sentRows.length;
        let receivedOffset = receivedRows.length;
        const hasMoreInitialHistory = sentRows.length === pageSize || receivedRows.length === pageSize;
        historyPagingRef.current = { hasMore: hasMoreInitialHistory, loading: false };
        setHasOlderMessages(hasMoreInitialHistory);
        const loadedRows = [...sentRows, ...receivedRows]
          .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
        const loadedIds = new Set(loadedRows.map(row => row.id));
        const missingReplyIds = Array.from(new Set(loadedRows
          .map(row => row.reply_to_id)
          .filter((id): id is string => typeof id === "string" && !loadedIds.has(id))));
        let referencedRows: typeof loadedRows = [];
        if (missingReplyIds.length) {
          const { data: originals, error: originalsError } = await supabase.from("direct_messages")
            .select("id,sender_id,recipient_id,body,created_at,read_at,reply_to_id")
            .in("id", missingReplyIds);
          if (originalsError) throw originalsError;
          referencedRows = originals ?? [];
        }
        const historyRows = [...loadedRows, ...referencedRows]
          .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
        // Paint message text immediately. Signed attachment URLs are resolved
        // independently so one slow photo or voice note cannot hold the chat open.
        const mapHistoryRows = (rows: typeof historyRows): ChatMessage[] => rows.map(row => ({
          id: row.id,
          ...decodeChatMessageBody(row.body),
          fromMe: row.sender_id === currentUserId,
          time: new Date(row.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
          readAt: row.read_at,
          replyToId: row.reply_to_id ?? undefined,
          persisted: true
        } satisfies ChatMessage));
        const history = mapHistoryRows(historyRows);
        setMessages(history);
        setShowFirstContactIntro(history.length === 0);
        void resolveDirectChatMediaBatch(history).then(resolved => {
          if (!active) return;
          setMessages(current => current.map(message => resolved.find(item => item.id === message.id) ?? message));
        }).catch(error => console.warn("Saved chat attachments could not be resolved:", error));

        loadOlderMessagesRef.current = async () => {
          if (!active || !historyPagingRef.current.hasMore || historyPagingRef.current.loading) return;
          historyPagingRef.current.loading = true;
          setLoadingOlderMessages(true);
          const historyElement = historyRef.current;
          const previousHeight = historyElement?.scrollHeight ?? 0;
          const previousTop = historyElement?.scrollTop ?? 0;
          try {
            const [olderSent, olderReceived] = await Promise.all([
              fetchMessageDirection(currentUserId!, peerId, sentOffset),
              fetchMessageDirection(peerId, currentUserId!, receivedOffset)
            ]);
            if (!active) return;
            sentOffset += olderSent.length;
            receivedOffset += olderReceived.length;
            const hasMoreHistory = olderSent.length === pageSize || olderReceived.length === pageSize;
            historyPagingRef.current.hasMore = hasMoreHistory;
            setHasOlderMessages(hasMoreHistory);
            const olderRows = [...olderSent, ...olderReceived]
              .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
            const knownIds = new Set([...historyRows, ...olderRows].map(row => row.id));
            const replyIds = Array.from(new Set(olderRows
              .map(row => row.reply_to_id)
              .filter((id): id is string => typeof id === "string" && !knownIds.has(id))));
            let olderReferences: typeof olderRows = [];
            if (replyIds.length) {
              const { data: originals, error: originalsError } = await supabase.from("direct_messages")
                .select("id,sender_id,recipient_id,body,created_at,read_at,reply_to_id")
                .in("id", replyIds);
              if (originalsError) throw originalsError;
              olderReferences = originals ?? [];
            }
            const olderMessages = mapHistoryRows([...olderRows, ...olderReferences]
              .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()));
            const resolvedOlder = await resolveDirectChatMediaBatch(olderMessages);
            if (!active) return;
            setMessages(current => {
              const existing = new Set(current.map(message => message.id));
              return [...resolvedOlder.filter(message => !existing.has(message.id)), ...current];
            });
            requestAnimationFrame(() => {
              if (historyElement) historyElement.scrollTop = previousTop + (historyElement.scrollHeight - previousHeight);
            });
          } catch (error) {
            console.error("Older Passogram messages could not be loaded:", error);
            if (active) showToast("Older messages couldn't load. Please try again.");
          } finally {
            historyPagingRef.current.loading = false;
            if (active) setLoadingOlderMessages(false);
          }
        };
        const markIncomingMessagesRead = async (messageId?: string) => {
          const { data: receiptPreferences, error: receiptPreferencesError } = await supabase.from("passogram_member_settings")
            .select("read_receipts").eq("user_id", currentUserId).maybeSingle();
          if (receiptPreferencesError) throw receiptPreferencesError;
          if (receiptPreferences?.read_receipts === false) return;
          let update = supabase.from("direct_messages").update({ read_at: new Date().toISOString() })
            .eq("recipient_id", currentUserId).is("read_at", null);
          update = messageId
            ? update.eq("id", messageId)
            : update.eq("sender_id", peerId);
          const { data: updatedRows, error } = await update.select("id");
          if (error) throw error;
          if (!messageId && history.some(message => !message.fromMe && !message.readAt) && !updatedRows?.length) {
            throw new Error("Unread messages were found in this chat, but the database did not update them.");
          }
          window.dispatchEvent(new Event("passogram-inbox-refresh"));
        };
        const reportReadUpdateFailure = (error: unknown) => {
          console.error("Passogram could not mark incoming messages as read:", error);
          if (active) showToast("Messages opened, but read status couldn't sync. Please try again.");
        };
        markUnreadAsViewed = () => {
          if (document.visibilityState !== "visible") return;
          void markIncomingMessagesRead().catch(reportReadUpdateFailure);
        };
        markUnreadAsViewed();
        document.addEventListener("visibilitychange", markUnreadAsViewed);
        if (!active) return;
        channel = supabase.channel(`direct-messages:${currentUserId}:${peerId}`)
          .on("postgres_changes", {
            event: "INSERT", schema: "public", table: "direct_messages",
            filter: `recipient_id=eq.${currentUserId}`
          }, payload => {
            const row = payload.new as { id: string; sender_id: string; recipient_id: string; body: string; created_at: string; reply_to_id?: string | null };
            if (row.sender_id !== peerId || row.recipient_id !== currentUserId) return;
            void (async () => {
              const raw: ChatMessage = {
                id: row.id, ...decodeChatMessageBody(row.body), fromMe: false,
                time: new Date(row.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
                replyToId: row.reply_to_id ?? undefined, persisted: true
              };
              try {
                const incoming = await resolveDirectChatMedia(raw);
                setMessages(current => current.some(item => item.id === incoming.id) ? current : [...current, incoming]);
              } catch (error) {
                console.error("Incoming Passogram attachment could not be opened:", error);
                showToast("A new attachment arrived, but couldn't be opened. Reopen this chat to retry.");
              }
            })();
            if (document.visibilityState === "visible") {
              void markIncomingMessagesRead(row.id).catch(reportReadUpdateFailure);
            }
          })
          .on("postgres_changes", {
            event: "INSERT", schema: "public", table: "direct_messages",
            filter: `sender_id=eq.${currentUserId}`
          }, payload => {
            const row = payload.new as { id: string; sender_id: string; recipient_id: string; body: string; created_at: string; reply_to_id?: string | null };
            if (row.recipient_id !== peerId || row.sender_id !== currentUserId) return;
            void (async () => {
              const raw: ChatMessage = {
                id: row.id, ...decodeChatMessageBody(row.body), fromMe: true,
                time: new Date(row.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
                replyToId: row.reply_to_id ?? undefined, readAt: null, persisted: true
              };
              try {
                const sent = await resolveDirectChatMedia(raw);
                setMessages(current => current.some(item => item.id === sent.id) ? current : [...current, sent]);
              } catch (error) { console.warn("Sent attachment preview could not be refreshed:", error); }
            })();
          })
          .on("postgres_changes", {
            event: "UPDATE", schema: "public", table: "direct_messages",
            filter: `sender_id=eq.${currentUserId}`
          }, payload => {
            const row = payload.new as { id: string; recipient_id: string; read_at: string | null };
            if (row.recipient_id !== peerId) return;
            setMessages(current => current.map(item => item.id === row.id ? { ...item, readAt: row.read_at } : item));
          })
          .on("postgres_changes", {
            event: "DELETE", schema: "public", table: "direct_messages"
          }, payload => {
            // Supabase sends only the primary key for DELETE with the table's
            // default replica identity. Remove it only if it exists in this
            // already-loaded conversation; do not expose other participants'
            // sender/recipient metadata by switching the whole table to FULL.
            const deletedId = (payload.old as { id?: string }).id;
            if (deletedId) {
              setMessages(current => current.some(item => item.id === deletedId)
                ? current.filter(item => item.id !== deletedId)
                : current);
            }
          })
          .subscribe();
      } catch (error) {
        console.error("Passogram direct messages could not be loaded:", error);
        if (active) showToast("Messages couldn't load. Please try again.");
      }
    }
    void loadDirectConversation();
    return () => {
      active = false;
      if (markUnreadAsViewed) document.removeEventListener("visibilitychange", markUnreadAsViewed);
      if (channel) void supabase.removeChannel(channel);
    };
  }, [currentUserId, person.userId, person.handle]);

  useEffect(() => {
    if (localVideoRef.current && localStreamRef.current) localVideoRef.current.srcObject = localStreamRef.current;
    if (remoteVideoRef.current && remoteStream) remoteVideoRef.current.srcObject = remoteStream;
    if (remoteAudioRef.current && remoteStream) {
      remoteAudioRef.current.srcObject = remoteStream;
      void remoteAudioRef.current.play().catch(error => console.warn("Remote call audio playback needs a user gesture:", error));
    }
  }, [remoteStream, callStage, callKind]);

  useEffect(() => {
    localStreamRef.current?.getAudioTracks().forEach(track => { track.enabled = !callMicMuted; });
    void agoraLocalAudioTrackRef.current?.setEnabled(!callMicMuted).catch(error => console.warn("Agora microphone state could not be changed:", error));
  }, [callMicMuted]);

  useEffect(() => {
    if (remoteAudioRef.current) {
      remoteAudioRef.current.muted = callSpeakerMuted;
      remoteAudioRef.current.volume = callVolume / 100;
    }
    if (remoteVideoRef.current) {
      remoteVideoRef.current.muted = callSpeakerMuted;
      remoteVideoRef.current.volume = callVolume / 100;
    }
    agoraRemoteAudioTrackRef.current?.setVolume(callSpeakerMuted ? 0 : callVolume);
  }, [callSpeakerMuted, callVolume]);

  useEffect(() => {
    const handleAutoplayFailed = () => {
      voiceAutoplayBlockedRef.current = true;
      setVoicePlaybackBlocked(true);
      setVoiceRemoteReady(false);
      showToast("Your browser blocked call audio. Tap Resume audio to hear the other person.");
    };
    AgoraRTC.on("autoplay-failed", handleAutoplayFailed);
    return () => AgoraRTC.off("autoplay-failed", handleAutoplayFailed);
  }, []);

  useEffect(() => {
    if (callStage !== "active" && callStage !== "mini") return;
    if (callKind === "voice" && !voiceRemoteReady) return;
    const timer = window.setInterval(() => setCallSeconds(value => value + 1), 1000);
    return () => window.clearInterval(timer);
  }, [callStage, callKind, voiceRemoteReady]);

  useEffect(() => {
    if (callKind !== "voice" || (callStage !== "active" && callStage !== "mini") || voiceRemoteReady) return;
    const timeout = window.setTimeout(() => {
      showToast("The call is connected, but the other person's audio has not arrived yet. Check both internet connections and try again.");
    }, 18000);
    return () => window.clearTimeout(timeout);
  }, [callStage, callKind, voiceRemoteReady]);

  useEffect(() => () => {
    // Leaving the chat must not leave a microphone or Agora session running.
    void cleanupAgoraVoiceSession();
  }, []);

  useEffect(() => {
    const voiceCallInProgress = callKind === "voice" && ["outgoing", "active", "mini"].includes(callStage);
    if (!callId || (callStage !== "outgoing" && !voiceCallInProgress)) return;
    const poll = window.setInterval(async () => {
      const { data } = await supabase.from("call_sessions").select("status").eq("id", callId).maybeSingle();
      if (data?.status === "accepted" && callKind === "voice" && callStage === "outgoing") setCallStage("active");
      if (data && ["rejected", "cancelled", "ended", "missed"].includes(data.status)) {
        showToast(data.status === "rejected" ? "The call was declined." : "The call has ended.");
        await finishCall(data.status === "ended" ? "completed" : "cancelled");
      }
    }, 2200);
    return () => window.clearInterval(poll);
  }, [callStage, callId, callKind]);

  useEffect(() => {
    if (callStage !== "outgoing" || !callId) return;
    const timeout = window.setTimeout(() => { void finishCall("cancelled"); }, 45000);
    return () => window.clearTimeout(timeout);
  }, [callStage, callId]);

  useEffect(() => {
    if (callStage !== "active") return;
    window.history.pushState({ ...(window.history.state ?? {}), passogramCall: true }, "", window.location.href);
    callBackArmed.current = true;
    const onCallBack = (event: PopStateEvent) => {
      if (!callBackArmed.current) return;
      event.stopImmediatePropagation();
      setCallStage("mini");
      callBackArmed.current = false;
    };
    window.addEventListener("popstate", onCallBack);
    return () => window.removeEventListener("popstate", onCallBack);
  }, [callStage]);


  async function cleanupAgoraVoiceSession(ownedClient?: IAgoraRTCClient | null, ownedTrack?: IMicrophoneAudioTrack | null) {
    const client = ownedClient === undefined ? agoraClientRef.current : ownedClient;
    const localTrack = ownedTrack === undefined ? agoraLocalAudioTrackRef.current : ownedTrack;
    if (agoraClientRef.current === client) agoraClientRef.current = null;
    if (agoraLocalAudioTrackRef.current === localTrack) agoraLocalAudioTrackRef.current = null;
    if (client && agoraClientRef.current === null) agoraRemoteAudioTrackRef.current = null;
    if (client) {
      try { await client.leave(); } catch (error) { console.warn("Agora voice session leave failed:", error); }
      client.removeAllListeners();
    }
    localTrack?.close();
  }

  async function startAgoraVoiceSession(id: string) {
    const { data, error } = await supabase.functions.invoke("agora-voice-token", { body: { callId: id } });
    if (error || !data?.token || !data?.appId || !data?.channel || !data?.uid) {
      const functionError = error ? await readFunctionErrorMessage(error) : null;
      throw new Error(data?.error || functionError || "The secure voice-call service could not prepare this call.");
    }

    const client = AgoraRTC.createClient({ mode: "rtc", codec: "vp8" });
    let localTrack: IMicrophoneAudioTrack | null = null;
    agoraClientRef.current = client;

    const renewToken = async () => {
      const refreshed = await supabase.functions.invoke("agora-voice-token", { body: { callId: id } });
      if (refreshed.error || !refreshed.data?.token) {
        const functionError = refreshed.error ? await readFunctionErrorMessage(refreshed.error) : null;
        throw new Error(refreshed.data?.error || functionError || "A renewed voice token was unavailable.");
      }
      await client.renewToken(refreshed.data.token);
    };

    client.on("connection-state-change", (currentState, previousState, reason) => {
      console.info("Passogram Agora connection state:", { callId: id, currentState, previousState, reason });
    });
    client.on("user-joined", user => {
      console.info("Passogram Agora remote participant joined:", { callId: id, uid: user.uid });
    });
    client.on("user-published", async (user, mediaType) => {
      console.info("Passogram Agora remote track published:", { callId: id, uid: user.uid, mediaType });
      try {
        await client.subscribe(user, mediaType);
        if (mediaType === "audio" && user.audioTrack) {
          agoraRemoteAudioTrackRef.current = user.audioTrack;
          user.audioTrack.setVolume(callSpeakerMuted ? 0 : callVolume);
          await user.audioTrack.play();
          if (!voiceAutoplayBlockedRef.current) setVoiceRemoteReady(true);
          console.info("Passogram Agora remote audio subscribed and playback requested:", { callId: id, uid: user.uid });
        }
      } catch (subscribeError) {
        console.error("Agora remote audio subscription/playback failed:", subscribeError);
        showToast("The other person's audio could not be connected. Please check your browser audio permissions.");
      }
    });
    client.on("user-unpublished", user => {
      console.info("Passogram Agora remote track unpublished:", { callId: id, uid: user.uid });
      if (agoraRemoteAudioTrackRef.current === user.audioTrack) {
        agoraRemoteAudioTrackRef.current = null;
        setVoiceRemoteReady(false);
      }
    });
    client.on("user-left", user => {
      console.info("Passogram Agora remote participant left:", { callId: id, uid: user.uid });
      agoraRemoteAudioTrackRef.current = null;
      setVoiceRemoteReady(false);
    });
    client.on("token-privilege-will-expire", () => {
      void renewToken().catch(renewError => {
        console.error("Agora voice token renewal failed:", renewError);
        showToast("The secure call connection needs to be refreshed.");
      });
    });
    client.on("token-privilege-did-expire", () => {
      void renewToken().catch(renewError => {
        console.error("Agora voice token refresh failed:", renewError);
        showToast("The secure call token expired. Please end and restart the call.");
      });
    });

    try {
      await client.join(data.appId, data.channel, data.token, data.uid);
      localTrack = await AgoraRTC.createMicrophoneAudioTrack();
      agoraLocalAudioTrackRef.current = localTrack;
      await localTrack.setEnabled(!callMicMuted);
      await client.publish([localTrack]);
      console.info("Passogram Agora local microphone published:", { callId: id, uid: data.uid });
    } catch (joinError) {
      await cleanupAgoraVoiceSession(client, localTrack);
      throw joinError;
    }
  }

  async function subscribeCallChannel(id: string, onSignal: (payload: any) => void) {
    const channel = supabase.channel(`call:${id}`, { config: { private: true } })
      .on("broadcast", { event: "signal" }, ({ payload }) => { void onSignal(payload); });
    callChannelRef.current = channel;
    await new Promise<void>((resolve, reject) => {
      channel.subscribe(status => {
        if (status === "SUBSCRIBED") resolve();
        if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") reject(new Error("Could not connect to the private call channel."));
      });
    });
    return channel;
  }

  function createPeer(channel: RealtimeChannel) {
    const pc = new RTCPeerConnection({
      iceServers: [
        { urls: "stun:stun.l.google.com:19302" },
        { urls: "stun:stun1.l.google.com:19302" }
      ]
    });
    pc.ontrack = event => {
      const stream = event.streams?.[0];
      if (stream) {
        setRemoteStream(stream);
        return;
      }
      setRemoteStream(previous => {
        const next = previous ?? new MediaStream();
        if (!next.getTracks().some(track => track.id === event.track.id)) next.addTrack(event.track);
        return next;
      });
    };
    pc.onicecandidate = event => {
      if (event.candidate) void channel.send({
        type: "broadcast", event: "signal",
        payload: { type: "ice", candidate: event.candidate.toJSON() }
      });
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "failed" || pc.connectionState === "disconnected") {
        showToast("Call connection interrupted. Check both devices' internet connections.");
      }
    };
    peerConnectionRef.current = pc;
    return pc;
  }

  async function beginCall(kind: CallKind) {
    if (callActionLockRef.current || callStage !== "idle" || incomingCall) return;
    callActionLockRef.current = true;
    setCallActionPending(true);
    setVoiceRemoteReady(false);
    setVoicePlaybackBlocked(false);
    voiceAutoplayBlockedRef.current = false;
    // Unlock the browser's audio output while the call button's user gesture is active.
    // Mobile browsers may otherwise block remote audio after the async setup steps.
    let startedCallId: string | null = null;
    try {
      AgoraRTC.resumeAudioContext();
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      if (sessionError) throw sessionError;
      const userId = sessionData.session?.user.id;
      if (!userId) throw new Error("Your Passogram session is not ready. Reload and try again.");
      setCurrentUserId(userId);

      const username = person.handle.replace(/^@/, "").trim();
      const { data: target, error: targetError } = await supabase.from("profiles")
        .select("id,username,full_name,avatar_url").ilike("username", username).maybeSingle();
      if (targetError) throw targetError;
      if (!target) throw new Error(`@${username} is a sample contact, not a registered account yet. The other device needs a Passogram profile with this username.`);
      if (target.id === userId) throw new Error("You cannot call the account currently signed in on this device.");

      const { data: call, error: callError } = await supabase.from("call_sessions")
        .insert({ caller_id: userId, callee_id: target.id, call_kind: kind, status: "ringing", expires_at: new Date(Date.now() + 45000).toISOString() })
        .select("id").single();
      if (callError) throw callError;
      startedCallId = call.id;
      setCallId(call.id);
      setCallKind(kind);
      setCallPerson(person);
      setCallSeconds(0);

      const { error: participantsError } = await supabase.from("call_participants").insert([
        { call_id: call.id, user_id: userId }, { call_id: call.id, user_id: target.id }
      ]);
      if (participantsError) throw participantsError;

      if (kind === "voice") {
        await startAgoraVoiceSession(call.id);
      } else {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: kind === "video" });
        localStreamRef.current = stream;
        const channel = await subscribeCallChannel(call.id, async payload => {
          if (payload?.type === "ready") {
            const pc = peerConnectionRef.current;
            if (!pc || pc.localDescription) return;
            const offer = await pc.createOffer();
            await pc.setLocalDescription(offer);
            await channel.send({ type: "broadcast", event: "signal", payload: { type: "offer", description: offer } });
          } else if (payload?.type === "answer") {
            const activePc = peerConnectionRef.current;
            if (!activePc) return;
            await activePc.setRemoteDescription(new RTCSessionDescription(payload.description));
            const queuedCandidates = pendingIceCandidatesRef.current.splice(0);
            for (const candidate of queuedCandidates) {
              try { await activePc.addIceCandidate(new RTCIceCandidate(candidate)); }
              catch (candidateError) { console.warn("Queued ICE candidate was not accepted:", candidateError); }
            }
            setCallStage("active");
          } else if (payload?.type === "ice" && payload.candidate) {
            const activePc = peerConnectionRef.current;
            if (!activePc || !activePc.remoteDescription) {
              pendingIceCandidatesRef.current.push(payload.candidate);
            } else {
              try { await activePc.addIceCandidate(new RTCIceCandidate(payload.candidate)); }
              catch (candidateError) { console.warn("ICE candidate was not accepted:", candidateError); }
            }
          } else if (payload?.type === "hangup") {
            finishCall("completed");
          }
        });
        const pc = createPeer(channel);
        stream.getTracks().forEach(track => pc.addTrack(track, stream));
      }
      setCallStage("outgoing");

      const inviteChannel = supabase.channel(`user:${target.id}`, { config: { private: true } });
      try {
        await new Promise<void>((resolve, reject) => {
          inviteChannel.subscribe(status => {
            if (status === "SUBSCRIBED") resolve();
            if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") reject(new Error("Could not reach this Passogram member."));
          });
        });
        const inviteStatus = await inviteChannel.send({
          type: "broadcast", event: "invite",
          payload: { call_id: call.id, caller_id: userId, callee_id: target.id, call_kind: kind }
        });
        if (inviteStatus !== "ok") throw new Error("The call invitation could not be delivered. Please try again.");
      } finally {
        await supabase.removeChannel(inviteChannel);
      }
      showToast("Calling " + (target.full_name || target.username) + "…");
    } catch (error) {
      console.error("Could not start Passogram call:", error);
      showToast(error instanceof Error ? error.message : "The call could not be started.");
      if (startedCallId) {
        await supabase.from("call_sessions").update({ status: "cancelled", ended_at: new Date().toISOString() }).eq("id", startedCallId).eq("status", "ringing");
        await cleanupAgoraVoiceSession();
        peerConnectionRef.current?.close();
        peerConnectionRef.current = null;
        localStreamRef.current?.getTracks().forEach(track => track.stop());
        localStreamRef.current = null;
        if (callChannelRef.current) await supabase.removeChannel(callChannelRef.current);
        callChannelRef.current = null;
        setCallId(null);
        setCallStage("idle");
        setVoiceRemoteReady(false);
      }
    } finally {
      callActionLockRef.current = false;
      setCallActionPending(false);
    }
  }

  async function acceptIncomingCall() {
    if (!incomingCall || !currentUserId || callActionLockRef.current) return;
    callActionLockRef.current = true;
    setCallActionPending(true);
    setVoiceRemoteReady(false);
    setVoicePlaybackBlocked(false);
    // Resume audio immediately in the accept gesture, before any Supabase awaits.
    const invite = incomingCall;
    try {
      AgoraRTC.resumeAudioContext();
      const { data: call, error } = await supabase.from("call_sessions").select("id,caller_id,callee_id,call_kind,status")
        .eq("id", invite.id).eq("callee_id", currentUserId).eq("status", "ringing").single();
      if (error) throw error;
      setCallId(call.id);
      setCallKind(call.call_kind);
      setCallSeconds(0);

      if (call.call_kind === "voice") {
        await startAgoraVoiceSession(call.id);
        const { data: acceptedCall, error: acceptError } = await supabase.from("call_sessions").update({ status: "accepted" })
          .eq("id", call.id).eq("status", "ringing").select("id").maybeSingle();
        if (acceptError) throw acceptError;
        if (!acceptedCall) throw new Error("This call is no longer ringing. Ask the caller to try again.");
        setIncomingCall(null);
        setCallStage("active");
        return;
      }

      const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: true });
      localStreamRef.current = stream;
      const channel = await subscribeCallChannel(call.id, async payload => {
        if (payload?.type === "offer") {
          const pc = peerConnectionRef.current;
          if (!pc) return;
          await pc.setRemoteDescription(new RTCSessionDescription(payload.description));
          const queuedCandidates = pendingIceCandidatesRef.current.splice(0);
          for (const candidate of queuedCandidates) {
            try { await pc.addIceCandidate(new RTCIceCandidate(candidate)); }
            catch (candidateError) { console.warn("Queued ICE candidate was not accepted:", candidateError); }
          }
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          await channel.send({ type: "broadcast", event: "signal", payload: { type: "answer", description: answer } });
          const { data: acceptedVideoCall, error: acceptVideoError } = await supabase.from("call_sessions").update({ status: "accepted" })
            .eq("id", call.id).eq("status", "ringing").select("id").maybeSingle();
          if (acceptVideoError) throw acceptVideoError;
          if (!acceptedVideoCall) {
            showToast("This call is no longer ringing. Ask the caller to try again.");
            await finishCall("cancelled");
            return;
          }
          setCallStage("active");
        } else if (payload?.type === "ice" && payload.candidate) {
          const activePc = peerConnectionRef.current;
          if (!activePc || !activePc.remoteDescription) {
            pendingIceCandidatesRef.current.push(payload.candidate);
          } else {
            try { await activePc.addIceCandidate(new RTCIceCandidate(payload.candidate)); }
            catch (candidateError) { console.warn("ICE candidate was not accepted:", candidateError); }
          }
        } else if (payload?.type === "hangup") {
          finishCall("completed");
        }
      });
      const pc = createPeer(channel);
      stream.getTracks().forEach(track => pc.addTrack(track, stream));
      setIncomingCall(null);
      await channel.send({ type: "broadcast", event: "signal", payload: { type: "ready" } });
      setCallStage("active");
    } catch (error) {
      console.error("Could not accept Passogram call:", error);
      await supabase.from("call_sessions").update({ status: "rejected", ended_at: new Date().toISOString() }).eq("id", invite.id).eq("status", "ringing");
      await cleanupAgoraVoiceSession();
      localStreamRef.current?.getTracks().forEach(track => track.stop());
      localStreamRef.current = null;
      if (callChannelRef.current) await supabase.removeChannel(callChannelRef.current);
      callChannelRef.current = null;
      setCallId(null);
      setIncomingCall(null);
      setCallStage("idle");
      setVoiceRemoteReady(false);
      showToast(error instanceof Error ? error.message : "The call could not be answered.");
    } finally {
      callActionLockRef.current = false;
      setCallActionPending(false);
    }
  }

  async function declineIncomingCall() {
    if (!incomingCall || callActionLockRef.current) return;
    callActionLockRef.current = true;
    setCallActionPending(true);
    try {
      const { error } = await supabase.from("call_sessions").update({ status: "rejected", ended_at: new Date().toISOString() })
        .eq("id", incomingCall.id).eq("status", "ringing");
      if (error) throw error;
      setIncomingCall(null);
    } catch (error) {
      console.error("Could not decline Passogram call:", error);
      showToast("The call could not be declined. Please try again.");
    } finally {
      callActionLockRef.current = false;
      setCallActionPending(false);
    }
  }

  async function finishCall(status: "completed" | "cancelled" = "completed") {
    if (callId && callChannelRef.current) {
      await callChannelRef.current.send({ type: "broadcast", event: "signal", payload: { type: "hangup" } });
    }
    if (callId) {
      await supabase.from("call_sessions").update({
        status: status === "cancelled" ? "cancelled" : "ended",
        ended_at: new Date().toISOString()
      }).eq("id", callId).in("status", ["ringing", "accepted"]);
    }
    if (callStage === "active" || callStage === "mini" || callStage === "outgoing") {
      setCallHistory(items => [{ id: `call-${Date.now()}`, kind: callKind, duration: callSeconds, time: timeNow(), status }, ...items].slice(0, 12));
    }
    await cleanupAgoraVoiceSession();
    peerConnectionRef.current?.close();
    peerConnectionRef.current = null;
    pendingIceCandidatesRef.current = [];
    localStreamRef.current?.getTracks().forEach(track => track.stop());
    localStreamRef.current = null;
    setRemoteStream(null);
    if (callChannelRef.current) {
      await supabase.removeChannel(callChannelRef.current);
      callChannelRef.current = null;
    }
    setCallId(null);
    setIncomingCall(null);
    setCallStage("idle");
    setVoiceRemoteReady(false);
    setVoicePlaybackBlocked(false);
    setCallSeconds(0);
    setCallControlsVisible(true);
    callBackArmed.current = false;
  }

  async function resumeVoicePlayback() {
    try {
      await AgoraRTC.resumeAudioContext();
      const track = agoraRemoteAudioTrackRef.current;
      if (!track) throw new Error("The other person's audio track is not available yet.");
      voiceAutoplayBlockedRef.current = false;
      await track.play();
      if (voiceAutoplayBlockedRef.current) throw new Error("Your browser is still blocking audio playback. Tap Resume audio again.");
      setVoicePlaybackBlocked(false);
      setVoiceRemoteReady(true);
    } catch (error) {
      console.error("Passogram audio playback could not be resumed:", error);
      showToast(error instanceof Error ? error.message : "Audio could not be resumed. Please try again.");
    }
  }

  function callTime(seconds: number) {
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  }

  useEffect(() => {
    voiceSecondsRef.current = voiceSeconds;
  }, [voiceSeconds]);

  useEffect(() => {
    if (!voiceRecording || voicePaused) return;
    const timer = window.setInterval(() => {
      setVoiceSeconds(seconds => {
        const next = seconds + 1;
        voiceSecondsRef.current = next;
        return next;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [voiceRecording, voicePaused]);

  useEffect(() => () => {
    voiceUrlsRef.current.forEach(url => URL.revokeObjectURL(url));
    voiceUrlsRef.current = [];
    if (voiceAnalyserFrameRef.current !== null) cancelAnimationFrame(voiceAnalyserFrameRef.current);
    voiceAnalyserRef.current = null;
    void voiceAudioContextRef.current?.close();
    voiceAudioContextRef.current = null;
  }, []);
  useEffect(() => {
    if (!messagePeerId) return;
    let active = true;
    const refreshPeerActivity = async () => {
      const { data, error } = await supabase.rpc("get_profile_activity", { p_user_ids: [messagePeerId] });
      if (error || !active) return;
      const status = (data ?? []).find((item: { user_id: string }) => item.user_id === messagePeerId);
      setPeerActivity({ isOnline: Boolean(status?.is_online), lastActiveAt: status?.last_active_at ?? null });
    };
    void refreshPeerActivity();
    const interval = window.setInterval(() => { void refreshPeerActivity(); }, 30000);
    return () => { active = false; window.clearInterval(interval); };
  }, [messagePeerId]);

  const [menuOpen, setMenuOpen] = useState(false);
  const [menuSection, setMenuSection] = useState("");
  const [attachmentOpen, setAttachmentOpen] = useState(false);
  const [attachmentClosing, setAttachmentClosing] = useState(false);
  const [gameOpen, setGameOpen] = useState(false);
  const [selectedGame, setSelectedGame] = useState<GameId>("tic-tac-toe");
  const [composerColour, setComposerColour] = useState(() => {
    try { return localStorage.getItem(`passogram-composer-${person.handle}`) || "#191e32"; } catch { return "#191e32"; }
  });
  const [theme, setTheme] = useState(chatThemes[0]);
  const [pendingTheme, setPendingTheme] = useState(chatThemes[0]);
  const [backgroundPreset, setBackgroundPreset] = useState("");
  const [backgroundImage, setBackgroundImage] = useState("");
  const [backgroundBusy, setBackgroundBusy] = useState(false);

  useEffect(() => {
    if (!currentUserId || !messagePeerId) {
      setBackgroundPreset("");
      setBackgroundImage("");
      return;
    }
    const userA = currentUserId < messagePeerId ? currentUserId : messagePeerId;
    const userB = currentUserId < messagePeerId ? messagePeerId : currentUserId;
    let active = true;
    const applySavedPreference = async (row: { background_preset?: string | null; background_path?: string | null } | null) => {
      if (!row) {
        if (active) { setBackgroundPreset(""); setBackgroundImage(""); }
        return;
      }
      if (row.background_path) {
        const { data, error } = await supabase.storage.from("passogram-direct-chat-backgrounds").createSignedUrl(row.background_path, 86400);
        if (!active) return;
        if (error || !data?.signedUrl) {
          console.warn("Private chat background could not be loaded:", error?.message);
          setBackgroundPreset("");
          setBackgroundImage("");
          return;
        }
        setBackgroundPreset("");
        setBackgroundImage(data.signedUrl);
      } else {
        if (active) {
          setBackgroundPreset(row.background_preset || "");
          setBackgroundImage("");
        }
      }
    };
    const loadPreference = async () => {
      const { data, error } = await supabase.from("passogram_direct_chat_preferences")
        .select("background_preset,background_path")
        .eq("user_a", userA).eq("user_b", userB).maybeSingle();
      if (error) {
        console.warn("Private chat background preference could not be loaded:", error.message);
        return;
      }
      await applySavedPreference(data);
    };
    void loadPreference();
    const channel = supabase.channel(`direct-chat-background:${userA}:${userB}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "passogram_direct_chat_preferences" }, async payload => {
        const row = (payload.eventType === "DELETE" ? payload.old : payload.new) as {
          user_a?: string; user_b?: string; background_preset?: string | null; background_path?: string | null;
        };
        if (row.user_a !== userA || row.user_b !== userB) return;
        await applySavedPreference(payload.eventType === "DELETE" ? null : row);
      }).subscribe();
    return () => {
      active = false;
      void supabase.removeChannel(channel);
    };
  }, [currentUserId, messagePeerId]);

  const [toast, setToast] = useState("");
  const [liveEffectsEnabled, setLiveEffectsEnabled] = useState(() => {
    try { return localStorage.getItem(`passogram-live-effects-${person.handle}`) !== "off"; } catch { return true; }
  });
  const [activeLiveEmotion, setActiveLiveEmotion] = useState<LiveEmotion | null>(null);
  const lastEmotionMessageIdRef = useRef(messages[messages.length - 1]?.id ?? "");
  const emotionDismissTimerRef = useRef<number | null>(null);
  useEffect(() => {
    const latest = messages[messages.length - 1];
    if (!latest || latest.id === lastEmotionMessageIdRef.current) return;
    lastEmotionMessageIdRef.current = latest.id;
    if (!liveEffectsEnabled || latest.kind) return;
    const emotion = detectLiveEmotion(latest.text);
    if (!emotion) return;
    setActiveLiveEmotion(emotion);
    if (emotionDismissTimerRef.current !== null) window.clearTimeout(emotionDismissTimerRef.current);
    emotionDismissTimerRef.current = window.setTimeout(() => setActiveLiveEmotion(null), 15800);
  }, [messages, liveEffectsEnabled]);
  useEffect(() => () => { if (emotionDismissTimerRef.current !== null) window.clearTimeout(emotionDismissTimerRef.current); }, []);

  const [searchText, setSearchText] = useState("");
  const [pinnedMessages, setPinnedMessages] = useState<string[]>([]);
  const [muted, setMuted] = useState(false);
  const [expiry, setExpiry] = useState("Off");
  const [selectedMessage, setSelectedMessage] = useState<string | null>(null);
  const [messageMenuMore, setMessageMenuMore] = useState(false);
  const [forwardingMessage, setForwardingMessage] = useState<ChatMessage | null>(null);
  const [translatingMessage, setTranslatingMessage] = useState<ChatMessage | null>(null);
  const [translationTarget, setTranslationTarget] = useState("sw");
  const [translationResult, setTranslationResult] = useState("");
  const [translationBusy, setTranslationBusy] = useState(false);
  const [translationError, setTranslationError] = useState("");
  const [messageReactions, setMessageReactions] = useState<Record<string, string>>({});
  const [unsendRemaining, setUnsendRemaining] = useState(9);
  const [reactionStickerTarget, setReactionStickerTarget] = useState<string | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const suppressMessageClickRef = useRef(false);
  const [replyDraft, setReplyDraft] = useState<ChatMessage | null>(null);
  const messageGestureRef = useRef<{ pointerId: number; messageId: string; startX: number; startY: number; replied: boolean; longPressed: boolean } | null>(null);
  const [selectedGalleryMedia, setSelectedGalleryMedia] = useState<{ file: File; url: string; isVideo: boolean; cameraCapture?: boolean } | null>(null);
  const [photoEditorOpen, setPhotoEditorOpen] = useState(false);
  const [cameraStream, setCameraStream] = useState<MediaStream | null>(null);
  const [cameraFacing, setCameraFacing] = useState<"environment" | "user">("environment");
  const [cameraRollDirection, setCameraRollDirection] = useState<"left" | "right">("left");
  const cameraVideoRef = useRef<HTMLVideoElement>(null);
  const [chatMediaTool, setChatMediaTool] = useState<"Stickers" | "GIFs" | "Drawing" | "DrawingOptions" | "Draw on screen" | null>(null);
  const [gifSheetExpanded, setGifSheetExpanded] = useState(false);
  const gifSheetPointerStart = useRef<number | null>(null);
  const [chatScreenAnnotation, setChatScreenAnnotation] = useState<string | null>(() => { try { return localStorage.getItem(`passogram-chat-annotation-${person.handle}`); } catch { return null; } });
  const [chatGifSearch, setChatGifSearch] = useState("");
  const [chatGifs, setChatGifs] = useState<Array<{ id: string; title: string; preview: string; original: string }>>([]);
  const [chatGifsLoading, setChatGifsLoading] = useState(false);
  const [, setChatGifsError] = useState("");
  const [giphyUnavailable, setGiphyUnavailable] = useState(false);
  const [gifTab, setGifTab] = useState("Trending");
  const [vaultGifs, setVaultGifs] = useState<VaultGif[]>([]);
  const [vaultUrls, setVaultUrls] = useState<Array<{id:string;name:string;url:string}>>([]);
  const [vaultError, setVaultError] = useState("");
  const [selectedChatGif, setSelectedChatGif] = useState<{ id: string; title: string; preview: string; original: string } | null>(null);
  const chatDrawingRef = useRef<HTMLCanvasElement>(null);
  const chatDrawingActive = useRef(false);
  const chatDrawingHistory = useRef<string[]>([]);
  const chatDrawingHistoryIndex = useRef(0);
  const chatEyeDropperMode = useRef(false);
  const [chatBrushColour, setChatBrushColour] = useState("#d8c5ff");
  const [chatBrushSize, setChatBrushSize] = useState(7);
  const [chatEraser, setChatEraser] = useState(false);
  const [chatCanUndo, setChatCanUndo] = useState(false);
  const [chatCanRedo, setChatCanRedo] = useState(false);

  useEffect(() => {
    const video = cameraVideoRef.current;
    if (!cameraStream || !video) return;
    video.srcObject = cameraStream;
    void video.play().catch(() => showToast("The camera preview could not start. Please try again."));
    return () => {
      cameraStream.getTracks().forEach(track => track.stop());
      if (video.srcObject === cameraStream) video.srcObject = null;
    };
  }, [cameraStream]);


  useEffect(() => {
    if (chatMediaTool !== "Drawing" && chatMediaTool !== "Draw on screen") return;
    const canvas = chatDrawingRef.current;
    if (!canvas) return;
    canvas.getContext("2d")?.clearRect(0, 0, canvas.width, canvas.height);
    chatDrawingHistory.current = [canvas.toDataURL("image/png")];
    chatDrawingHistoryIndex.current = 0;
    setChatCanUndo(false); setChatCanRedo(false); setChatEraser(false);
  }, [chatMediaTool]);

  function saveChatDrawingHistory() {
    const canvas = chatDrawingRef.current; if (!canvas) return;
    const next = chatDrawingHistory.current.slice(0, chatDrawingHistoryIndex.current + 1);
    next.push(canvas.toDataURL("image/png"));
    if (next.length > 25) next.shift();
    chatDrawingHistory.current = next; chatDrawingHistoryIndex.current = next.length - 1;
    setChatCanUndo(next.length > 1); setChatCanRedo(false);
  }
  function restoreChatDrawingHistory(index: number) {
    const canvas = chatDrawingRef.current; const snapshot = chatDrawingHistory.current[index];
    if (!canvas || !snapshot) return;
    const image = new window.Image();
    image.onload = () => { const ctx = canvas.getContext("2d"); if (ctx) { ctx.clearRect(0,0,canvas.width,canvas.height); ctx.drawImage(image,0,0,canvas.width,canvas.height); } };
    image.src = snapshot; chatDrawingHistoryIndex.current = index;
    setChatCanUndo(index > 0); setChatCanRedo(index < chatDrawingHistory.current.length - 1);
  }
  function handleChatDrawingStart(event: ReactPointerEvent<HTMLCanvasElement>) {
    const canvas = event.currentTarget; const rect = canvas.getBoundingClientRect();
    const x = (event.clientX - rect.left) * canvas.width / rect.width;
    const y = (event.clientY - rect.top) * canvas.height / rect.height;
    const ctx = canvas.getContext("2d"); if (!ctx) return;
    if (chatEyeDropperMode.current) {
      const pixel = ctx.getImageData(Math.max(0,Math.min(canvas.width-1,Math.round(x))),Math.max(0,Math.min(canvas.height-1,Math.round(y))),1,1).data;
      setChatBrushColour("#" + [pixel[0],pixel[1],pixel[2]].map(v=>v.toString(16).padStart(2,"0")).join(""));
      chatEyeDropperMode.current = false; return;
    }
    chatDrawingActive.current = true; canvas.setPointerCapture(event.pointerId);
    ctx.beginPath(); ctx.moveTo(x,y); ctx.lineCap = "round"; ctx.lineJoin = "round";
    ctx.lineWidth = chatBrushSize * Math.max(1, canvas.width / 500);
    ctx.globalCompositeOperation = chatEraser ? "destination-out" : "source-over";
    ctx.strokeStyle = chatBrushColour;
  }
  function handleChatDrawingMove(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (!chatDrawingActive.current) return;
    const canvas = event.currentTarget; const rect = canvas.getBoundingClientRect(); const ctx = canvas.getContext("2d"); if (!ctx) return;
    ctx.lineTo((event.clientX-rect.left)*canvas.width/rect.width,(event.clientY-rect.top)*canvas.height/rect.height); ctx.stroke();
  }
  function handleChatDrawingEnd() {
    if (!chatDrawingActive.current) return;
    chatDrawingActive.current = false;
    const ctx = chatDrawingRef.current?.getContext("2d"); if (ctx) ctx.globalCompositeOperation = "source-over";
    saveChatDrawingHistory();
  }
  async function chooseChatEyeDropper() {
    const EyeDropperApi = (window as Window & { EyeDropper?: new () => { open: () => Promise<{ sRGBHex: string }> } }).EyeDropper;
    if (EyeDropperApi) {
      try { const result = await new EyeDropperApi().open(); setChatBrushColour(result.sRGBHex); }
      catch { /* user cancelled */ }
    } else {
      chatEyeDropperMode.current = true;
      showToast("Tap a colour on the drawing canvas to pick it.");
    }
  }

  useEffect(() => { if (chatMediaTool !== "GIFs") return; let active = true; void readGifVault().then(items => { if (active) setVaultGifs(items); }).catch(() => { if (active) setVaultError("Could not open your GIF Vault on this device."); }); return () => { active = false; }; }, [chatMediaTool]);
  useEffect(() => { const urls = vaultGifs.map(gif => ({id:gif.id,name:gif.name,url:URL.createObjectURL(gif.blob)})); setVaultUrls(urls); return () => urls.forEach(item => URL.revokeObjectURL(item.url)); }, [vaultGifs]);
  useEffect(() => {
    if (chatMediaTool !== "GIFs" || gifTab === "My Vault") return;
    const apiKey = import.meta.env.VITE_GIPHY_API_KEY;
    if (!apiKey) { setChatGifs([]); setChatGifsError("GIPHY is temporarily unavailable."); setGiphyUnavailable(true); return; }
    let active = true;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setChatGifsLoading(true); setChatGifsError("");
      try {
        const endpoint = chatGifSearch.trim() ? "search" : "trending";
        const params = new URLSearchParams({ api_key: apiKey, rating: "g", limit: "18", ...(chatGifSearch.trim() ? { q: chatGifSearch.trim() } : {}) });
        const response = await fetch(`https://api.giphy.com/v1/gifs/${endpoint}?${params.toString()}`, { signal: controller.signal });
        if (!response.ok) throw new Error(`GIPHY request failed (${response.status}).`);
        const payload = await response.json() as { data?: Array<{ id: string; title?: string; images?: { fixed_width_small?: { url?: string }; fixed_height?: { url?: string }; downsized_medium?: { url?: string } } }> };
        const results = (payload.data ?? []).flatMap(gif => {
          const preview = gif.images?.fixed_width_small?.url ?? gif.images?.fixed_height?.url;
          const original = gif.images?.downsized_medium?.url ?? preview;
          return preview && original ? [{ id: gif.id, title: gif.title || "GIPHY", preview, original }] : [];
        });
        if (active) { if (!results.length) throw new Error("Empty GIPHY response"); setChatGifs(results); setGiphyUnavailable(false); setChatGifsError(""); }
      } catch (error) {
        if (active && !(error instanceof DOMException && error.name === "AbortError")) setChatGifsError("GIPHY is temporarily unavailable."); setGiphyUnavailable(true); setChatGifs([]);
      } finally { if (active) setChatGifsLoading(false); }
    }, chatGifSearch.trim() ? 320 : 0);
    return () => { active = false; controller.abort(); window.clearTimeout(timer); };
  }, [chatMediaTool, chatGifSearch, gifTab]);

  const groupedMessages = messages.filter(message => !searchText.trim() || message.text.toLowerCase().includes(searchText.toLowerCase()));
  const themeStyle = {
    "--private-chat-bg": theme.bg,
    "--private-incoming": theme.incoming,
    "--private-outgoing": theme.outgoing,
    "--private-accent": theme.accent,
    "--private-composer": composerColour
  } as CSSProperties;
  const selectedChatBackground = privateChatBackgrounds.find(item => item.id === backgroundPreset);
  const chatHistoryBackgroundStyle: CSSProperties | undefined = backgroundImage
    ? { backgroundImage: `linear-gradient(rgba(8,11,25,.36),rgba(8,11,25,.36)), url("${backgroundImage}")`, backgroundSize: "cover", backgroundPosition: "center" }
    : selectedChatBackground
      ? { backgroundImage: `linear-gradient(rgba(8,11,25,.24),rgba(8,11,25,.24)), ${selectedChatBackground.value}`, backgroundSize: "cover", backgroundPosition: "center" }
      : undefined;


  function startVoiceWaveMeter() {
    const analyser = voiceAnalyserRef.current;
    if (!analyser) return;
    if (voiceAnalyserFrameRef.current !== null) cancelAnimationFrame(voiceAnalyserFrameRef.current);
    const samples = new Uint8Array(analyser.fftSize);
    let lastSample = 0;
    const tick = (now: number) => {
      if (now - lastSample >= 85) {
        analyser.getByteTimeDomainData(samples);
        let sum = 0;
        for (let i = 0; i < samples.length; i++) {
          const value = (samples[i] - 128) / 128;
          sum += value * value;
        }
        const rms = Math.sqrt(sum / samples.length);
        const height = Math.max(3, Math.min(18, Math.round(3 + rms * 90)));
        const next = [...voiceWaveformRef.current.slice(-35), height];
        voiceWaveformRef.current = next;
        setVoiceWaveform(next);
        lastSample = now;
      }
      voiceAnalyserFrameRef.current = requestAnimationFrame(tick);
    };
    voiceAnalyserFrameRef.current = requestAnimationFrame(tick);
  }

  function stopVoiceWaveMeter() {
    if (voiceAnalyserFrameRef.current !== null) cancelAnimationFrame(voiceAnalyserFrameRef.current);
    voiceAnalyserFrameRef.current = null;
  }

  async function startVoiceRecording() {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      showToast("Voice recording is not supported in this browser. Please use Chrome.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      voiceStreamRef.current = stream;
      voiceChunksRef.current = [];
      voiceCancelRef.current = false;
      voiceWaveformRef.current = Array(36).fill(3);
      setVoiceWaveform(voiceWaveformRef.current);
      try {
        const audioContext = new AudioContext();
        const analyser = audioContext.createAnalyser();
        analyser.fftSize = 256;
        analyser.smoothingTimeConstant = 0.72;
        audioContext.createMediaStreamSource(stream).connect(analyser);
        voiceAudioContextRef.current = audioContext;
        voiceAnalyserRef.current = analyser;
      } catch {
        voiceAnalyserRef.current = null;
      }
      const recorder = new MediaRecorder(stream);
      voiceRecorderRef.current = recorder;
      recorder.ondataavailable = event => { if (event.data.size) voiceChunksRef.current.push(event.data); };
      recorder.onstop = () => {
        stopVoiceWaveMeter();
        stream.getTracks().forEach(track => track.stop());
        voiceStreamRef.current = null;
        voiceRecorderRef.current = null;
        voiceAnalyserRef.current = null;
        void voiceAudioContextRef.current?.close();
        voiceAudioContextRef.current = null;
        setVoiceRecording(false);
        setVoicePaused(false);
        if (!voiceCancelRef.current && voiceChunksRef.current.length) {
          const blob = new Blob(voiceChunksRef.current, { type: recorder.mimeType || "audio/webm" });
          const url = URL.createObjectURL(blob);
          voiceUrlsRef.current.push(url);
          setVoicePreview(previous => {
            if (previous?.url) { URL.revokeObjectURL(previous.url); voiceUrlsRef.current = voiceUrlsRef.current.filter(item => item !== previous.url); }
            return { url, duration: voiceSecondsRef.current, waveform: [...voiceWaveformRef.current] };
          });
          setVoicePreviewPlaying(false);
        }
      };
      recorder.start(250);
      startVoiceWaveMeter();
      setVoiceSeconds(0);
      setVoiceRecording(true);
      setVoicePaused(false);
      setAttachmentOpen(false);
    } catch (error) {
      const denied = error instanceof DOMException && (error.name === "NotAllowedError" || error.name === "PermissionDeniedError");
      showToast(denied ? "Microphone permission was denied. Allow microphone access in Android site settings." : "The microphone could not be opened. Please try again.");
    }
  }

  function toggleVoicePause() {
    const recorder = voiceRecorderRef.current;
    if (!recorder) return;
    if (recorder.state === "recording") { recorder.pause(); stopVoiceWaveMeter(); setVoicePaused(true); }
    else if (recorder.state === "paused") { recorder.resume(); startVoiceWaveMeter(); setVoicePaused(false); }
  }

  function finishVoiceRecording() {
    if (voiceRecorderRef.current && voiceRecorderRef.current.state !== "inactive") voiceRecorderRef.current.stop();
  }

  function cancelVoiceRecording() {
    voiceCancelRef.current = true;
    stopVoiceWaveMeter();
    if (voiceRecorderRef.current && voiceRecorderRef.current.state !== "inactive") voiceRecorderRef.current.stop();
    else {
      voiceStreamRef.current?.getTracks().forEach(track => track.stop());
      voiceStreamRef.current = null;
      setVoiceRecording(false);
      setVoicePaused(false);
    }
    setVoiceSeconds(0);
    setVoicePreview(null);
  }

  function discardVoicePreview() {
    if (voicePreview?.url) { URL.revokeObjectURL(voicePreview.url); voiceUrlsRef.current = voiceUrlsRef.current.filter(item => item !== voicePreview.url); }
    setVoicePreview(null);
    setVoicePreviewPlaying(false);
    setVoicePreviewSpeed(1);
    setVoicePreviewCurrentTime(0);
    setVoiceSeconds(0);
  }

  function toggleVoicePreview() {
    const audio = voicePreviewAudioRef.current;
    if (!audio) return;
    if (audio.paused) {
      audio.playbackRate = voicePreviewSpeed;
      void audio.play().then(() => setVoicePreviewPlaying(true)).catch(() => showToast("The voice preview could not play."));
    } else { audio.pause(); setVoicePreviewPlaying(false); }
  }

  function changeVoicePreviewSpeed() {
    const next = voicePreviewSpeed === 1 ? 1.5 : voicePreviewSpeed === 1.5 ? 2 : 1;
    setVoicePreviewSpeed(next);
    if (voicePreviewAudioRef.current) voicePreviewAudioRef.current.playbackRate = next;
  }

  async function sendVoicePreview() {
    if (!voicePreview) return;
    if (!currentUserId || !messagePeerId) {
      showToast("This Passogram conversation isn't ready yet. Please try again.");
      return;
    }
    const selected = voicePreview;
    let mediaPath = "";
    let messageSaved = false;
    try {
      showToast("Uploading your voice message…");
      const audioBlob = await fetch(selected.url).then(response => {
        if (!response.ok) throw new Error("The recorded voice message could not be read.");
        return response.blob();
      });
      const contentType = (audioBlob.type || "audio/webm").split(";")[0].trim().toLowerCase();
      const extension = contentType.includes("mp4") ? "m4a" : contentType.includes("ogg") ? "ogg" : contentType.includes("aac") ? "aac" : contentType.includes("mpeg") ? "mp3" : "webm";
      mediaPath = `${currentUserId}/${messagePeerId}/${crypto.randomUUID()}.${extension}`;
      const { error: uploadError } = await supabase.storage.from("passogram-media").upload(mediaPath, audioBlob, {
        contentType, cacheControl: "31536000", upsert: false
      });
      if (uploadError) throw uploadError;
      const body = DIRECT_MEDIA_MESSAGE_PREFIX + JSON.stringify({ path: mediaPath, audio: true, duration: selected.duration });
      const { data, error } = await supabase.from("direct_messages")
        .insert({ sender_id: currentUserId, recipient_id: messagePeerId, body, reply_to_id: replyDraft?.id ?? null })
        .select("id,sender_id,recipient_id,body,created_at,reply_to_id")
        .single();
      if (error || !data) throw error ?? new Error("The voice message could not be saved.");
      messageSaved = true;
      const time = new Date(data.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      const next = await resolveDirectChatMedia({
        id: data.id, text: "Voice message", fromMe: true, time, mediaPath,
        mediaIsAudio: true, kind: "voice", duration: selected.duration,
        replyToId: data.reply_to_id ?? undefined, readAt: null, persisted: true
      });
      pendingOwnMessageScrollRef.current = true;
      setMessages(current => current.some(item => item.id === next.id) ? current : [...current, next]);
      setShowFirstContactIntro(false);
      onMessageSent("Voice message", time);
      setReplyDraft(null);
      setVoicePreview(null);
      setVoicePreviewPlaying(false);
      setVoicePreviewSpeed(1);
      setVoicePreviewCurrentTime(0);
      setVoiceSeconds(0);
    } catch (error) {
      if (mediaPath && !messageSaved) await supabase.storage.from("passogram-media").remove([mediaPath]);
      console.error("Passogram voice message could not be sent:", error);
      showToast("Your voice message couldn't be sent. Please try again.");
    }
  }

  async function sendGifMessage(url: string) {
    if (!currentUserId || !messagePeerId) {
      showToast("This Passogram conversation isn't ready yet. Please try again.");
      return false;
    }
    if (!/^https:\/\//i.test(url)) {
      showToast("This GIF cannot be shared with the other person.");
      return false;
    }
    const body = GIPHY_MESSAGE_PREFIX + JSON.stringify({ url });
    const { data, error } = await supabase.from("direct_messages")
      .insert({ sender_id: currentUserId, recipient_id: messagePeerId, body, reply_to_id: replyDraft?.id ?? null })
      .select("id,sender_id,recipient_id,body,created_at,reply_to_id")
      .single();
    if (error || !data) {
      console.error("Passogram GIF could not be sent:", error);
      showToast("Your GIF couldn't be sent. Please try again.");
      return false;
    }
    const next: ChatMessage = {
      id: data.id, text: "GIF", imageUrl: url, fromMe: true,
      time: new Date(data.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
      replyToId: data.reply_to_id ?? undefined, readAt: null, persisted: true
    };
    pendingOwnMessageScrollRef.current = true;
    setMessages(current => current.some(item => item.id === next.id) ? current : [...current, next]);
    onMessageSent("GIF", next.time);
    setReplyDraft(null);
    return true;
  }

  async function sendStickerMessage(sticker: { id: string; name: string; url: string }) {
    if (!currentUserId || !messagePeerId) {
      showToast("This Passogram conversation isn't ready yet. Please try again.");
      return false;
    }
    if (!/^https:\/\//i.test(sticker.url)) {
      showToast("This sticker cannot be shared with the other person.");
      return false;
    }
    const stickerName = sticker.name.trim().slice(0, 80) || "Sticker";
    const body = STICKER_MESSAGE_PREFIX + JSON.stringify({ name: stickerName, url: sticker.url });
    const { data, error } = await supabase.from("direct_messages")
      .insert({ sender_id: currentUserId, recipient_id: messagePeerId, body, reply_to_id: replyDraft?.id ?? null })
      .select("id,sender_id,recipient_id,body,created_at,reply_to_id")
      .single();
    if (error || !data) {
      console.error("Passogram sticker could not be sent:", error);
      showToast("Your sticker couldn't be sent. Please try again.");
      return false;
    }
    const next: ChatMessage = {
      id: data.id, text: stickerName, imageUrl: sticker.url, kind: "sticker", fromMe: true,
      time: new Date(data.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
      replyToId: data.reply_to_id ?? undefined, readAt: null, persisted: true
    };
    pendingOwnMessageScrollRef.current = true;
    setMessages(current => current.some(item => item.id === next.id) ? current : [...current, next]);
    setShowFirstContactIntro(false);
    onMessageSent("Sticker: " + stickerName, next.time);
    setReplyDraft(null);
    return true;
  }

  async function sendMessage(event?: FormEvent<HTMLFormElement>, textOverride?: string) {
    event?.preventDefault();
    const text = (textOverride ?? draft).trim();
    if (!text) return;
    if (!currentUserId || !messagePeerId) {
      showToast("This Passogram conversation isn't ready yet. Please try again.");
      return;
    }
    const { data, error } = await supabase.from("direct_messages")
      .insert({ sender_id: currentUserId, recipient_id: messagePeerId, body: text, reply_to_id: replyDraft?.id ?? null })
      .select("id,sender_id,recipient_id,body,created_at,reply_to_id")
      .single();
    if (error || !data) {
      console.error("Passogram message could not be sent:", error);
      showToast("Your message couldn't be sent. Please try again.");
      return;
    }
    const next: ChatMessage = {
      id: data.id, text: data.body, fromMe: true,
      time: new Date(data.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
      replyToId: data.reply_to_id ?? undefined, readAt: null,
      persisted: true
    };
    pendingOwnMessageScrollRef.current = true;
    setMessages(current => current.some(item => item.id === next.id) ? current : [...current, next]);
    setShowFirstContactIntro(false);
    onMessageSent(text, next.time);
    setDraft("");
    setReplyDraft(null);
    setAttachmentOpen(false);
    
  }

  function sendGreeting(greeting: string) {
    sendMessage(undefined, greeting);
  }

  function showToast(message: string) {
    setToast(message);
    window.setTimeout(() => setToast(""), 2600);
  }

  function chooseComposerColour(colour: string) {
    setComposerColour(colour);
    try { localStorage.setItem(`passogram-composer-${person.handle}`, colour); } catch { /* local preference only */ }
  }

  function applyTheme() {
    setTheme(pendingTheme);
    setMenuSection("");
    showToast("Shared chat theme updated in this preview.");
  }

  async function saveChatBackground(preset: string | null, file?: File) {
    if (!currentUserId || !messagePeerId) {
      showToast("This conversation is still loading. Try again in a moment.");
      return;
    }
    if (file && (!["image/jpeg", "image/png", "image/webp", "image/gif"].includes(file.type) || file.size > 4 * 1024 * 1024)) {
      showToast("Choose a JPG, PNG, WebP or GIF image under 4 MB.");
      return;
    }
    const userA = currentUserId < messagePeerId ? currentUserId : messagePeerId;
    const userB = currentUserId < messagePeerId ? messagePeerId : currentUserId;
    let uploadedPath: string | null = null;
    let signedUrl = "";
    setBackgroundBusy(true);
    try {
      if (file) {
        const extension = file.type === "image/jpeg" ? "jpg" : file.type.split("/")[1];
        uploadedPath = `${userA}/${userB}/${crypto.randomUUID()}.${extension}`;
        const { error: uploadError } = await supabase.storage.from("passogram-direct-chat-backgrounds")
          .upload(uploadedPath, file, { contentType: file.type, upsert: false });
        if (uploadError) throw uploadError;
        const { data, error: signedError } = await supabase.storage.from("passogram-direct-chat-backgrounds")
          .createSignedUrl(uploadedPath, 86400);
        if (signedError || !data?.signedUrl) throw signedError ?? new Error("The uploaded background could not be previewed.");
        signedUrl = data.signedUrl;
      }
      const { data: previous, error: lookupError } = await supabase.from("passogram_direct_chat_preferences")
        .select("background_path").eq("user_a", userA).eq("user_b", userB).maybeSingle();
      if (lookupError) throw lookupError;
      const { data: saved, error: saveError } = await supabase.from("passogram_direct_chat_preferences")
        .upsert({
          user_a: userA, user_b: userB,
          background_preset: file ? null : preset,
          background_path: uploadedPath,
          updated_at: new Date().toISOString()
        }, { onConflict: "user_a,user_b" })
        .select("user_a").maybeSingle();
      if (saveError || !saved) throw saveError ?? new Error("Supabase did not confirm the background update.");
      setBackgroundPreset(file ? "" : preset || "");
      setBackgroundImage(signedUrl);
      if (previous?.background_path && previous.background_path !== uploadedPath) {
        const { error } = await supabase.storage.from("passogram-direct-chat-backgrounds").remove([previous.background_path]);
        if (error) console.warn("Previous chat background cleanup failed:", error.message);
      }
      showToast("Shared chat background updated for both participants.");
    } catch (error) {
      if (uploadedPath) await supabase.storage.from("passogram-direct-chat-backgrounds").remove([uploadedPath]);
      console.error("Private chat background could not be saved:", error);
      showToast("Background could not be saved. Please try again.");
    } finally {
      setBackgroundBusy(false);
    }
  }

  async function resetChatBackground() {
    if (!currentUserId || !messagePeerId) return;
    const userA = currentUserId < messagePeerId ? currentUserId : messagePeerId;
    const userB = currentUserId < messagePeerId ? messagePeerId : currentUserId;
    setBackgroundBusy(true);
    try {
      const { data: previous, error: lookupError } = await supabase.from("passogram_direct_chat_preferences")
        .select("background_path").eq("user_a", userA).eq("user_b", userB).maybeSingle();
      if (lookupError) throw lookupError;
      const { error } = await supabase.from("passogram_direct_chat_preferences")
        .delete().eq("user_a", userA).eq("user_b", userB);
      if (error) throw error;
      if (previous?.background_path) {
        const { error: removeError } = await supabase.storage.from("passogram-direct-chat-backgrounds").remove([previous.background_path]);
        if (removeError) console.warn("Chat background cleanup failed:", removeError.message);
      }
      setBackgroundPreset("");
      setBackgroundImage("");
      showToast("Chat background reset.");
    } catch (error) {
      console.error("Private chat background could not be reset:", error);
      showToast("Background could not be reset. Please try again.");
    } finally {
      setBackgroundBusy(false);
    }
  }

  function selectBackground(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (file) void saveChatBackground(null, file);
  }

  function handleGifSheetPointerDown(event: ReactPointerEvent<HTMLDivElement>) { gifSheetPointerStart.current = event.clientY; event.currentTarget.setPointerCapture(event.pointerId); }
  function handleGifSheetPointerUp(event: ReactPointerEvent<HTMLDivElement>) { const start = gifSheetPointerStart.current; gifSheetPointerStart.current = null; if (start === null) return; const delta = event.clientY - start; if (delta < -45) setGifSheetExpanded(true); else if (delta > 70) { if (gifSheetExpanded) setGifSheetExpanded(false); else setChatMediaTool(null); } }
  function closeAttachmentMenu() {
    if (!attachmentOpen || attachmentClosing) return;
    setAttachmentClosing(true);
    // Keep the cards mounted through the final staggered reverse-shuffle.
    window.setTimeout(() => {
      setAttachmentOpen(false);
      setAttachmentClosing(false);
    }, 740);
  }

  function toggleAttachmentMenu() {
    if (attachmentOpen) {
      closeAttachmentMenu();
      return;
    }
    setAttachmentClosing(false);
    setAttachmentOpen(true);
  }

  useEffect(() => {
    if (cameraVideoRef.current && cameraStream) cameraVideoRef.current.srcObject = cameraStream;
    return () => { cameraStream?.getTracks().forEach(track => track.stop()); };
  }, [cameraStream]);

  async function openDeviceCamera() {
    if (!navigator.mediaDevices?.getUserMedia) {
      showToast("Camera access is unavailable in this browser. Try opening Passogram in Chrome.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: cameraFacing } }, audio: false });
      setCameraStream(stream);
    } catch (error) {
      const denied = error instanceof DOMException && (error.name === "NotAllowedError" || error.name === "PermissionDeniedError");
      showToast(denied ? "Camera permission was denied. Allow camera access in Android site settings, then try again." : "The camera could not be opened. Please try again.");
    }
  }

  async function flipDeviceCamera() {
    if (!cameraStream || !navigator.mediaDevices?.getUserMedia) return;
    const nextFacing = cameraFacing === "environment" ? "user" : "environment";
    setCameraRollDirection(nextFacing === "user" ? "left" : "right");
    cameraStream.getTracks().forEach(track => track.stop());
    try {
      const nextStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: nextFacing } }, audio: false });
      setCameraFacing(nextFacing);
      setCameraStream(nextStream);
    } catch {
      showToast("The other camera is unavailable. You can keep using the current camera or try again.");
    }
  }

  function closeDeviceCamera() {
    cameraStream?.getTracks().forEach(track => track.stop());
    setCameraStream(null);
  }

  function selectGalleryMedia(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/") && !file.type.startsWith("video/")) {
      showToast("Please choose an image or video from your Gallery.");
      return;
    }
    setSelectedGalleryMedia(current => {
      if (current) URL.revokeObjectURL(current.url);
      return { file, url: URL.createObjectURL(file), isVideo: file.type.startsWith("video/") };
    });
  }

  function cancelGalleryMedia() {
    if (selectedGalleryMedia) URL.revokeObjectURL(selectedGalleryMedia.url);
    setSelectedGalleryMedia(null);
  }

  async function sendGalleryMedia() {
    if (!selectedGalleryMedia) return;
    if (!currentUserId || !messagePeerId) { showToast("This Passogram conversation isn't ready yet. Please try again."); return; }
    const selected = selectedGalleryMedia;
    const file = selected.file;
    const isVideo = selected.isVideo;
    const extension = (file.name.split(".").pop() || (isVideo ? "mp4" : "jpg")).replace(/[^a-zA-Z0-9]/g, "").slice(0, 8) || (isVideo ? "mp4" : "jpg");
    const mediaPath = currentUserId + "/" + messagePeerId + "/" + crypto.randomUUID() + "." + extension;
    try {
      showToast("Uploading your " + (isVideo ? "video" : "photo") + "…");
      const { error: uploadError } = await supabase.storage.from("passogram-media").upload(mediaPath, file, {
        contentType: file.type || (isVideo ? "video/mp4" : "image/jpeg"), cacheControl: "31536000", upsert: false
      });
      if (uploadError) throw uploadError;
      const body = DIRECT_MEDIA_MESSAGE_PREFIX + JSON.stringify({ path: mediaPath, video: isVideo });
      const { data, error } = await supabase.from("direct_messages")
        .insert({ sender_id: currentUserId, recipient_id: messagePeerId, body, reply_to_id: replyDraft?.id ?? null })
        .select("id,sender_id,recipient_id,body,created_at,reply_to_id")
        .single();
      if (error || !data) {
        await supabase.storage.from("passogram-media").remove([mediaPath]);
        throw error ?? new Error("The media message was not saved.");
      }
      const time = new Date(data.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      const next = await resolveDirectChatMedia({ id: data.id, text: isVideo ? "Video" : "Photo", fromMe: true, time, mediaPath, mediaIsVideo: isVideo, replyToId: data.reply_to_id ?? undefined, readAt: null, persisted: true });
      pendingOwnMessageScrollRef.current = true;
      setMessages(current => current.some(item => item.id === next.id) ? current : [...current, next]);
      onMessageSent(next.text, next.time);
      setReplyDraft(null);
      URL.revokeObjectURL(selected.url);
      setSelectedGalleryMedia(null);
      setAttachmentOpen(false);
    } catch (error) {
      console.error("Passogram private media could not be sent:", error);
      showToast("Your " + (isVideo ? "video" : "photo") + " couldn't be sent. Please try again.");
    }
  }

  function captureCameraPhoto() {
    const video = cameraVideoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) { showToast("The camera is still starting. Please try again."); return; }
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth; canvas.height = video.videoHeight;
    const context = canvas.getContext("2d");
    if (!context) { showToast("This photo could not be captured. Please try again."); return; }
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(blob => {
      if (!blob) { showToast("This photo could not be saved. Please try again."); return; }
      const file = new File([blob], "passogram-camera-photo.jpg", { type: "image/jpeg" });
      setSelectedGalleryMedia({ file, url: URL.createObjectURL(file), isVideo: false, cameraCapture: true });
      closeDeviceCamera();
    }, "image/jpeg", 0.92);
  }

  async function applyEditedPhoto(imageDataUrl: string) {
    const response = await fetch(imageDataUrl);
    const blob = await response.blob();
    const file = new File([blob], "passogram-edited-photo.jpg", { type: "image/jpeg" });
    const url = URL.createObjectURL(file);
    setSelectedGalleryMedia(current => {
      if (current) URL.revokeObjectURL(current.url);
      return current ? { ...current, file, url, isVideo: false } : current;
    });
    setPhotoEditorOpen(false);
  }

  function handleAttachment(label: string) {
    closeAttachmentMenu();
    if (label === "Gallery" || label === "Camera") {
      const input = document.getElementById("private-chat-media-input") as HTMLInputElement | null;
      if (input) {
        input.accept = "image/*,video/*";
        if (label === "Camera") input.setAttribute("capture", "environment");
        else input.removeAttribute("capture");
        input.click();
      }
      return;
    }
    if (label === "Drawing") { setChatMediaTool("DrawingOptions"); return; }
    if (label === "Stickers" || label === "GIFs") {
      if (label === "GIFs") { setChatGifSearch(""); setSelectedChatGif(null); setChatGifsError(""); setGifTab("Trending"); setGiphyUnavailable(false); }
      setGifSheetExpanded(false);
      setChatMediaTool(label);
      return;
    }
    if (label === "Games") { setGameOpen(true); return; }
    showToast(`${label} sharing will be connected with the messaging services.`);
  }

  async function sendGameInvite() {
    if (!messagePeerId) { showToast("This Passogram conversation isn't ready yet. Please try again."); return; }
    setGameOpen(false);
    try {
      // The database creates the match and posts the invitation message together.
      await challenge(selectedGame, [messagePeerId]);
      pendingOwnMessageScrollRef.current = true;
      setShowFirstContactIntro(false);
    } catch (error) {
      console.error("Passogram game invitation could not be sent:", error);
      showToast(error instanceof Error ? error.message : "Your invitation couldn't be sent. Please try again.");
    }
  }

  function openMessageMenu(messageId: string) {
    cancelMessageLongPress();
    suppressMessageClickRef.current = true;
    setSelectedMessage(messageId);
    setMessageMenuMore(false);
    void supabase.rpc("get_passogram_unsend_status").then(({ data, error }) => { if (!error) setUnsendRemaining(Number(data?.remaining ?? 9)); });
  }

  function startMessageLongPress(event: ReactPointerEvent<HTMLElement>, messageId: string) {
    cancelMessageLongPress();
    messageGestureRef.current = { pointerId: event.pointerId, messageId, startX: event.clientX, startY: event.clientY, replied: false, longPressed: false };
    try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* Pointer capture is optional on older browsers. */ }
    longPressTimerRef.current = window.setTimeout(() => {
      const gesture = messageGestureRef.current;
      if (gesture?.messageId === messageId && !gesture.replied) {
        gesture.longPressed = true;
        openMessageMenu(messageId);
      }
    }, 480);
  }

  function moveMessageGesture(event: ReactPointerEvent<HTMLElement>) {
    const gesture = messageGestureRef.current;
    if (!gesture || gesture.pointerId !== event.pointerId || gesture.replied || gesture.longPressed) return;
    const dx = event.clientX - gesture.startX;
    const dy = event.clientY - gesture.startY;
    if (Math.abs(dy) > 18 && Math.abs(dy) > Math.abs(dx)) {
      cancelMessageLongPress();
      return;
    }
    if (dx < 48 || Math.abs(dy) > 58 || dx < Math.abs(dy) * 1.15) return;
    gesture.replied = true;
    cancelMessageLongPress();
    const target = messages.find(item => item.id === gesture.messageId);
    if (!target?.persisted) { showToast("This message cannot be replied to because it is not saved yet."); return; }
    setReplyDraft(target);
    setSelectedMessage(null);
    setMessageMenuMore(false);
    window.setTimeout(() => messageInputRef.current?.focus(), 0);
  }

  function cancelMessageLongPress() {
    if (longPressTimerRef.current !== null) window.clearTimeout(longPressTimerRef.current);
    longPressTimerRef.current = null;
  }

  function finishMessageGesture() {
    cancelMessageLongPress();
    messageGestureRef.current = null;
  }

  function handleMessageReaction(reaction: string, message: ChatMessage) {
    setMessageReactions(current => ({ ...current, [message.id]: reaction }));
    setSelectedMessage(null);
    setMessageMenuMore(false);
  }

  function jumpToOriginalMessage(messageId: string) {
    const target = document.getElementById(`private-message-${messageId}`);
    if (!target) { showToast("The original message is no longer available in this chat."); return; }
    target.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  async function handleMessageAction(action: string, message: ChatMessage) {
    if (action === "Reply") {
      if (!message.persisted || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(message.id)) {
        showToast("This message cannot be replied to because it is not saved yet.");
      } else {
        setReplyDraft(message);
        setSelectedMessage(null);
        setMessageMenuMore(false);
        window.setTimeout(() => messageInputRef.current?.focus(), 0);
      }
      return;
    }
    if (action === "Copy") void navigator.clipboard?.writeText(message.text).then(() => showToast("Message copied.")).catch(() => showToast("Copy unavailable here."));
    if (action === "Pin") setPinnedMessages(current => current.includes(message.id) ? current : [...current, message.id]);
    if (action === "Forward") { setForwardingMessage(message); setSelectedMessage(null); setMessageMenuMore(false); }
    if (action === "Translate") { setTranslatingMessage(message); setTranslationResult(""); setTranslationError(""); setSelectedMessage(null); setMessageMenuMore(false); }
    if (action === "Unsend") {
      if (!message.fromMe || !currentUserId) { showToast("You can only unsend messages you sent."); setSelectedMessage(null); setMessageMenuMore(false); return; }
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(message.id)) {
        showToast("This message is not saved to your account yet.");
        setSelectedMessage(null); setMessageMenuMore(false); return;
      }
      try {
        const { data, error } = await supabase.rpc("unsend_passogram_message", { p_message_id: message.id, p_message_type: "direct" });
        if (error) throw error;
        setMessages(current => current.filter(item => item.id !== message.id));
        setUnsendRemaining(Number(data ?? 0));
        showToast("Message unsent. " + data + " unsends remain this hour.");
      } catch (error) {
        const messageText = error instanceof Error ? error.message : String(error);
        if (messageText.includes("UNSEND_LIMIT_REACHED")) setUnsendRemaining(0);
        showToast(messageText.includes("UNSEND_LIMIT_REACHED") ? "You've used all 9 unsends this hour. Try again as earlier unsends pass the hour." : "Message couldn't be unsent. Please try again.");
      }
      setSelectedMessage(null); setMessageMenuMore(false); return;
    }
    if (action === "Delete" || action === "Delete for everyone") {
      if (!message.fromMe || !currentUserId) { showToast("You can only delete messages you sent."); setSelectedMessage(null); setMessageMenuMore(false); return; }
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(message.id)) {
        showToast("This message is not saved to your account yet.");
        setSelectedMessage(null); setMessageMenuMore(false); return;
      }
      try {
        const { data, error } = await supabase.rpc("delete_passogram_direct_message", { p_message_id: message.id });
        if (error || !data) throw error ?? new Error("Message ownership could not be verified.");
        setMessages(current => current.filter(item => item.id !== message.id));
        showToast("Message deleted for everyone.");
      } catch (error) {
        console.error("Passogram message could not be deleted:", error);
        showToast("Message couldn't be deleted. Please try again.");
      }
    }
    if (action === "Edit") {
      if (!message.fromMe || !currentUserId) { showToast("You can only edit messages you sent."); setSelectedMessage(null); return; }
      const revised = window.prompt("Edit your message", message.text);
      if (revised !== null && revised.trim() && revised.trim() !== message.text) {
        if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(message.id)) {
          showToast("This message is not saved to your account yet.");
        } else {
          try {
            const { data, error } = await supabase.from("direct_messages").update({ body: revised.trim() })
              .eq("id", message.id).eq("sender_id", currentUserId).select("id,body").maybeSingle();
            if (error || !data) throw error ?? new Error("Message ownership could not be verified.");
            setMessages(current => current.map(item => item.id === message.id ? { ...item, text: data.body } : item));
            showToast("Message updated.");
          } catch (error) {
            console.error("Passogram message could not be edited:", error);
            showToast("Message couldn't be edited. Please try again.");
          }
        }
      }
    }
    if (action === "Save") showToast("Message saved to your collection.");
    if (action === "Select") showToast("Message selection mode is ready.");
    if (action === "Details") showToast("Sent at " + message.time + ". " + (message.fromMe ? "You sent this message." : "Received from " + person.name + "."));
    if (action === "Report") showToast("Report options will be connected with account safety settings.");
    setSelectedMessage(null);
    setMessageMenuMore(false);
  }

  async function runMessageTranslation() {
    if (!translatingMessage?.text.trim()) return;
    setTranslationBusy(true); setTranslationError(""); setTranslationResult("");
    try {
      const query = new URLSearchParams({ q: translatingMessage.text.slice(0, 450), langpair: "autodetect|" + translationTarget });
      const response = await fetch("https://api.mymemory.translated.net/get?" + query.toString());
      if (!response.ok) throw new Error("Translation service is unavailable right now.");
      const data = await response.json();
      const translated = data?.responseData?.translatedText;
      if (typeof translated !== "string" || !translated.trim()) throw new Error("No translation was returned. Try another language.");
      setTranslationResult(translated);
    } catch (error) { setTranslationError(error instanceof Error ? error.message : "Could not translate this message."); }
    finally { setTranslationBusy(false); }
  }

  function confirmForward(recipient: ChatPerson) {
    if (!forwardingMessage) return;
    if (!forwardingMessage.text.trim()) { showToast("This message type cannot be forwarded yet."); setForwardingMessage(null); return; }
    const time = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    onForwardMessage(recipient, forwardingMessage.text, time);
    setForwardingMessage(null);
    showToast("Message forwarded to " + recipient.name + ".");
  }
  const menuItems = [
    { label: "Search conversation", icon: Search },
    { label: "Pinned messages", icon: Pin },
    { label: "Shared media", icon: Image },
    { label: "View profile", icon: UserRound },
    { label: muted ? "Unmute notifications" : "Mute notifications", icon: BellOff },
    { label: "Live emotional effects", icon: Sparkles },
    { label: "Chat appearance", icon: Palette },
    { label: "Disappearing messages", icon: Clock },
    { label: "Privacy and safety", icon: ShieldCheck }
  ];

  return (
    <section className="private-chat-screen" aria-label={`Private chat with ${person.name}`} style={themeStyle}>
      {activeLiveEmotion && liveEffectsEnabled && <LiveEmotionOverlay emotion={activeLiveEmotion} onDone={() => setActiveLiveEmotion(null)}/>}
      <header className="private-chat-header">
        <button type="button" className="private-icon-button" onClick={onBack} aria-label="Back to Messages"><ArrowLeft size={21}/></button>
        <button type="button" className="private-chat-person" onClick={() => onOpenProfile(person)} aria-label={`Open ${person.name}'s profile`}>
          <span className="private-chat-activity-avatar"><TinyAvatar initials={person.initials} tone={person.tone} avatarUrl={person.avatarUrl}/>{peerActivity.isOnline && <i className="private-online-dot"/>}</span>
          <span><strong>{person.name}</strong><small>{peerActivity.isOnline ? <><i className="private-online-dot"/>Active now</> : peerActivity.lastActiveAt ? formatLastActiveLabel(peerActivity.lastActiveAt) : "Passogram member"}</small></span>
        </button>
        <div className="private-header-actions">
          <button type="button" className="private-icon-button" onClick={() => beginCall("voice")} disabled={callActionPending || callStage !== "idle" || Boolean(incomingCall)} aria-label="Voice call"><Phone size={19}/></button>
          <button type="button" className="private-icon-button" onClick={() => beginCall("video")} disabled={callActionPending || callStage !== "idle" || Boolean(incomingCall)} aria-label="Video call"><Video size={19}/></button>
          <button type="button" className="private-icon-button private-game-button" onClick={() => setGameOpen(true)} aria-label="Invite to a game"><Gamepad2 size={19}/></button>
          <button type="button" className="private-icon-button" onClick={() => { setMenuOpen(true); setMenuSection(""); }} aria-label="Chat options"><MoreHorizontal size={21}/></button>
        </div>
      </header>

      {currentUserId && messagePeerId && <AsnoMeetUp userId={currentUserId} peerId={messagePeerId}/>}

      {menuOpen && (
        <div className="private-menu-backdrop" onClick={() => { setMenuOpen(false); setMenuSection(""); }}>
          <section className="private-menu-panel" role="dialog" aria-modal="true" aria-label="Chat options" onClick={event => event.stopPropagation()}>
            <header><strong>{menuSection || "Chat options"}</strong><button type="button" onClick={() => { setMenuOpen(false); setMenuSection(""); }} aria-label="Close menu"><X size={18}/></button></header>
            {!menuSection ? menuItems.map(({label, icon: Icon}) => (
              <button type="button" className="private-menu-row" key={label} onClick={() => {
                if (label === "View profile") { setMenuOpen(false); onOpenProfile(person); }
                else if (label.includes("notifications")) { setMuted(value => !value); showToast(muted ? "Notifications unmuted." : "Notifications muted."); }
                else setMenuSection(label);
              }}>
                <Icon size={18}/><span>{label}</span><ChevronRight size={16}/>
              </button>
            )) : menuSection === "Live emotional effects" ? (
              <div className="private-live-effects-settings">
                <div className="private-live-effects-setting-copy"><strong>Live emotional effects</strong><span>Animated reactions for expressive messages. This setting only affects what you see.</span></div>
                <button type="button" role="switch" aria-checked={liveEffectsEnabled} className={`private-live-effects-switch ${liveEffectsEnabled ? "is-on" : ""}`} onClick={() => {
                  const next = !liveEffectsEnabled;
                  setLiveEffectsEnabled(next);
                  try { localStorage.setItem(`passogram-live-effects-${person.handle}`, next ? "on" : "off"); } catch { /* local preference */ }
                  if (!next) setActiveLiveEmotion(null);
                  showToast(next ? "Live effects turned on." : "Live effects turned off.");
                }}><span/><b>{liveEffectsEnabled ? "ON" : "OFF"}</b></button>
                <p className="private-setting-note">When off, messages still work normally. Your choice is saved on this device.</p>
              </div>
            ) : menuSection === "Chat appearance" ? (
              <div className="private-appearance-content">
                <strong className="private-section-label">SHARED CHAT THEME</strong>
                <div className="private-theme-grid">
                  {chatThemes.map(item => <button type="button" key={item.id} className={pendingTheme.id === item.id ? "private-theme-card is-selected" : "private-theme-card"} onClick={() => setPendingTheme(item)}>
                    <span style={{background:item.bg}}><i style={{background:item.incoming}}/><i style={{background:item.outgoing}}/></span>
                    <b>{item.name}</b>{pendingTheme.id === item.id && <Check size={14}/>}
                  </button>)}
                </div>
                <button type="button" className="private-apply-theme" onClick={applyTheme}>Apply Theme</button>
                <div className="private-appearance-divider"/>
                <strong className="private-section-label">SHARED CHAT BACKGROUND</strong>
                <div className="private-theme-grid">
                  {privateChatBackgrounds.map(item => <button type="button" key={item.id} disabled={backgroundBusy} className={backgroundPreset === item.id && !backgroundImage ? "private-theme-card is-selected" : "private-theme-card"} onClick={() => void saveChatBackground(item.id)}>
                    <span style={{background:item.value}}><i/><i/></span>
                    <b>{item.name}</b>{backgroundPreset === item.id && !backgroundImage && <Check size={14}/>}
                  </button>)}
                </div>
                <label className="private-background-picker"><Image size={18}/><span>{backgroundBusy ? "Saving background…" : "Choose a photo background"}</span><input type="file" accept="image/jpeg,image/png,image/webp,image/gif" disabled={backgroundBusy} onChange={selectBackground}/></label>
                {backgroundImage && <p className="private-setting-note">Custom photo background is active for both participants.</p>}
                <button type="button" className="private-apply-theme" disabled={backgroundBusy || (!backgroundPreset && !backgroundImage)} onClick={() => void resetChatBackground()}>Reset background</button>
                <p className="private-setting-note">Background changes are saved to Passogram and appear on both participants' devices.</p>
                <div className="private-appearance-divider"/>
                <strong className="private-section-label">YOUR COMPOSER COLOUR</strong>
                <div className="private-colour-grid">{composerColours.map(colour => <button type="button" key={colour} style={{background:colour}} className={composerColour === colour ? "is-selected" : ""} onClick={() => chooseComposerColour(colour)} aria-label={`Choose composer colour ${colour}`}>{composerColour === colour && <Check size={16}/>}</button>)}</div>
                <p className="private-setting-note">Only you see your Composer colour. It does not change the other person's Composer.</p>
              </div>
            ) : menuSection === "Search conversation" ? (
              <label className="private-chat-search"><Search size={16}/><input value={searchText} onChange={event => setSearchText(event.target.value)} placeholder="Find a message"/></label>
            ) : menuSection === "Pinned messages" ? (
              <div className="private-menu-detail">{pinnedMessages.length ? messages.filter(message => pinnedMessages.includes(message.id)).map(message => <p key={message.id}>{message.text}</p>) : <p>No pinned messages yet.</p>}</div>
            ) : menuSection === "Shared media" ? (
              <div className="private-menu-detail"><p>Photos, videos and files shared in this conversation will appear here.</p></div>
            ) : menuSection === "Disappearing messages" ? (
              <div className="private-menu-detail"><p>Choose when new messages expire.</p>{["Off","24 hours","7 days"].map(value => <button type="button" key={value} className={expiry === value ? "is-selected" : ""} onClick={() => setExpiry(value)}>{value}{expiry === value && <Check size={15}/>}</button>)}</div>
            ) : (
              <div className="private-menu-detail"><p>Manage your safety in this conversation.</p><button type="button" onClick={() => showToast("Block controls will be connected with account safety settings.")}>Block {person.name}</button><button type="button" onClick={() => showToast("Report options will be connected with account safety settings.")}>Report conversation</button></div>
            )}
          </section>
        </div>
      )}

      <div ref={historyRef} onScroll={event => { const element = event.currentTarget; shouldAutoScrollRef.current = element.scrollHeight - element.scrollTop - element.clientHeight < 88; }} className="private-chat-history" style={chatHistoryBackgroundStyle}>
        {hasOlderMessages && <div className="private-chat-load-older"><button type="button" onClick={() => void loadOlderMessagesRef.current?.()} disabled={loadingOlderMessages}>{loadingOlderMessages ? "Loading older messages…" : "Load older messages"}</button></div>}
        {callHistory.map(item => (
          <div className="private-call-history-row" key={item.id}>
            <TinyAvatar initials={person.initials} tone={person.tone} avatarUrl={person.avatarUrl}/>
            <div className="private-call-history-copy">
              <strong>{item.kind === "voice" ? "Voice call" : "Video call"}</strong>
              <span>{item.status === "cancelled" ? "Cancelled" : "Completed"} · {callTime(item.duration)}</span>
            </div>
            <span className="private-call-history-time">{item.time}</span>
            <button type="button" aria-label={`Call ${person.name} again by ${item.kind}`} onClick={() => beginCall(item.kind)}>{item.kind === "voice" ? <Phone size={17}/> : <Video size={17}/>}</button>
          </div>
        ))}
        {searchText && menuSection === "Search conversation" && <p className="private-search-count">{groupedMessages.length} matching messages</p>}
        {showFirstContactIntro && (
          <div className="private-first-contact">
            <span className="private-chat-activity-avatar"><TinyAvatar initials={person.initials} tone={person.tone} avatarUrl={person.avatarUrl}/>{peerActivity.isOnline && <i className="private-online-dot"/>}</span>
            <strong>{person.displayName || person.name}</strong>
            <span>{person.handle}</span>
            <small className="private-first-contact-status">{peerActivity.isOnline ? <><i className="private-online-dot"/> Online</> : peerActivity.lastActiveAt ? formatLastActiveLabel(peerActivity.lastActiveAt) : "Passogram member"}</small>
            <section className="private-profile-intro-card" aria-label="Profile introduction">
              <h2>Profile</h2>
              <p><strong>{person.displayName || person.name}</strong> joined Passogram {person.joinedDate || "Date unavailable"}</p>
              <p>{person.followers || "—"} followers · {person.posts || "—"} posts</p>
              <p>Gender: {person.gender || "Not specified"}</p>
              <p><span className={person.verified ? "private-verification verified" : "private-verification"}>{person.verified ? "Verified" : "Unverified"}</span></p>
              <p className="private-mutual-connections">{person.mutualConnections || "No mutual connections shown"}</p>
            </section>
            {!messages.length && (
              <div className="private-greetings">
                <strong className="private-welcome-title">Welcome to Passogram</strong>
                <span>Send a greeting to start your conversation</span>
                <button type="button" onClick={() => sendGreeting("Hii.")}>Hii.</button>
                <button type="button" onClick={() => sendGreeting("Hello.")}>Hello.</button>
                <button type="button" onClick={() => sendGreeting("Suup.")}>Suup.</button>
              </div>
            )}
          </div>
        )}
        {messages.length > 0 && (
          <div className="private-message-list">
            {groupedMessages.map((message, index) => {
              const latestMessageId = messages[messages.length - 1]?.id;
              const previous = groupedMessages[index - 1];
              const nextMessage = groupedMessages[index + 1];
              const startsSenderGroup = !previous || previous.fromMe !== message.fromMe;
              const endsSenderGroup = !nextMessage || nextMessage.fromMe !== message.fromMe;
              const originalReply = message.replyToId ? messages.find(item => item.id === message.replyToId) : undefined;
              return (
                <div id={`private-message-${message.id}`} className={`private-message-row ${message.fromMe ? "is-outgoing" : "is-incoming"} ${startsSenderGroup ? "is-group-start" : "is-group-continuation"}`} key={message.id}>
                  {!message.fromMe && endsSenderGroup && <TinyAvatar initials={person.initials} tone={person.tone} avatarUrl={person.avatarUrl}/>}
                  {!message.fromMe && !endsSenderGroup && <span className="private-message-avatar-space"/>}
                  <div className="private-message-stack">
                    {message.replyToId && <button type="button" className="private-message-reply-quote" onClick={() => jumpToOriginalMessage(message.replyToId!)} aria-label={`Open original message from ${originalReply ? (originalReply.fromMe ? "you" : person.name) : "this conversation"}`} style={{display:"flex",alignItems:"center",gap:10,width:"100%",maxWidth:360,minWidth:0,boxSizing:"border-box",padding:"9px 11px",marginBottom:5,textAlign:"left",border:"1px solid rgba(155,125,232,.12)",borderLeft:"3px solid #9270e8",borderRadius:13,background:"rgba(10,16,35,.88)",color:"#f4f1ff",cursor:"pointer"}}>
                      {originalReply?.imageUrl && <img src={originalReply.imageUrl} alt="" style={{width:38,height:38,flex:"0 0 38px",objectFit:"cover",borderRadius:8}}/>}
                      {originalReply?.videoUrl && <span aria-hidden="true" style={{width:38,height:38,flex:"0 0 38px",display:"grid",placeItems:"center",borderRadius:8,background:"#252744"}}><Play size={16}/></span>}
                      {originalReply?.mediaIsAudio && <span aria-hidden="true" style={{width:38,height:38,flex:"0 0 38px",display:"grid",placeItems:"center",borderRadius:8,background:"#252744"}}><Mic size={16}/></span>}
                      <span style={{display:"flex",flexDirection:"column",gap:3,minWidth:0,flex:1}}><small style={{fontSize:11,fontWeight:700,color:"#c7b3ff"}}>{originalReply ? (originalReply.fromMe ? "You" : person.name) : "Original message"}</small><strong style={{fontSize:12,fontWeight:500,lineHeight:1.35,color:"#d8dced",overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{originalReply ? getReplyPreviewText(originalReply) : "Original message unavailable"}</strong></span>
                      <ChevronRight size={15} style={{flex:"0 0 auto",opacity:.65}}/>
                    </button>}
                    {pinnedMessages.includes(message.id) && <span className="private-pinned-label"><Pin size={11}/> Pinned</span>}
                    {replyDraft?.id === message.id && <span className="private-reply-context">Replying to this message</span>}
                    {message.kind === "voice" && message.audioUrl ? (
                      <div className="private-message-bubble private-message-voice-bubble" onPointerDown={event => startMessageLongPress(event, message.id)} onPointerMove={moveMessageGesture} onPointerUp={finishMessageGesture} onPointerLeave={finishMessageGesture} onPointerCancel={finishMessageGesture} style={{touchAction:"pan-y"}} onContextMenu={event => { event.preventDefault(); openMessageMenu(message.id); }}>
                        <VoiceMessageBubble src={message.audioUrl} duration={message.duration || 0} initials={message.fromMe ? (ownProfileName.trim().charAt(0).toUpperCase() || "Y") : person.initials} tone={message.fromMe ? "violet" : person.tone} fromMe={message.fromMe} avatarUrl={message.fromMe ? ownProfileAvatarUrl : person.avatarUrl} senderName={message.fromMe ? ownProfileName : person.name}/>
                      </div>
                     ) : message.gameInvite ? (
                      <GameInviteCard {...message.gameInvite} />
                     ) : message.thoughtCard ? (
                      <div className="private-thought-reply-message">
                        <div className="private-thought-reply-card" style={{
                          background: message.thoughtCard.background || "#242044",
                          color: message.thoughtCard.textColor || "#f7fbfd",
                          fontSize: message.thoughtCard.textSize || "1.1rem",
                          textAlign: message.thoughtCard.textAlign || "center",
                          fontFamily: ({
                            "elegant-serif": '"Iowan Old Style", "Palatino Linotype", Georgia, serif',
                            "modern-sans": 'Inter, "Helvetica Neue", Arial, sans-serif',
                            handwritten: '"Brush Script MT", "Segoe Script", cursive',
                            classic: 'Georgia, "Times New Roman", serif',
                            minimal: '"Avenir Next", "Helvetica Neue", Arial, sans-serif'
                          } as Record<string, string>)[message.thoughtCard.fontStyle || "classic"] || 'Georgia, "Times New Roman", serif'
                        }}>
                          <span className="private-thought-reply-avatar"><TinyAvatar initials={message.fromMe ? person.initials : (ownProfileName.trim().charAt(0).toUpperCase() || "Y")} tone={message.fromMe ? person.tone : "violet"} avatarUrl={message.fromMe ? person.avatarUrl : ownProfileAvatarUrl}/></span>
                          <span className="private-thought-reply-content">{message.thoughtCard.content}</span>
                        </div>
                        <button type="button" className="private-message-bubble private-thought-reply-text" onPointerDown={event => startMessageLongPress(event, message.id)} onPointerMove={moveMessageGesture} onPointerUp={finishMessageGesture} onPointerLeave={finishMessageGesture} onPointerCancel={finishMessageGesture} style={{touchAction:"pan-y"}} onContextMenu={event => { event.preventDefault(); openMessageMenu(message.id); }} onClick={() => { if (suppressMessageClickRef.current) suppressMessageClickRef.current = false; }}>{message.text}</button>
                      </div>
                    ) : (
                      <button type="button" className={`private-message-bubble ${(message.imageUrl || message.videoUrl) ? "private-message-image-bubble" : ""} ${message.kind === "sticker" ? "private-message-sticker" : ""}`} onPointerDown={event => startMessageLongPress(event, message.id)} onPointerMove={moveMessageGesture} onPointerUp={finishMessageGesture} onPointerLeave={finishMessageGesture} onPointerCancel={finishMessageGesture} style={{touchAction:"pan-y"}} onContextMenu={event => { event.preventDefault(); openMessageMenu(message.id); }} onClick={() => { if (suppressMessageClickRef.current) suppressMessageClickRef.current = false; }}>{message.imageUrl ? <img className="private-message-drawing" src={message.imageUrl} alt={message.text === "GIF" ? "GIF message" : message.kind === "drawing" ? "Drawing attachment" : "Photo attachment"} loading="lazy" decoding="async"/> : message.videoUrl ? <video className="private-message-drawing" src={message.videoUrl} controls playsInline preload="metadata"/> : message.text}</button>
                    )}
                    {messageReactions[message.id] && <span className="private-message-reaction" aria-label="Message reaction">{messageReactions[message.id].startsWith("https://") ? <img src={messageReactions[message.id]} alt="Sticker reaction" style={{width:42,height:42,objectFit:"contain",display:"block"}}/> : messageReactions[message.id]}</span>}
                    {message.fromMe && message.persisted && message.id === latestMessageId && <span className="private-viewed-label">{message.readAt ? "Viewed" : "Sent"}</span>}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {chatScreenAnnotation && <div className="private-chat-annotation-layer" aria-label="Chat screen drawing">
          <img src={chatScreenAnnotation} alt="" />
          <button type="button" onClick={() => { setChatScreenAnnotation(null); try { localStorage.removeItem(`passogram-chat-annotation-${person.handle}`); } catch { /* local-only cleanup */ } }} aria-label="Clear drawing for this chat">Clear drawing</button>
        </div>}
      </div>

      {selectedMessage && messages.find(message => message.id === selectedMessage) && (() => {
        const activeMessage = messages.find(message => message.id === selectedMessage)!;
        const primaryActions = [{ label: "Reply", icon: Reply }, { label: "Copy", icon: Copy }, { label: "Forward", icon: Forward }, ...(activeMessage.fromMe ? [{ label: "Unsend", icon: Undo2 }, { label: "Delete for everyone", icon: Trash2 }, { label: "Select", icon: ListChecks }] : []), { label: "More", icon: MoreVertical }];
        const extraActions = [...(activeMessage.fromMe ? [{ label: "Edit", icon: Pencil }, { label: "Pin", icon: Pin }] : []), { label: "Save", icon: Bookmark }, ...(!activeMessage.fromMe ? [{ label: "Select", icon: ListChecks }] : []), { label: "Details", icon: Info }, { label: "Translate", icon: Languages }, ...(!activeMessage.fromMe ? [{ label: "Report", icon: Flag }] : [])];
        return <div className="private-context-backdrop" onClick={() => { setSelectedMessage(null); setMessageMenuMore(false); }}>
          <div className="private-context-sheet" onClick={event => event.stopPropagation()}>
            <div className="private-reaction-bar" aria-label="Quick reactions">
              {["❤️","😂","👍","😮","😢","🔥","👏"].map(reaction => <button type="button" key={reaction} aria-label={"React " + reaction} onClick={() => handleMessageReaction(reaction, activeMessage)}>{reaction}</button>)}
              <button type="button" aria-label="React with a sticker" title="React with a sticker" onClick={() => { setReactionStickerTarget(activeMessage.id); setSelectedMessage(null); setMessageMenuMore(false); }} style={{display:"inline-flex",alignItems:"center",gap:6,padding:"8px 12px",borderRadius:18,background:"rgba(128,96,213,.16)",color:"#e5d9ff",border:"1px solid rgba(160,130,230,.3)"}}><Sticker size={17}/> Sticker</button>
            </div>
            <div className="private-context-menu">
              {messageMenuMore ? <><button type="button" className="private-context-back" onClick={() => setMessageMenuMore(false)}><ArrowLeft size={16}/> Back</button>{extraActions.map(({label,icon:Icon}) => <button type="button" key={label} onClick={() => handleMessageAction(label, activeMessage)}><Icon size={16}/> {label}</button>)}</> : primaryActions.map(({label,icon:Icon}) => <button type="button" key={label} disabled={label === "Unsend" && unsendRemaining <= 0} className={label === "Delete for everyone" || label === "Unsend" ? "is-destructive" : ""} onClick={() => label === "More" ? setMessageMenuMore(true) : handleMessageAction(label, activeMessage)}><Icon size={16}/> {label === "Unsend" && unsendRemaining <= 0 ? "Unsend · Limit reached" : label}</button>)}
            </div>
          </div>
        </div>;
      })()}

      {reactionStickerTarget && <StickerLibrary mode="chat" onClose={() => setReactionStickerTarget(null)} onSelect={item => { setMessageReactions(current => ({...current,[reactionStickerTarget]:item.url})); setReactionStickerTarget(null); showToast("Sticker reaction added."); }}/>}

      {forwardingMessage && (
        <div className="private-message-tool-backdrop" onClick={() => setForwardingMessage(null)}>
          <section className="private-message-tool-panel" role="dialog" aria-modal="true" aria-label="Forward message" onClick={event => event.stopPropagation()}>
            <header><div><strong>Forward message</strong><small>Choose a Passogram conversation</small></div><button type="button" onClick={() => setForwardingMessage(null)} aria-label="Close"><X size={18}/></button></header>
            <div className="private-forward-preview">{forwardingMessage.text}</div>
            <div className="private-forward-list">
              {contacts.filter(contact => contact.handle !== person.handle).map(contact => <button type="button" key={contact.handle} onClick={() => confirmForward(contact)}><TinyAvatar initials={contact.initials} tone={contact.tone} avatarUrl={contact.avatarUrl}/><span><strong>{contact.name}</strong><small>{contact.handle}</small></span><Forward size={16}/></button>)}
              {!contacts.some(contact => contact.handle !== person.handle) && <p>No other conversations are available yet.</p>}
            </div>
          </section>
        </div>
      )}

      {translatingMessage && (
        <div className="private-message-tool-backdrop" onClick={() => setTranslatingMessage(null)}>
          <section className="private-message-tool-panel" role="dialog" aria-modal="true" aria-label="Translate message" onClick={event => event.stopPropagation()}>
            <header><div><strong>Translate message</strong><small>Choose a language for this message</small></div><button type="button" onClick={() => setTranslatingMessage(null)} aria-label="Close"><X size={18}/></button></header>
            <div className="private-forward-preview">{translatingMessage.text}</div>
            <label className="private-translation-language">Translate to<select value={translationTarget} onChange={event => { setTranslationTarget(event.target.value); setTranslationResult(""); setTranslationError(""); }}><option value="sw">Swahili</option><option value="en">English</option><option value="fr">French</option><option value="es">Spanish</option><option value="ar">Arabic</option><option value="de">German</option><option value="pt">Portuguese</option><option value="hi">Hindi</option><option value="ja">Japanese</option><option value="zh-CN">Chinese (Simplified)</option></select></label>
            <button type="button" className="private-translation-submit" disabled={translationBusy || !translatingMessage.text.trim()} onClick={() => void runMessageTranslation()}>{translationBusy ? "Translating…" : "Translate"}</button>
            {translationError && <p className="private-translation-error" role="alert">{translationError}</p>}
            {translationResult && <div className="private-translation-result"><small>Translation</small><p>{translationResult}</p><button type="button" onClick={() => void navigator.clipboard?.writeText(translationResult).then(() => showToast("Translation copied.")).catch(() => showToast("Copy unavailable here."))}><Copy size={15}/> Copy translation</button></div>}
            <p className="private-translation-privacy">The selected message text is sent to an external translation service to translate it.</p>
          </section>
        </div>
      )}
      {attachmentOpen && (
        <>
          <button type="button" className="private-attachment-dismiss" onClick={closeAttachmentMenu} aria-label="Close attachments"/>
          <div className={`private-attachment-tray ${attachmentClosing ? "is-closing" : ""}`} role="menu" aria-label="Message attachments">
            {[
              {label:"Gallery",icon:Image},
              {label:"Stickers",icon:Sticker},
              {label:"GIFs",icon:Smile},
              {label:"Drawing",icon:Paintbrush}
            ].map(({label,icon:Icon}, index) => (
              <button type="button" role="menuitem" key={label} style={{"--card-index":index} as CSSProperties} onClick={() => handleAttachment(label)}>
                {label === "GIFs" ? <span className="private-giphy-logo" aria-hidden="true">GIPHY</span> : <Icon size={19}/>}<span>{label}</span>
              </button>
            ))}

          </div>
        </>
      )}

      {chatMediaTool && (
        <div className="private-menu-backdrop" onClick={() => setChatMediaTool(null)}>
          <section className={`private-menu-panel private-chat-media-picker${chatMediaTool === "GIFs" ? ` private-gif-sheet${gifSheetExpanded ? " is-expanded" : ""}` : ""}`} role="dialog" aria-modal="true" aria-label={chatMediaTool} onClick={event => event.stopPropagation()}>
            {chatMediaTool === "GIFs" && <div className="private-gif-sheet-handle" onPointerDown={handleGifSheetPointerDown} onPointerUp={handleGifSheetPointerUp} onPointerCancel={() => { gifSheetPointerStart.current = null; }} aria-label="Drag to expand or dismiss GIF picker"><span/></div>}
            <header><strong>{chatMediaTool}</strong><button type="button" onClick={() => setChatMediaTool(null)} aria-label="Close"><X size={18}/></button></header>
            {chatMediaTool === "DrawingOptions" ? (
              <div className="private-drawing-options">
                <button type="button" onClick={() => setChatMediaTool("Drawing")}>
                  <span className="private-drawing-option-icon"><Paintbrush size={23}/></span>
                  <span><strong>Make a drawing</strong><small>Start with a blank Sketchbook-style canvas.</small></span>
                  <ChevronRight size={18}/>
                </button>
                <button type="button" onClick={() => setChatMediaTool("Draw on screen")}>
                  <span className="private-drawing-option-icon"><Palette size={23}/></span>
                  <span><strong>Draw on screen</strong><small>Draw over the private chat currently on your screen.</small></span>
                  <ChevronRight size={18}/>
                </button>
              </div>
            ) : chatMediaTool === "Stickers" ? (
              <StickerLibrary mode="chat" onClose={() => setChatMediaTool(null)} onSelect={item => { void sendStickerMessage(item).then(sent => { if (sent) { setChatMediaTool(null); setAttachmentOpen(false); } }); }}/>
            ) : chatMediaTool === "GIFs" ? (
              <div className="private-chat-gif-picker">
                <div className="private-chat-gif-tabs">{["Trending", "Search", "My Vault"].map(tab => <button type="button" key={tab} className={gifTab === tab ? "is-active" : ""} onClick={() => { setGifTab(tab); setSelectedChatGif(null); if (tab === "Trending") setChatGifSearch(""); }}>{tab}</button>)}</div>
                {gifTab === "Search" && <label className="private-chat-search"><Search size={16}/><input value={chatGifSearch} onChange={event => { setChatGifSearch(event.target.value); setSelectedChatGif(null); }} placeholder="Search GIPHY" /></label>}
                {gifTab === "My Vault" ? (<div className="private-chat-vault"><div className="private-chat-vault-heading"><span>GIFs saved on this device</span><label className="private-chat-vault-add">Add GIF<input type="file" accept="image/gif,.gif" multiple hidden onChange={async event => { const files = Array.from(event.currentTarget.files || []); for (const file of files) { if (file.type !== "image/gif") continue; const item: VaultGif = {id:"owned-" + Date.now() + "-" + Math.random().toString(36).slice(2,8),name:file.name || "My GIF",blob:file}; try { await writeGifVault(item); setVaultGifs(items => [...items,item]); setVaultError(""); } catch { setVaultError("Could not save GIF. Check device storage."); } } event.currentTarget.value = ""; }}/></label></div>{vaultError && <p className="private-chat-gif-status">{vaultError}</p>}{vaultUrls.length ? <div className="private-chat-gif-grid">{vaultUrls.map(gif => <div className="private-chat-vault-tile" key={gif.id}><button type="button" className="private-chat-vault-preview" onClick={() => { void sendGifMessage(gif.url).then(sent => { if (sent) { setSelectedChatGif(null); setChatMediaTool(null); setAttachmentOpen(false); } }); }}><img src={gif.url} alt={gif.name} loading="lazy" decoding="async"/></button><button type="button" className="private-chat-vault-remove" onClick={async () => { await deleteGifVault(gif.id); setVaultGifs(items => items.filter(item => item.id !== gif.id)); }} aria-label="Remove GIF">×</button></div>)}</div> : <div className="private-chat-vault-empty"><strong>Your Vault is ready</strong><span>Add GIFs you own or created. They stay on this device and work when GIPHY is offline.</span></div>}</div>) : selectedChatGif ? (
                  <div className="private-chat-gif-preview">
                    <button type="button" className="private-chat-gif-back" onClick={() => setSelectedChatGif(null)}>Back to GIFs</button>
                    <img src={selectedChatGif.original} alt={selectedChatGif.title} decoding="async"/>
                    <button type="button" className="private-apply-theme" onClick={() => {
                      void sendGifMessage(selectedChatGif.original).then(sent => {
                        if (sent) { setSelectedChatGif(null); setChatMediaTool(null); setAttachmentOpen(false); }
                      });
                    }}>Send GIF</button>
                  </div>
                ) : (
                  <>
                    {chatGifsLoading && <p className="private-chat-gif-status">Loading GIFs…</p>}
                    {giphyUnavailable && <div className="private-chat-gif-fallback"><span>GIPHY is taking a break. Your Vault is still here.</span><button type="button" onClick={() => setGifTab("My Vault")}>Open My Vault</button><button type="button" onClick={() => { setGiphyUnavailable(false); setChatGifsError(""); setGifTab("Trending"); }}>Try GIPHY again</button></div>}
                    {!chatGifsLoading && !giphyUnavailable && !chatGifs.length && <p className="private-chat-gif-status">No GIFs found. Try another search.</p>}
                    <div className="private-chat-gif-grid">
                      {chatGifs.map(gif => <button type="button" key={gif.id} onClick={() => { void sendGifMessage(gif.original).then(sent => { if (sent) { setSelectedChatGif(null); setChatMediaTool(null); setAttachmentOpen(false); } }); }} aria-label={`Send ${gif.title}`}><img src={gif.preview} alt={gif.title} loading="lazy" decoding="async"/></button>)}
                    </div>
                    <div className="private-chat-giphy-credit">Powered by <strong>GIPHY</strong></div>
                  </>
                )}
              </div>
            ) : chatMediaTool === "Draw on screen" ? (
              <div className="private-screen-drawing">
                <div className="private-screen-drawing-note">Draw directly over your chat. Your messages stay untouched.</div>
                <canvas ref={chatDrawingRef} width={900} height={1500} className="private-screen-drawing-canvas" onPointerDown={handleChatDrawingStart} onPointerMove={handleChatDrawingMove} onPointerUp={handleChatDrawingEnd} onPointerCancel={handleChatDrawingEnd}/>
                <div className="private-screen-drawing-tools"><div className="private-drawing-toolbar">
                  <div className="private-drawing-colours">{["#ffffff","#d8c5ff","#d9b45f","#ff718f","#ff9f43","#63c9b2","#56a8ff","#111111"].map(colour=><button type="button" key={colour} aria-label={`Choose ${colour}`} className={chatBrushColour===colour?"selected":""} style={{background:colour}} onClick={()=>{setChatBrushColour(colour);setChatEraser(false);}}/>)}</div>
                  <label className="private-drawing-size">Brush <input type="range" min="1" max="30" value={chatBrushSize} onChange={event=>setChatBrushSize(Number(event.target.value))}/><span>{chatBrushSize}px</span></label>
                  <div className="private-drawing-actions-row">
                    <button type="button" className={chatEraser?"active":""} onClick={()=>setChatEraser(value=>!value)}>Eraser</button>
                    <button type="button" onClick={chooseChatEyeDropper}>Eyedropper</button>
                    <button type="button" disabled={!chatCanUndo} onClick={()=>restoreChatDrawingHistory(chatDrawingHistoryIndex.current-1)}>Undo</button>
                    <button type="button" disabled={!chatCanRedo} onClick={()=>restoreChatDrawingHistory(chatDrawingHistoryIndex.current+1)}>Redo</button>
                    <button type="button" onClick={()=>{const canvas=chatDrawingRef.current;const ctx=canvas?.getContext("2d");if(canvas&&ctx){ctx.clearRect(0,0,canvas.width,canvas.height);saveChatDrawingHistory();}}}>Clear</button>
                  </div>
                </div></div>
                <div className="private-screen-drawing-toolbar">
                  <button type="button" onClick={() => setChatMediaTool("DrawingOptions")}><X size={18}/> Cancel</button>
                  <button type="button" onClick={() => { const canvas=chatDrawingRef.current; const ctx=canvas?.getContext("2d"); if(canvas&&ctx)ctx.clearRect(0,0,canvas.width,canvas.height); }}>Clear</button>
                  <button type="button" onClick={() => { const canvas=chatDrawingRef.current; if(!canvas)return; const imageUrl=canvas.toDataURL("image/png"); setChatScreenAnnotation(imageUrl); try { localStorage.setItem(`passogram-chat-annotation-${person.handle}`,imageUrl); } catch { /* annotation remains visible for this session */ } setChatMediaTool(null); setAttachmentOpen(false); showToast("Drawing added over this chat preview. Cross-device sharing is not connected yet."); }}><Send size={17}/> Send</button>
                </div>
              </div>
            ) : (
              <div className="private-chat-drawing-picker">
                <p>Draw a message to send in this conversation.</p>
                <div className="private-drawing-toolbar">
                  <div className="private-drawing-colours">{["#ffffff","#d8c5ff","#d9b45f","#ff718f","#ff9f43","#63c9b2","#56a8ff","#111111"].map(colour=><button type="button" key={colour} aria-label={`Choose ${colour}`} className={chatBrushColour===colour?"selected":""} style={{background:colour}} onClick={()=>{setChatBrushColour(colour);setChatEraser(false);}}/>)}</div>
                  <label className="private-drawing-size">Brush <input type="range" min="1" max="30" value={chatBrushSize} onChange={event=>setChatBrushSize(Number(event.target.value))}/><span>{chatBrushSize}px</span></label>
                  <div className="private-drawing-actions-row">
                    <button type="button" className={chatEraser?"active":""} onClick={()=>setChatEraser(value=>!value)}>Eraser</button>
                    <button type="button" onClick={chooseChatEyeDropper}>Eyedropper</button>
                    <button type="button" disabled={!chatCanUndo} onClick={()=>restoreChatDrawingHistory(chatDrawingHistoryIndex.current-1)}>Undo</button>
                    <button type="button" disabled={!chatCanRedo} onClick={()=>restoreChatDrawingHistory(chatDrawingHistoryIndex.current+1)}>Redo</button>
                    <button type="button" onClick={()=>{const canvas=chatDrawingRef.current;const ctx=canvas?.getContext("2d");if(canvas&&ctx){ctx.clearRect(0,0,canvas.width,canvas.height);saveChatDrawingHistory();}}}>Clear</button>
                  </div>
                </div>
                <canvas ref={chatDrawingRef} width={720} height={420} className="private-chat-drawing-canvas" onPointerDown={handleChatDrawingStart} onPointerMove={handleChatDrawingMove} onPointerUp={handleChatDrawingEnd} onPointerCancel={handleChatDrawingEnd}/>
                <div className="private-chat-drawing-actions">
                  <button type="button" onClick={() => { const canvas=chatDrawingRef.current; const ctx=canvas?.getContext("2d"); if(canvas&&ctx)ctx.clearRect(0,0,canvas.width,canvas.height); }}>Clear</button>
                  <button type="button" onClick={() => { const canvas=chatDrawingRef.current; if(!canvas)return; const imageUrl=canvas.toDataURL("image/png"); const next:ChatMessage={id:`message-${Date.now()}`,text:"Drawing",fromMe:true,time:timeNow(),imageUrl,kind:"drawing"}; pendingOwnMessageScrollRef.current = true; setMessages(current=>[...current,next]); onMessageSent("Drawing",next.time); setChatMediaTool(null); setAttachmentOpen(false); }}>Send drawing</button>
                </div>
              </div>
            )}
          </section>
        </div>
      )}

      {selectedGalleryMedia && !photoEditorOpen && (
        <div className="private-camera-backdrop private-gallery-preview-backdrop" role="dialog" aria-modal="true" aria-label="Preview attachment">
          <section className="private-camera-panel private-gallery-preview-panel">
            <header><strong>{selectedGalleryMedia.isVideo ? "Preview video" : "Preview photo"}</strong><button type="button" onClick={cancelGalleryMedia} aria-label="Cancel attachment"><X size={20}/></button></header>
            <div className="private-gallery-preview-stage">
              {selectedGalleryMedia.isVideo
                ? <video src={selectedGalleryMedia.url} controls playsInline preload="metadata"/>
                : <img className={selectedGalleryMedia.cameraCapture ? "private-camera-hollywood-capture" : undefined} onAnimationEnd={() => { if (selectedGalleryMedia.cameraCapture) { setSelectedGalleryMedia(current => current ? { ...current, cameraCapture: false } : current); setPhotoEditorOpen(true); } }} src={selectedGalleryMedia.url} alt="Selected photo preview"/>
              }
            </div>
            <footer className="private-gallery-preview-actions">
              <button type="button" onClick={cancelGalleryMedia}>Cancel</button>
              {!selectedGalleryMedia.isVideo && <button type="button" onClick={() => setPhotoEditorOpen(true)}><Paintbrush size={17}/> Edit</button>}
              <button type="button" onClick={sendGalleryMedia}><Send size={17}/> Send {selectedGalleryMedia.isVideo ? "video" : "photo"}</button>
            </footer>
          </section>
        </div>
      )}
      {selectedGalleryMedia && photoEditorOpen && !selectedGalleryMedia.isVideo && (
        <PhotoQuickEditor imageUrl={selectedGalleryMedia.url} onCancel={() => setPhotoEditorOpen(false)} onApply={imageDataUrl => void applyEditedPhoto(imageDataUrl)}/>
      )}

      {voiceRecording ? (
        <div className="private-voice-compose">
          <div className="private-voice-recording-status"><i/> <strong>{voicePaused ? "Recording paused" : "Recording"}</strong><time>{formatVoiceTime(voiceSeconds)}</time></div>
          <div className={`private-voice-recording-wave ${voicePaused ? "is-paused" : ""}`} aria-label="Live voice volume waveform">{voiceWaveform.map((height,index)=><i key={index} style={{height:`${height}px`}}/>)}</div>
          <div className="private-voice-recording-actions">
            <button type="button" className="cancel" onClick={cancelVoiceRecording}><Trash2 size={18}/>Cancel</button>
            <button type="button" className="pause" onClick={toggleVoicePause}>{voicePaused ? <Play size={18}/> : <Pause size={18}/>} {voicePaused ? "Resume" : "Pause"}</button>
            <button type="button" className="send" onClick={finishVoiceRecording}><Square size={16}/> Stop</button>
          </div>
        </div>
      ) : voicePreview ? (
        <div className="private-voice-preview">
          <div className="private-voice-preview-heading"><strong>Preview your voice note</strong><span>{formatVoiceTime(voicePreviewCurrentTime)} / {formatVoiceTime(voicePreview.duration)}</span></div>
          <div className="private-voice-preview-controls">
            <button type="button" className="private-voice-play" onClick={toggleVoicePreview} aria-label={voicePreviewPlaying ? "Pause preview" : "Play preview"}>{voicePreviewPlaying ? <Pause size={18}/> : <Play size={18}/>}</button>
            <div className="private-voice-preview-wave" aria-label="Recorded voice waveform">{(voicePreview.waveform || voiceWaveform).map((height,index)=><i key={index} className={voicePreviewCurrentTime / Math.max(voicePreview.duration, 1) >= index / (voicePreview.waveform || voiceWaveform).length ? "heard" : ""} style={{height:`${Math.max(3, Math.min(18, height))}px`}}/>)}</div>
            <button type="button" className="private-voice-speed" onClick={changeVoicePreviewSpeed}>{voicePreviewSpeed}×</button>
          </div>
          <audio ref={voicePreviewAudioRef} src={voicePreview.url} onTimeUpdate={event => setVoicePreviewCurrentTime(event.currentTarget.currentTime)} onEnded={() => { setVoicePreviewPlaying(false); setVoicePreviewCurrentTime(0); if (voicePreviewAudioRef.current) voicePreviewAudioRef.current.currentTime = 0; }}/>
          <div className="private-voice-recording-actions">
            <button type="button" className="cancel" onClick={discardVoicePreview}><Trash2 size={18}/>Delete</button>
            <button type="button" className="pause" onClick={() => { if (voicePreviewAudioRef.current) { voicePreviewAudioRef.current.currentTime = 0; voicePreviewAudioRef.current.playbackRate = voicePreviewSpeed; void voicePreviewAudioRef.current.play().then(() => setVoicePreviewPlaying(true)); } }}><RotateCcw size={17}/> Replay</button>
            <button type="button" className="send" onClick={sendVoicePreview}><Send size={17}/> Send</button>
          </div>
        </div>
      ) : (
        <form className="private-composer-row" onSubmit={event => sendMessage(event)} style={{background:"transparent"}}>
          <button type="button" className="private-icon-button private-plus-button" onClick={toggleAttachmentMenu} aria-label={attachmentOpen ? "Close attachments" : "Open attachments"} aria-expanded={attachmentOpen}>{attachmentOpen ? <X size={23}/> : <PlusCircle size={23}/>}</button>
          <div className="private-composer" style={{background:composerColour}}>
            {replyDraft && <div className="private-reply-preview" style={{display:"flex",alignItems:"center",gap:9,padding:"9px 11px",margin:"0 0 7px",borderRadius:12,border:"1px solid rgba(155,125,232,.16)",borderLeft:"3px solid #9270e8",background:"rgba(8,13,30,.72)"}}>
              {replyDraft.imageUrl ? <img src={replyDraft.imageUrl} alt="" style={{width:34,height:34,objectFit:"cover",borderRadius:7}}/> : replyDraft.mediaIsAudio ? <Mic size={17}/> : replyDraft.videoUrl ? <Play size={17}/> : <Reply size={15} color="#bba3ff"/>}
              <span style={{display:"flex",flexDirection:"column",gap:2,minWidth:0,flex:1}}><small style={{fontSize:11,color:"#c7b3ff",fontWeight:700}}>Replying to {replyDraft.fromMe ? "your message" : person.name}</small><strong style={{fontSize:12,color:"#e6e2f2",fontWeight:500,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{getReplyPreviewText(replyDraft)}</strong></span>
              <button type="button" onClick={() => setReplyDraft(null)} aria-label="Cancel reply" style={{display:"grid",placeItems:"center",width:28,height:28,border:0,borderRadius:"50%",background:"rgba(255,255,255,.07)",color:"#eee"}}><X size={14}/></button>
            </div>}
            <textarea ref={messageInputRef} value={draft} onChange={event => setDraft(event.target.value)} placeholder="Write a message..." rows={1} aria-label="Write a message" onKeyDown={event => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); sendMessage(); } }}/>
            {draft.trim() ? <button type="submit" className="private-send-button" aria-label="Send message"><Send size={19}/></button> : <>
              <button type="button" className="private-composer-icon" onClick={() => void openDeviceCamera()} aria-label="Open camera"><Camera size={19}/></button>
              <input id="private-chat-media-input" type="file" accept="image/*,video/*" hidden onChange={selectGalleryMedia}/>
              <button type="button" className="private-composer-icon" onClick={() => void startVoiceRecording()} aria-label="Record voice message"><Mic size={19}/></button>
            </>}
          </div>
        </form>
      )}

      {cameraStream && (
        <div className="private-camera-backdrop" role="dialog" aria-modal="true" aria-label="Camera">
          <div className="private-camera-panel">
            <header><strong>Camera</strong><button type="button" onClick={closeDeviceCamera} aria-label="Close camera"><X size={20}/></button></header>
            <video key={cameraFacing} ref={cameraVideoRef} className={`private-camera-preview is-cylinder-rolling roll-${cameraRollDirection}`} autoPlay playsInline muted />
            <div className="private-camera-actions"><button type="button" onClick={closeDeviceCamera}>Cancel</button><button type="button" className="private-camera-flip" onClick={() => void flipDeviceCamera()} aria-label="Switch camera"><RefreshCw size={20}/></button><button type="button" className="private-camera-capture" onClick={captureCameraPhoto} aria-label="Take photo"><Camera size={22}/></button></div>
          </div>
        </div>
      )}
      {gameOpen && <div className="private-menu-backdrop" onClick={() => setGameOpen(false)}><section className="private-menu-panel private-game-panel" role="dialog" aria-modal="true" aria-label="Game invitation" onClick={event => event.stopPropagation()}>
        <header><strong>Invite to play</strong><button type="button" onClick={() => setGameOpen(false)} aria-label="Close"><X size={18}/></button></header>
        <p>Choose a game to play together.</p>
        {GAMES.map(game => <button type="button" className={selectedGame === game.id ? "private-game-choice is-selected" : "private-game-choice"} key={game.id} onClick={() => setSelectedGame(game.id)}><Gamepad2 size={17}/>{game.name}{selectedGame === game.id && <Check size={15}/>}</button>)}
        <button type="button" className="private-apply-theme" onClick={() => void sendGameInvite()}>Send game invitation</button>
      </section></div>}

      {incomingCall && callStage === "idle" && (
        <div role="dialog" aria-modal="true" aria-label={incomingCall.kind === "voice" ? "Incoming voice call" : "Incoming video call"}
          style={{position:"fixed",top:"max(12px,env(safe-area-inset-top))",left:12,right:12,zIndex:130,display:"flex",alignItems:"center",gap:12,padding:"12px 14px",border:"1px solid rgba(217,185,110,.28)",borderRadius:20,color:"#f8f6f2",background:"linear-gradient(120deg,rgba(24,26,39,.98),rgba(42,39,55,.98))",boxShadow:"0 14px 38px rgba(0,0,0,.42)"}}>
          <TinyAvatar initials={callDisplayPerson.initials} tone={callDisplayPerson.tone} avatarUrl={callDisplayPerson.avatarUrl}/>
          <div style={{display:"flex",flexDirection:"column",gap:3,flex:1,minWidth:0}}>
            <strong style={{fontSize:".86rem"}}>{incomingCall.callerName}</strong>
            <span style={{fontSize:".72rem",color:"#d9b96e"}}>{callActionPending ? "Connecting…" : `Incoming ${incomingCall.kind} call`}</span>
          </div>
          <button type="button" onClick={() => void declineIncomingCall()} disabled={callActionPending} aria-label="Decline call"
            style={{width:42,height:42,border:0,borderRadius:"50%",color:"#fff",background:"#a82e48",display:"grid",placeItems:"center",opacity:callActionPending ? .55 : 1}}><PhoneOff size={19}/></button>
          <button type="button" onClick={() => void acceptIncomingCall()} disabled={callActionPending} aria-label={callActionPending ? "Connecting call" : "Answer call"}
            style={{width:42,height:42,border:0,borderRadius:"50%",color:"#fff",background:"#27875f",display:"grid",placeItems:"center",opacity:callActionPending ? .55 : 1}}>{callActionPending ? <span style={{fontSize:".58rem",fontWeight:700}}>…</span> : <Phone size={19}/>}</button>
        </div>
      )}

      {callStage === "outgoing" && (
        <div className="private-call-fullscreen outgoing" role="dialog" aria-label={callKind === "voice" ? "Outgoing voice call" : "Outgoing video call"}>
          <div className="private-call-topline"><span>PASSOGRAM</span><span className="private-call-top-status">CALLING</span></div>
          <div className="private-call-recipient">
            <div className="private-call-orbit"><i/><i/><i/></div>
            <TinyAvatar initials={callDisplayPerson.initials} tone={callDisplayPerson.tone} avatarUrl={callDisplayPerson.avatarUrl}/>
            <strong>{callDisplayPerson.displayName || callDisplayPerson.name}</strong>
            <span>{callKind === "voice" ? "Voice call" : "Video call"} · Calling…</span>
            <small>Waiting for answer</small>
          </div>
          <div className="private-call-outgoing-actions">
            <button type="button" onClick={() => finishCall("cancelled")} aria-label="Cancel call"><PhoneOff size={25}/></button>
            <span>Cancel call</span>
          </div>
        </div>
      )}

      {callStage === "active" && (
        <div className="private-call-fullscreen active" role="dialog" aria-label="Active call" onClick={() => setCallControlsVisible(value => !value)}>
          <div className="private-call-active-header">
            <span>PASSOGRAM</span>
            <strong>{callTime(callSeconds)}</strong>
          </div>
          {callKind === "video" && remoteStream && <video ref={remoteVideoRef} autoPlay playsInline muted className="private-call-remote-video" style={{position:"absolute",inset:0,width:"100%",height:"100%",objectFit:"cover",background:"#080D20"}}/>}
          {callKind === "video" && localStreamRef.current && <video ref={localVideoRef} autoPlay playsInline muted className="private-call-local-video" style={{position:"absolute",right:18,top:68,width:104,height:148,objectFit:"cover",borderRadius:18,zIndex:4,border:"1px solid rgba(220,205,255,.35)"}}/>}
          <audio ref={remoteAudioRef} autoPlay playsInline/>
          <div className="private-call-profile-stage">
            <button type="button" className="private-call-small-profile" onClick={event => { event.stopPropagation(); setCallProfileSwapped(value => !value); }} aria-label="Switch profile positions">
              {callProfileSwapped
                ? <TinyAvatar initials={callDisplayPerson.initials} tone={callDisplayPerson.tone} avatarUrl={callDisplayPerson.avatarUrl}/>
                : <TinyAvatar initials={(ownProfileName.trim().charAt(0).toUpperCase() || "Y")} tone="violet" avatarUrl={ownProfileAvatarUrl}/>}
            </button>
            <button type="button" className="private-call-main-profile" onClick={event => { event.stopPropagation(); setCallProfileSwapped(value => !value); }} aria-label="Switch profile positions">
              {callProfileSwapped
                ? <TinyAvatar initials={(ownProfileName.trim().charAt(0).toUpperCase() || "Y")} tone="violet" avatarUrl={ownProfileAvatarUrl}/>
                : <TinyAvatar initials={callDisplayPerson.initials} tone={callDisplayPerson.tone} avatarUrl={callDisplayPerson.avatarUrl}/>}
              <strong>{callProfileSwapped ? ownProfileName : callDisplayPerson.displayName || callDisplayPerson.name}</strong>
            </button>
            <div className={`private-call-volume ${callControlsVisible ? "" : "is-hidden"}`} onClick={event => event.stopPropagation()}>
              <button type="button" aria-label={callSpeakerMuted ? "Unmute speaker" : "Mute speaker"} onClick={() => setCallSpeakerMuted(value => !value)}>{callSpeakerMuted ? <VolumeX size={19}/> : <Volume2 size={19}/>}</button>
              <input aria-label="Call playback volume" type="range" min="0" max="100" value={callVolume} onChange={event => setCallVolume(Number(event.target.value))}/>
            </div>
            {callKind === "voice" && voicePlaybackBlocked && <button type="button" onClick={() => void resumeVoicePlayback()} style={{position:"absolute",left:"50%",bottom:104,transform:"translateX(-50%)",zIndex:5,padding:"11px 18px",border:"1px solid rgba(232,200,121,.55)",borderRadius:22,color:"#171321",background:"#e8c879",fontWeight:700,whiteSpace:"nowrap"}}>Resume audio</button>}
          </div>
          <div className={`private-call-controls ${callControlsVisible ? "" : "is-hidden"}`} onClick={event => event.stopPropagation()}>
            <button type="button" aria-label={callMicMuted ? "Unmute microphone" : "Mute microphone"} onClick={() => setCallMicMuted(value => !value)}>{callMicMuted ? <MicOff/> : <Mic/>}</button>
            <button type="button" className="end" aria-label="End call" onClick={() => finishCall("completed")}><PhoneOff/></button>
            <button type="button" aria-label="Add person" onClick={() => showToast("Private calls are limited to two people. Group calls are handled separately.")}><UserPlus/></button>
            {callKind === "video" && <button type="button" aria-label="Video call controls" onClick={() => showToast("Video is already active for this call.")}><Video/></button>}
          </div>
          <div className="private-call-tap-hint">Tap the screen to show or hide controls</div>
        </div>
      )}

      {callStage === "mini" && (
        <button type="button" className="private-call-mini" onClick={() => setCallStage("active")} aria-label="Return to full call">
          <span className="private-call-mini-avatars">
            <TinyAvatar initials={callDisplayPerson.initials} tone={callDisplayPerson.tone} avatarUrl={callDisplayPerson.avatarUrl}/>
            <TinyAvatar initials={(ownProfileName.trim().charAt(0).toUpperCase() || "Y")} tone="violet" avatarUrl={ownProfileAvatarUrl}/>
          </span>
          <span className="private-call-mini-copy"><strong>Call in progress</strong><small>{callTime(callSeconds)}</small></span>
          <Maximize2 size={17}/>
        </button>
      )}

      {callStage !== "idle" && <div className="private-call-build-note">{callStage === "outgoing" ? "Secure call invitation sent" : callKind === "voice" && !voiceRemoteReady ? "Connecting audio…" : "Private call connected"}</div>}
      {toast && <div className="private-chat-toast" role="status">{toast}</div>}
    </section>
  );
}
