import { useCallback, useEffect, useRef, useState, type CSSProperties, type PointerEvent, type ChangeEvent, type ReactNode } from "react";
import {
  ArrowLeft, Check, ChevronDown, ChevronUp, Crop, Disc3, Eraser, Pipette,
  Film, ImagePlus, Palette, Paintbrush, RotateCcw, RotateCw,
  SlidersHorizontal, Smile, Sparkles, Sticker, Type, Undo2, Redo2, X, Plus,
  Search, Play, Trash2, FlipHorizontal2, FlipVertical2, Save, Image as ImageIcon, Volume2, VolumeX
} from "lucide-react";
import "./creation-studio.css";
import { StickerLibrary } from "./StickerLibrary";
import { MusicPicker } from "./music/MusicPicker";
import { getApprovedMusicTrackById } from "./music/musicCatalog";
import type { MomentCollection } from "./App";
// Moment collections are selected after editing, before any Moment upload begins.

type CreationType = "Spotlight" | "Moments" | "Post" | "Reel";
export type StudioEntry = CreationType | "Drafts";
export type WordStyleRange = { start:number; end:number; color?:string; gradient?:string|null; weight?:"normal"|"bold"; italic?:boolean; underline?:boolean; size?:number; font?:string };
type StickerTransform = { x:number; y:number; scale:number };
export type TextLayer = { id: string; wordStyles?: WordStyleRange[]; outlineStyle?:"solid"|"dashed"|"dotted"; shadowDirection?:number; backgroundGradient?:string|null; outlineGradient?:string|null; text: string; color: string; font: string; size: number; align: "left" | "center" | "right"; background: boolean; x: number; y: number; animation?: "none" | "fade" | "rise" | "pop" | "pulse"; weight?: "normal" | "bold"; italic?: boolean; underline?: boolean; locked?: boolean; backgroundColor?: string; backgroundOpacity?: number; backgroundRadius?: number; gradient?: string | null; outlineColor?: string; outlineWidth?: number; shadowColor?: string; shadowBlur?: number; shadowDistance?: number; rotation?: number; scale?: number; start?: number; end?: number };
type SavedDraft = {
  id: string; type: "Post" | "Reel"; media: Blob; mediaName: string; mediaType: string; additionalMedia?: Blob[]; additionalMediaNames?: string[];
  caption: string; textLayers: TextLayer[]; stickers: string[]; stickerTransforms?: Record<number,StickerTransform>; filter: string; filterStrength: number;
  brightness: number; contrast: number; saturation: number; warmth: number; highlights: number; shadows: number; sharpness: number;
  trimStart: number; trimEnd: number; videoMuted?: boolean; cropZoom?: number; cropX?: number; cropY?: number; location?: string; taggedPeople?: string; audience?: string; selectedTrack?: string | null; musicStart?: number; musicEnd?: number; cropRatio?: string; rotation?: number; flipX?: boolean; flipY?: boolean; updatedAt: number;
};
type PublishedItem = { id: string; type: CreationType; media: Blob; mediaName: string; additionalMedia?: Blob[]; additionalMediaNames?: string[]; caption: string; location?: string; taggedPeople?: string; audience?: string; selectedTrack?: string | null; musicStart?: number; musicEnd?: number; trimStart?: number; trimEnd?: number; videoMuted?: boolean; filterStyle?: string; transformStyle?: string; textLayers?: TextLayer[]; stickers?: string[]; stickerTransforms?: Record<number,StickerTransform>; drawingDataUrl?: string; createdAt: number };

export type MomentEditData = {
  id: string; mediaUrl: string; mediaType: string; caption: string;
  trimStart?: number | null; trimEnd?: number | null; videoMuted?: boolean;
  filterStyle?: string | null; transformStyle?: string | null;
  textLayers?: TextLayer[]; stickers?: string[]; drawingDataUrl?: string | null;
};
export type MomentEditChanges = {
  caption: string; trimStart: number; trimEnd: number; videoMuted: boolean;
  filterStyle: string; transformStyle: string; textLayers: TextLayer[];
  stickers: string[]; drawingDataUrl?: string;
};


type VideoExportEdits = {
  trimStart: number; trimEnd: number; muted: boolean; filter: string; adjustments: string;
  transform: string; textLayers: TextLayer[]; stickers: string[];
  stickerTransforms: Record<number, StickerTransform>; drawingDataUrl?: string;
};
async function renderEditedVideo(source: Blob, edits: VideoExportEdits, onProgress?: (message: string) => void): Promise<Blob> {
  const sourceUrl = URL.createObjectURL(source);
  const video = document.createElement("video");
  video.src = sourceUrl; video.preload = "auto"; video.playsInline = true; video.muted = edits.muted;
  const waitFor = (event: string) => new Promise<void>((resolve, reject) => {
    const done = () => { cleanup(); resolve(); };
    const fail = () => { cleanup(); reject(new Error("Passogram couldn't read this video for export. Please try an MP4 video and try again.")); };
    const cleanup = () => { video.removeEventListener(event, done); video.removeEventListener("error", fail); };
    video.addEventListener(event, done, { once: true }); video.addEventListener("error", fail, { once: true });
  });
  try {
    await waitFor("loadedmetadata");
    const duration = Number.isFinite(video.duration) ? video.duration : edits.trimEnd;
    const start = Math.max(0, Math.min(edits.trimStart, Math.max(0, duration - 0.05)));
    const end = Math.max(start + 0.05, Math.min(edits.trimEnd, duration));
    if (!Number.isFinite(end) || end <= start) throw new Error("Choose a valid video section before publishing.");
    const width = Math.max(2, Math.min(1280, video.videoWidth || 720) & ~1);
    const height = Math.max(2, Math.round(width * (video.videoHeight || 1280) / Math.max(1, video.videoWidth || 720)) & ~1);
    const canvas = document.createElement("canvas"); canvas.width = width; canvas.height = height;
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) throw new Error("This browser couldn't prepare the edited video.");
    const stickerImages = await Promise.all(edits.stickers.map(async value => {
      if (!/^https?:\/\//i.test(value)) return null;
      const image = new Image(); image.crossOrigin = "anonymous"; image.src = value;
      await new Promise<void>((resolve, reject) => {
        image.onload = () => resolve();
        image.onerror = () => reject(new Error("A GIF or sticker couldn't be loaded for publishing. Remove that sticker or try again with a different one."));
      });
      return image;
    }));
    let drawingImage: HTMLImageElement | null = null;
    if (edits.drawingDataUrl && edits.drawingDataUrl !== "data:,") {
      drawingImage = new Image(); drawingImage.src = edits.drawingDataUrl;
      await new Promise<void>((resolve, reject) => {
        drawingImage!.onload = () => resolve();
        drawingImage!.onerror = () => reject(new Error("Your drawing couldn't be prepared for publishing. Please try again."));
      });
    }
    const seek = (time: number) => new Promise<void>((resolve, reject) => {
      if (Math.abs(video.currentTime - time) < 0.025) { resolve(); return; }
      const done = () => { cleanup(); resolve(); };
      const fail = () => { cleanup(); reject(new Error("Passogram couldn't seek through this video. Please try again.")); };
      const cleanup = () => { video.removeEventListener("seeked", done); video.removeEventListener("error", fail); };
      video.addEventListener("seeked", done, { once: true }); video.addEventListener("error", fail, { once: true });
      video.currentTime = time;
    });
    await seek(start);
    const stream = canvas.captureStream(30);
    const capture = video as HTMLVideoElement & { captureStream?: () => MediaStream; mozCaptureStream?: () => MediaStream };
    const sourceStream = capture.captureStream?.() ?? capture.mozCaptureStream?.();
    if (!edits.muted && sourceStream) sourceStream.getAudioTracks().forEach(track => stream.addTrack(track));
    const candidates = ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"];
    const mimeType = candidates.find(type => typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(type));
    if (typeof MediaRecorder === "undefined" || (!mimeType && !MediaRecorder.isTypeSupported("video/webm"))) {
      throw new Error("Video export isn't supported by this browser yet. Please use the latest Chrome browser to publish edited videos.");
    }
    const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
    const chunks: BlobPart[] = [];
    const finished = new Promise<Blob>((resolve, reject) => {
      recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
      recorder.onerror = () => reject(new Error("Video export stopped unexpectedly. Your original video and edits are still here; please try again."));
      recorder.onstop = () => {
        const result = new Blob(chunks, { type: recorder.mimeType || "video/webm" });
        if (result.size < 1024) reject(new Error("The edited video export was empty. Please try publishing again."));
        else resolve(result);
      };
    });
    const scale = width / 360;
    const drawText = (layer: TextLayer) => {
      const fontSize = Math.max(12, (layer.size || 30) * scale);
      ctx.save(); ctx.translate(width * layer.x / 100, height * layer.y / 100);
      ctx.rotate((layer.rotation || 0) * Math.PI / 180); ctx.scale(layer.scale ?? 1, layer.scale ?? 1);
      ctx.font = (layer.italic ? "italic " : "") + (layer.weight === "normal" ? "400 " : "700 ") + fontSize + "px " + (layer.font || "Arial") + ", sans-serif";
      ctx.textAlign = layer.align || "center"; ctx.textBaseline = "middle";
      const lines = String(layer.text || "").split("\n"); const lineHeight = fontSize * 1.18;
      const maxWidth = width * .84; const wrapped: string[] = [];
      for (const line of lines) {
        let current = "";
        for (const word of line.split(" ")) {
          const next = current ? current + " " + word : word;
          if (current && ctx.measureText(next).width > maxWidth) { wrapped.push(current); current = word; } else current = next;
        }
        wrapped.push(current);
      }
      const widest = Math.max(0, ...wrapped.map(line => ctx.measureText(line).width));
      const totalHeight = wrapped.length * lineHeight;
      if (layer.background) {
        const padX = 10 * scale, padY = 6 * scale;
        ctx.fillStyle = layer.backgroundColor || "#111827";
        ctx.globalAlpha = Math.max(0, Math.min(100, layer.backgroundOpacity ?? 72)) / 100;
        const left = layer.align === "left" ? -padX : layer.align === "right" ? -widest-padX : -widest/2-padX;
        const x = left, y = -totalHeight/2-padY, w = widest+padX*2, h = totalHeight+padY*2, r = (layer.backgroundRadius ?? 12)*scale;
        ctx.beginPath(); ctx.roundRect(x,y,w,h,Math.min(r,w/2,h/2)); ctx.fill(); ctx.globalAlpha = 1;
      }
      ctx.shadowColor = layer.shadowColor || "rgba(0,0,0,.65)";
      ctx.shadowBlur = (layer.shadowBlur ?? 8) * scale; ctx.shadowOffsetY = (layer.shadowDistance ?? 2) * scale;
      ctx.fillStyle = layer.color || "#fff"; ctx.strokeStyle = layer.outlineColor || "#161616";
      ctx.lineWidth = (layer.outlineWidth || 0) * scale;
      wrapped.forEach((line,index) => {
        const y = (index - (wrapped.length-1)/2) * lineHeight;
        if (layer.outlineWidth) ctx.strokeText(line,0,y);
        ctx.fillText(line,0,y);
        if (layer.underline) {
          const measured = ctx.measureText(line).width;
          const x = layer.align === "left" ? 0 : layer.align === "right" ? -measured : -measured/2;
          ctx.beginPath(); ctx.moveTo(x,y+fontSize*.42); ctx.lineTo(x+measured,y+fontSize*.42);
          ctx.lineWidth = Math.max(1,scale); ctx.strokeStyle = layer.color || "#fff"; ctx.stroke();
        }
      });
      ctx.restore();
    };
    const drawFrame = () => {
      const time = video.currentTime;
      ctx.save(); ctx.fillStyle = "#000"; ctx.fillRect(0,0,width,height);
      const translate = edits.transform.match(/translate\((-?[\d.]+)%,\s*(-?[\d.]+)%\)/);
      const rotate = edits.transform.match(/rotate\((-?[\d.]+)deg\)/);
      const scaleMatch = edits.transform.match(/scale\(([\d.]+)\)/);
      const flipX = /scaleX\(-1\)/.test(edits.transform), flipY = /scaleY\(-1\)/.test(edits.transform);
      ctx.translate(width/2 + (translate ? Number(translate[1])*width/100 : 0), height/2 + (translate ? Number(translate[2])*height/100 : 0));
      ctx.rotate((rotate ? Number(rotate[1]) : 0) * Math.PI/180);
      const factor = scaleMatch ? Number(scaleMatch[1]) : 1;
      ctx.scale(factor*(flipX?-1:1),factor*(flipY?-1:1));
      ctx.filter = ((edits.filter === "none" ? "" : edits.filter) + " " + edits.adjustments).trim() || "none";
      ctx.drawImage(video,-width/2,-height/2,width,height); ctx.restore();
      edits.textLayers.filter(layer => time >= (layer.start ?? 0) && time <= (layer.end ?? end)).forEach(drawText);
      edits.stickers.forEach((sticker,index) => {
        const transform = edits.stickerTransforms[index] ?? {x:22+(index%4)*18,y:28+Math.floor(index/4)*15,scale:1};
        ctx.save(); ctx.translate(width*transform.x/100,height*transform.y/100); ctx.scale(transform.scale,transform.scale);
        const image = stickerImages[index];
        if (image) {
          const size = Math.min(width*.22,48*scale); ctx.drawImage(image,-size/2,-size/2,size,size);
        } else {
          ctx.font = (42*scale) + 'px "Apple Color Emoji","Segoe UI Emoji",sans-serif';
          ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.shadowColor = "#0007"; ctx.shadowBlur = 6*scale; ctx.fillText(sticker,0,0);
        }
        ctx.restore();
      });
      if (drawingImage) ctx.drawImage(drawingImage,0,0,width,height);
    };
    onProgress?.("Rendering your edited video…");
    await video.play(); recorder.start(250);
    await new Promise<void>((resolve,reject) => {
      let raf = 0;
      let videoFrame = 0;
      let stopped = false;
      const supportsVideoFrames = typeof video.requestVideoFrameCallback === "function";
      const cancelScheduledFrame = () => {
        if (raf) cancelAnimationFrame(raf);
        if (videoFrame && typeof video.cancelVideoFrameCallback === "function") video.cancelVideoFrameCallback(videoFrame);
        raf = 0;
        videoFrame = 0;
      };
      const stop = (error?: Error) => {
        if (stopped) return;
        stopped = true;
        cancelScheduledFrame();
        video.removeEventListener("ended", onEnded);
        if (recorder.state !== "inactive") recorder.stop();
        if (error) reject(error); else resolve();
      };
      const onEnded = () => stop();
      const frame = () => {
        if (stopped) return;
        if (video.currentTime >= end || video.ended) { stop(); return; }
        // Draw only when the browser has a decoded video frame. This avoids
        // racing the canvas recorder on mobile browsers, where requestAnimationFrame
        // can run before the first decoded frame or be throttled during playback.
        drawFrame();
        if (supportsVideoFrames) {
          videoFrame = video.requestVideoFrameCallback(() => frame());
        } else {
          raf = requestAnimationFrame(frame);
        }
      };
      video.addEventListener("error", () => stop(new Error("Video export failed while reading the source clip.")), { once: true });
      video.addEventListener("ended", onEnded, { once: true });
      if (supportsVideoFrames) {
        videoFrame = video.requestVideoFrameCallback(() => frame());
      } else {
        raf = requestAnimationFrame(frame);
      }
    });
    const output = await finished;
    stream.getTracks().forEach(track => track.stop()); sourceStream?.getTracks().forEach(track => track.stop());
    video.pause(); return output;
  } finally {
    video.pause(); video.removeAttribute("src"); video.load(); URL.revokeObjectURL(sourceUrl);
  }
}

const DB_NAME = "passogram-creation-studio";
const DB_VERSION = 1;
const STORE_DRAFTS = "drafts";
const STORE_PUBLISHED = "published";

function openStudioDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!("indexedDB" in window)) { reject(new Error("Local draft storage is unavailable in this browser.")); return; }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_DRAFTS)) db.createObjectStore(STORE_DRAFTS, { keyPath: "id" });
      if (!db.objectStoreNames.contains(STORE_PUBLISHED)) db.createObjectStore(STORE_PUBLISHED, { keyPath: "id" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Could not open local storage."));
  });
}

async function storeRecord<T>(store: string, value: T) {
  const db = await openStudioDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(store, "readwrite");
    tx.objectStore(store).put(value);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("Could not save this item."));
  });
  db.close();
}

async function readRecords<T>(store: string): Promise<T[]> {
  const db = await openStudioDb();
  const values = await new Promise<T[]>((resolve, reject) => {
    const request = db.transaction(store, "readonly").objectStore(store).getAll();
    request.onsuccess = () => resolve(request.result as T[]);
    request.onerror = () => reject(request.error ?? new Error("Could not read saved items."));
  });
  db.close();
  return values;
}

async function deleteRecord(store: string, id: string) {
  const db = await openStudioDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(store, "readwrite");
    tx.objectStore(store).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("Could not delete this item."));
  });
  db.close();
}

const stickerChoices = ["✨", "⭐", "💜", "🌸", "🦋", "☀️", "🌙", "💫", "🎉", "🤍", "🔥", "🌿", "🥹", "😎", "💭", "📍"];
const filterChoices = [
  { name: "Original", value: "none" }, { name: "Soft", value: "saturate(.82) contrast(.96)" },
  { name: "Warm", value: "sepia(.2) saturate(1.12)" }, { name: "Vivid", value: "saturate(1.35) contrast(1.08)" },
  { name: "Fade", value: "contrast(.86) brightness(1.08) saturate(.78)" }, { name: "Mono", value: "grayscale(1)" }
];
const colours = ["#FFFFFF", "#161616", "#F04444", "#F28C28", "#F5D547", "#43B66A", "#35B9C8", "#477DE0", "#8B62D6", "#D65BAA", "#A66B48", "#A0A6B2"];

export function CreationStudio({ initialType, onClose, initialMedia, initialMediaName, initialCaption, momentCollections = [], editMoment, onSaveMoment }: { initialType: StudioEntry; onClose: () => void; initialMedia?: Blob | null; initialMediaName?: string; initialCaption?: string; momentCollections?: MomentCollection[]; editMoment?: MomentEditData | null; onSaveMoment?: (changes: MomentEditChanges) => Promise<void> }) {
  const [destination, setDestination] = useState<CreationType | null>(initialType === "Drafts" ? null : initialType);
  const [stage, setStage] = useState<"select" | "trim" | "editor" | "publish" | "drafts" | "moment-destination" | "moment-existing" | "moment-create">(initialType === "Drafts" ? "drafts" : "select");
  const [selectedMomentCollectionId, setSelectedMomentCollectionId] = useState("");
  const [newMomentTitle, setNewMomentTitle] = useState("");
  const [momentCoverMedia, setMomentCoverMedia] = useState<Blob | null>(null);
  const [momentCoverMediaName, setMomentCoverMediaName] = useState("");
  const [momentCoverPreviewUrl, setMomentCoverPreviewUrl] = useState("");
  const [media, setMedia] = useState<Blob | null>(null);
  const [additionalPostMedia, setAdditionalPostMedia] = useState<Array<{ file: Blob; name: string }>>([]);
  const [activePostPhotoIndex, setActivePostPhotoIndex] = useState(0);
  const [additionalPostPreviewUrls, setAdditionalPostPreviewUrls] = useState<string[]>([]);
  const [mediaName, setMediaName] = useState("");
  const [mediaUrl, setMediaUrl] = useState("");
  const activePostPhotoUrl = activePostPhotoIndex === 0 ? mediaUrl : (additionalPostPreviewUrls[activePostPhotoIndex - 1] || mediaUrl);
  const [mediaKind, setMediaKind] = useState<"image" | "video" | null>(null);
  useEffect(() => {
    const urls = additionalPostMedia.map(item => URL.createObjectURL(item.file));
    setAdditionalPostPreviewUrls(urls);
    return () => urls.forEach(url => URL.revokeObjectURL(url));
  }, [additionalPostMedia]);
  const [tool, setTool] = useState<string | null>(null);
  const [workspace, setWorkspace] = useState<string | null>(null);
  const [timelineOpen, setTimelineOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [textLayers, setTextLayers] = useState<TextLayer[]>([]);
  const [activeTextId, setActiveTextId] = useState<string | null>(null);
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedTextIds, setSelectedTextIds] = useState<string[]>([]);
  const [textDraft, setTextDraft] = useState("");
  const [draftTextX, setDraftTextX] = useState(50);
  const [draftTextY, setDraftTextY] = useState(48);
  const [draftTextScale, setDraftTextScale] = useState(1);
  const [textAdvancedOpen, setTextAdvancedOpen] = useState(false);
  const [previewTime, setPreviewTime] = useState(0);
  const [textColor, setTextColor] = useState("#FFFFFF");
  const [textFont, setTextFont] = useState("Arial");
  const [textSize, setTextSize] = useState(30);
  const [textAlign, setTextAlign] = useState<"left" | "center" | "right">("center");
  const [textWeight, setTextWeight] = useState<"normal" | "bold">("bold");
  const [textItalic, setTextItalic] = useState(false);
  const [textUnderline, setTextUnderline] = useState(false);
  const [textGradient, setTextGradient] = useState<string | null>(null);
  const [textBackground, setTextBackground] = useState(false);
  const [stickers, setStickers] = useState<string[]>([]);
  const [stickerTransforms, setStickerTransforms] = useState<Record<number,StickerTransform>>({});
  const [selectedStickerIndex, setSelectedStickerIndex] = useState<number|null>(null);
  const [stickerLibraryOpen, setStickerLibraryOpen] = useState(false);
  const [gifSearch, setGifSearch] = useState("");
  const [gifResults, setGifResults] = useState<Array<{id:string;title:string;preview:string;url:string}>>([]);
  const [gifLoading, setGifLoading] = useState(false);
  const [gifError, setGifError] = useState("");
  useEffect(() => {
    if (tool !== "GIFs") return;
    const apiKey = import.meta.env.VITE_GIPHY_API_KEY;
    if (!apiKey) { setGifResults([]); setGifError("GIPHY is not configured yet."); return; }
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      const endpoint = gifSearch.trim() ? "search" : "trending";
      const params = new URLSearchParams({api_key:apiKey,rating:"g",limit:"24"});
      if (gifSearch.trim()) params.set("q",gifSearch.trim());
      setGifLoading(true); setGifError("");
      void fetch("https://api.giphy.com/v1/gifs/"+endpoint+"?"+params.toString(),{signal:controller.signal})
        .then(response => { if (!response.ok) throw new Error("GIPHY request failed"); return response.json(); })
        .then(payload => {
          const results = (payload.data ?? []).flatMap((gif:{id:string;title?:string;images?:{fixed_width_small?:{url?:string};downsized_medium?:{url?:string};original?:{url?:string}}}) => {
            const preview = gif.images?.fixed_width_small?.url ?? gif.images?.downsized_medium?.url;
            const url = gif.images?.downsized_medium?.url ?? gif.images?.original?.url ?? preview;
            return preview && url ? [{id:gif.id,title:gif.title || "GIF",preview,url}] : [];
          });
          setGifResults(results);
          if (!results.length) setGifError("No GIFs found. Try another search.");
        })
        .catch(error => { if (!(error instanceof DOMException && error.name === "AbortError")) { setGifResults([]); setGifError("Could not load GIFs. Please try again."); } })
        .finally(() => { if (!controller.signal.aborted) setGifLoading(false); });
    }, gifSearch.trim() ? 350 : 0);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [tool, gifSearch]);
  const [caption, setCaption] = useState(initialCaption ?? "");
  const [location, setLocation] = useState("");
  const [taggedPeople, setTaggedPeople] = useState("");
  const [audience, setAudience] = useState("Everyone");
  const [selectedTrack, setSelectedTrack] = useState<string | null>(null);
  const [selectedTrackDuration, setSelectedTrackDuration] = useState(0);
  const [musicStart, setMusicStart] = useState(0);
  const [musicEnd, setMusicEnd] = useState(30);
  const [filter, setFilter] = useState("none");
  const [filterStrength, setFilterStrength] = useState(100);
  const [brightness, setBrightness] = useState(100);
  const [contrast, setContrast] = useState(100);
  const [saturation, setSaturation] = useState(100);
  const [warmth, setWarmth] = useState(0);
  const [highlights, setHighlights] = useState(0);
  const [shadows, setShadows] = useState(0);
  const [sharpness, setSharpness] = useState(0);
  const [cropRatio, setCropRatio] = useState("Original");
  const [mediaIsLandscape, setMediaIsLandscape] = useState(false);
  const [rotation, setRotation] = useState(0);
  const [flipX, setFlipX] = useState(false);
  const [flipY, setFlipY] = useState(false);
  const [cropZoom, setCropZoom] = useState(100);
  const [cropX, setCropX] = useState(0);
  const [cropY, setCropY] = useState(0);
  const [brushColor, setBrushColor] = useState("#FFFFFF");
  const [brushSize, setBrushSize] = useState(5);
  const [eraser, setEraser] = useState(false);
  const [customColorOpen, setCustomColorOpen] = useState(false);
  const [fontDrawerOpen, setFontDrawerOpen] = useState(false);
  const [textSizeEntry, setTextSizeEntry] = useState("30");
  const [backgroundColor, setBackgroundColor] = useState("#111827");
  const [backgroundOpacity, setBackgroundOpacity] = useState(72);
  const [backgroundRadius, setBackgroundRadius] = useState(12);
  const [outlineColor, setOutlineColor] = useState("#161616");
  const [outlineWidth, setOutlineWidth] = useState(0);
  const [shadowColor, setShadowColor] = useState("#000000");
  const [shadowBlur, setShadowBlur] = useState(8);
  const [shadowDistance, setShadowDistance] = useState(2);
  const [outlineStyle, setOutlineStyle] = useState<"solid"|"dashed"|"dotted">("solid");
  const [shadowDirection, setShadowDirection] = useState(135);
  const [backgroundGradient, setBackgroundGradient] = useState<string|null>(null);
  const [outlineGradient,setOutlineGradient]=useState<string|null>(null);
  const [savedTextStyles, setSavedTextStyles] = useState<Array<{name:string;style:Partial<TextLayer>}>>([]);
  const [savedTextColours,setSavedTextColours]=useState<string[]>([]);
  const [styleName, setStyleName] = useState("");
  const textHistory = useRef<TextLayer[][]>([]);
  const textRedoHistory = useRef<TextLayer[][]>([]);
  const [, setTextHistoryState] = useState(0);
  const [drafts, setDrafts] = useState<SavedDraft[]>([]);
  const [draftTab, setDraftTab] = useState<"Post" | "Reel">("Post");
  const [historyVersion, setHistoryVersion] = useState(0);
  const [toast, setToast] = useState("");
  const [busy, setBusy] = useState(false);
  const [trimStart, setTrimStart] = useState(0);
  const [trimEnd, setTrimEnd] = useState(30);
  const [videoDuration, setVideoDuration] = useState(30);
  const [trimPlayhead, setTrimPlayhead] = useState(0);
  const [trimZoom, setTrimZoom] = useState(1);
  const [trimThumbnails, setTrimThumbnails] = useState<string[]>([]);
  const [, setTrimHistoryVersion] = useState(0);
  const [videoError, setVideoError] = useState("");
  const [videoMuted, setVideoMuted] = useState(false);
  const [draftId, setDraftId] = useState<string | null>(null);
  const [saveError, setSaveError] = useState("");
  const [publishing, setPublishing] = useState(false);
  const [publishStatus, setPublishStatus] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);
  const momentCoverInputRef = useRef<HTMLInputElement>(null);
  const textInputRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (!momentCoverMedia) { setMomentCoverPreviewUrl(""); return; }
    const url = URL.createObjectURL(momentCoverMedia);
    setMomentCoverPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [momentCoverMedia]);
  const groupDragRef = useRef<{ pointerId:number; startX:number; startY:number; positions:Record<string,{x:number;y:number}> } | null>(null);
  const textGestureRef = useRef<{points:Map<number,{x:number;y:number}>;startX:number;startY:number;startDistance:number;startScale:number;startLayerX:number;startLayerY:number}>({points:new Map(),startX:0,startY:0,startDistance:0,startScale:1,startLayerX:50,startLayerY:48});
  const stickerGestureRef = useRef<{points:Map<number,{x:number;y:number}>;startX:number;startY:number;startDistance:number;startScale:number;startLayerX:number;startLayerY:number}>({points:new Map(),startX:0,startY:0,startDistance:0,startScale:1,startLayerX:50,startLayerY:48});
  const trimVideoRef = useRef<HTMLVideoElement>(null);
  const trimHistoryRef = useRef<Array<{start:number;end:number}>>([]);
  const trimRedoRef = useRef<Array<{start:number;end:number}>>([]);
  const trimScrollRef = useRef<HTMLDivElement>(null);
  const editorVideoRef = useRef<HTMLVideoElement>(null);
  const drawCanvasRef = useRef<HTMLCanvasElement>(null);
  const isDrawing = useRef(false);
  const drawHistory = useRef<string[]>([]);
  const drawRedoHistory = useRef<string[]>([]);
  const previewRef = useRef<HTMLDivElement>(null);
  const toastTimer = useRef<number | null>(null);

  const activeText = textLayers.find(layer => layer.id === activeTextId) ?? null;
  const editingTextLayer: TextLayer = activeText ?? {
    id: "draft-text", text: textDraft, color: textColor, font: textFont, size: textSize,
    align: textAlign, background: textBackground, x: draftTextX, y: draftTextY, scale: draftTextScale, weight: textWeight,
    italic: textItalic, underline: textUnderline, backgroundColor, backgroundOpacity,
    backgroundRadius, gradient: textGradient, outlineColor, outlineWidth, outlineStyle,
    shadowColor, shadowBlur, shadowDistance, shadowDirection, backgroundGradient, outlineGradient
  };
  useEffect(() => {
    const viewport = window.visualViewport;
    const updateKeyboardInset = () => {
      const visibleBottom = (viewport?.height ?? window.innerHeight) + (viewport?.offsetTop ?? 0);
      const inset = Math.max(0, window.innerHeight - visibleBottom);
      document.documentElement.style.setProperty("--studio-keyboard-inset", inset + "px");
    };
    viewport?.addEventListener("resize", updateKeyboardInset);
    viewport?.addEventListener("scroll", updateKeyboardInset);
    window.addEventListener("resize", updateKeyboardInset);
    updateKeyboardInset();
    return () => {
      viewport?.removeEventListener("resize", updateKeyboardInset);
      viewport?.removeEventListener("scroll", updateKeyboardInset);
      window.removeEventListener("resize", updateKeyboardInset);
      document.documentElement.style.removeProperty("--studio-keyboard-inset");
    };
  }, []);
  useEffect(() => {
    if (tool !== "Text" || textAdvancedOpen || activeTextId) return;
    const input = textInputRef.current;
    if (!input) return;
    window.requestAnimationFrame(() => {
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    });
  }, [tool, textAdvancedOpen, activeTextId]);
  function gradientWithOpacity(gradient:string,opacity:number) {
    const alpha=Math.max(0,Math.min(100,opacity))/100;
    return gradient.replace(/#([0-9a-fA-F]{6})/g,(_,hex:string)=>"rgba("+parseInt(hex.slice(0,2),16)+","+parseInt(hex.slice(2,4),16)+","+parseInt(hex.slice(4,6),16)+","+alpha+")");
  }
  function getLayerTextShadow(layer:TextLayer) {
    const angle=(layer.shadowDirection??135)*Math.PI/180, distance=layer.shadowDistance??2;
    const shadows=[Math.cos(angle)*distance+"px "+Math.sin(angle)*distance+"px "+(layer.shadowBlur??8)+"px "+(layer.shadowColor??"#000000")];
    if((layer.outlineWidth??0)>0) {
      const count=layer.outlineStyle==="dotted"?16:layer.outlineStyle==="dashed"?4:8, radius=layer.outlineWidth??1;
      const gradientColors=layer.outlineGradient?.match(/#[0-9a-fA-F]{6}/g)??[];
      for(let i=0;i<count;i++){const a=(Math.PI*2*i)/count;const color=gradientColors.length?gradientColors[i%gradientColors.length]:(layer.outlineColor??"#161616");shadows.push((Math.cos(a)*radius)+"px "+(Math.sin(a)*radius)+"px 0 "+color);}
    }
    return shadows.join(", ");
  }
  function renderTextLayerContent(layer:TextLayer) {
    const ranges=[...(layer.wordStyles??[])].sort((a,b)=>a.start-b.start); if(!ranges.length) return layer.text;
    const parts:ReactNode[]=[]; let cursor=0;
    ranges.forEach((range,index)=>{const start=Math.max(cursor,Math.min(layer.text.length,range.start)),end=Math.max(start,Math.min(layer.text.length,range.end));if(start>cursor)parts.push(layer.text.slice(cursor,start));if(end>start)parts.push(<span key={index} style={{color:range.gradient?"transparent":range.color,backgroundImage:range.gradient??undefined,backgroundClip:range.gradient?"text":undefined,WebkitBackgroundClip:range.gradient?"text":undefined,WebkitTextFillColor:range.gradient?"transparent":undefined,fontWeight:range.weight,fontStyle:range.italic?"italic":undefined,textDecoration:range.underline?"underline":undefined,fontSize:range.size?range.size+"px":undefined,fontFamily:range.font}}>{layer.text.slice(start,end)}</span>);cursor=end;});if(cursor<layer.text.length)parts.push(layer.text.slice(cursor));return parts;
  }
  useEffect(() => {
    try { const saved = window.localStorage.getItem("passogram-text-styles-v1"); if (saved) setSavedTextStyles(JSON.parse(saved)); const colours=window.localStorage.getItem("passogram-text-colours-v1");if(colours)setSavedTextColours(JSON.parse(colours)); } catch { /* optional local presets */ }
  }, []);
  function recordTextChange(next: TextLayer[]) {
    textHistory.current = [...textHistory.current.slice(-39), textLayers.map(layer => ({...layer,wordStyles:layer.wordStyles?.map(range=>({...range}))}))];
    textRedoHistory.current = [];
    setTextHistoryState(value => value + 1);
    setTextLayers(next);
  }
  function undoTextChange() {
    const previous = textHistory.current.pop(); if (!previous) return;
    textRedoHistory.current.push(textLayers); setTextLayers(previous); setTextHistoryState(value=>value+1);
  }
  function redoTextChange() {
    const next = textRedoHistory.current.pop(); if (!next) return;
    textHistory.current.push(textLayers); setTextLayers(next); setTextHistoryState(value=>value+1);
  }
  function applyWordStyle(patch:Partial<WordStyleRange>) {
    if (!activeText || activeText.locked) return;
    const input=textInputRef.current, start=input?.selectionStart??0, end=input?.selectionEnd??activeText.text.length;
    const from=start===end?0:start, to=start===end?activeText.text.length:end;
    const ranges:WordStyleRange[]=[];
    for(const range of activeText.wordStyles??[]){
      if(range.end<=from||range.start>=to){ranges.push(range);continue;}
      if(range.start<from)ranges.push({...range,end:from});
      if(range.end>to)ranges.push({...range,start:to});
    }
    ranges.push({start:from,end:to,...patch});
    recordTextChange(textLayers.map(layer=>layer.id===activeText.id?{...layer,wordStyles:ranges}:layer));
    window.requestAnimationFrame(()=>{input?.focus();input?.setSelectionRange(start,end);});
  }
  function saveTextColour(){const color=activeText?.color??textColor;const next=[color,...savedTextColours.filter(item=>item!==color)].slice(0,18);setSavedTextColours(next);window.localStorage.setItem("passogram-text-colours-v1",JSON.stringify(next));}
  function saveTextStyle() {
    const name=styleName.trim(); if(!name) return;
    const style:Partial<TextLayer> = activeText ? {color:activeText.color,font:activeText.font,size:activeText.size,align:activeText.align,weight:activeText.weight,italic:activeText.italic,underline:activeText.underline,background:activeText.background,backgroundColor:activeText.backgroundColor,backgroundOpacity:activeText.backgroundOpacity,backgroundRadius:activeText.backgroundRadius,gradient:activeText.gradient,outlineColor:activeText.outlineColor,outlineWidth:activeText.outlineWidth,outlineStyle:activeText.outlineStyle,outlineGradient:activeText.outlineGradient,shadowColor:activeText.shadowColor,shadowBlur:activeText.shadowBlur,shadowDistance:activeText.shadowDistance,shadowDirection:activeText.shadowDirection} : {color:textColor,font:textFont,size:textSize,align:textAlign,weight:textWeight,italic:textItalic,underline:textUnderline,background:textBackground,backgroundColor,backgroundOpacity,backgroundRadius,gradient:textGradient,outlineColor,outlineWidth,outlineStyle,outlineGradient,shadowColor,shadowBlur,shadowDistance,shadowDirection};
    const next=[...savedTextStyles.filter(item=>item.name!==name),{name,style}]; setSavedTextStyles(next); window.localStorage.setItem("passogram-text-styles-v1",JSON.stringify(next)); setStyleName("");
  }
  function applySavedTextStyle(style:Partial<TextLayer>) {
    if(activeText) recordTextChange(textLayers.map(layer=>layer.id===activeText.id?{...layer,...style}:layer));
    else {setTextColor(style.color??textColor);setTextFont(style.font??textFont);setTextSize(style.size??textSize);setTextAlign(style.align??textAlign);setTextWeight(style.weight??textWeight);setTextItalic(style.italic??textItalic);setTextUnderline(style.underline??textUnderline);setTextBackground(style.background??textBackground);setBackgroundColor(style.backgroundColor??backgroundColor);setBackgroundOpacity(style.backgroundOpacity??backgroundOpacity);setBackgroundRadius(style.backgroundRadius??backgroundRadius);setTextGradient(style.gradient??null);setOutlineColor(style.outlineColor??outlineColor);setOutlineWidth(style.outlineWidth??outlineWidth);setOutlineStyle(style.outlineStyle??outlineStyle);setOutlineGradient(style.outlineGradient??null);setShadowColor(style.shadowColor??shadowColor);setShadowBlur(style.shadowBlur??shadowBlur);setShadowDistance(style.shadowDistance??shadowDistance);setShadowDirection(style.shadowDirection??shadowDirection);}
  }
  useEffect(() => {
    if (!activeTextId || tool !== "Text") return;
    const input = textInputRef.current;
    if (!input) return;
    input.focus();
    const cursor = input.value.length;
    input.setSelectionRange(cursor, cursor);
  }, [activeTextId, tool]);
  const previewFilter = filter === "none" ? "none" : filterChoices.find(item => item.value === filter)?.value ?? "none";
  const adjustmentsFilter = `brightness(${brightness + highlights * 0.25 + shadows * 0.15}%) contrast(${contrast + sharpness * 0.12}%) saturate(${saturation + warmth * 0.12}%) sepia(${Math.max(0, warmth) / 250})`;
  const previewStyle = {
    filter: `${previewFilter === "none" ? "" : previewFilter} ${adjustmentsFilter}`,
    transform: `translate(${cropX}%, ${cropY}%) rotate(${rotation}deg) scale(${cropZoom / 100}) scaleX(${flipX ? -1 : 1}) scaleY(${flipY ? -1 : 1})`
  } as CSSProperties;
  const originalOverlayStyle = { ...previewStyle, filter: adjustmentsFilter, opacity: (100 - filterStrength) / 100 } as CSSProperties;

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(""), 2600);
  }, []);

  useEffect(() => () => {
    if (mediaUrl) URL.revokeObjectURL(mediaUrl);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
  }, [mediaUrl]);

  const refreshDrafts = useCallback(async () => {
    try {
      const rows = await readRecords<SavedDraft>(STORE_DRAFTS);
      const cutoff = Date.now() - 24 * 60 * 60 * 1000;
      const expired = rows.filter(draft => !Number.isFinite(draft.updatedAt) || draft.updatedAt <= cutoff);
      await Promise.all(expired.map(draft => deleteRecord(STORE_DRAFTS, draft.id)));
      const active = rows.filter(draft => Number.isFinite(draft.updatedAt) && draft.updatedAt > cutoff);
      setDrafts(active.sort((a, b) => b.updatedAt - a.updatedAt));
    } catch (error) {
      console.error("Passogram drafts could not be loaded or cleaned:", error);
      setSaveError("Draft storage isn't available in this browser.");
    }
  }, []);

  // Drafts are stored on this device. Purge abandoned drafts after 24 hours
  // whenever the creation studio opens, and refresh again when the Drafts view is shown.
  useEffect(() => { void refreshDrafts(); }, [refreshDrafts]);
  useEffect(() => { if (stage === "drafts") void refreshDrafts(); }, [stage, refreshDrafts]);

  useEffect(() => {
    if (stage !== "editor" || mediaKind !== "video") return;
    const element = editorVideoRef.current;
    if (!element) return;
    let cancelled = false;
    const seekToTrimStart = () => {
      if (!Number.isFinite(trimStart) || !Number.isFinite(element.duration)) return;
      const target = Math.min(trimStart, Math.max(0, element.duration - 0.1));
      if (element.currentTime < trimStart - 0.15 || element.currentTime >= trimEnd - 0.1 || Math.abs(element.currentTime - target) > 0.25) {
        try { element.currentTime = target; } catch { /* wait for the browser to finish loading metadata */ }
      }
    };
    const onMetadata = () => seekToTrimStart();
    const onReady = () => {
      if (cancelled) return;
      startVideoPreview(element);
    };
    const onError = () => handleVideoError(element);
    element.addEventListener("loadedmetadata", onMetadata);
    element.addEventListener("canplay", onReady);
    element.addEventListener("error", onError);
    if (element.readyState >= HTMLMediaElement.HAVE_METADATA) onMetadata();
    if (element.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA) onReady();
    return () => {
      cancelled = true;
      element.removeEventListener("loadedmetadata", onMetadata);
      element.removeEventListener("canplay", onReady);
      element.removeEventListener("error", onError);
    };
  }, [stage, mediaKind, mediaUrl, trimStart, videoMuted]);

  function applyDraft(draft: SavedDraft) {
    setDestination(draft.type);
    setMedia(draft.media);
    setMediaName(draft.mediaName);
    setAdditionalPostMedia((draft.additionalMedia ?? []).map((file, index) => ({ file, name: draft.additionalMediaNames?.[index] || "post-photo-" + (index + 2) })));
    const url = URL.createObjectURL(draft.media);
    setMediaUrl(url);
    setMediaKind(draft.mediaType.startsWith("video/") ? "video" : "image");
    setCaption(draft.caption);
    setLocation(draft.location ?? "");
    setTaggedPeople(draft.taggedPeople ?? "");
    setAudience(draft.audience ?? "Everyone");
    setSelectedTrack(draft.selectedTrack ?? null);
    setSelectedTrackDuration(0);
    setMusicStart(draft.musicStart ?? 0);
    setMusicEnd(draft.musicEnd ?? 30);
    if (draft.selectedTrack) {
      const surface = draft.type === "Post" ? "posts" : "reels";
      void getApprovedMusicTrackById(draft.selectedTrack, surface).then(track => {
        setSelectedTrackDuration(track.duration_seconds);
        setMusicStart(current => Math.min(current, Math.max(0, track.duration_seconds - 1)));
        setMusicEnd(current => Math.min(Math.max(1, current), track.duration_seconds));
      }).catch(() => {
        setSelectedTrack(null);
        showToast("The saved soundtrack is no longer available. Choose another track.");
      });
    }
    setCropRatio(draft.cropRatio ?? "Original");
    setRotation(draft.rotation ?? 0);
    setFlipX(draft.flipX ?? false);
    setFlipY(draft.flipY ?? false);
    setCropZoom(draft.cropZoom ?? 100);
    setCropX(draft.cropX ?? 0);
    setCropY(draft.cropY ?? 0);
    setTextLayers(draft.textLayers ?? []);
    setStickers(draft.stickers ?? []);
    setStickerTransforms(draft.stickerTransforms ?? {});
    setSelectedStickerIndex(null);
    setFilter(draft.filter ?? "none");
    setFilterStrength(draft.filterStrength ?? 100);
    setBrightness(draft.brightness ?? 100);
    setContrast(draft.contrast ?? 100);
    setSaturation(draft.saturation ?? 100);
    setWarmth(draft.warmth ?? 0);
    setHighlights(draft.highlights ?? 0);
    setShadows(draft.shadows ?? 0);
    setSharpness(draft.sharpness ?? 0);
    setTrimStart(draft.trimStart ?? 0);
    setTrimEnd(draft.trimEnd ?? 30);
    setVideoMuted(draft.videoMuted ?? false);
    setDraftId(draft.id);
    setStage("editor");
  }

  async function chooseMedia(file?: Blob, sourceName = "spotlight-media") {
    if (!file) return;
    if (!file.type.startsWith("image/") && !file.type.startsWith("video/")) {
      showToast("Choose a photo or video.");
      return;
    }
    const isVideo = file.type.startsWith("video/");
    if (isVideo && destination === "Post") {
      showToast("Videos aren't allowed in Posts. Posts are for photos and written content. Share videos through Reels instead.");
      return;
    }
    let selectedMedia: Blob = file;
    // Some Android file providers stream selected videos in chunks. Materialize
    // modest-sized clips into a local Blob before previewing to avoid provider
    // stalls after the first few seconds. Keep large files on the original path
    // to avoid duplicating too much memory on phones.
    if (isVideo && file.size > 0 && file.size <= 80 * 1024 * 1024) {
      try {
        const bytes = await file.arrayBuffer();
        selectedMedia = new Blob([bytes], { type: file.type });
      } catch (error) {
        console.warn("Passogram could not pre-load the selected video; using the original file:", error);
      }
    }
    if (mediaUrl) URL.revokeObjectURL(mediaUrl);
    const url = URL.createObjectURL(selectedMedia);
    setMedia(selectedMedia);
    setActivePostPhotoIndex(0);
    setMediaName(sourceName);
    if (isVideo && destination === "Spotlight") {
      window.dispatchEvent(new CustomEvent("passogram:spotlight-media-selected", {
        detail: { media: selectedMedia, mediaName: sourceName }
      }));
    }
    setMediaUrl(url);
    setMediaKind(isVideo ? "video" : "image");
    setVideoMuted(false);
    setDestination(destination ?? "Post");
    setSaveError("");
    setDraftId(null);
    if (isVideo) {
      setTrimStart(0);
      setTrimEnd(30);
      setTrimPlayhead(0);
      setTrimZoom(1);
      setTrimThumbnails([]);
      trimHistoryRef.current = []; trimRedoRef.current = [];
      setStage("trim");
    } else {
      setStage("editor");
    }
  }

  function chooseFile(file?: File) { if (file) void chooseMedia(file, file.name); }

  useEffect(() => {
    if (editMoment) {
      setDestination("Moments");
      setMediaUrl(editMoment.mediaUrl);
      setMediaName("moment-edit");
      setMediaKind(editMoment.mediaType.startsWith("video/") ? "video" : "image");
      setCaption(editMoment.caption);
      setTrimStart(editMoment.trimStart ?? 0);
      setTrimEnd(editMoment.trimEnd ?? 30);
      setVideoMuted(editMoment.videoMuted ?? false);
      const savedFilter = editMoment.filterStyle ?? "";
      const matchingFilter = filterChoices.find(choice => choice.value !== "none" && savedFilter.includes(choice.value));
      setFilter(matchingFilter?.value ?? "none");
      const readCssNumber = (pattern: RegExp, fallback: number) => {
        const match = savedFilter.match(pattern);
        return match ? Number(match[1]) : fallback;
      };
      setBrightness(readCssNumber(/brightness\((-?[\d.]+)%\)/, 100));
      setContrast(readCssNumber(/contrast\((-?[\d.]+)%\)/, 100));
      const savedWarmth = readCssNumber(/sepia\(([\d.]+)\)/, 0) * 250;
      setWarmth(savedWarmth);
      setSaturation(readCssNumber(/saturate\(([\d.]+)%\)/, 100) - savedWarmth * 0.12);
      const savedTransform = editMoment.transformStyle ?? "";
      const translation = savedTransform.match(/translate\((-?[\d.]+)%,\s*(-?[\d.]+)%\)/);
      const rotation = savedTransform.match(/rotate\((-?[\d.]+)deg\)/);
      const scale = savedTransform.match(/scale\(([\d.]+)\)/);
      setCropX(translation ? Number(translation[1]) : 0);
      setCropY(translation ? Number(translation[2]) : 0);
      setRotation(rotation ? Number(rotation[1]) : 0);
      setCropZoom(scale ? Number(scale[1]) * 100 : 100);
      setFlipX(/scaleX\(-1\)/.test(savedTransform));
      setFlipY(/scaleY\(-1\)/.test(savedTransform));
      setTextLayers(editMoment.textLayers ?? []);
      setStickers(editMoment.stickers ?? []);
      setStage("editor");
      return;
    }
    if (initialMedia) void chooseMedia(initialMedia, initialMediaName || "spotlight-source");
    // This studio instance owns one source; never reset user edits on rerender.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!editMoment?.drawingDataUrl || stage !== "editor") return;
    restoreDrawingSnapshot(editMoment.drawingDataUrl);
    drawHistory.current = [];
    drawRedoHistory.current = [];
  }, [editMoment?.id, stage]);

  function rememberTrimChange() {
    trimHistoryRef.current = [...trimHistoryRef.current.slice(-39), { start: trimStart, end: trimEnd }];
    trimRedoRef.current = [];
    setTrimHistoryVersion(value => value + 1);
  }

  function updateTrimStart(value:number) {
    const next = Math.max(0, Math.min(value, trimEnd - 0.2));
    if (Math.abs(next - trimStart) < 0.001) return;
    rememberTrimChange();
    setTrimStart(next);
    setTrimPlayhead(next);
    if (trimVideoRef.current) trimVideoRef.current.currentTime = next;
  }

  function updateTrimEnd(value:number) {
    const next = Math.max(trimStart + 0.2, Math.min(value, videoDuration));
    if (Math.abs(next - trimEnd) < 0.001) return;
    rememberTrimChange();
    setTrimEnd(next);
    if (trimPlayhead > next) {
      setTrimPlayhead(next);
      if (trimVideoRef.current) trimVideoRef.current.currentTime = next;
    }
  }

  function undoTrim() {
    const previous = trimHistoryRef.current.pop();
    if (!previous) return;
    trimRedoRef.current.push({ start: trimStart, end: trimEnd });
    setTrimStart(previous.start); setTrimEnd(previous.end); setTrimPlayhead(previous.start);
    if (trimVideoRef.current) { trimVideoRef.current.currentTime = previous.start; trimVideoRef.current.pause(); }
    setTrimHistoryVersion(value => value + 1);
  }

  function redoTrim() {
    const next = trimRedoRef.current.pop();
    if (!next) return;
    trimHistoryRef.current.push({ start: trimStart, end: trimEnd });
    setTrimStart(next.start); setTrimEnd(next.end); setTrimPlayhead(next.start);
    if (trimVideoRef.current) { trimVideoRef.current.currentTime = next.start; trimVideoRef.current.pause(); }
    setTrimHistoryVersion(value => value + 1);
  }

  function resetTrim() {
    rememberTrimChange();
    setTrimStart(0); setTrimEnd(videoDuration); setTrimPlayhead(0); setTrimZoom(1);
    if (trimVideoRef.current) { trimVideoRef.current.pause(); trimVideoRef.current.currentTime = 0; }
    if (trimScrollRef.current) trimScrollRef.current.scrollLeft = 0;
  }

  function seekTrimTo(value:number) {
    const next = Math.max(trimStart, Math.min(value, trimEnd));
    setTrimPlayhead(next);
    if (trimVideoRef.current) trimVideoRef.current.currentTime = next;
  }

  function stepTrimFrame(direction:number) {
    const frame = 1 / 30;
    const next = Math.max(trimStart, Math.min(trimPlayhead + direction * frame, trimEnd));
    seekTrimTo(next);
    if (trimVideoRef.current) trimVideoRef.current.pause();
  }

  useEffect(() => {
    if (stage !== "trim" || !mediaUrl || !videoDuration || !Number.isFinite(videoDuration)) return;
    let cancelled = false;
    const source = document.createElement("video");
    source.preload = "auto";
    source.muted = true;
    source.playsInline = true;
    source.src = mediaUrl;
    const capture = async () => {
      const count = Math.max(8, Math.min(18, Math.round(10 * trimZoom)));
      const canvas = document.createElement("canvas");
      canvas.width = 112; canvas.height = 72;
      const context = canvas.getContext("2d");
      if (!context) return;
      const frames:string[] = [];
      for (let index=0; index<count; index++) {
        if (cancelled) return;
        const time = Math.min(Math.max(0.02, (videoDuration - 0.04) * (index / Math.max(1,count - 1))), Math.max(0, videoDuration - 0.01));
        await new Promise<void>(resolve => {
          const done = () => { source.removeEventListener("seeked", done); resolve(); };
          source.addEventListener("seeked", done, { once:true });
          try { source.currentTime = time; } catch { source.removeEventListener("seeked", done); resolve(); }
          window.setTimeout(done, 900);
        });
        if (cancelled) return;
        try {
          context.drawImage(source, 0, 0, canvas.width, canvas.height);
          frames.push(canvas.toDataURL("image/jpeg", 0.62));
        } catch { /* Keep the filmstrip usable if a frame cannot be decoded. */ }
      }
      if (!cancelled) setTrimThumbnails(frames);
    };
    const onReady = () => { void capture(); };
    source.addEventListener("loadedmetadata", onReady, { once:true });
    source.addEventListener("error", () => { if (!cancelled) setTrimThumbnails([]); }, { once:true });
    source.load();
    return () => { cancelled = true; source.pause(); source.removeAttribute("src"); source.load(); };
  }, [stage, mediaUrl, videoDuration, trimZoom]);

  function onVideoMetadata() {
    const video = trimVideoRef.current;
    if (!video || !Number.isFinite(video.duration) || video.duration <= 0) return;
    setVideoError("");
    const duration = video.duration;
    setVideoDuration(duration);
    setTrimStart(0);
    setTrimEnd(duration);
    setTrimPlayhead(0);
    setTrimThumbnails([]);
    trimHistoryRef.current = []; trimRedoRef.current = [];
  }

  function continueFromTrim() {
    if (trimEnd <= trimStart) { showToast("Choose a valid video section first."); return; }
    if (trimVideoRef.current) trimVideoRef.current.pause();
    setVideoError("");
    setPreviewTime(trimStart);
    setStage("editor");
  }

  function handleVideoError(element?: HTMLVideoElement) {
    const code = element?.error?.code;
    if (code === 1) {
      setVideoError("Video playback was interrupted. Tap the preview to try again.");
      return;
    }
    if (code === 2) {
      setVideoError("Passogram couldn't load this video from your device. Select the video again and retry.");
      return;
    }
    if (code === 3) {
      setVideoError("Your phone's browser received the video but couldn't decode it. Since it plays in Gallery, this may be a browser codec-compatibility issue. Try an MP4 (H.264) copy for this clip.");
      return;
    }
    if (code === 4) {
      setVideoError("Your phone's browser doesn't support this video's format or codec. Gallery playback can still work; the editor may need an MP4 (H.264) copy.");
      return;
    }
    setVideoError("Passogram couldn't open this video in the browser editor. Try selecting it again; if it still fails, the browser may not support its codec.");
  }

  function startVideoPreview(element: HTMLVideoElement) {
    element.muted = videoMuted;
    element.playsInline = true;
    element.loop = false;
    if (Number.isFinite(element.duration) && (element.currentTime < trimStart - 0.1 || element.currentTime >= trimEnd - 0.1)) {
      try { element.currentTime = Math.min(trimStart, Math.max(0, element.duration - 0.1)); } catch { /* wait for metadata */ }
    }
    const playback = element.play();
    if (playback) playback.catch(() => setVideoError("Video playback was blocked. Tap the video to play it."));
  }

  async function saveDraft() {
    if (!media || !mediaKind || (destination !== "Post" && destination !== "Reel")) return;
    setBusy(true);
    setSaveError("");
    try {
      const id = draftId ?? `draft-${Date.now()}`;
      const record: SavedDraft = {
        id, type: destination, media, mediaName, mediaType: media.type, additionalMedia: additionalPostMedia.map(item => item.file), additionalMediaNames: additionalPostMedia.map(item => item.name), caption, textLayers, stickers, stickerTransforms,
        filter, filterStrength, brightness, contrast, saturation, warmth, highlights, shadows, sharpness,
        trimStart, trimEnd, videoMuted, cropZoom, cropX, cropY, location, taggedPeople, audience, selectedTrack, musicStart, musicEnd, cropRatio, rotation, flipX, flipY, updatedAt: Date.now()
      };
      await storeRecord(STORE_DRAFTS, record);
      setDraftId(id);
      await refreshDrafts();
    } catch (error) {
      console.error("Passogram draft save failed:", error);
      setSaveError("Your draft couldn't be saved on this device. Keep this editor open and try again.");
    } finally { setBusy(false); }
  }

  useEffect(() => {
    if (stage !== "editor" || !media || (destination !== "Post" && destination !== "Reel")) return;
    const timer = window.setTimeout(() => { void saveDraft(); }, 700);
    return () => window.clearTimeout(timer);
  }, [stage, media, destination, caption, textLayers, stickers, filter, filterStrength, brightness, contrast, saturation, warmth, highlights, shadows, sharpness, trimStart, trimEnd, videoMuted, additionalPostMedia]);

  async function finishMomentEdit() {
    if (!editMoment || !onSaveMoment || busy) return;
    setBusy(true);
    setSaveError("");
    try {
      const drawingDataUrl = drawHistory.current.length ? drawCanvasRef.current?.toDataURL("image/png") : undefined;
      await onSaveMoment({
        caption,
        trimStart: mediaKind === "video" ? trimStart : 0,
        trimEnd: mediaKind === "video" ? trimEnd : 0,
        videoMuted,
        filterStyle: String(previewStyle.filter ?? ""),
        transformStyle: String(previewStyle.transform ?? ""),
        textLayers: [...textLayers],
        stickers: [...stickers],
        drawingDataUrl: drawingDataUrl && drawingDataUrl !== "data:," ? drawingDataUrl : undefined
      });
      showToast("Moment changes saved.");
      window.setTimeout(onClose, 350);
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "Your Moment changes couldn't be saved. Please try again.");
    } finally { setBusy(false); }
  }

  async function finishDone() {
    if (!media || !destination) return;
    if (destination === "Moments") { setSelectedMomentCollectionId(""); setNewMomentTitle(""); setMomentCoverMedia(null); setMomentCoverMediaName(""); setStage("moment-destination"); return; }
    if (destination === "Spotlight") {
      setBusy(true); setSaveError(""); setPublishStatus("Saving your Spotlight…");
      try {
        const drawingDataUrl = drawCanvasRef.current?.toDataURL("image/png");
        let publishMedia = media;
        let publishMediaName = mediaName;
        if (mediaKind === "video") {
          publishMedia = await renderEditedVideo(media, {
            trimStart, trimEnd, muted: videoMuted, filter: previewFilter, adjustments: adjustmentsFilter,
            transform: String(previewStyle.transform ?? ""), textLayers, stickers, stickerTransforms,
            drawingDataUrl: drawingDataUrl && drawingDataUrl !== "data:," ? drawingDataUrl : undefined
          }, setPublishStatus);
          publishMediaName = mediaName.replace(/\.[^.]+$/, "") + ".webm";
        }
        const spotlightEdits = mediaKind === "video" ? {
          trimStart: 0, trimEnd: Math.max(0, trimEnd-trimStart), videoMuted,
          filterStyle: "", transformStyle: "", textLayers: [], stickers: [], stickerTransforms: {}, drawingDataUrl: undefined
        } : {
          trimStart: 0, trimEnd: 0, videoMuted,
          filterStyle: String(previewStyle.filter ?? ""), transformStyle: String(previewStyle.transform ?? ""),
          textLayers: [...textLayers], stickers: [...stickers], stickerTransforms: {...stickerTransforms},
          drawingDataUrl: drawingDataUrl && drawingDataUrl !== "data:," ? drawingDataUrl : undefined
        };
        await new Promise<void>((resolve, reject) => {
          let settled = false;
          const timeout = window.setTimeout(() => {
            if (settled) return; settled = true;
            reject(new Error("Spotlight saving is taking longer than expected. Your video is still here; please try again."));
          }, 10 * 60 * 1000);
          const complete = (error?: Error) => {
            if (settled) return; settled = true; window.clearTimeout(timeout);
            if (error) reject(error); else resolve();
          };
          window.dispatchEvent(new CustomEvent("passogram:creation-published", {
            detail: {
              type: "Spotlight", media: publishMedia, mediaName: publishMediaName, caption, location, taggedPeople, audience, selectedTrack, ...spotlightEdits,
              onProgress: (message: string) => setPublishStatus(message), onComplete: complete
            }
          }));
        });
        await storeRecord(STORE_PUBLISHED, {
          id: destination.toLowerCase() + "-" + Date.now(), type: destination, media: publishMedia, mediaName: publishMediaName, caption,
          ...spotlightEdits, createdAt: Date.now()
        } satisfies PublishedItem);
        showToast("Spotlight added to your profile."); window.setTimeout(onClose, 650);
      } catch (error) {
        console.error("Passogram Spotlight publish failed:", error);
        setSaveError(error instanceof Error ? error.message : "Your Spotlight couldn't be saved. Please try again.");
      } finally { setBusy(false); setPublishStatus(""); }
      return;
    }
    setBusy(true); setSaveError("");
    try {
      const drawingDataUrl = drawCanvasRef.current?.toDataURL("image/png");
      let publishMedia = media;
      let publishMediaName = mediaName;
      if (mediaKind === "video") {
        publishMedia = await renderEditedVideo(media, {
          trimStart, trimEnd, muted: videoMuted, filter: previewFilter, adjustments: adjustmentsFilter,
          transform: String(previewStyle.transform ?? ""), textLayers, stickers, stickerTransforms,
          drawingDataUrl: drawingDataUrl && drawingDataUrl !== "data:," ? drawingDataUrl : undefined
        }, setPublishStatus);
        publishMediaName = mediaName.replace(/\.[^.]+$/, "") + ".webm";
      }
      const publishEdits = mediaKind === "video" ? {
        trimStart: 0, trimEnd: Math.max(0, trimEnd-trimStart), videoMuted,
        filterStyle: "", transformStyle: "", textLayers: [], stickers: [], stickerTransforms: {}, drawingDataUrl: undefined
      } : {
        trimStart: 0, trimEnd: 0, videoMuted, filterStyle: String(previewStyle.filter ?? ""),
        transformStyle: String(previewStyle.transform ?? ""), textLayers: [...textLayers], stickers: [...stickers],
        stickerTransforms: {...stickerTransforms}, drawingDataUrl: drawingDataUrl && drawingDataUrl !== "data:," ? drawingDataUrl : undefined
      };
      await storeRecord(STORE_PUBLISHED, {
        id: destination.toLowerCase() + "-" + Date.now(), type: destination, media: publishMedia, mediaName: publishMediaName, additionalMedia: additionalPostMedia.map(item => item.file), additionalMediaNames: additionalPostMedia.map(item => item.name), caption,
        ...publishEdits, createdAt: Date.now()
      } satisfies PublishedItem);
      window.dispatchEvent(new CustomEvent("passogram:creation-published", {
        detail: { type: destination, media: publishMedia, mediaName: publishMediaName, additionalMedia: additionalPostMedia.map(item => item.file), additionalMediaNames: additionalPostMedia.map(item => item.name), caption, location, taggedPeople, audience, selectedTrack, ...publishEdits }
      }));
      showToast("Spotlight added to your profile."); window.setTimeout(onClose, 650);
    } catch (error) {
      console.error("Passogram quick publish failed:", error);
      setSaveError(error instanceof Error ? error.message : "This wasn't added. Your media is still here; please try again.");
    } finally { setBusy(false); }
  }

  async function publishMomentToCollection(collectionId?: string, collectionTitle?: string) {
    if (!media || destination !== "Moments" || busy) return;
    if (!collectionId && !collectionTitle?.trim()) { setSaveError("Give your new Moment a title first."); return; }
    setBusy(true); setSaveError(""); setPublishStatus("Preparing your Moment…");
    try {
      const drawingDataUrl = drawCanvasRef.current?.toDataURL("image/png");
      let publishMedia = media;
      let publishMediaName = mediaName;
      if (mediaKind === "video") {
        publishMedia = await renderEditedVideo(media, {
          trimStart, trimEnd, muted: videoMuted, filter: previewFilter, adjustments: adjustmentsFilter,
          transform: String(previewStyle.transform ?? ""), textLayers, stickers, stickerTransforms,
          drawingDataUrl: drawingDataUrl && drawingDataUrl !== "data:," ? drawingDataUrl : undefined
        }, setPublishStatus);
        publishMediaName = mediaName.replace(/\.[^.]+$/, "") + ".webm";
      }
      const edits = mediaKind === "video" ? {
        trimStart: 0, trimEnd: Math.max(0, trimEnd-trimStart), videoMuted,
        filterStyle: "", transformStyle: "", textLayers: [], stickers: [], stickerTransforms: {}, drawingDataUrl: undefined
      } : {
        trimStart: 0, trimEnd: 0, videoMuted, filterStyle: String(previewStyle.filter ?? ""),
        transformStyle: String(previewStyle.transform ?? ""), textLayers: [...textLayers], stickers: [...stickers],
        stickerTransforms: {...stickerTransforms}, drawingDataUrl: drawingDataUrl && drawingDataUrl !== "data:," ? drawingDataUrl : undefined
      };
      await new Promise<void>((resolve, reject) => {
        const timeout = window.setTimeout(() => reject(new Error("The upload is taking longer than expected. Your Moment is still here; please try again.")), 15 * 60 * 1000);
        window.dispatchEvent(new CustomEvent("passogram:creation-published", {
          detail: {
            type: "Moments", media: publishMedia, mediaName: publishMediaName, caption, location, taggedPeople, audience, selectedTrack, ...edits,
            momentCollectionId: collectionId, collectionTitle: collectionTitle?.trim(), setAsCover: Boolean(collectionTitle),
            coverMedia: collectionTitle ? momentCoverMedia ?? undefined : undefined,
            coverMediaName: collectionTitle ? momentCoverMediaName : undefined,
            onProgress: (message: string) => setPublishStatus(message),
            onComplete: (error?: Error) => { window.clearTimeout(timeout); if (error) reject(error); else resolve(); }
          }
        }));
      });
      showToast("Moment added to your collection."); window.setTimeout(onClose, 650);
    } catch (error) {
      console.error("Passogram Moment save failed:", error);
      setSaveError(error instanceof Error ? error.message : "Your Moment couldn't be saved. Please try again.");
    } finally { setBusy(false); setPublishStatus(""); }
  }

  async function publishPostOrReel() {
    if (!media || !destination) return;
    setPublishing(true);
    setPublishStatus("Preparing your post…");
    setSaveError("");
    try {
      let uploadMedia = media;
      let uploadMediaName = mediaName;
      const drawingDataUrl = drawCanvasRef.current?.toDataURL("image/png");
      if (mediaKind === "video") {
        uploadMedia = await renderEditedVideo(media, {
          trimStart, trimEnd, muted: videoMuted, filter: previewFilter, adjustments: adjustmentsFilter,
          transform: String(previewStyle.transform ?? ""), textLayers, stickers, stickerTransforms,
          drawingDataUrl: drawingDataUrl && drawingDataUrl !== "data:," ? drawingDataUrl : undefined
        }, setPublishStatus);
        uploadMediaName = mediaName.replace(/\.[^.]+$/, "") + ".webm";
      }
      const publishEdits = {
        trimStart: mediaKind === "video" ? 0 : 0,
        trimEnd: mediaKind === "video" ? Math.max(0, trimEnd - trimStart) : 0,
        videoMuted,
        filterStyle: "",
        transformStyle: "",
        textLayers: [],
        stickers: [],
        stickerTransforms: {},
        drawingDataUrl: undefined
      };
      const additionalMedia = destination === "Post" ? additionalPostMedia.map(item => item.file) : [];
      const additionalMediaNames = destination === "Post" ? additionalPostMedia.map(item => item.name) : [];
      await storeRecord(STORE_PUBLISHED, {
        id: destination.toLowerCase() + "-" + Date.now(), type: destination, media: uploadMedia, mediaName: uploadMediaName,
        ...(destination === "Post" ? { additionalMedia, additionalMediaNames } : {}),
        caption, location, taggedPeople, audience, selectedTrack, musicStart, musicEnd, ...publishEdits, createdAt: Date.now()
      } satisfies PublishedItem);
      await new Promise<void>((resolve, reject) => {
        const timeout = window.setTimeout(() => reject(new Error("The upload is taking too long. Your editor is still open; please try again.")), 120000);
        window.dispatchEvent(new CustomEvent("passogram:creation-published", {
          detail: {
            type: destination, media: uploadMedia, mediaName: uploadMediaName,
            ...(destination === "Post" ? { additionalMedia, additionalMediaNames } : {}),
            caption, location, taggedPeople, audience, selectedTrack, musicStart, musicEnd, ...publishEdits,
            onProgress: (message: string) => setPublishStatus(message),
            onComplete: (error?: Error) => { window.clearTimeout(timeout); if (error) reject(error); else resolve(); }
          }
        }));
      });
      if (draftId) await deleteRecord(STORE_DRAFTS, draftId);
      showToast(destination + " published successfully.");
      window.setTimeout(onClose, 750);
    } catch (error) {
      console.error("Passogram publish failed:", error);
      setSaveError(error instanceof Error ? error.message : "Publishing didn't finish. Your media is still here; please try again.");
    } finally { setPublishing(false); setPublishStatus(""); }
  }

  function addTextLayer() {
    const text = textDraft.trim();
    if (!text) return;
    const id = `text-${Date.now()}`;
    recordTextChange([...textLayers, { id, text, color: textColor, font: textFont, size: textSize, align: textAlign, background: textBackground, backgroundColor, backgroundOpacity, backgroundRadius, gradient:textGradient, outlineColor, outlineWidth, shadowColor, shadowBlur, shadowDistance, shadowDirection, outlineStyle, backgroundGradient, outlineGradient, x: draftTextX, y: draftTextY, scale: draftTextScale, animation: "none", weight: textWeight, italic: textItalic, underline: textUnderline, start: 0, end: mediaKind === "video" ? videoDuration : 15 }]);
    setActiveTextId(id);
    setTextDraft("");
    setDraftTextX(50); setDraftTextY(48); setDraftTextScale(1);
  }

  function openFontDrawer() {
    textInputRef.current?.blur();
    setTextAdvancedOpen(true);
    setFontDrawerOpen(true);
  }

  function closeFontDrawer() {
    setFontDrawerOpen(false);
    setTextAdvancedOpen(false);
    window.requestAnimationFrame(() => textInputRef.current?.focus());
  }

  function updateActiveText(patch: Partial<TextLayer>) {
    if (!activeTextId || activeText?.locked) return;
    recordTextChange(textLayers.map(layer => layer.id === activeTextId ? { ...layer, ...patch } : layer));
  }

  function startTextDrag(event: PointerEvent<HTMLButtonElement>, layer: TextLayer) {
    if (layer.locked || !previewRef.current) return;
    const selected = selectedTextIds.length > 1 && selectedTextIds.includes(layer.id) ? selectedTextIds : [layer.id];
    const positions: Record<string,{x:number;y:number}> = {};
    for (const item of textLayers) if (selected.includes(item.id) && !item.locked) positions[item.id] = {x:item.x,y:item.y};
    groupDragRef.current = {pointerId:event.pointerId,startX:event.clientX,startY:event.clientY,positions};
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function moveText(event: PointerEvent<HTMLButtonElement>, layer: TextLayer) {
    const drag = groupDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId || !previewRef.current || layer.locked) return;
    const rect = previewRef.current.getBoundingClientRect();
    const dx = (event.clientX - drag.startX) / rect.width * 100;
    const dy = (event.clientY - drag.startY) / rect.height * 100;
    setTextLayers(current => current.map(item => {
      const origin = drag.positions[item.id];
      if (!origin || item.locked) return item;
      return {...item,x:Math.min(94,Math.max(6,origin.x+dx)),y:Math.min(94,Math.max(6,origin.y+dy))};
    }));
  }

  function endTextDrag() { groupDragRef.current = null; }

  // InShot-style direct text gestures: one finger moves the text box;
  // two fingers pinch to resize it. The media stage itself never scales.
  function startDirectTextGesture(event: PointerEvent<HTMLTextAreaElement>) {
    if (activeText?.locked) return;
    const gesture = textGestureRef.current;
    gesture.points.set(event.pointerId, {x:event.clientX,y:event.clientY});
    try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* capture may be unavailable */ }
    const points = [...gesture.points.values()];
    const layer = activeText ?? editingTextLayer;
    if (points.length === 1) {
      gesture.startX = event.clientX;
      gesture.startY = event.clientY;
      gesture.startLayerX = layer.x;
      gesture.startLayerY = layer.y;
      gesture.startScale = layer.scale ?? 1;
      gesture.startDistance = 0;
    } else if (points.length === 2) {
      event.preventDefault();
      gesture.startScale = layer.scale ?? 1;
      gesture.startDistance = Math.max(1, Math.hypot(points[0].x-points[1].x, points[0].y-points[1].y));
    }
  }

  function moveDirectTextGesture(event: PointerEvent<HTMLTextAreaElement>) {
    const gesture = textGestureRef.current;
    if (!gesture.points.has(event.pointerId)) return;
    event.preventDefault();
    gesture.points.set(event.pointerId,{x:event.clientX,y:event.clientY});
    const points=[...gesture.points.values()];
    const rect=previewRef.current?.getBoundingClientRect();
    if (!rect?.width || !rect.height) return;
    if (points.length >= 2 && gesture.startDistance > 0) {
      const distance=Math.hypot(points[0].x-points[1].x,points[0].y-points[1].y);
      const scale=Math.max(.45,Math.min(3,gesture.startScale*distance/gesture.startDistance));
      if (activeText) updateActiveText({scale});
      else setDraftTextScale(scale);
      return;
    }
    const x=Math.max(5,Math.min(95,gesture.startLayerX+(event.clientX-gesture.startX)/rect.width*100));
    const y=Math.max(5,Math.min(95,gesture.startLayerY+(event.clientY-gesture.startY)/rect.height*100));
    if (activeText) updateActiveText({x,y});
    else { setDraftTextX(x); setDraftTextY(y); }
  }

  function endDirectTextGesture(event: PointerEvent<HTMLTextAreaElement>) {
    const gesture=textGestureRef.current;
    gesture.points.delete(event.pointerId);
    const remaining=[...gesture.points.values()];
    if (!remaining.length) { gesture.startDistance=0; return; }
    const layer=activeText ?? editingTextLayer;
    gesture.startX=remaining[0].x;
    gesture.startY=remaining[0].y;
    gesture.startLayerX=layer.x;
    gesture.startLayerY=layer.y;
    gesture.startScale=layer.scale ?? 1;
    gesture.startDistance=0;
  }

  function drawStart(event: PointerEvent<HTMLCanvasElement>) {
    if (tool !== "Drawing" || !drawCanvasRef.current) return;
    isDrawing.current = true;
    const canvas = drawCanvasRef.current;
    drawHistory.current.push(canvas.toDataURL());
    if (drawHistory.current.length > 25) drawHistory.current.shift();
    drawRedoHistory.current = [];
    const rect = canvas.getBoundingClientRect();
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    canvas.setPointerCapture(event.pointerId);
    ctx.globalCompositeOperation = eraser ? "destination-out" : "source-over";
    ctx.strokeStyle = brushColor;
    ctx.lineWidth = brushSize;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo((event.clientX - rect.left) * canvas.width / rect.width, (event.clientY - rect.top) * canvas.height / rect.height);
  }

  function drawMove(event: PointerEvent<HTMLCanvasElement>) {
    if (!isDrawing.current || !drawCanvasRef.current) return;
    const canvas = drawCanvasRef.current;
    const rect = canvas.getBoundingClientRect();
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.lineTo((event.clientX - rect.left) * canvas.width / rect.width, (event.clientY - rect.top) * canvas.height / rect.height);
    ctx.stroke();
  }

  function drawEnd() {
    if (!isDrawing.current) return;
    isDrawing.current = false;
    setHistoryVersion(value => value + 1);
  }

  function restoreDrawingSnapshot(snapshot: string) {
    const canvas = drawCanvasRef.current;
    if (!canvas) return;
    const image = new Image();
    image.onload = () => {
      const context = canvas.getContext("2d");
      if (!context) return;
      context.clearRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
    };
    image.src = snapshot;
  }

  function undoDrawing() {
    if (!drawCanvasRef.current || drawHistory.current.length === 0) return;
    drawRedoHistory.current.push(drawCanvasRef.current.toDataURL());
    const previous = drawHistory.current.pop();
    if (previous) restoreDrawingSnapshot(previous);
    setHistoryVersion(value => value + 1);
  }

  function redoDrawing() {
    if (!drawCanvasRef.current || drawRedoHistory.current.length === 0) return;
    drawHistory.current.push(drawCanvasRef.current.toDataURL());
    const next = drawRedoHistory.current.pop();
    if (next) restoreDrawingSnapshot(next);
    setHistoryVersion(value => value + 1);
  }

  async function openEyedropper() {
    const Picker = (window as Window & { EyeDropper?: new () => { open: () => Promise<{ sRGBHex: string }> } }).EyeDropper;
    if (!Picker) {
      showToast("Eyedropper isn't supported here. Use Custom colour instead.");
      return;
    }
    try {
      const result = await new Picker().open();
      setBrushColor(result.sRGBHex);
      setEraser(false);
    } catch { /* The user may cancel the picker. */ }
  }

  async function pickColour(event: ChangeEvent<HTMLInputElement>) {
    setBrushColor(event.target.value);
    setCustomColorOpen(false);
  }

  function addSticker(sticker: string) {
    const index=stickers.length;
    setStickerTransforms(current=>({...current,[index]:{x:22+(index%4)*18,y:28+Math.floor(index/4)*15,scale:1}}));
    setSelectedStickerIndex(index);
    setStickers(current=>[...current,sticker]);
  }

  function startStickerGesture(event: PointerEvent<HTMLSpanElement>, index:number) {
    event.stopPropagation();
    setSelectedStickerIndex(index);
    const gesture=stickerGestureRef.current;
    gesture.points.set(event.pointerId,{x:event.clientX,y:event.clientY});
    try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* capture may be unavailable */ }
    const points=[...gesture.points.values()];
    const transform=stickerTransforms[index]??{x:22+(index%4)*18,y:28+Math.floor(index/4)*15,scale:1};
    if(points.length===1){gesture.startX=event.clientX;gesture.startY=event.clientY;gesture.startLayerX=transform.x;gesture.startLayerY=transform.y;gesture.startScale=transform.scale;gesture.startDistance=0;}
    else if(points.length===2){event.preventDefault();gesture.startScale=transform.scale;gesture.startDistance=Math.max(1,Math.hypot(points[0].x-points[1].x,points[0].y-points[1].y));}
  }

  function moveStickerGesture(event: PointerEvent<HTMLSpanElement>, index:number) {
    const gesture=stickerGestureRef.current;
    if(!gesture.points.has(event.pointerId))return;
    event.preventDefault();
    gesture.points.set(event.pointerId,{x:event.clientX,y:event.clientY});
    const points=[...gesture.points.values()];
    const rect=previewRef.current?.getBoundingClientRect();
    if(!rect?.width||!rect.height)return;
    if(points.length>=2&&gesture.startDistance>0){
      const distance=Math.hypot(points[0].x-points[1].x,points[0].y-points[1].y);
      const scale=Math.max(.35,Math.min(4,gesture.startScale*distance/gesture.startDistance));
      setStickerTransforms(current=>({...current,[index]:{...(current[index]??{x:gesture.startLayerX,y:gesture.startLayerY,scale:1}),scale}}));
      return;
    }
    const x=Math.max(5,Math.min(95,gesture.startLayerX+(event.clientX-gesture.startX)/rect.width*100));
    const y=Math.max(5,Math.min(95,gesture.startLayerY+(event.clientY-gesture.startY)/rect.height*100));
    setStickerTransforms(current=>({...current,[index]:{...(current[index]??{scale:1}),x,y}}));
  }

  function endStickerGesture(event: PointerEvent<HTMLSpanElement>, index:number) {
    const gesture=stickerGestureRef.current;
    gesture.points.delete(event.pointerId);
    const remaining=[...gesture.points.values()];
    if(!remaining.length){gesture.startDistance=0;return;}
    const transform=stickerTransforms[index]??{x:50,y:48,scale:1};
    gesture.startX=remaining[0].x;gesture.startY=remaining[0].y;gesture.startLayerX=transform.x;gesture.startLayerY=transform.y;gesture.startScale=transform.scale;gesture.startDistance=0;
  }

  function closeStudio() {
    if (stage === "editor" && media && (destination === "Post" || destination === "Reel")) void saveDraft();
    if (media && mediaKind === "video" && destination === "Spotlight") {
      window.dispatchEvent(new CustomEvent("passogram:spotlight-media-cancelled", { detail: { media } }));
    }
    onClose();
  }

  function handleStudioBack(): boolean {
    if (workspace) {
      setWorkspace(null);
      setTool(null);
      return false;
    }
    if (fontDrawerOpen) {
      closeFontDrawer();
      return false;
    }
    if (textAdvancedOpen) {
      setTextAdvancedOpen(false);
      window.requestAnimationFrame(() => textInputRef.current?.focus());
      return false;
    }
    if (tool) {
      if (tool === "Text" && textDraft.trim()) addTextLayer();
      setTool(null);
      setActiveTextId(null);
      setTextAdvancedOpen(false);
      setFontDrawerOpen(false);
      return false;
    }
    if (timelineOpen) {
      setTimelineOpen(false);
      return false;
    }
    if (stage === "moment-existing" || stage === "moment-create") { setStage("moment-destination"); return false; }
    if (stage === "moment-destination") { setStage("editor"); return false; }
    if (stage === "publish") {
      setStage("editor");
      return false;
    }
    if (stage === "editor") {
      if (editMoment) { closeStudio(); return true; }
      setStage("select");
      return false;
    }
    if (stage === "trim") {
      setStage("select");
      return false;
    }
    closeStudio();
    return true;
  }

  const studioBackHandler = useRef<() => boolean>(() => false);
  studioBackHandler.current = handleStudioBack;

  useEffect(() => {
    window.history.pushState({ passogramStudio: true }, "", window.location.href);
    const handlePopState = () => {
      const closed = studioBackHandler.current();
      if (!closed) window.history.pushState({ passogramStudio: true }, "", window.location.href);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        studioBackHandler.current();
      }
    };
    window.addEventListener("popstate", handlePopState);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("popstate", handlePopState);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  function removeDraft(id: string) {
    void deleteRecord(STORE_DRAFTS, id).then(refreshDrafts).catch(error => {
      console.error("Draft deletion failed:", error);
      showToast("Draft couldn't be deleted.");
    });
  }

  const imageTransform = previewStyle as CSSProperties;
  const uploadProgressMatch = publishing ? publishStatus.match(/(\d{1,3})%/) : null;

  if (stage === "drafts") {
    return <main className="creation-studio drafts-stage">
      <header className="studio-topbar"><button type="button" className="studio-icon" onClick={onClose} aria-label="Close drafts"><X/></button><strong>Drafts</strong><span/></header>
      <div className="studio-draft-tabs"><button className={draftTab === "Post" ? "active" : ""} onClick={() => setDraftTab("Post")}>Posts</button><button className={draftTab === "Reel" ? "active" : ""} onClick={() => setDraftTab("Reel")}>Reels</button></div>
      {saveError && <p className="studio-error">{saveError}</p>}
      {drafts.filter(draft => draft.type === draftTab).length === 0 ? <div className="studio-empty"><Save size={34}/><h2>No drafts yet</h2><p>Your unfinished Posts and Reels will be saved here automatically.</p></div> :
        <div className="studio-draft-grid">{drafts.filter(draft => draft.type === draftTab).map(draft => <article className="studio-draft-card" key={draft.id}>
          <button type="button" className="studio-draft-open" onClick={() => applyDraft(draft)}>
            <span className="studio-draft-thumb">{draft.mediaType.startsWith("image/") ? <ImageIcon/> : <Film/>}</span>
            <strong>{draft.type}</strong><small>Edited {new Date(draft.updatedAt).toLocaleString()}</small>
          </button>
          <button type="button" className="studio-draft-delete" onClick={() => removeDraft(draft.id)} aria-label="Delete draft"><Trash2 size={17}/></button>
        </article>)}</div>}
    </main>;
  }

  if (stage === "moment-destination") {
    return <main className="creation-studio moment-flow-stage">
      <header className="studio-topbar"><button type="button" className="studio-icon" onClick={handleStudioBack} aria-label="Back to editor"><ArrowLeft/></button><strong>Your Moments</strong><span/></header>
      <div className="moment-flow-content">
        <span className="moment-flow-kicker">SAVE YOUR MEMORY</span>
        <h1>Where should this go?</h1>
        <p>Choose an existing collection or create a new one.</p>
        <button type="button" className="moment-flow-choice" onClick={() => { setSelectedMomentCollectionId(""); setStage("moment-existing"); }}>
          <span className="moment-flow-choice-icon"><ImagePlus size={23}/></span><span><strong>Add to existing Moment</strong><small>Choose a collection you already have.</small></span><span className="moment-flow-chevron">›</span>
        </button>
        <button type="button" className="moment-flow-choice" onClick={() => { setNewMomentTitle(""); setMomentCoverMedia(null); setMomentCoverMediaName(""); setStage("moment-create"); }}>
          <span className="moment-flow-choice-icon"><Plus size={23}/></span><span><strong>Create new Moment</strong><small>Start a new collection for these memories.</small></span><span className="moment-flow-chevron">›</span>
        </button>
      </div>
    </main>;
  }

  if (stage === "moment-existing") {
    return <main className="creation-studio moment-flow-stage">
      <header className="studio-topbar"><button type="button" className="studio-icon" onClick={handleStudioBack} aria-label="Back"><ArrowLeft/></button><strong>Add to existing Moment</strong><span/></header>
      <div className="moment-flow-content">
        <span className="moment-flow-kicker">YOUR COLLECTIONS</span>
        <h1>Choose a Moment</h1>
        <p>Select the collection that should receive this photo or video.</p>
        <div className="moment-flow-collection-list">
          {momentCollections.map(collection => <label className={selectedMomentCollectionId === collection.id ? "moment-flow-collection selected" : "moment-flow-collection"} key={collection.id}>
            <span className="moment-flow-collection-art"><ImagePlus size={20}/></span><span className="moment-flow-collection-name"><strong>{collection.title}</strong><small>{collection.privacy} · Moment collection</small></span>
            <input type="checkbox" checked={selectedMomentCollectionId === collection.id} onChange={() => setSelectedMomentCollectionId(current => current === collection.id ? "" : collection.id)} aria-label={`Select ${collection.title}`}/>
          </label>)}
          {!momentCollections.length && <div className="moment-flow-empty">You don't have any collections yet. Create your first Moment collection instead.</div>}
        </div>
        {saveError && <p className="studio-error" role="alert">{saveError}</p>}
        <button type="button" className="studio-primary-button moment-flow-submit" disabled={!selectedMomentCollectionId || busy} onClick={() => void publishMomentToCollection(selectedMomentCollectionId)}>{busy ? publishStatus || "Adding…" : "Add to Moment"}</button>
      </div>
    </main>;
  }

  if (stage === "moment-create") {
    return <main className="creation-studio moment-flow-stage">
      <header className="studio-topbar"><button type="button" className="studio-icon" onClick={handleStudioBack} aria-label="Back"><ArrowLeft/></button><strong>Create new Moment</strong><span/></header>
      <div className="moment-flow-content">
        <span className="moment-flow-kicker">NEW COLLECTION</span>
        <h1>Give it a name</h1>
        <p>Choose a cover and title for this collection.</p>
        <button type="button" className="moment-cover-picker selected" onClick={() => momentCoverInputRef.current?.click()}>
          <span className="moment-cover-preview">{momentCoverPreviewUrl ? <img src={momentCoverPreviewUrl} alt="Chosen collection cover"/> : mediaKind === "video" ? <video src={mediaUrl} muted playsInline preload="metadata"/> : <img src={mediaUrl} alt="Edited Moment cover preview"/>}</span>
          <span className="moment-cover-copy"><strong>Add cover to Moments</strong><small>{momentCoverMedia ? momentCoverMediaName || "Custom cover selected" : "Choose a cover from your gallery. Otherwise, this edited media will be used."}</small></span>
          <span className="moment-cover-check">{momentCoverMedia ? <Check size={18}/> : <ImagePlus size={18}/>}</span>
        </button>
        <input ref={momentCoverInputRef} type="file" accept="image/*" hidden onChange={event => {
          const file = event.target.files?.[0];
          if (!file) return;
          if (!file.type.startsWith("image/")) { setSaveError("Choose an image for your collection cover."); event.target.value = ""; return; }
          setSaveError(""); setMomentCoverMedia(file); setMomentCoverMediaName(file.name);
          event.target.value = "";
        }}/>
        <label className="moment-title-field"><span>Moment title</span><input value={newMomentTitle} maxLength={40} placeholder="e.g. Travel, Friends, Birthdays…" onChange={event => setNewMomentTitle(event.target.value)}/><small>{newMomentTitle.trim().length}/40</small></label>
        {saveError && <p className="studio-error" role="alert">{saveError}</p>}
        <button type="button" className="studio-primary-button moment-flow-submit" disabled={!newMomentTitle.trim() || busy} onClick={() => void publishMomentToCollection(undefined, newMomentTitle)}>{busy ? publishStatus || "Creating…" : "Create Moment"}</button>
      </div>
    </main>;
  }

  if (stage === "select") {
    return <main className="creation-studio media-select-stage">
      <header className="studio-topbar"><button type="button" className="studio-icon" onClick={closeStudio} aria-label="Close editor"><X/></button><strong>Create {destination}</strong><span/></header>
      <div className="studio-select-content">
        <div className="studio-select-symbol"><ImagePlus size={42}/></div>
        <h1>Add to {destination}</h1>
        <p>{destination === "Post" ? "Choose one or more photos for your post." : "Choose a photo or video from your device."}</p>
        <button type="button" className="studio-primary-button" onClick={() => fileInputRef.current?.click()}>Choose media</button>
        <input ref={fileInputRef} type="file" accept={destination === "Post" ? "image/*" : "image/*,video/*"} multiple={destination === "Post"} hidden onChange={event => {
          const selected = Array.from(event.target.files ?? []);
          if (destination === "Post") {
            if (selected.some(file => file.type.startsWith("video/"))) {
              setAdditionalPostMedia([]);
              showToast("Videos aren't allowed in Posts. Share videos through Reels instead.");
            } else if (selected.length) {
              setAdditionalPostMedia(selected.slice(1).map(file => ({ file, name: file.name })));
              void chooseFile(selected[0]);
            }
          } else if (selected[0]) {
            setAdditionalPostMedia([]);
            void chooseFile(selected[0]);
          }
          event.target.value = "";
        }}/>
      </div>
    </main>;
  }

  if (stage === "trim") {
    const playheadPercent = videoDuration > 0 ? Math.max(0, Math.min(100, trimPlayhead / videoDuration * 100)) : 0;
    const startPercent = videoDuration > 0 ? trimStart / videoDuration * 100 : 0;
    const endPercent = videoDuration > 0 ? trimEnd / videoDuration * 100 : 100;
    const canUndoTrim = trimHistoryRef.current.length > 0;
    const canRedoTrim = trimRedoRef.current.length > 0;
    return <main className="creation-studio trim-stage">
      <header className="studio-topbar"><button type="button" className="studio-icon" onClick={handleStudioBack} aria-label="Back to media selection"><ArrowLeft/></button><strong>Trim video</strong><button type="button" className="studio-next-button" onClick={continueFromTrim}>Next</button></header>
      <div className="trim-preview-wrap">
        <video ref={trimVideoRef} key={`trim-${mediaUrl}`} src={mediaUrl} className="trim-video" controls playsInline muted={videoMuted} autoPlay preload="auto" onVolumeChange={event => setVideoMuted(event.currentTarget.muted)} onLoadedMetadata={onVideoMetadata} onDurationChange={onVideoMetadata} onCanPlay={event => startVideoPreview(event.currentTarget)} onPlaying={() => setVideoError("")} onWaiting={() => setVideoError("Video playback is waiting for more data…")} onStalled={() => setVideoError("The browser has stopped loading this video. It may be having trouble decoding this file.")} onError={() => handleVideoError(trimVideoRef.current ?? undefined)} onTimeUpdate={event => { const video = event.currentTarget; setTrimPlayhead(video.currentTime); if (trimEnd > trimStart && video.currentTime >= trimEnd - 0.05) { video.currentTime = trimStart; setTrimPlayhead(trimStart); void video.play().catch(() => setVideoError("Video playback was blocked. Tap the preview to play it.")); } }}/>
      </div>
      {videoError && <p className="studio-error" role="alert">{videoError}</p>}
      <section className="trim-controls">
        <div className="trim-label-row"><strong>Trim your video</strong><span>{Math.max(0, trimEnd - trimStart).toFixed(1)} sec selected</span></div>
        <div className="trim-tools-row">
          <div className="trim-history-actions">
            <button type="button" onClick={undoTrim} disabled={!canUndoTrim} aria-label="Undo trim"><Undo2 size={17}/></button>
            <button type="button" onClick={redoTrim} disabled={!canRedoTrim} aria-label="Redo trim"><Redo2 size={17}/></button>
            <button type="button" onClick={resetTrim} aria-label="Reset trim"><RotateCcw size={16}/><span>Reset</span></button>
          </div>
          <label className="trim-zoom-control"><span>Zoom</span><input aria-label="Timeline zoom" type="range" min="1" max="4" step=".5" value={trimZoom} onChange={event => setTrimZoom(Number(event.target.value))}/></label>
        </div>
        <div className="trim-filmstrip-scroll" ref={trimScrollRef}>
          <div className="trim-filmstrip" style={{width:`${trimZoom*100}%`}}>
            <div className="trim-filmstrip-frames" aria-label="Video filmstrip">
              {trimThumbnails.length ? trimThumbnails.map((src,index)=><img key={index} src={src} alt="" draggable={false}/>) : <div className="trim-filmstrip-placeholder"><Film size={20}/><span>Preparing video frames…</span></div>}
            </div>
            <div className="trim-selected-window" style={{left:`${startPercent}%`,width:`${Math.max(0,endPercent-startPercent)}%`}}/>
            <div className="trim-playhead" style={{left:`${playheadPercent}%`}}/>
            <input className="trim-range trim-start-range" aria-label="Trim start" type="range" min="0" max={Math.max(0,videoDuration-.2)} step=".01" value={Math.min(trimStart,videoDuration)} onChange={event=>updateTrimStart(Number(event.target.value))}/>
            <input className="trim-range trim-end-range" aria-label="Trim end" type="range" min=".2" max={Math.max(.2,videoDuration)} step=".01" value={Math.min(trimEnd,videoDuration)} onChange={event=>updateTrimEnd(Number(event.target.value))}/>
            <input className="trim-range trim-seek-range" aria-label="Move playhead through video" type="range" min={trimStart} max={Math.max(trimStart+.01,trimEnd)} step=".01" value={Math.max(trimStart,Math.min(trimPlayhead,trimEnd))} onChange={event=>seekTrimTo(Number(event.target.value))}/>
          </div>
        </div>
        <div className="trim-time-row"><span>In · {trimStart.toFixed(2)}s</span><span>Playhead · {trimPlayhead.toFixed(2)}s</span><span>Out · {trimEnd.toFixed(2)}s</span></div>
        <div className="trim-frame-controls">
          <button type="button" onClick={()=>stepTrimFrame(-1)}>− 1 frame</button>
          <button type="button" className="trim-preview-button" onClick={() => { if (trimVideoRef.current) { trimVideoRef.current.currentTime = trimStart; setTrimPlayhead(trimStart); void trimVideoRef.current.play(); } }}><Play size={16}/> Preview selection</button>
          <button type="button" onClick={()=>stepTrimFrame(1)}>+ 1 frame</button>
        </div>
        <p className="studio-muted">Drag the gold handles to trim, or move the white playhead to inspect a frame. The preview loops inside your selection.</p>
      </section>
    </main>;
  }

  return <main className={`creation-studio editor-stage ${tool && tool !== "Text" || textAdvancedOpen ? "has-tool-panel" : ""} ${workspace ? "has-workspace" : ""} ${tool === "Text" ? "is-text-editing" : ""} ${textAdvancedOpen ? "has-text-advanced" : ""}`}>
    {workspace && <header className="studio-workspace-topbar"><button type="button" className="studio-icon" onClick={handleStudioBack} aria-label="Back to editor"><ArrowLeft/></button><strong>{workspace} Studio</strong><button type="button" className="studio-next-button" onClick={handleStudioBack}>Done</button></header>}
    <header className="studio-topbar editor-topbar">
      <button type="button" className="studio-icon" onClick={() => {
        const hasNestedView = Boolean(workspace || fontDrawerOpen || textAdvancedOpen || tool || timelineOpen);
        if (hasNestedView) handleStudioBack();
        else closeStudio();
      }} aria-label={workspace || fontDrawerOpen || textAdvancedOpen || tool || timelineOpen ? "Back" : "Close editor"}>
        {workspace || fontDrawerOpen || textAdvancedOpen || tool || timelineOpen ? <ArrowLeft/> : <X/>}
      </button>
      <span className="studio-destination-label">{destination}</span>
      {editMoment ?
        <button type="button" className="studio-next-button" disabled={busy} onClick={() => void finishMomentEdit()}>{busy ? "Saving…" : "Save changes"}</button> : destination === "Spotlight" ?
        <button type="button" className="studio-next-button" disabled={!media || busy} onClick={() => void finishDone()}>{busy ? "Saving…" : "Done"}</button> :
        <button type="button" className="studio-next-button" disabled={!media || busy} onClick={() => destination === "Moments" ? void finishDone() : setStage("publish")}>Next</button>}
    </header>

    <div className="studio-preview-area" ref={previewRef} onClick={event => { const target = event.target as HTMLElement; if (target.closest(".studio-text-layer") || target.closest(".studio-direct-text-input, .studio-text-edit-dock, .text-advanced-drawer") || target.closest(".studio-tool-rail") || target.closest(".studio-tool-panel") || target.closest(".studio-cosmic-music-button, .studio-timeline-toggle, .studio-compact-timeline, .studio-audio-toggle")) return; setActiveTextId(null); setTool(null); }}>
      <div className={`studio-media-frame ratio-${cropRatio.replace("/", "-").toLowerCase()} ${mediaIsLandscape && cropRatio === "Original" ? "is-landscape-video" : ""}`}>
        {mediaKind === "video" ? <video ref={editorVideoRef} key={`editor-${mediaUrl}`} src={mediaUrl} className="studio-media studio-main-video" style={imageTransform} onLoadedMetadata={event => { const video = event.currentTarget; setMediaIsLandscape(video.videoWidth > video.videoHeight * 1.08); }} controls={false} muted={videoMuted} playsInline autoPlay preload="auto" onVolumeChange={event => setVideoMuted(event.currentTarget.muted)} onClick={event => { const video = event.currentTarget; if (video.paused) startVideoPreview(video); else video.pause(); }} onTimeUpdate={event => { const video = event.currentTarget; setPreviewTime(video.currentTime); if (Number.isFinite(trimEnd) && trimEnd > trimStart && video.currentTime >= trimEnd - 0.08) { video.currentTime = Math.min(trimStart, Math.max(0, video.duration - 0.1)); void video.play().catch(() => setVideoError("Video playback was blocked. Tap the video to play it.")); } }}/> :
          <img src={activePostPhotoUrl} className="studio-media" style={imageTransform} alt={"Selected post photo " + (activePostPhotoIndex + 1)}/>}
        {mediaKind === "video" && <button type="button" className="studio-audio-toggle" aria-label={videoMuted ? "Unmute video" : "Mute video"} aria-pressed={videoMuted} onClick={() => { const nextMuted = !videoMuted; setVideoMuted(nextMuted); if (editorVideoRef.current) editorVideoRef.current.muted = nextMuted; }}>{videoMuted ? <VolumeX size={19}/> : <Volume2 size={19}/>}</button>}
        {filter !== "none" && filterStrength < 100 && mediaKind === "image" &&
          <img src={activePostPhotoUrl} className="studio-media studio-media-original" style={originalOverlayStyle} alt=""/>}
        <div className="studio-text-layer-area">
          {tool === "Text" && <textarea
            ref={textInputRef}
            className="studio-direct-text-input"
            aria-label="Text directly on media"
            placeholder="Type something…"
            rows={2}
            maxLength={180}
            disabled={Boolean(activeText?.locked)}
            value={activeText ? activeText.text : textDraft}
            onClick={event => event.stopPropagation()}
            onPointerDown={startDirectTextGesture}
            onPointerMove={moveDirectTextGesture}
            onPointerUp={endDirectTextGesture}
            onPointerCancel={endDirectTextGesture}
            onChange={event => {
              const value = event.target.value;
              if (activeText) updateActiveText({text:value,wordStyles:value.length===activeText.text.length?activeText.wordStyles:[]});
              else setTextDraft(value);
              event.currentTarget.style.height = "auto";
              event.currentTarget.style.height = Math.min(event.currentTarget.scrollHeight, 320) + "px";
            }}
            style={{
              left: `${editingTextLayer.x}%`, top: `${editingTextLayer.y}%`,
              transform: `translate(-50%,-50%) rotate(${editingTextLayer.rotation ?? 0}deg) scale(${editingTextLayer.scale ?? 1})`,
              color: editingTextLayer.gradient ? "transparent" : editingTextLayer.color,
              fontFamily: editingTextLayer.font, fontSize: `${editingTextLayer.size}px`,
              textAlign: editingTextLayer.align, fontWeight: editingTextLayer.weight ?? "bold",
              fontStyle: editingTextLayer.italic ? "italic" : "normal",
              textDecoration: editingTextLayer.underline ? "underline" : "none",
              background: editingTextLayer.background ? `${editingTextLayer.backgroundColor ?? "#111827"}${Math.round((editingTextLayer.backgroundOpacity ?? 72) * 2.55).toString(16).padStart(2,"0")}` : "transparent",
              backgroundImage: editingTextLayer.gradient ?? (editingTextLayer.backgroundGradient ? gradientWithOpacity(editingTextLayer.backgroundGradient, editingTextLayer.backgroundOpacity ?? 72) : undefined),
              backgroundClip: editingTextLayer.gradient ? "text" : undefined,
              WebkitBackgroundClip: editingTextLayer.gradient ? "text" : undefined,
              WebkitTextFillColor: editingTextLayer.gradient ? "transparent" : undefined,
              borderRadius: `${editingTextLayer.backgroundRadius ?? 12}px`,
              padding: editingTextLayer.background ? "6px 10px" : "2px",
              textShadow: getLayerTextShadow(editingTextLayer)
            }}
          />}
          {textLayers.filter(layer => !(tool === "Text" && layer.id === activeTextId) && (mediaKind !== "video" || (previewTime >= (layer.start ?? 0) && previewTime <= (layer.end ?? videoDuration)))).map(layer => <button type="button" key={layer.id} className={`studio-text-layer ${activeTextId === layer.id ? "selected" : ""} ${layer.background ? "has-background" : ""} text-animation-${layer.animation ?? "none"}`}
            style={{ left: `${layer.x}%`, top: `${layer.y}%`, transform:`translate(-50%,-50%) rotate(${layer.rotation ?? 0}deg) scale(${layer.scale ?? 1})`, color: layer.gradient ? "transparent" : layer.color, fontFamily: layer.font, fontSize: `${layer.size}px`, textAlign: layer.align, fontWeight: layer.weight ?? "bold", fontStyle: layer.italic ? "italic" : "normal", textDecoration: layer.underline ? "underline" : "none", background: layer.background ? `${layer.backgroundColor ?? "#111827"}${Math.round((layer.backgroundOpacity ?? 72) * 2.55).toString(16).padStart(2,"0")}` : "transparent", backgroundImage: layer.gradient ?? (layer.backgroundGradient ? gradientWithOpacity(layer.backgroundGradient,layer.backgroundOpacity??72) : undefined), backgroundClip: layer.gradient ? "text" : undefined, WebkitBackgroundClip: layer.gradient ? "text" : undefined, WebkitTextFillColor: layer.gradient ? "transparent" : undefined, padding:layer.background?"6px 10px":undefined, borderRadius: `${layer.backgroundRadius ?? 12}px`, WebkitTextStroke: layer.outlineWidth && !layer.outlineGradient && (layer.outlineStyle??"solid")==="solid" ? `${layer.outlineWidth}px ${layer.outlineColor ?? "#161616"}` : "0 transparent", textShadow: getLayerTextShadow(layer) }}
            onClick={event => { event.stopPropagation(); setActiveTextId(layer.id); setTool("Text"); setTextAdvancedOpen(false); setFontDrawerOpen(false); }} onPointerDown={event => startTextDrag(event, layer)} onPointerMove={event => moveText(event, layer)} onPointerUp={endTextDrag} onPointerCancel={endTextDrag}>{renderTextLayerContent(layer)}</button>)}
          {stickers.map((sticker, index) => { const transform=stickerTransforms[index]??{x:22+(index%4)*18,y:28+Math.floor(index/4)*15,scale:1}; return <span role="button" tabIndex={0} aria-label={`Sticker ${index+1}`} className={`studio-sticker-layer ${selectedStickerIndex===index?"selected":""}`} key={index} style={{ left:`${transform.x}%`,top:`${transform.y}%`,transform:`translate(-50%,-50%) scale(${transform.scale})` }} onPointerDown={event=>startStickerGesture(event,index)} onPointerMove={event=>moveStickerGesture(event,index)} onPointerUp={event=>endStickerGesture(event,index)} onPointerCancel={event=>endStickerGesture(event,index)} onClick={event=>{event.stopPropagation();setSelectedStickerIndex(index);}}>{sticker.startsWith("https://") ? <img src={sticker} alt="Sticker" /> : sticker}</span>; })}
        </div>
        <canvas ref={drawCanvasRef} data-history-version={historyVersion} className={tool === "Drawing" ? "studio-drawing-canvas is-active" : "studio-drawing-canvas"} width={900} height={1400}
          onPointerDown={drawStart} onPointerMove={drawMove} onPointerUp={drawEnd} onPointerCancel={drawEnd}/>
      </div>
      {destination === "Post" && additionalPostMedia.length > 0 && <div className="studio-post-album-strip" aria-label="Selected post photos">
        <div className="studio-post-album-heading"><strong>{additionalPostMedia.length + 1} photos selected</strong><span>Tap a photo to preview</span></div>
        <div className="studio-post-album-thumbnails">
          <button type="button" className={"studio-post-album-thumb " + (activePostPhotoIndex === 0 ? "active" : "")} aria-label="Preview photo 1" aria-pressed={activePostPhotoIndex === 0} onClick={() => setActivePostPhotoIndex(0)}>
            <img src={mediaUrl} alt="Photo 1"/><span>1</span>
          </button>
          {additionalPostMedia.map((item,index) => <button type="button" key={item.name + "-" + index} className={"studio-post-album-thumb " + (activePostPhotoIndex === index + 1 ? "active" : "")} aria-label={"Preview photo " + (index + 2)} aria-pressed={activePostPhotoIndex === index + 1} onClick={() => setActivePostPhotoIndex(index + 1)}>
            <img src={additionalPostPreviewUrls[index] || ""} alt={"Photo " + (index + 2)}/><span>{index + 2}</span>
          </button>)}
        </div>
      </div>}
      <button type="button" className={selectedTrack ? "studio-cosmic-music-button has-track" : "studio-cosmic-music-button"} onClick={() => { if (tool === "Text" && textDraft.trim()) addTextLayer(); setTool("Music"); setWorkspace("Music"); }} aria-label="Open Cosmic Music">
        <Disc3 size={25}/><span>Music</span>
      </button>
      <button type="button" className="studio-timeline-toggle" aria-expanded={timelineOpen} onClick={() => setTimelineOpen(value => !value)}>
        <Film size={16}/><span>Timeline</span><ChevronUp size={15}/>
      </button>
      {timelineOpen && <section className="studio-compact-timeline" aria-label="Animation and audio timeline">
        <header><strong>Project timeline</strong><button type="button" onClick={() => setTimelineOpen(false)} aria-label="Collapse timeline"><ChevronDown size={16}/></button></header>
        <div className="studio-animation-track"><span>Animation</span><div>{textLayers.map(layer=><label key={layer.id} title={layer.text||"Text layer"}><span>{layer.text||"Text"}</span><small>{(layer.start??0).toFixed(1)}s – {(layer.end??videoDuration).toFixed(1)}s</small><input aria-label={"Start "+(layer.text||"text")} type="range" min="0" max={Math.max(1,videoDuration)} step=".1" value={Math.min(layer.start??0,videoDuration)} onChange={event=>{const nextStart=Number(event.target.value);setTextLayers(current=>current.map(item=>item.id===layer.id?{...item,start:nextStart,end:Math.max(nextStart+.1,item.end??videoDuration)}:item));}}/><input aria-label={"End "+(layer.text||"text")} type="range" min="0" max={Math.max(1,videoDuration)} step=".1" value={Math.min(layer.end??videoDuration,videoDuration)} onChange={event=>{const nextEnd=Number(event.target.value);setTextLayers(current=>current.map(item=>item.id===layer.id?{...item,end:Math.max((item.start??0)+.1,nextEnd)}:item));}}/></label>)}</div></div>
        <div><span>Audio</span><i/></div>
        <small>Adjust each text layer's on-screen timing here or in the text editor.</small>
      </section>}
    </div>

    {tool === "Text" && !textAdvancedOpen && <div className="studio-text-edit-dock" aria-label="Text editing controls">
      <div className="text-edit-toolbar">
        <button type="button" onClick={openFontDrawer} aria-label="Choose font">Font</button>
        <button type="button" className={(activeText?.weight ?? textWeight) === "bold" ? "selected" : ""} onClick={() => activeText ? applyWordStyle({weight:activeText.weight === "bold" ? "normal" : "bold"}) : setTextWeight(value => value === "bold" ? "normal" : "bold")} aria-label="Bold"><strong>B</strong></button>
        <button type="button" className={(activeText?.italic ?? textItalic) ? "selected" : ""} onClick={() => activeText ? applyWordStyle({italic:!activeText.italic}) : setTextItalic(value => !value)} aria-label="Italic"><em>I</em></button>
        <button type="button" className={(activeText?.underline ?? textUnderline) ? "selected" : ""} onClick={() => activeText ? applyWordStyle({underline:!activeText.underline}) : setTextUnderline(value => !value)} aria-label="Underline"><u>U</u></button>
        <button type="button" onClick={() => { const current = activeText?.align ?? textAlign; const next = current === "left" ? "center" : current === "center" ? "right" : "left"; activeText ? updateActiveText({align:next}) : setTextAlign(next); }} aria-label="Change text alignment">{(activeText?.align ?? textAlign) === "left" ? "Left" : (activeText?.align ?? textAlign) === "center" ? "Centre" : "Right"}</button>
        <button type="button" onClick={openFontDrawer} aria-label="Font size">Size</button>
        <button type="button" onClick={() => { textInputRef.current?.blur(); setTextAdvancedOpen(true); }} aria-label="More text tools">More</button>
        <button type="button" className="text-edit-done" onClick={() => {
          if (!activeText && textDraft.trim()) addTextLayer();
          textInputRef.current?.blur();
          setTool(null); setActiveTextId(null); setTextDraft(""); setTextAdvancedOpen(false);
        }} aria-label="Finish text editing"><Check size={17}/></button>
      </div>
      <div className="text-keyboard-colours" aria-label="Text colour swatches">
        {colours.map(color => <button type="button" key={color} className={(activeText?.color ?? textColor) === color ? "selected" : ""} style={{background:color}} onClick={() => activeText ? applyWordStyle({color,gradient:null}) : setTextColor(color)} aria-label={`Text colour ${color}`}/>)}
      </div>
    </div>}
    <aside className={expanded ? "studio-tool-rail expanded" : "studio-tool-rail"} aria-label="Editing tools">
      {[{name:"Text",icon:Type},{name:"Stickers",icon:Smile},{name:"GIFs",icon:ImageIcon},{name:"Drawing",icon:Paintbrush}].map(({name,icon:Icon}) =>
        <button type="button" key={name} className={`${tool === name ? "studio-tool active" : "studio-tool"} ${name === "Music" && selectedTrack ? "music-selected" : ""}`} onClick={() => { if (tool === "Text" && name !== "Text" && textDraft.trim()) addTextLayer(); setTool(name); setWorkspace(name === "GIFs" ? "GIF" : name === "Text" ? null : name); if (name === "Text") { setTextAdvancedOpen(false); setFontDrawerOpen(false); setActiveTextId(null); setTextDraft(""); } }} aria-label={name}><Icon/><span>{name}</span></button>)}
      {expanded && [{name:"Filters",icon:Sparkles},{name:"Adjustments",icon:SlidersHorizontal},{name:"Crop",icon:Crop}].map(({name,icon:Icon}) =>
        <button type="button" key={name} className={tool === name ? "studio-tool active" : "studio-tool"} onClick={() => setTool(current => current === name ? null : name)} aria-label={name}><Icon/><span>{name}</span></button>)}
      <button type="button" className="studio-expand-tool" onClick={() => setExpanded(value => !value)} aria-label={expanded ? "Collapse editing tools" : "Show more editing tools"}>{expanded ? <ChevronDown/> : <ChevronUp/>}</button>
    </aside>

    {tool && (tool !== "Text" || textAdvancedOpen) && <section className={tool === "Text" ? "studio-tool-panel text-advanced-drawer" : "studio-tool-panel"} aria-label={`${tool} controls`}>
      <header><strong>{tool}</strong><button type="button" onClick={() => { if (tool === "Text") { setTextAdvancedOpen(false); window.requestAnimationFrame(() => textInputRef.current?.focus()); } else setTool(null); }} aria-label="Close tool"><X size={18}/></button></header>
      {tool === "Text" && <div className="studio-panel-content text-studio-panel">
        <div className="text-keyboard-toolbar" aria-label="Text formatting tools">
          <button type="button" disabled={Boolean(activeText?.locked)} onClick={openFontDrawer}>Font</button>
          <button type="button" className={(activeText?.weight ?? textWeight) === "bold" ? "selected" : ""} onClick={() => activeText ? applyWordStyle({weight:activeText.weight === "bold" ? "normal" : "bold"}) : setTextWeight(value => value === "bold" ? "normal" : "bold")}><strong>B</strong></button>
          <button type="button" className={(activeText?.italic ?? textItalic) ? "selected" : ""} onClick={() => activeText ? applyWordStyle({italic:!activeText.italic}) : setTextItalic(value => !value)}><em>I</em></button>
          <button type="button" className={(activeText?.underline ?? textUnderline) ? "selected" : ""} onClick={() => activeText ? applyWordStyle({underline:!activeText.underline}) : setTextUnderline(value => !value)}><u>U</u></button>
          {(["left","center","right"] as const).map(value => <button type="button" key={value} className={(activeText?.align ?? textAlign) === value ? "selected" : ""} onClick={() => activeText ? updateActiveText({align:value}) : setTextAlign(value)}>{value === "left" ? "Left" : value === "center" ? "Centre" : "Right"}</button>)}
          <button type="button" disabled={Boolean(activeText?.locked)} onClick={() => setFontDrawerOpen(true)}>Size</button>
        </div>
        <div className="text-keyboard-colours" aria-label="Text colour palette">{colours.map(color => <button type="button" key={color} className={(activeText?.color ?? textColor) === color ? "selected" : ""} style={{background:color}} onClick={() => activeText ? applyWordStyle({color,gradient:null}) : setTextColor(color)} aria-label={`Text colour ${color}`}/>)}</div>
        <div className="text-gradient-row" aria-label="Text gradients">
          {[{name:"Sunset",value:"linear-gradient(90deg,#ff795f,#f4d35e)"},{name:"Aurora",value:"linear-gradient(90deg,#43d9c5,#8b75df)"},{name:"Berry",value:"linear-gradient(90deg,#ed77b7,#8056d8)"},{name:"Ocean",value:"linear-gradient(90deg,#5bc0eb,#4361ee)"},{name:"Prism",value:"linear-gradient(90deg,#f04444,#f5d547,#43b66a,#477de0,#8b62d6)"},{name:"Cotton candy",value:"linear-gradient(90deg,#f3a6d8,#a9a3f5,#8bd8e8)"}].map(item => <button type="button" key={item.name} className={(activeText?.gradient ?? textGradient) === item.value ? "selected" : ""} style={{background:item.value}} onClick={() => activeText ? applyWordStyle({gradient:item.value,color:undefined}) : setTextGradient(item.value)} aria-label={item.name} title={item.name}/>)}
          <button type="button" className="gradient-clear" onClick={() => activeText ? updateActiveText({gradient:null}) : setTextGradient(null)}>No gradient</button>
        </div>
        <div className="text-saved-colours"><div><strong>Saved colours</strong><button type="button" onClick={saveTextColour}>Save selected</button></div><div>{savedTextColours.map(color=><button type="button" key={color} style={{background:color}} aria-label={"Apply saved text colour "+color} onClick={()=>activeText?applyWordStyle({color,gradient:null}):setTextColor(color)}/>)}</div></div>
        <label className="studio-slider-row"><span>Direction</span><select value={(activeText?.gradient ?? textGradient ?? "linear-gradient(90deg,#ff795f,#f4d35e)").match(/linear-gradient\((\d+deg)/)?.[1] ?? "90deg"} onChange={event => { const current = activeText?.gradient ?? textGradient ?? "linear-gradient(90deg,#ff795f,#f4d35e)"; const next = current.replace(/linear-gradient\(\d+deg/, `linear-gradient(${event.target.value}`); activeText ? applyWordStyle({gradient:next}) : setTextGradient(next); }}><option value="90deg">Left to right</option><option value="270deg">Right to left</option><option value="180deg">Top to bottom</option><option value="0deg">Bottom to top</option><option value="135deg">Diagonal</option><option value="45deg">Diagonal reverse</option></select><small/></label>
        <label className="text-studio-input-label">Your text
          <textarea ref={textInputRef} disabled={Boolean(activeText?.locked)} value={activeText ? activeText.text : textDraft} onChange={event => activeText ? updateActiveText({text:event.target.value,wordStyles:event.target.value.length===activeText.text.length?activeText.wordStyles:[]}) : setTextDraft(event.target.value)} placeholder="Write something…" rows={2} maxLength={180}/>
          <small>{(activeText ? activeText.text : textDraft).length}/180</small>
        </label>
        {!activeText && <button type="button" className="studio-panel-action" onClick={addTextLayer} disabled={!textDraft.trim()}><Plus size={16}/> Add text to preview</button>}
        <div className="text-studio-section">
          <strong>Undo and redo</strong><div className="text-studio-layer-actions"><button type="button" onClick={undoTextChange} disabled={!textHistory.current.length}><Undo2 size={14}/> Undo</button><button type="button" onClick={redoTextChange} disabled={!textRedoHistory.current.length}><Redo2 size={14}/> Redo</button></div>
        </div>
        <div className="text-studio-section">
          <strong>Saved styles</strong><div className="text-style-save-row"><input value={styleName} onChange={event=>setStyleName(event.target.value)} placeholder="Name this style"/><button type="button" onClick={saveTextStyle} disabled={!styleName.trim()}>Save</button></div><div className="text-style-presets">{savedTextStyles.map(item=><button type="button" key={item.name} onClick={()=>applySavedTextStyle(item.style)}>{item.name}</button>)}</div>
        </div>
        <div className="text-studio-section">
          <strong>Background and effects</strong>
          <label className="studio-check-row"><input type="checkbox" checked={activeText?.background ?? textBackground} onChange={event => activeText ? updateActiveText({background:event.target.checked}) : setTextBackground(event.target.checked)}/> Text background</label>
          <div className="text-studio-section">
            <strong>Background colour</strong>
            <div className="text-keyboard-colours background-colours">{colours.map(color => <button type="button" key={color} className={(activeText?.backgroundColor ?? backgroundColor) === color ? "selected" : ""} style={{background:color}} onClick={() => activeText ? updateActiveText({backgroundColor:color}) : setBackgroundColor(color)} aria-label={`Background colour ${color}`}/>)}</div>
            <div className="text-gradient-row background-gradient-row" aria-label="Background gradients">{[{name:"Sunset",value:"linear-gradient(90deg,#ff795f,#f4d35e)"},{name:"Aurora",value:"linear-gradient(90deg,#43d9c5,#8b75df)"},{name:"Berry",value:"linear-gradient(90deg,#ed77b7,#8056d8)"},{name:"Ocean",value:"linear-gradient(90deg,#5bc0eb,#4361ee)"},{name:"Prism",value:"linear-gradient(90deg,#f04444,#f5d547,#43b66a,#477de0,#8b62d6)"},{name:"Cotton candy",value:"linear-gradient(90deg,#f3a6d8,#a9a3f5,#8bd8e8)"}].map(item=><button type="button" key={item.name} style={{background:item.value}} className={(activeText?.backgroundGradient??backgroundGradient)===item.value?"selected":""} onClick={()=>activeText?updateActiveText({backgroundGradient:item.value,background:true}):(setBackgroundGradient(item.value),setTextBackground(true))} aria-label={item.name+" background gradient"}/>) }<button type="button" className="gradient-clear" onClick={()=>activeText?updateActiveText({backgroundGradient:null}):setBackgroundGradient(null)}>No gradient</button></div>
            <label className="studio-slider-row"><span>Opacity</span><input type="range" min="0" max="100" value={activeText?.backgroundOpacity ?? backgroundOpacity} onChange={event => activeText ? updateActiveText({backgroundOpacity:Number(event.target.value)}) : setBackgroundOpacity(Number(event.target.value))}/><small>{activeText?.backgroundOpacity ?? backgroundOpacity}%</small></label>
            <label className="studio-slider-row"><span>Corner</span><input type="range" min="0" max="48" value={activeText?.backgroundRadius ?? backgroundRadius} onChange={event => activeText ? updateActiveText({backgroundRadius:Number(event.target.value)}) : setBackgroundRadius(Number(event.target.value))}/><small>{activeText?.backgroundRadius ?? backgroundRadius}px</small></label>
          </div>
          <div className="text-studio-section">
            <strong>Outline and shadow</strong>
            <label className="studio-slider-row"><span>Outline</span><input type="range" min="0" max="8" value={activeText?.outlineWidth ?? outlineWidth} onChange={event => activeText ? updateActiveText({outlineWidth:Number(event.target.value)}) : setOutlineWidth(Number(event.target.value))}/><small>{activeText?.outlineWidth ?? outlineWidth}px</small></label>
            <div className="text-keyboard-colours">{colours.map(color => <button type="button" key={color} className={(activeText?.outlineColor ?? outlineColor) === color ? "selected" : ""} style={{background:color}} onClick={() => activeText ? updateActiveText({outlineColor:color}) : setOutlineColor(color)} aria-label={`Outline colour ${color}`}/>)}</div>
            <label className="studio-slider-row"><span>Line style</span><select value={activeText?.outlineStyle??outlineStyle} onChange={event=>activeText?updateActiveText({outlineStyle:event.target.value as "solid"|"dashed"|"dotted"}):setOutlineStyle(event.target.value as "solid"|"dashed"|"dotted")}><option value="solid">Solid</option><option value="dashed">Dashed</option><option value="dotted">Dotted</option></select><small/></label>
            <div className="text-gradient-row outline-gradient-row" aria-label="Outline gradient presets">{[{name:"Sunset",value:"linear-gradient(90deg,#ff795f,#f4d35e)"},{name:"Aurora",value:"linear-gradient(90deg,#43d9c5,#8b75df)"},{name:"Prism",value:"linear-gradient(90deg,#f04444,#f5d547,#43b66a,#477de0,#8b62d6)"},{name:"Berry",value:"linear-gradient(90deg,#ed77b7,#8056d8)"}].map(item=><button type="button" key={item.name} style={{background:item.value}} className={(activeText?.outlineGradient??outlineGradient)===item.value?"selected":""} onClick={()=>activeText?updateActiveText({outlineGradient:item.value}):setOutlineGradient(item.value)} aria-label={item.name+" outline gradient"}/>) }<button type="button" className="gradient-clear" onClick={()=>activeText?updateActiveText({outlineGradient:null}):setOutlineGradient(null)}>No gradient</button></div>
            <label className="studio-slider-row"><span>Shadow</span><input type="range" min="0" max="30" value={activeText?.shadowBlur ?? shadowBlur} onChange={event => activeText ? updateActiveText({shadowBlur:Number(event.target.value)}) : setShadowBlur(Number(event.target.value))}/><small>{activeText?.shadowBlur ?? shadowBlur}px</small></label>
            <label className="studio-slider-row"><span>Distance</span><input type="range" min="0" max="20" value={activeText?.shadowDistance ?? shadowDistance} onChange={event => activeText ? updateActiveText({shadowDistance:Number(event.target.value)}) : setShadowDistance(Number(event.target.value))}/><small>{activeText?.shadowDistance ?? shadowDistance}px</small></label>
            <label className="studio-slider-row"><span>Direction</span><input type="range" min="0" max="360" value={activeText?.shadowDirection??shadowDirection} onChange={event=>activeText?updateActiveText({shadowDirection:Number(event.target.value)}):setShadowDirection(Number(event.target.value))}/><small>{activeText?.shadowDirection??shadowDirection}°</small></label>
            <div className="text-keyboard-colours">{colours.map(color => <button type="button" key={color} className={(activeText?.shadowColor ?? shadowColor) === color ? "selected" : ""} style={{background:color}} onClick={() => activeText ? updateActiveText({shadowColor:color}) : setShadowColor(color)} aria-label={`Shadow colour ${color}`}/>)}</div>
          </div>
        </div>
        {activeText && <div className="text-studio-section">
          <strong>Animation</strong>
          <div className="text-animation-grid">
            {([{value:"none",label:"Still"},{value:"fade",label:"Fade"},{value:"rise",label:"Rise"},{value:"pop",label:"Pop"},{value:"pulse",label:"Pulse"}] as const).map(item => <button type="button" key={item.value} className={(activeText.animation ?? "none") === item.value ? "selected" : ""} onClick={() => updateActiveText({animation:item.value})}>{item.label}</button>)}
          </div>
          <strong>Layer timing</strong>
          <label className="studio-slider-row"><span>Start</span><input type="range" min="0" max={Math.max(1,videoDuration)} step=".1" value={Math.min(activeText.start ?? 0,videoDuration)} onChange={event => updateActiveText({start:Number(event.target.value),end:Math.max(Number(event.target.value)+.1,activeText.end ?? videoDuration)})}/><small>{(activeText.start ?? 0).toFixed(1)}s</small></label>
          <label className="studio-slider-row"><span>End</span><input type="range" min="0.1" max={Math.max(.1,videoDuration)} step=".1" value={Math.min(activeText.end ?? videoDuration,videoDuration)} onChange={(event) => updateActiveText({ end: Number(event.target.value) })}/><small>{(activeText.end ?? videoDuration).toFixed(1)}s</small></label>
          <div className="text-studio-layer-actions">
            <button type="button" onClick={() => setTextLayers(current => { const index = current.findIndex(layer => layer.id === activeText.id); if (index <= 0) return current; const next = [...current]; const item = next.splice(index, 1)[0]; next.splice(index - 1, 0, item); return next; })}>Move forward</button>
            <button type="button" onClick={() => setTextLayers(current => { const index = current.findIndex(layer => layer.id === activeText.id); if (index < 0 || index >= current.length - 1) return current; const next = [...current]; const item = next.splice(index, 1)[0]; next.splice(index + 1, 0, item); return next; })}>Move backward</button>
          </div>
          <button type="button" className="studio-danger-action" onClick={() => { recordTextChange(textLayers.filter(layer => layer.id !== activeText.id)); setActiveTextId(null); }}>Delete text layer</button>
        </div>}
        {textLayers.length > 0 && <div className="text-studio-section"><div className="text-layer-heading"><strong>Text layers · {textLayers.length}</strong><button type="button" onClick={() => { setSelectionMode(value => !value); setSelectedTextIds([]); }}>{selectionMode ? "Done selecting" : "Select multiple"}</button></div><div className="studio-layer-list">{textLayers.map(layer => <div className="text-layer-row" key={layer.id}>{selectionMode && <input type="checkbox" aria-label={`Select ${layer.text || "text layer"}`} checked={selectedTextIds.includes(layer.id)} onChange={event => setSelectedTextIds(current => event.target.checked ? [...current,layer.id] : current.filter(id => id !== layer.id))}/>}<button type="button" className={activeTextId === layer.id ? "active" : ""} onClick={() => { setActiveTextId(layer.id); setTool("Text"); if (!selectionMode) setSelectedTextIds([layer.id]); }}>{layer.text || "Text layer"}{layer.locked && <span className="text-layer-lock-mark">🔒</span>}</button><button type="button" aria-label={layer.locked ? "Unlock text layer" : "Lock text layer"} onClick={() => setTextLayers(current => current.map(item => item.id === layer.id ? {...item,locked:!item.locked} : item))}>{layer.locked ? "🔒" : "🔓"}</button></div>)}</div>
          {(selectedTextIds.length > 1 || activeText) && <div className="text-group-controls"><strong>{selectedTextIds.length > 1 ? `${selectedTextIds.length} layers selected` : "Layer transform"}</strong><label className="studio-slider-row"><span>Scale</span><input type="range" min="0.5" max="2" step="0.05" value={activeText?.scale ?? 1} onChange={event => setTextLayers(current => current.map(item => (selectedTextIds.includes(item.id) || item.id === activeTextId) && !item.locked ? {...item,scale:Number(event.target.value)} : item))}/><small>{Math.round((activeText?.scale ?? 1)*100)}%</small></label><label className="studio-slider-row"><span>Rotate</span><input type="range" min="-180" max="180" value={activeText?.rotation ?? 0} onChange={event => setTextLayers(current => current.map(item => (selectedTextIds.includes(item.id) || item.id === activeTextId) && !item.locked ? {...item,rotation:Number(event.target.value)} : item))}/><small>{activeText?.rotation ?? 0}°</small></label></div>}
        </div>}
        <p className="text-studio-hint">Tap text in the preview to select it. Drag unlocked text to reposition.</p>
        {fontDrawerOpen && <div className="text-font-drawer" role="dialog" aria-label="Font library">
          <div className="text-font-drawer-handle"/>
          <header><strong>Font library</strong><button type="button" onClick={closeFontDrawer} aria-label="Close font library"><X size={18}/></button></header>
          {(["Arial","Georgia","monospace","cursive","Trebuchet MS","Impact","Palatino Linotype"] as const).map(font => <button type="button" key={font} className={(activeText?.font ?? textFont) === font ? "selected" : ""} style={{fontFamily:font}} onClick={() => { activeText ? applyWordStyle({font}) : setTextFont(font); closeFontDrawer(); }}>{font} <span>Passogram</span></button>)}
          <label>Font size <div className="text-size-presets">{[18,24,30,36,48,60,72,84].map(size => <button type="button" key={size} className={(activeText?.size ?? textSize) === size ? "selected" : ""} onClick={() => { activeText ? applyWordStyle({size}) : setTextSize(size); setTextSizeEntry(String(size)); }}>{size}</button>)}</div></label>
          <label>Custom size <input type="number" min="8" max="160" value={textSizeEntry} onChange={event => setTextSizeEntry(event.target.value)} onBlur={() => { const size = Math.min(160,Math.max(8,Number(textSizeEntry)||30)); activeText ? applyWordStyle({size}) : setTextSize(size); setTextSizeEntry(String(size)); }}/></label>
        </div>}
      </div>}
      {tool === "Music" && <div className="studio-panel-content">
        <MusicPicker
          surface={destination === "Post" ? "posts" : destination === "Reel" ? "reels" : destination === "Spotlight" ? "spotlight" : "moments"}
          selectedTrackId={selectedTrack}
          onSelect={track => {
            setSelectedTrack(track?.id ?? null);
            setSelectedTrackDuration(track?.duration_seconds ?? 0);
            setMusicStart(0);
            setMusicEnd(track ? Math.min(30, track.duration_seconds) : 30);
          }}
        />
        {selectedTrack && <div className="studio-song-range"><strong>Choose song section</strong><div>
          <label>Start <input type="range" min="0" max={Math.max(0, selectedTrackDuration - 1)} value={Math.min(musicStart, Math.max(0, selectedTrackDuration - 1))} onChange={event => setMusicStart(Number(event.target.value))}/></label>
          <label>End <input type="range" min={Math.max(1, musicStart + 1)} max={Math.max(1, selectedTrackDuration)} value={Math.min(Math.max(musicStart + 1, musicEnd), Math.max(1, selectedTrackDuration))} onChange={event => setMusicEnd(Number(event.target.value))}/></label>
        </div><small>{musicStart}s – {Math.min(selectedTrackDuration, Math.max(musicStart + 1, musicEnd))}s selected</small><button type="button" className="studio-remove-soundtrack" onClick={() => { setSelectedTrack(null); setSelectedTrackDuration(0); setMusicStart(0); setMusicEnd(30); }}>Remove soundtrack</button></div>}
      </div>}
      {tool === "GIFs" && <div className="studio-panel-content">
        <label className="studio-search"><Search size={16}/><input value={gifSearch} onChange={event => setGifSearch(event.target.value)} placeholder="Search GIPHY GIFs"/></label>
        <p className="studio-muted">Choose a GIF to place it on your media. Drag and pinch it to position and resize.</p>
        {gifLoading && <p className="studio-muted">Loading GIFs…</p>}
        {gifError && <p className="studio-muted">{gifError}</p>}
        <div className="studio-gif-grid">{gifResults.map(item => <button type="button" key={item.id} title={item.title} onClick={() => {addSticker(item.url);showToast("GIF added to your media.");}}><img src={item.preview} alt={item.title} loading="lazy"/></button>)}</div>
      </div>}
      {tool === "Stickers" && <div className="studio-panel-content">
        <button type="button" className="studio-panel-action" onClick={() => setStickerLibraryOpen(true)}><Sticker size={16}/> Open Sticker Library</button>
        <div className="studio-sticker-grid">{stickerChoices.map(item => <button type="button" key={item} onClick={() => addSticker(item)}>{item}</button>)}</div>
        <p className="studio-muted">Browse community stickers and active GIPHY stickers, or add an emoji above.</p>
      </div>}
      {tool === "Drawing" && <div className="studio-panel-content">
        <div className="studio-drawing-actions"><button type="button" className={!eraser ? "active" : ""} onClick={() => setEraser(false)}><Paintbrush size={16}/> Brush</button><button type="button" className={eraser ? "active" : ""} onClick={() => setEraser(true)}><Eraser size={16}/> Eraser</button><button type="button" onClick={undoDrawing} disabled={!drawHistory.current.length}><Undo2 size={16}/> Undo</button><button type="button" onClick={redoDrawing} disabled={!drawRedoHistory.current.length}><Redo2 size={16}/> Redo</button></div>
        <strong>Colour</strong><div className="studio-colour-grid">{colours.map(color => <button type="button" key={color} aria-label={`Choose ${color}`} className={brushColor === color ? "selected" : ""} style={{background:color}} onClick={() => {setBrushColor(color);setEraser(false);}}/>)}</div>
        <div className="studio-drawing-actions"><button type="button" onClick={() => setCustomColorOpen(value => !value)}><Palette size={16}/> Custom colour</button><button type="button" className="studio-eyedropper" onClick={() => void openEyedropper()}><Pipette size={16}/> Eyedropper</button></div>
        {customColorOpen && <label>Choose colour<input type="color" value={brushColor} onChange={pickColour}/></label>}
        <label>Brush thickness <input type="range" min="1" max="36" value={brushSize} onChange={event => setBrushSize(Number(event.target.value))}/></label>
        <p className="studio-muted">Draw directly over the media preview. Choose a colour swatch to change your brush.</p>
      </div>}
      {tool === "Filters" && <div className="studio-panel-content">
        <div className="studio-filter-list">{filterChoices.map(item => <button type="button" key={item.name} className={filter === item.value ? "selected" : ""} onClick={() => setFilter(item.value)}><span style={{filter:item.value === "none" ? "none" : item.value}}>{mediaKind === "image" ? <img src={mediaUrl} alt=""/> : <Film/>}</span><small>{item.name}</small></button>)}</div>
        <label>Filter strength <input type="range" min="0" max="100" value={filterStrength} onChange={event => setFilterStrength(Number(event.target.value))}/></label>
        <button type="button" className="studio-panel-action" onClick={() => {setFilter("none");setFilterStrength(100);}}>Original / No filter</button>
      </div>}
      {tool === "Adjustments" && <div className="studio-panel-content">
        {([{name:"Brightness",value:brightness,set:setBrightness},{name:"Contrast",value:contrast,set:setContrast},{name:"Saturation",value:saturation,set:setSaturation},{name:"Warmth",value:warmth,set:setWarmth,min:-100,max:100},{name:"Highlights",value:highlights,set:setHighlights,min:-100,max:100},{name:"Shadows",value:shadows,set:setShadows,min:-100,max:100},{name:"Sharpness",value:sharpness,set:setSharpness,min:0,max:100}] as const).map(item => <label className="studio-slider-row" key={item.name}><span>{item.name}</span><input type="range" min={"min" in item ? item.min : item.name === "Brightness" || item.name === "Contrast" || item.name === "Saturation" ? 25 : 0} max={"max" in item ? item.max : item.name === "Brightness" || item.name === "Contrast" || item.name === "Saturation" ? 200 : 100} value={item.value} onChange={event => item.set(Number(event.target.value))}/><small>{item.value}</small></label>)}
        <button type="button" className="studio-panel-action" onClick={() => {setBrightness(100);setContrast(100);setSaturation(100);setWarmth(0);setHighlights(0);setShadows(0);setSharpness(0);}}>Reset adjustments</button>
      </div>}
      {tool === "Crop" && <div className="studio-panel-content">
        <strong>Aspect ratio</strong><div className="studio-ratio-grid">{["Original","Freeform","1:1","4:5","9:16","16:9"].map(ratio => <button type="button" key={ratio} className={cropRatio === ratio ? "selected" : ""} onClick={() => setCropRatio(ratio)}>{ratio}</button>)}</div>
        <div className="studio-drawing-actions"><button type="button" onClick={() => setRotation(value => value - 90)}><RotateCcw size={16}/> Rotate left</button><button type="button" onClick={() => setRotation(value => value + 90)}><RotateCw size={16}/> Rotate right</button></div>
        <div className="studio-drawing-actions"><button type="button" onClick={() => setFlipX(value => !value)}><FlipHorizontal2 size={16}/> Flip horizontal</button><button type="button" onClick={() => setFlipY(value => !value)}><FlipVertical2 size={16}/> Flip vertical</button></div>
        {cropRatio === "Freeform" && <>
          <label>Zoom <input type="range" min="100" max="250" value={cropZoom} onChange={event => setCropZoom(Number(event.target.value))}/></label>
          <label>Horizontal position <input type="range" min="-30" max="30" value={cropX} onChange={event => setCropX(Number(event.target.value))}/></label>
          <label>Vertical position <input type="range" min="-30" max="30" value={cropY} onChange={event => setCropY(Number(event.target.value))}/></label>
        </>}
        <button type="button" className="studio-panel-action" onClick={() => {setCropRatio("Original");setRotation(0);setFlipX(false);setFlipY(false);setCropZoom(100);setCropX(0);setCropY(0);}}>Reset crop</button>
      </div>}
    </section>}

    {stickerLibraryOpen && <StickerLibrary mode="editor" onClose={() => setStickerLibraryOpen(false)} onSelect={item => { addSticker(item.url); setStickerLibraryOpen(false); showToast("Sticker added to your media."); }}/>}\n    {stage === "publish" && <div className="studio-publish-backdrop">
      <section className="studio-publish-sheet">
        <header><button type="button" className="studio-icon" onClick={() => setStage("editor")}><ArrowLeft/></button><strong>Publish {destination}</strong><button type="button" className="studio-next-button" onClick={() => void publishPostOrReel()} disabled={publishing || !media}>{publishing ? "Publishing…" : "Publish"}</button></header>
        <div className={`studio-publish-media ${mediaKind === "video" && mediaIsLandscape ? "is-landscape" : ""}`}>{mediaKind === "video" ? <video src={mediaUrl} muted playsInline onLoadedMetadata={event => { const video = event.currentTarget; setMediaIsLandscape(video.videoWidth > video.videoHeight * 1.08); }}/>: <img src={mediaUrl} alt="Your post preview"/>}</div>
        <label className="studio-caption-field"><span>Write a caption</span><textarea value={caption} onChange={event => setCaption(event.target.value)} placeholder="Share something with your audience…" rows={3}/></label>
        <label className="studio-publish-row"><span>Location</span><input value={location} onChange={event => setLocation(event.target.value)} placeholder="Add location"/></label>
        <label className="studio-publish-row"><span>Tag people</span><input value={taggedPeople} onChange={event => setTaggedPeople(event.target.value)} placeholder="Add usernames"/></label>
        <label className="studio-publish-row"><span>Audience</span><select value={audience} onChange={event => setAudience(event.target.value)}><option>Everyone</option><option>Followers</option><option>Only me</option></select></label>
        <p className="studio-muted">The destination is already set to {destination}. Your publishing choices are saved with this post or Reel.</p>
        <button type="button" className="studio-save-draft-button" onClick={() => { void saveDraft().then(() => { showToast("Draft saved."); setStage("drafts"); }); }}>Save as draft</button>
        {publishing && <div className="studio-publish-progress" role="status" aria-live="polite">
          <p>{publishStatus || "Publishing your post…"}</p>
          {uploadProgressMatch && <div className="studio-publish-progress-row">
            <progress max={100} value={Math.min(100, Number(uploadProgressMatch[1]))} aria-label="Upload progress"/>
            <strong>{Math.min(100, Number(uploadProgressMatch[1]))}%</strong>
          </div>}
          {!uploadProgressMatch && <small>This can take longer on a slower connection.</small>}
        </div>}
        {saveError && <p className="studio-error">{saveError}</p>}
      </section>
    </div>}

    {videoError && stage === "editor" && <div className="studio-save-warning" role="alert">{videoError}</div>}
    {busy && destination === "Moments" && publishStatus && <div className="studio-upload-status" role="status">{publishStatus}</div>}
    {saveError && <div className="studio-save-warning" role="status">{saveError}</div>}
    {toast && <div className="studio-toast" role="status">{toast}</div>}
  </main>;
}
