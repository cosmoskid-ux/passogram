import { useCallback, useEffect, useId, useRef, useState } from "react";
import type { CSSProperties, FormEvent, PointerEvent as ReactPointerEvent } from "react";
import { ChevronRight, Droplets, Heart, History, Moon, Sparkles, Utensils, X } from "lucide-react";
import { supabase } from "./lib/supabase";
import "./asno-visuals.css";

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
  { id: "royal", name: "Royal", detail: "A little crown and cape" },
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

function AsnoCreature({ colour, outfit, sleepy = false, small = false, stage = "baby", action = "idle" }: { colour: string; outfit: string; sleepy?: boolean; small?: boolean; stage?: string; action?: string }) {
  const uid = "asno-" + useId().replace(/:/g, "");
  const evolution = getEvolution(EVOLUTION_STAGES.find(item => item.id === stage)?.threshold ?? 0);
  const level = evolution.id;
  return <svg className={`asno-creature asno-stage-${level} asno-action-${action} ${small ? "is-small" : ""}`} viewBox="0 0 180 180" role="img" aria-label={`ASNO, a fluffy ${level} stage companion`}>
    <defs>
      <radialGradient id={uid + "-fur"} cx="31%" cy="20%" r="83%">
        <stop offset="0" stopColor="#FFFDF6"/><stop offset=".28" stopColor="#F5E9D9"/><stop offset=".62" stopColor={colour} stopOpacity=".55"/><stop offset="1" stopColor="#8B829B"/>
      </radialGradient>
      <radialGradient id={uid + "-face"} cx="48%" cy="28%" r="78%">
        <stop offset="0" stopColor="#FFF9F2"/><stop offset=".65" stopColor="#EBDDD8"/><stop offset="1" stopColor="#B7A6B0"/>
      </radialGradient>
      <radialGradient id={uid + "-eye"} cx="30%" cy="22%" r="75%">
        <stop offset="0" stopColor="#FFFFFF"/><stop offset=".18" stopColor="#C9F8FF"/><stop offset=".55" stopColor="#55CDE9"/><stop offset="1" stopColor="#152D5C"/>
      </radialGradient>
      <linearGradient id={uid + "-metal"} x1="0" x2="1" y1="0" y2="1">
        <stop stopColor="#FFF0BC"/><stop offset=".3" stopColor="#D9B45F"/><stop offset=".65" stopColor="#8C642C"/><stop offset="1" stopColor="#F5D994"/>
      </linearGradient>
      <linearGradient id={uid + "-fabric"} x1="0" x2="1" y1="0" y2="1">
        <stop stopColor="#B7A5F2"/><stop offset=".48" stopColor="#6551A6"/><stop offset="1" stopColor="#282A55"/>
      </linearGradient>
      <radialGradient id={uid + "-core"} cx="30%" cy="22%" r="80%">
        <stop stopColor="#FFFCE9"/><stop offset=".3" stopColor="#FFE39A"/><stop offset=".72" stopColor="#D49A3C"/><stop offset="1" stopColor="#68401C"/>
      </radialGradient>
      <filter id={uid + "-soft-shadow"} x="-50%" y="-50%" width="200%" height="220%">
        <feGaussianBlur stdDeviation="5"/>
      </filter>
      <filter id={uid + "-fur-grain"} x="-10%" y="-10%" width="120%" height="120%">
        <feTurbulence type="fractalNoise" baseFrequency=".72" numOctaves="2" seed="8" result="noise"/>
        <feColorMatrix in="noise" type="saturate" values="0" result="mono"/>
        <feComponentTransfer><feFuncA type="table" tableValues="0 .11"/></feComponentTransfer>
        <feBlend in="SourceGraphic" mode="soft-light"/>
      </filter>
    </defs>

    <ellipse cx="90" cy="157" rx="48" ry="9" fill="#030615" opacity=".46" filter={`url(#${uid}-soft-shadow)`}/>
    <ellipse cx="90" cy="158" rx="39" ry="5" fill={colour} opacity=".22"/>

    {/* Soft feet and tiny hands, tucked naturally into the fluffy body. */}
    <ellipse cx="65" cy="145" rx="18" ry="10" fill="#D8C8C2" stroke="#F9F0E8" strokeWidth="2"/>
    <ellipse cx="115" cy="145" rx="18" ry="10" fill="#D8C8C2" stroke="#F9F0E8" strokeWidth="2"/>
    <path className="asno-arms" d="M47 111 Q24 111 29 132 Q35 142 53 129 M133 111 Q156 111 151 132 Q145 142 127 129" fill={`url(#${uid}-fur)`} stroke="#BCAEB8" strokeWidth="2"/>

    {/* Fluffy silhouette: overlapping tufts create a soft, dimensional coat. */}
    <path d="M90 20 C78 9 66 17 64 28 C49 18 36 29 40 43 C23 44 18 59 29 70 C17 82 23 98 36 103 C29 119 41 132 56 128 C63 145 80 148 90 137 C101 149 119 143 123 129 C140 134 153 120 145 105 C161 95 158 79 146 70 C157 55 146 40 132 42 C132 25 116 18 105 29 C101 17 95 14 90 20Z" fill={`url(#${uid}-fur)`} stroke="#FFF5E9" strokeWidth="2.5" filter={`url(#${uid}-fur-grain)`}/>
    <path d="M43 52 Q35 35 51 34 M62 30 Q57 18 72 23 M113 29 Q125 16 130 35 M141 55 Q155 52 148 67 M34 91 Q21 101 39 111 M141 103 Q157 112 139 121" fill="none" stroke="#FFFDF7" strokeWidth="4" strokeLinecap="round" opacity=".72"/>
    <path d="M48 118 Q58 132 67 126 M113 129 Q126 135 133 119 M29 75 Q21 85 34 91 M145 77 Q157 84 144 92" fill="none" stroke="#B9AAB2" strokeWidth="2.2" strokeLinecap="round" opacity=".48"/>

    {/* Face and soft skin shading. */}
    <ellipse cx="90" cy="83" rx="48" ry="42" fill={`url(#${uid}-face)`} opacity=".98"/>
    <ellipse cx="57" cy="100" rx="10" ry="6" fill="#E9A8AC" opacity=".27"/>
    <ellipse cx="123" cy="100" rx="10" ry="6" fill="#E9A8AC" opacity=".27"/>
    <path d="M55 61 Q68 49 79 57 M101 57 Q113 49 125 62" fill="none" stroke="#FFFFFF" strokeWidth="3" strokeLinecap="round" opacity=".7"/>

    {/* Big glossy eyes with layered reflections. */}
    <g className="asno-eyes"><ellipse cx="70" cy="82" rx="13" ry="17" fill="#25253C"/>
    <ellipse cx="110" cy="82" rx="13" ry="17" fill="#25253C"/>
    {sleepy
      ? <><path d="M57 83 Q70 93 83 83 M97 83 Q110 93 123 83" fill="none" stroke="#6ABBD5" strokeWidth="4" strokeLinecap="round"/></>
      : <><ellipse cx="70" cy="82" rx="10" ry="14" fill={`url(#${uid}-eye)`}/><ellipse cx="110" cy="82" rx="10" ry="14" fill={`url(#${uid}-eye)`}/><circle cx="66" cy="76" r="4" fill="#FFFFFF"/><circle cx="106" cy="76" r="4" fill="#FFFFFF"/><circle cx="75" cy="89" r="2" fill="#D9FBFF"/><circle cx="115" cy="89" r="2" fill="#D9FBFF"/></>}
    </g>
    <path d="M85 101 Q90 106 95 101" fill="none" stroke="#A77D83" strokeWidth="2.4" strokeLinecap="round"/>
    <ellipse cx="90" cy="96" rx="3.2" ry="2.2" fill="#D89AA2"/>

    {/* A fitted soft vest: shaped to the torso, with seams, piping and fabric folds. */}
    {outfit !== "none" && <g>
      <path d="M48 111 Q64 120 75 118 L90 127 L105 118 Q118 120 132 110 L126 137 Q110 151 90 149 Q69 151 54 137Z" fill={`url(#${uid}-fabric)`} stroke="#E7D9FF" strokeWidth="2"/>
      {/* Tailored shoulder guards, panel seams and waist hardware: fitted gear, never a neck wrap. */}
      <path d="M49 115 Q56 108 68 113 L72 122 Q60 126 51 122Z M131 115 Q124 108 112 113 L108 122 Q120 126 129 122Z" fill={`url(#${uid}-metal)`} stroke="#FFF0BE" strokeWidth="1.4"/>
      <path d="M59 139 Q90 148 121 139" fill="none" stroke="#EBD69A" strokeWidth="2.2"/>
      <path d="M70 124 L70 139 M110 124 L110 139" stroke="#D8C8FF" strokeWidth="1.5" opacity=".8"/>
      <rect x="82" y="139" width="16" height="6" rx="2.5" fill={`url(#${uid}-metal)`} stroke="#FFF0BE" strokeWidth=".8"/>
      <path d="M75 118 Q82 128 90 127 Q98 128 105 118 L101 145 Q90 151 79 145Z" fill="#342B65" opacity=".8"/>
      <path d="M53 128 Q65 139 76 137 M127 128 Q115 139 104 137" fill="none" stroke="#F1E8FF" strokeWidth="1.6" opacity=".72"/>
      <path d="M61 119 Q65 126 64 133 M119 119 Q115 126 116 133" fill="none" stroke="#D8C8FF" strokeWidth="1.4" opacity=".65"/>
      <path d="M87 128 L90 133 L93 128" fill="none" stroke="#F7E3A4" strokeWidth="2"/>
      <circle cx="90" cy="137" r="4.5" fill={`url(#${uid}-core)`} stroke="#FFF1C5" strokeWidth="1"/>
      {outfit === "royal" && <path d="M54 114 Q90 130 126 114 L137 145 Q112 161 90 155 Q68 161 43 145Z" fill="#6C3D91" stroke="#E6C6FF" strokeWidth="2" opacity=".88"/>}
      {outfit === "space-explorer" && <><path d="M54 120 Q90 134 126 120" fill="none" stroke="#E8F5FF" strokeWidth="3"/><circle cx="116" cy="132" r="5" fill="#7AE4F4" stroke="#FFFFFF" strokeWidth="1.2"/></>}
      {outfit === "futuristic" && <><path d="M58 123 L67 145 M122 123 L113 145" stroke="#D9F4FF" strokeWidth="2.4"/><path d="M82 143 L90 147 L98 143" fill="none" stroke="#D9F4FF" strokeWidth="2"/></>}
      {outfit === "casual" && <path d="M76 119 Q90 133 104 119" fill="none" stroke="#F2C4D9" strokeWidth="3" strokeLinecap="round"/>}
    </g>}

    {/* Integrated living energy core and progressively richer robotic features. */}
    <circle cx="90" cy="39" r={level === "baby" ? 7 : level === "young" ? 9 : 11} fill={`url(#${uid}-core)`} stroke={colour} strokeWidth="2.6"/>
    <circle cx="87" cy="36" r="2.5" fill="#FFFFFF" opacity=".95"/>
    <path d="M90 27 Q90 20 90 16" stroke="#E8C77C" strokeWidth="2" strokeLinecap="round"/>
    {level !== "baby" && <><path d="M43 69 Q32 58 38 48 M137 69 Q148 58 142 48" fill="none" stroke={`url(#${uid}-metal)`} strokeWidth="3.5" strokeLinecap="round"/><circle cx="38" cy="48" r="3" fill="#EBD28C"/><circle cx="142" cy="48" r="3" fill="#EBD28C"/></>}
    {(level === "advanced" || level === "rare" || level === "legendary") && <g fill="none" stroke={`url(#${uid}-metal)`} strokeWidth="2">
      <path d="M38 106 Q28 119 43 128 L51 121 M142 106 Q152 119 137 128 L129 121"/>
      <path d="M58 39 Q68 29 77 33 M122 39 Q112 29 103 33"/>
      <path d="M49 91 L43 98 M131 91 L137 98"/>
    </g>}
    {(level === "rare" || level === "legendary") && <g fill={`url(#${uid}-metal)`} stroke="#FFF0BE" strokeWidth="1">
      <path d="M46 43 L38 29 L55 35Z"/><path d="M134 43 L142 29 L125 35Z"/>
      <circle cx="46" cy="43" r="3"/><circle cx="134" cy="43" r="3"/>
    </g>}
    {level === "legendary" && <g fill="none" stroke="#E9C66E" opacity=".88">
      <path d="M90 7 L95 16 L90 25 L85 16Z" fill="#E9C66E" stroke="#FFF2C4"/>
      <circle cx="20" cy="83" r="2.5" fill="#E9C66E"/><circle cx="160" cy="83" r="2.5" fill="#E9C66E"/>
    </g>}
  </svg>;
}

export function AsnoCompanion({ userId }: { userId: string }) {
  const [record, setRecord] = useState<AsnoRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [eligible, setEligible] = useState(false);
  const [setupOpen, setSetupOpen] = useState(false);
  const [panelOpen, setPanelOpen] = useState(false);
  const [fullOpen, setFullOpen] = useState(false);
  const [selectedColour, setSelectedColour] = useState<string>("royal-purple");
  const [selectedOutfit, setSelectedOutfit] = useState<string>("none");
  const [displayName, setDisplayName] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [askText, setAskText] = useState("");
  const [answer, setAnswer] = useState("");
  const [animation, setAnimation] = useState("idle");
  const animationTimer = useRef<number | null>(null);
  const [position, setPosition] = useState(() => {
    try { const saved = JSON.parse(localStorage.getItem("passogram:asno-position:v1") || "{}"); return { x: Number(saved.x) || 0, y: Number(saved.y) || 0 }; }
    catch { return { x: 0, y: 0 }; }
  });
  const dragRef = useRef<{ pointerId: number; startX: number; startY: number; originX: number; originY: number } | null>(null);
  const draggedRef = useRef(false);
  const panelRef = useRef<HTMLDivElement>(null);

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
  useEffect(() => () => { if (animationTimer.current !== null) window.clearTimeout(animationTimer.current); }, []);
  const playAnimation = useCallback((next: string) => {
    if (animationTimer.current !== null) window.clearTimeout(animationTimer.current);
    setAnimation(next);
    if (next !== "idle") animationTimer.current = window.setTimeout(() => setAnimation("idle"), 2600);
  }, []);

  useEffect(() => {
    if (!panelOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") { setPanelOpen(false); setFullOpen(false); }
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [panelOpen]);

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
    const { error: saveError } = await supabase.from("asno_companions").insert({
      user_id: userId, adoption_status: "declined", color: "royal-purple", outfit: "none", display_name: null,
      updated_at: new Date().toISOString()
    });
    if (saveError) setError("We couldn't save your choice. Please try again.");
    else { setRecord({ user_id: userId, adoption_status: "declined", color: "royal-purple", outfit: "none", display_name: null, hibernating: false, food_level: 100, water_level: 100, care_points: 0, form_stage: "baby", last_fed_at: null, last_watered_at: null }); }
    setBusy(false);
  }

  async function updateCare(kind: "food" | "water" | "hibernate") {
    if (!record) return;
    setBusy(true);
    setError("");
    setNotice("");
    if (kind === "hibernate") {
      const { data, error: updateError } = await supabase.from("asno_companions").update({
        hibernating: !record.hibernating, updated_at: new Date().toISOString()
      }).eq("user_id", userId)
        .select("user_id, adoption_status, color, outfit, display_name, hibernating, food_level, water_level, care_points, form_stage, last_fed_at, last_watered_at").single();
      if (updateError || !data) setError("We couldn't update ASNO's care status. Please try again.");
      else setRecord(data as AsnoRecord);
      setBusy(false);
      return;
    }
    const { data, error: careError } = await supabase.rpc("asno_record_care", { p_kind: kind }).single();
    if (careError || !data) {
      setError("We couldn't update ASNO's care status. Please try again.");
    } else {
      const next = data as AsnoRecord;
      setRecord(next);
      if (next.care_points > record.care_points) {
        const nextStage = getEvolution(next.care_points);
        setNotice(nextStage.id !== getEvolution(record.care_points).id
          ? "A wonderful milestone! ASNO evolved into " + nextStage.name + "!"
          : "ASNO loved that care. You earned 1 care point!");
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
        <div className="asno-adoption-art"><AsnoCreature colour={COLOURS[0].value} outfit="none" stage="baby"/></div>
        <div className="asno-kicker">A NEW PASSOGRAM COMPANION</div>
        <h2 id="asno-adoption-title">Meet ASNO!</h2>
        <p>A little floating companion is waiting for you. Would you like to adopt your own ASNO?</p>
        <div className="asno-adoption-actions">
          <button type="button" className="asno-primary" onClick={() => setSetupOpen(true)}>Accept</button>
          <button type="button" className="asno-secondary" onClick={() => void declineAdoption()} disabled={busy}>Reject</button>
        </div>
        {error && <p className="asno-error" role="alert">{error}</p>}
      </section>
    </div>}

    {setupOpen && <div className="asno-adoption-backdrop" role="dialog" aria-modal="true" aria-labelledby="asno-setup-title">
      <section className="asno-adoption-card asno-setup-card">
        <button type="button" className="asno-close" onClick={() => setSetupOpen(false)} aria-label="Close adoption setup"><X size={19}/></button>
        {!adopted && <div className="asno-new-label">NEW</div>}
        <div className="asno-adoption-art"><AsnoCreature colour={COLOURS.find(item => item.id === selectedColour)?.value || COLOURS[0].value} outfit={selectedOutfit} stage={evolution.id}/></div>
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

    {adopted && <button type="button" className={`asno-floating-trigger ${animation === "fly" ? "asno-floating-fly" : ""}`} aria-label="Open ASNO companion" style={{ transform: `translate3d(${position.x}px, ${position.y}px, 0)` }} onPointerDown={(event: ReactPointerEvent<HTMLButtonElement>) => { dragRef.current = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, originX: position.x, originY: position.y }; draggedRef.current = false; event.currentTarget.setPointerCapture(event.pointerId); }} onPointerMove={(event: ReactPointerEvent<HTMLButtonElement>) => { const drag = dragRef.current; if (!drag || drag.pointerId !== event.pointerId) return; const dx = event.clientX - drag.startX, dy = event.clientY - drag.startY; if (Math.abs(dx) + Math.abs(dy) > 5) draggedRef.current = true; if (!draggedRef.current) return; const x = Math.max(-window.innerWidth + 58, Math.min(0, drag.originX + dx)); const y = Math.max(0, Math.min(window.innerHeight - 62, drag.originY + dy)); setPosition({ x, y }); }} onPointerUp={(event: ReactPointerEvent<HTMLButtonElement>) => { if (dragRef.current?.pointerId === event.pointerId) { dragRef.current = null; try { localStorage.setItem("passogram:asno-position:v1", JSON.stringify(position)); } catch { /* Position remains available for this session. */ } }}} onClick={() => { if (draggedRef.current) { draggedRef.current = false; try { localStorage.setItem("passogram:asno-position:v1", JSON.stringify(position)); } catch { /* Optional position persistence. */ } return; } setPanelOpen(value => !value); }}>
      <AsnoCreature colour={colour.value} outfit={outfit} sleepy={Boolean(record?.hibernating)} small stage={evolution.id} action={animation}/>
      {record?.hibernating && <span className="asno-sleep-indicator">zZ</span>}
    </button>}

    {adopted && panelOpen && <div className="asno-panel-backdrop" onClick={() => setPanelOpen(false)}>
      <section className="asno-panel" ref={panelRef} role="dialog" aria-modal="true" aria-label="ASNO companion" onClick={event => event.stopPropagation()}>
        <header><div><span className="asno-kicker">YOUR COMPANION</span><h2>{record?.display_name || "ASNO"}</h2></div><button type="button" onClick={() => setPanelOpen(false)} aria-label="Close ASNO"><X size={19}/></button></header>
        <div className="asno-panel-creature"><AsnoCreature colour={colour.value} outfit={outfit} sleepy={Boolean(record?.hibernating)} stage={evolution.id} action={animation}/><strong>{record?.hibernating ? "Hibernating" : "Happy to see you"}</strong><small>{evolution.name} form</small></div>
        <div className="asno-play-actions" aria-label="Play with ASNO">
          <button type="button" onClick={() => playAnimation("wave")}>👋 Wave</button>
          <button type="button" onClick={() => playAnimation("jump")}>↟ Jump</button>
          <button type="button" onClick={() => playAnimation("sit")}>Sit down</button>
          <button type="button" onClick={() => playAnimation("spin")}>⟳ Spin</button>
          <button type="button" onClick={() => playAnimation("nod")}>Nod</button>
          <button type="button" onClick={() => playAnimation("fly")}>✦ Fly</button>
        </div>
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
        <button type="button" className="asno-expand-button" onClick={() => setFullOpen(true)}>Open full ASNO screen <ChevronRight size={17}/></button>
      </section>
    </div>}

    {adopted && fullOpen && <div className="asno-fullscreen" role="dialog" aria-modal="true" aria-label="ASNO world">
      <header><button type="button" onClick={() => setFullOpen(false)}><X size={20}/> Close</button><span>ASNO WORLD</span><span>{record?.form_stage || "Baby"} form</span></header>
      <div className="asno-world-scene"><div className="asno-world-stars"/><AsnoCreature colour={colour.value} outfit={outfit} sleepy={Boolean(record?.hibernating)} stage={evolution.id} action={animation}/><h1>{record?.display_name || "ASNO"}</h1><p>{record?.hibernating ? "Resting safely in hibernation." : "Your little companion is ready to explore."}</p><div className="asno-world-stats"><span><Heart size={16}/> {record?.care_points ?? 0} care points</span><span><History size={16}/> {evolution.name} stage</span></div><div className="asno-world-evolution"><div><strong>Next evolution</strong><span>{evolution.id === "legendary" ? "Legendary achieved" : pointsToNext + " care points to the next stage"}</span></div><i><b style={{ width: evolutionProgress + "%" }}/></i></div></div>
      <div className="asno-world-actions"><button type="button" onClick={() => playAnimation("dream")}>✧ Dream</button><button type="button" onClick={() => playAnimation("wave")}>👋 Wave</button><button type="button" onClick={() => void updateCare("food")} disabled={busy || record?.hibernating}><Utensils/> Feed</button><button type="button" onClick={() => void updateCare("water")} disabled={busy || record?.hibernating}><Droplets/> Water</button><button type="button" onClick={() => void updateCare("hibernate")} disabled={busy}><Moon/> {record?.hibernating ? "Wake up" : "Hibernate"}</button></div>
      {error && <p className="asno-error" role="alert">{error}</p>}
    </div>}
  </>;
}
