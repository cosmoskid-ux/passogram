import { useCallback, useEffect, useRef, useState } from "react";
import type { CSSProperties, FormEvent, PointerEvent as ReactPointerEvent } from "react";
import { ChevronRight, Droplets, Moon, Sparkles, Utensils, X } from "lucide-react";
import { supabase } from "./lib/supabase";
import "./asno-visuals.css";
import { AsnoCreature3D } from "./AsnoCreature3D";
import { AsnoLivingWorld } from "./AsnoLivingWorld";

type AsnoRecord = {
  user_id: string;
  adoption_status: "adopted" | "declined";
  color: string;
  outfit: string;
  display_name: string | null;
  hibernating: boolean;
  food_level: number;
  water_level: number;
  care_points: number;
  form_stage: string;
  last_fed_at: string | null;
  last_watered_at: string | null;
};

const COLOURS = [
  { id: "mint-green", name: "Mint green", value: "#9BE2C5" },
  { id: "royal-purple", name: "Royal purple", value: "#8174DF" },
  { id: "ocean-blue", name: "Ocean blue", value: "#45BCE6" },
  { id: "emerald", name: "Emerald", value: "#5DC49A" },
  { id: "golden", name: "Golden", value: "#DDBB67" },
  { id: "rose", name: "Rose", value: "#D889B1" },
  { id: "silver", name: "Silver", value: "#B8C6D8" }
] as const;

const OUTFITS = [
  { id: "none", name: "Natural", detail: "Keep the original ASNO look" },
  { id: "space-explorer", name: "Space explorer", detail: "A tiny explorer suit" },
  { id: "royal", name: "Royal", detail: "A fitted royal suit with a small crown" },
  { id: "casual", name: "Casual", detail: "Relaxed everyday style" },
  { id: "futuristic", name: "Futuristic", detail: "A sleek silver suit" }
] as const;

const EVOLUTION_STAGES = [
  { id: "baby", name: "Baby", threshold: 0, next: 100 },
  { id: "young", name: "Young", threshold: 100, next: 300 },
  { id: "advanced", name: "Advanced", threshold: 300, next: 600 },
  { id: "rare", name: "Rare", threshold: 600, next: 1000 },
  { id: "legendary", name: "Legendary", threshold: 1000, next: 1000 }
] as const;

function getEvolution(carePoints: number) {
  return [...EVOLUTION_STAGES].reverse().find(stage => carePoints >= stage.threshold) || EVOLUTION_STAGES[0];
}


export function AsnoCompanion({ userId }: { userId: string }) {
  const [record, setRecord] = useState<AsnoRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [eligible, setEligible] = useState(false);
  const [setupOpen, setSetupOpen] = useState(false);
  const [panelOpen, setPanelOpen] = useState(false);
  const [fullOpen, setFullOpen] = useState(false);
  const [selectedColour, setSelectedColour] = useState<string>("mint-green");
  const [selectedOutfit, setSelectedOutfit] = useState<string>("none");
  const [worldAppearance, setWorldAppearance] = useState({ eyeColour: "#B9A4FF", accessory: "none" });
  const handleWorldAppearanceChange = useCallback((eyeColour: string, accessory: string) => setWorldAppearance({ eyeColour, accessory }), []);
  const [displayName, setDisplayName] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [askText, setAskText] = useState("");
  const [answer, setAnswer] = useState("");
  const [animation, setAnimation] = useState("idle");
  const [restState, setRestState] = useState<{ last_rest_started_at: string | null; rest_completes_at: string | null; energy: number } | null>(null);
  const [restClock, setRestClock] = useState(Date.now());
  const [carePointPopup, setCarePointPopup] = useState(false);
  const sleeping = Boolean(!record?.hibernating && restState?.rest_completes_at && Date.parse(restState.rest_completes_at) > restClock);
  const [carePrompt, setCarePrompt] = useState<"food" | "water" | null>(null);
  const [position, setPosition] = useState(() => {
    try { const saved = JSON.parse(localStorage.getItem("passogram:asno-position:v1") || "{}"); return { x: Number(saved.x) || 0, y: Number(saved.y) || 0 }; }
    catch { return { x: 0, y: 0 }; }
  });
  const dragRef = useRef<{ pointerId: number; startX: number; startY: number; originX: number; originY: number } | null>(null);
  const draggedRef = useRef(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const [worldPoint, setWorldPoint] = useState<{x:number;y:number}|null>(null);
  const [worldMode, setWorldMode] = useState<"roam"|"post"|"label"|"button"|"logo"|"dock">("roam");
  const worldTargetRef = useRef<Element|null>(null);

  // Screen-aware movement: ASNO stays in a narrow top flight lane on feed surfaces,
  // and gets a larger but still contained play area on utility screens such as Messages.
  useEffect(() => {
    if (record?.adoption_status !== "adopted" || record.hibernating || sleeping || panelOpen || setupOpen) {
      setWorldPoint(null); worldTargetRef.current = null; return;
    }
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) return;
    let timer = 0;
    let raf = 0;
    let active = true;
    const getScreenMode = () => {
      const route = window.history.state?.passogramRoute;
      const tab = String(route?.activeTab || document.querySelector("[aria-current='page']")?.textContent || "Home").toLowerCase();
      const path = window.location.hash.toLowerCase();
      const feedSurface = /home|posts?|reels?/.test(tab) || /#(home|posts?|reels?)/.test(path);
      return feedSurface ? "feed" : "open";
    };
    const bounds = () => {
      const safeTop = Math.max(76, Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--safe-area-inset-top")) || 0);
      const topbar = document.querySelector<HTMLElement>(".topbar");
      const headerBottom = topbar?.getBoundingClientRect().bottom ?? safeTop + 52;
      // The trigger is bottom-anchored; reserve its full 48px height above this point.
      const minY = Math.max(safeTop + 60, headerBottom + 56);
      const maxY = getScreenMode() === "feed"
        ? Math.min(window.innerHeight - 64, minY + Math.max(42, Math.min(78, window.innerHeight * .095)))
        : Math.max(minY + 36, window.innerHeight - 92);
      return {
        minX: 34, maxX: Math.max(34, window.innerWidth - 34),
        minY: Math.min(minY, window.innerHeight - 64),
        maxY: Math.max(Math.min(maxY, window.innerHeight - 64), Math.min(minY, window.innerHeight - 64))
      };
    };
    const visible = (el: Element) => {
      const r = el.getBoundingClientRect(), st = getComputedStyle(el);
      return r.width > 28 && r.height > 12 && r.bottom > 0 && r.top < innerHeight &&
        r.right > 0 && r.left < innerWidth && st.display !== "none" && st.visibility !== "hidden" &&
        Number(st.opacity) > .1 && !el.closest(".asno-companion-panel,.asno-adoption-backdrop,.asno-floating-trigger,.asno-care-toast");
    };
    const clampPoint = (x: number, y: number) => {
      const b = bounds();
      return { x: Math.max(b.minX, Math.min(b.maxX, x)), y: Math.max(b.minY, Math.min(b.maxY, y)) };
    };
    const choose = () => {
      if (!active) return;
      const feedSurface = getScreenMode() === "feed";
      const b = bounds();
      const candidates: Array<{el:Element;mode:"post"|"label"|"button"|"logo"|"dock";score:number}> = [];
      const add = (selector:string, mode:"post"|"label"|"button"|"logo"|"dock", score:number) => {
        document.querySelectorAll(selector).forEach(el => {
          if (!visible(el)) return;
          const r=el.getBoundingClientRect();
          if (r.width > innerWidth*.94 || r.height > innerHeight*.72) return;
          // On Home, Posts and Reels, never follow content into the feed/video region.
          if (feedSurface && (r.top > b.maxY + 12 || r.bottom < b.minY - 50)) return;
          candidates.push({el,mode,score:score+Math.random()*.8});
        });
      };
      if (!feedSurface) {
        add('article,[role="article"],[data-post-id],.post-card,.feed-post',"post",5);
        add('nav button, [role="navigation"] button, .navigation-dock button',"dock",4);
        add('button:not(.asno-floating-trigger):not([disabled]),[role="button"]:not([aria-disabled="true"])',"button",3);
        add('h1,h2,h3,label,[data-asno-anchor="label"]',"label",2);
        add('[aria-label*="Passogram" i],[data-testid*="logo" i],header img,header svg,.app-logo',"logo",1);
      } else {
        // Feed surfaces use only the clear top lane; no post/reel element is an anchor.
        add('header img,header svg,.app-logo,[data-testid*="logo" i]',"logo",1);
      }
      const previous=worldTargetRef.current;
      const fresh=candidates.filter(item=>item.el!==previous);
      const pool=fresh.length ? fresh : candidates;
      if (!pool.length) {
        worldTargetRef.current=null;
        setWorldMode("roam");
        setWorldPoint(clampPoint(innerWidth*.72, b.minY + (b.maxY-b.minY)*.5));
        timer=window.setTimeout(choose,2600);
        return;
      }
      const highest=Math.max(...pool.map(item=>item.score));
      const preferred=pool.filter(item=>item.score>=highest-1.35);
      const target=preferred[Math.floor(Math.random()*preferred.length)];
      worldTargetRef.current=target.el;
      setWorldMode(target.mode);
      const r=target.el.getBoundingClientRect();
      setWorldPoint(clampPoint(r.left+r.width*.5, r.top-10));
      timer=window.setTimeout(choose,2800+Math.random()*1600);
    };
    const follow=()=> {
      const el=worldTargetRef.current;
      if (!el || !visible(el)) { clearTimeout(timer); worldTargetRef.current=null; choose(); return; }
      const r=el.getBoundingClientRect();
      setWorldPoint(clampPoint(r.left+r.width*.5,r.top-8));
    };
    const onScroll=()=>{cancelAnimationFrame(raf);raf=requestAnimationFrame(follow);};
    choose();
    window.addEventListener("scroll",onScroll,true);
    window.addEventListener("resize",onScroll);
    window.addEventListener("popstate",onScroll);
    const observer=new MutationObserver(()=>{ if(!worldTargetRef.current?.isConnected) { clearTimeout(timer); worldTargetRef.current=null; choose(); }});
    observer.observe(document.body,{childList:true,subtree:true});
    const routeTimer=window.setInterval(()=>{ if(getScreenMode()!==lastMode){lastMode=getScreenMode();worldTargetRef.current=null;clearTimeout(timer);choose();}},500);
    let lastMode=getScreenMode();
    return ()=>{active=false;clearTimeout(timer);clearInterval(routeTimer);cancelAnimationFrame(raf);observer.disconnect();window.removeEventListener("scroll",onScroll,true);window.removeEventListener("resize",onScroll);window.removeEventListener("popstate",onScroll);};
  },[record?.adoption_status,record?.hibernating,sleeping,panelOpen,setupOpen]);

  const loadRecord = useCallback(async () => {
    setLoading(true);
    setError("");
    const { data: authData, error: authError } = await supabase.auth.getUser();
    if (authError || !authData.user || authData.user.is_anonymous || authData.user.id !== userId) {
      setLoading(false);
      return;
    }
    setEligible(true);
    const { data, error: loadError } = await supabase.from("asno_companions")
      .select("user_id, adoption_status, color, outfit, display_name, hibernating, food_level, water_level, care_points, form_stage, last_fed_at, last_watered_at")
      .eq("user_id", userId).maybeSingle();
    if (loadError) {
      setError("ASNO is temporarily unavailable. Please try again later.");
      setLoading(false);
      return;
    }
    const next = data as AsnoRecord | null;
    setRecord(next);
    if (next?.adoption_status === "adopted") {
      setSelectedColour(next.color);
      setSelectedOutfit(next.outfit);
      setDisplayName(next.display_name || "");
    }
    setLoading(false);
  }, [userId]);

  useEffect(() => { void loadRecord(); }, [loadRecord]);

  // Read the account-owned rest timer so sleep and wake state stays consistent across devices.
  useEffect(() => {
    if (record?.adoption_status !== "adopted") return;
    let active = true;
    const refresh = async () => {
      const { data, error: restError } = await supabase.from("asno_world_state")
        .select("last_rest_started_at, rest_completes_at, energy").eq("user_id", userId).maybeSingle();
      if (!active || restError) return;
      setRestState(data ? {
        last_rest_started_at: data.last_rest_started_at,
        rest_completes_at: data.rest_completes_at,
        energy: Number(data.energy ?? 100)
      } : null);
    };
    void refresh();
    const interval = window.setInterval(() => void refresh(), 8000);
    return () => { active = false; window.clearInterval(interval); };
  }, [record?.adoption_status, userId]);

  useEffect(() => {
    if (!sleeping) return;
    const timer = window.setInterval(() => setRestClock(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [sleeping]);
  useEffect(() => {
    if (record?.adoption_status !== "adopted") return;
    let active = true;
    void supabase.from("asno_world_state").select("eye_color, accessory").eq("user_id", userId).maybeSingle()
      .then(({ data }) => {
        if (!active || !data) return;
        const eyes: Record<string, string> = { violet: "#B9A4FF", blue: "#78C8FF", green: "#8FE0B6", amber: "#F5C66F", rose: "#F3A9C8", silver: "#D8E4F0" };
        setWorldAppearance({ eyeColour: eyes[data.eye_color] || eyes.violet, accessory: data.accessory || "none" });
      });
    return () => { active = false; };
  }, [record?.adoption_status, userId]);
  // ASNO follows a calm, repeating autonomous behaviour cycle. Blinking is handled independently by its GLSL renderer.
  useEffect(() => {
    if (record?.adoption_status !== "adopted") return;
    if (record.hibernating || sleeping) { setAnimation("sleep"); return; }
    const sequence = ["sit", "wave", "stand", "walk", "jump", "glide", "juggle", "bounce", "plane", "web", "dock", "nod"];
    let index = 0;
    let timer = 0;
    const advance = () => {
      setAnimation(sequence[index]);
      index = (index + 1) % sequence.length;
      timer = window.setTimeout(advance, ["plane","web","juggle","bounce"].includes(sequence[(index + sequence.length - 1) % sequence.length]) ? 3600 : 2600);
    };
    advance();
    return () => window.clearTimeout(timer);
  }, [record?.adoption_status, record?.hibernating, sleeping]);
  // Two-hour alternating care prompts are local UI reminders; care values remain stored by the existing Supabase care actions.
  useEffect(() => {
    if (record?.adoption_status !== "adopted" || record.hibernating) return;
    const key = "passogram:asno-care-reminder:v1:" + userId;
    const interval = 2 * 60 * 60 * 1000;
    let timer = 0;
    let nextKind: "food" | "water" = "food";
    let dueAt = Date.now() + interval;
    try {
      const saved = JSON.parse(localStorage.getItem(key) || "null") as { dueAt?: number; nextKind?: "food" | "water" } | null;
      if (saved?.nextKind === "food" || saved?.nextKind === "water") nextKind = saved.nextKind;
      if (typeof saved?.dueAt === "number") dueAt = saved.dueAt;
    } catch { /* Start a fresh reminder cycle if local reminder data is unavailable. */ }
    const schedule = () => {
      timer = window.setTimeout(() => {
        const reminder = nextKind;
        setCarePrompt(reminder);
        nextKind = reminder === "food" ? "water" : "food";
        dueAt = Date.now() + interval;
        try { localStorage.setItem(key, JSON.stringify({ dueAt, nextKind })); } catch { /* Reminder still works for this session. */ }
        schedule();
      }, Math.max(0, dueAt - Date.now()));
    };
    schedule();
    return () => window.clearTimeout(timer);
  }, [record?.adoption_status, record?.hibernating, userId]);

  useEffect(() => {
    if (!panelOpen && !fullOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") { setPanelOpen(false); setFullOpen(false); }
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [panelOpen, fullOpen]);

  async function saveAdoption() {
    setBusy(true);
    setError("");
    const { data, error: saveError } = await supabase.rpc("asno_adopt", {
      p_color: selectedColour,
      p_outfit: selectedOutfit,
      p_display_name: displayName.trim() || null
    }).single();
    if (saveError || !data) {
      console.error("ASNO adoption failed", saveError);
      setError(saveError?.code === "23505"
        ? "An ASNO choice already exists for this account. Refresh Passogram and try again."
        : "We couldn't save your ASNO yet. Please check your connection and try again.");
      setBusy(false);
      return;
    }
    setRecord(data as AsnoRecord);
    setSetupOpen(false);
    setNotice("Your ASNO has been adopted!");
    setBusy(false);
  }

  async function saveCustomization() {
    setBusy(true);
    setError("");
    const { data, error: saveError } = await supabase.from("asno_companions").update({
      color: selectedColour,
      outfit: selectedOutfit,
      display_name: displayName.trim() || null,
      updated_at: new Date().toISOString()
    }).eq("user_id", userId).eq("adoption_status", "adopted")
      .select("user_id, adoption_status, color, outfit, display_name, hibernating, food_level, water_level, care_points, form_stage, last_fed_at, last_watered_at").single();
    if (saveError || !data) {
      console.error("ASNO customization failed", saveError);
      setError("We couldn't save these changes. Please try again.");
    } else {
      setRecord(data as AsnoRecord);
      setSetupOpen(false);
      setNotice("Your ASNO customisation has been saved.");
    }
    setBusy(false);
  }

  async function declineAdoption() {
    setBusy(true);
    setError("");
    const { data, error: saveError } = await supabase.rpc("asno_decline").single();
    if (saveError || !data) {
      console.error("ASNO rejection failed", saveError);
      setError("We couldn't save your choice. Please try again.");
    } else {
      setRecord(data as AsnoRecord);
      setSetupOpen(false);
      setNotice("Your choice has been saved. You won't be asked to adopt ASNO again.");
    }
    setBusy(false);
  }

  async function updateCare(kind: "food" | "water" | "hibernate" | "wake") {
    if (!record) return;
    setBusy(true);
    setError("");
    setNotice("");
    if (kind === "wake") {
      const startedAt = restState?.last_rest_started_at ? Date.parse(restState.last_rest_started_at) : Date.now();
      const completesAt = restState?.rest_completes_at ? Date.parse(restState.rest_completes_at) : Date.now();
      const elapsed = Math.max(0, Math.min(6 * 60 * 60 * 1000, Date.now() - startedAt));
      const energy = Math.min(100, Math.max(5, Math.round(5 + (elapsed / (6 * 60 * 60 * 1000)) * 95)));
      const { error: wakeError } = await supabase.from("asno_world_state").upsert({
        user_id: userId, energy, last_rest_started_at: null, rest_completes_at: null
      }, { onConflict: "user_id" });
      if (wakeError) setError("ASNO couldn't wake just yet. Please try again.");
      else {
        setRestState(null);
        setRestClock(Date.now());
        setAnimation("wave");
        setNotice("ASNO is awake and happy to see you!");
      }
      setBusy(false);
      return;
    }
    if (kind === "hibernate") {
      const enteringHibernation = !record.hibernating;
      const { data, error: updateError } = await supabase.from("asno_companions").update({
        hibernating: enteringHibernation, updated_at: new Date().toISOString()
      }).eq("user_id", userId)
        .select("user_id, adoption_status, color, outfit, display_name, hibernating, food_level, water_level, care_points, form_stage, last_fed_at, last_watered_at").single();
      if (updateError || !data) {
        setError("We couldn't update ASNO's care status. Please try again.");
      } else {
        if (enteringHibernation) {
          const { error: pauseError } = await supabase.from("asno_world_state").upsert({
            user_id: userId, hibernation_started_at: new Date().toISOString()
          }, { onConflict: "user_id" });
          if (pauseError) setError("ASNO entered hibernation, but its rest timer couldn't be paused.");
        } else {
          const { data: worldData, error: worldError } = await supabase.from("asno_world_state")
            .select("hibernation_started_at, rest_completes_at").eq("user_id", userId).maybeSingle();
          if (!worldError && worldData) {
            const pausedAt = worldData.hibernation_started_at ? new Date(worldData.hibernation_started_at).getTime() : Date.now();
            const pausedFor = Math.max(0, Date.now() - pausedAt);
            const nextCompletion = worldData.rest_completes_at
              ? new Date(new Date(worldData.rest_completes_at).getTime() + pausedFor).toISOString()
              : null;
            const { error: resumeError } = await supabase.from("asno_world_state").update({
              hibernation_started_at: null, rest_completes_at: nextCompletion
            }).eq("user_id", userId);
            if (resumeError) setError("ASNO woke up, but its rest timer couldn't be resumed.");
          }
        }
        setRecord(data as AsnoRecord);
      }
      setBusy(false);
      return;
    }
    const { data, error: careError } = await supabase.rpc("asno_record_care", { p_kind: kind }).single();
    if (careError || !data) {
      setError("We couldn't update ASNO's care status. Please try again.");
    } else {
      const next = data as AsnoRecord;
      setRecord(next);
      if (kind === "food" || kind === "water") setCarePrompt(null);
      if (next.care_points > record.care_points) {
        const nextStage = getEvolution(next.care_points);
        setNotice(nextStage.id !== getEvolution(record.care_points).id
          ? "A wonderful milestone! ASNO evolved into " + nextStage.name + "!"
          : "ASNO loved that care. You earned 1 care point!");
        setCarePointPopup(true);
        window.setTimeout(() => setCarePointPopup(false), 1400);
      } else {
        setNotice("ASNO has already received this kind of care recently. Try again in a few hours.");
      }
    }
    setBusy(false);
  }

  function askAsno(event: FormEvent) {
    event.preventDefault();
    const question = askText.trim();
    if (!question) return;
    const normalized = question.toLowerCase();
    const response = normalized.includes("message") ? "Open Messages from the Passogram navigation to start a private conversation."
      : normalized.includes("profile") ? "Open My Page from the navigation dock to visit your profile."
      : normalized.includes("group") ? "Open Messages, then choose your Groups area to explore group conversations."
      : normalized.includes("spotlight") ? "Spotlights are available from the profile and creation tools."
      : normalized.includes("post") ? "Use the create button to make a new post, Reel or Moment."
      : "I'm still learning my Passogram map. Try asking me about messages, profiles, groups, posts or Spotlights.";
    setAnswer(response);
  }

  if (loading || !eligible) return null;
  if (record?.adoption_status === "declined") return null;

  const adopted = record?.adoption_status === "adopted";
  const colour = COLOURS.find(item => item.id === (record?.color || selectedColour)) || COLOURS[0];
  const outfit = record?.outfit || selectedOutfit;
  const evolution = getEvolution(record?.care_points ?? 0);
  const pointsToNext = Math.max(0, evolution.next - (record?.care_points ?? 0));
  const evolutionProgress = evolution.id === "legendary" ? 100 : Math.min(100, Math.max(0, ((record?.care_points ?? 0) - evolution.threshold) / (evolution.next - evolution.threshold) * 100));

  return <>
    {!adopted && !setupOpen && <div className="asno-adoption-backdrop" role="dialog" aria-modal="true" aria-labelledby="asno-adoption-title">
      <section className="asno-adoption-card">
        <div className="asno-new-label">NEW</div>
        <div className="asno-adoption-art"><AsnoCreature3D colour={COLOURS[0].value} outfit="none" stage="baby"/></div>
        <div className="asno-kicker">A NEW PASSOGRAM COMPANION</div>
        <h2 id="asno-adoption-title">Meet ASNO!</h2>
        <p>A little floating companion is waiting for you. Would you like to adopt your own ASNO?</p>
        <div className="asno-adoption-actions">
          <button type="button" className="asno-primary" onClick={() => setSetupOpen(true)}>Accept</button>
          <button type="button" className="asno-secondary" onClick={() => void declineAdoption()} disabled={busy}>{busy ? "Saving…" : "Reject"}</button>
        </div>
        {error && <p className="asno-error" role="alert">{error}</p>}
      </section>
    </div>}

    {setupOpen && <div className="asno-adoption-backdrop" role="dialog" aria-modal="true" aria-labelledby="asno-setup-title">
      <section className="asno-adoption-card asno-setup-card">
        <button type="button" className="asno-close" onClick={() => setSetupOpen(false)} aria-label="Close adoption setup"><X size={19}/></button>
        {!adopted && <div className="asno-new-label">NEW</div>}
        <div className="asno-adoption-art"><AsnoCreature3D colour={COLOURS.find(item => item.id === selectedColour)?.value || COLOURS[0].value} outfit={selectedOutfit} stage={evolution.id}/></div>
        <div className="asno-kicker">{adopted ? "PERSONALISE YOUR COMPANION" : "MAKE YOURS UNIQUE"}</div>
        <h2 id="asno-setup-title">{adopted ? "Customise ASNO" : "Customise your ASNO"}</h2>
        <p>Choose a colour, fitted gear and name. Your care points and evolution progress will stay exactly as they are.</p>
        <label className="asno-name-field"><span>Give your ASNO a name <small>(optional)</small></span><input value={displayName} onChange={event => setDisplayName(event.target.value.slice(0, 20))} maxLength={20} placeholder="e.g. Nova"/></label>
        <div className="asno-choice-section"><strong>Choose a colour</strong><div className="asno-colour-options">
          {COLOURS.map(item => <button key={item.id} type="button" className={selectedColour === item.id ? "selected" : ""} style={{ "--asno-swatch": item.value } as CSSProperties} onClick={() => setSelectedColour(item.id)} aria-label={item.name} aria-pressed={selectedColour === item.id}/>)}
        </div><div className="asno-choice-caption">{COLOURS.find(item => item.id === selectedColour)?.name}</div></div>
        <div className="asno-choice-section"><strong>Choose a dress code</strong><div className="asno-outfit-options">
          {OUTFITS.map(item => <button key={item.id} type="button" className={selectedOutfit === item.id ? "selected" : ""} onClick={() => setSelectedOutfit(item.id)} aria-pressed={selectedOutfit === item.id}><span>{item.name}</span><small>{item.detail}</small></button>)}
        </div></div>
        {error && <p className="asno-error" role="alert">{error}</p>}
        <button type="button" className="asno-primary asno-save-adoption" onClick={() => void (adopted ? saveCustomization() : saveAdoption())} disabled={busy}>{busy ? "Saving…" : adopted ? "Save changes" : "Adopt my ASNO"}</button>
      </section>
    </div>}

    {adopted && <button type="button" className={`asno-floating-trigger ${sleeping ? "asno-floating-sleeping" : ""} ${worldPoint ? "asno-world-roaming asno-world-" + worldMode : ""} ${["fly","glide","plane","web"].includes(animation) && !sleeping ? "asno-floating-fly" : ""} ${animation === "dock" ? "asno-floating-dock" : ""}`} aria-label={sleeping ? "Wake ASNO" : "Open ASNO companion"} style={sleeping ? { right: 12, top: "calc(env(safe-area-inset-top, 0px) + 82px)", left: "auto", bottom: "auto", transform: "none" } : worldPoint ? { left: worldPoint.x, top: worldPoint.y, right: "auto", bottom: "auto", transform: "translate(-50%, -100%)" } : { transform: `translate3d(${position.x}px, ${position.y}px, 0)` }} onPointerDown={(event: ReactPointerEvent<HTMLButtonElement>) => { if (sleeping) return; dragRef.current = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, originX: position.x, originY: position.y }; draggedRef.current = false; event.currentTarget.setPointerCapture(event.pointerId); }} onPointerMove={(event: ReactPointerEvent<HTMLButtonElement>) => { const drag = dragRef.current; if (!drag || drag.pointerId !== event.pointerId) return; const dx = event.clientX - drag.startX, dy = event.clientY - drag.startY; if (Math.abs(dx) + Math.abs(dy) > 5) draggedRef.current = true; if (!draggedRef.current) return; const x = Math.max(-window.innerWidth + 58, Math.min(0, drag.originX + dx)); const y = Math.max(0, Math.min(window.innerHeight - 62, drag.originY + dy)); setPosition({ x, y }); }} onPointerUp={(event: ReactPointerEvent<HTMLButtonElement>) => { if (dragRef.current?.pointerId === event.pointerId) { dragRef.current = null; try { localStorage.setItem("passogram:asno-position:v1", JSON.stringify(position)); } catch { /* Position remains available for this session. */ } }}} onClick={() => { if (sleeping) { void updateCare("wake"); return; } if (draggedRef.current) { draggedRef.current = false; try { localStorage.setItem("passogram:asno-position:v1", JSON.stringify(position)); } catch { /* Optional position persistence. */ } return; } setFullOpen(true); }}>
      <AsnoCreature3D colour={colour.value} outfit={outfit} sleepy={sleeping || Boolean(record?.hibernating)} small stage={evolution.id} action={sleeping || record?.hibernating ? "sleep" : animation} need={carePrompt} eyeColour={worldAppearance.eyeColour} accessory={worldAppearance.accessory}/>
      {record?.hibernating && <span className="asno-sleep-indicator">zZ</span>}
      {carePointPopup && <span className="asno-care-point-pop" aria-hidden="true">+1</span>}
    </button>}
    {adopted && carePrompt && <div className="asno-care-toast" role="status" aria-live="polite">
      <span className="asno-care-toast-label">ASNO</span>
      <p>{carePrompt === "food" ? "I'm getting hungry. Could I have something to eat?" : "I'm getting thirsty. Could I have some water?"}</p>
      <div><button type="button" onClick={() => setPanelOpen(true)}>Open care</button><button type="button" className="asno-care-dismiss" aria-label="Dismiss reminder" onClick={() => setCarePrompt(null)}>×</button></div>
    </div>}


    {adopted && panelOpen && <div className="asno-panel-backdrop" onClick={() => setPanelOpen(false)}>
      <section className="asno-panel" ref={panelRef} role="dialog" aria-modal="true" aria-label="ASNO companion" onClick={event => event.stopPropagation()}>
        <header><div><span className="asno-kicker">YOUR COMPANION</span><h2>{record?.display_name || "ASNO"}</h2></div><button type="button" onClick={() => setPanelOpen(false)} aria-label="Close ASNO"><X size={19}/></button></header>
        <div className="asno-panel-creature"><AsnoCreature3D colour={colour.value} outfit={outfit} sleepy={Boolean(record?.hibernating)} stage={evolution.id} action={animation} eyeColour={worldAppearance.eyeColour} accessory={worldAppearance.accessory}/><strong>{record?.hibernating ? "Hibernating" : "Happy to see you"}</strong><small>{evolution.name} form</small></div>
        <div className="asno-status-bars">
          <div><span>Food</span><strong>{record?.food_level ?? 100}%</strong><i><b style={{ width: (record?.food_level ?? 100) + "%" }}/></i></div>
          <div><span>Water</span><strong>{record?.water_level ?? 100}%</strong><i><b className="water" style={{ width: (record?.water_level ?? 100) + "%" }}/></i></div>
        </div>
        <div className="asno-evolution-progress">
          <div className="asno-evolution-heading"><span>Evolution progress</span><strong>{evolution.name}</strong></div>
          <div className="asno-evolution-track"><i style={{ width: evolutionProgress + "%" }}/></div>
          <small>{evolution.id === "legendary" ? "Legendary stage reached!" : pointsToNext + " more care points to " + EVOLUTION_STAGES[EVOLUTION_STAGES.findIndex(item => item.id === evolution.id) + 1].name}</small>
        </div>
        <div className="asno-action-grid">
          <button type="button" onClick={() => void updateCare("food")} disabled={busy || record?.hibernating}><Utensils size={18}/>Feed</button>
          <button type="button" onClick={() => void updateCare("water")} disabled={busy || record?.hibernating}><Droplets size={18}/>Give water</button>
          <button type="button" onClick={() => void updateCare("hibernate")} disabled={busy}><Moon size={18}/>{record?.hibernating ? "Wake up" : "Hibernate"}</button>
          <button type="button" onClick={() => { setSelectedColour(record?.color || "royal-purple"); setSelectedOutfit(record?.outfit || "none"); setDisplayName(record?.display_name || ""); setSetupOpen(true); }}><Sparkles size={18}/>Customise ASNO</button>
          <button type="button" onClick={() => setFullOpen(true)}><Sparkles size={18}/>ASNO world</button>
        </div>
        <form className="asno-ask-form" onSubmit={askAsno}><label htmlFor="asno-question">Ask ASNO about Passogram</label><div><input id="asno-question" value={askText} onChange={event => setAskText(event.target.value)} placeholder="Try “How do I message?”"/><button type="submit" aria-label="Ask ASNO"><ChevronRight size={19}/></button></div></form>
        {answer && <p className="asno-answer" aria-live="polite">{answer}</p>}
        {notice && <p className="asno-success" role="status">{notice}</p>}
        {error && <p className="asno-error" role="alert">{error}</p>}
        <button type="button" className="asno-expand-button" onClick={() => setFullOpen(true)}>Open full ASNO screen <ChevronRight size={16}/></button>
      </section>
    </div>}
    {adopted && fullOpen && <AsnoLivingWorld userId={userId} record={record!} onCare={updateCare} onCustomize={() => { setFullOpen(false); setSelectedColour(record?.color || "mint-green"); setSelectedOutfit(record?.outfit || "none"); setDisplayName(record?.display_name || ""); setSetupOpen(true); }} onClose={() => setFullOpen(false)} onAppearanceChange={handleWorldAppearanceChange} />}
  </>;
}
