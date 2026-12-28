import { useCallback, useEffect, useRef, useState } from "react";
import type { CSSProperties, FormEvent, PointerEvent as ReactPointerEvent } from "react";
import { ChevronRight, Droplets, Heart, History, Moon, Sparkles, Utensils, X } from "lucide-react";
import { supabase } from "./lib/supabase";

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

function AsnoCreature({ colour, outfit, sleepy = false, small = false }: { colour: string; outfit: string; sleepy?: boolean; small?: boolean }) {
  return <svg className={`asno-creature ${small ? "is-small" : ""}`} viewBox="0 0 120 120" role="img" aria-label="ASNO, a round floating alien companion">
    <defs>
      <radialGradient id="asno-body" cx="34%" cy="24%" r="76%">
        <stop offset="0%" stopColor="#FFFFFF" stopOpacity=".9"/>
        <stop offset="30%" stopColor={colour}/>
        <stop offset="100%" stopColor="#22264D"/>
      </radialGradient>
      <linearGradient id="asno-eye" x1="0" x2="1" y1="0" y2="1">
        <stop stopColor="#D7FFFF"/><stop offset=".55" stopColor="#62E2F5"/><stop offset="1" stopColor="#3272B8"/>
      </linearGradient>
    </defs>
    <ellipse cx="60" cy="106" rx="35" ry="6" fill={colour} opacity=".18"/>
    <path d="M26 78 Q9 79 12 94 Q20 101 35 88 M94 78 Q111 79 108 94 Q100 101 85 88" fill={colour} stroke="#C9D5FF" strokeOpacity=".55" strokeWidth="2.5" strokeLinecap="round"/>
    <ellipse cx="39" cy="99" rx="12" ry="6" fill={colour}/>
    <ellipse cx="81" cy="99" rx="12" ry="6" fill={colour}/>
    <circle cx="60" cy="57" r="46" fill="url(#asno-body)" stroke="#DCE5FF" strokeOpacity=".7" strokeWidth="2.5"/>
    <path d="M34 27 Q60 12 86 27" fill="none" stroke="#FFFFFF" strokeOpacity=".55" strokeWidth="3" strokeLinecap="round"/>
    {outfit === "royal" && <><path d="M38 19 L43 5 L55 15 L66 4 L77 18 L87 9 L84 29 L37 29Z" fill="#E8C76D" stroke="#FFF0B7" strokeWidth="2"/><circle cx="60" cy="18" r="3" fill="#8B78E6"/></>}
    {outfit === "space-explorer" && <path d="M22 61 Q60 87 98 61 L93 86 Q60 105 27 86Z" fill="#C6D7E9" fillOpacity=".85" stroke="#FFFFFF" strokeWidth="2"/>}
    {outfit === "futuristic" && <path d="M23 72 Q60 91 97 72 L92 92 Q60 108 28 92Z" fill="#AFC5D7" fillOpacity=".85" stroke="#F0F6FF" strokeWidth="2"/>}
    {outfit === "casual" && <path d="M24 75 Q60 92 96 75 L91 94 Q60 108 29 94Z" fill="#6D4FA8" stroke="#D7C9FF" strokeWidth="2"/>}
    <ellipse cx="43" cy="57" rx="12" ry="17" fill="#111A3B"/>
    <ellipse cx="77" cy="57" rx="12" ry="17" fill="#111A3B"/>
    {sleepy ? <><path d="M33 58 Q43 66 53 58 M67 58 Q77 66 87 58" fill="none" stroke="#A5F4FF" strokeWidth="3.5" strokeLinecap="round"/></> : <><ellipse cx="43" cy="57" rx="9" ry="13" fill="url(#asno-eye)"/><ellipse cx="77" cy="57" rx="9" ry="13" fill="url(#asno-eye)"/><circle cx="39" cy="51" r="3" fill="#FFFFFF"/><circle cx="73" cy="51" r="3" fill="#FFFFFF"/></>}
    <path d="M54 78 Q60 84 66 78" fill="none" stroke="#F0F2FF" strokeWidth="2.5" strokeLinecap="round"/>
    {outfit === "space-explorer" && <><circle cx="60" cy="91" r="4" fill="#5ADCF2"/><path d="M29 40 Q60 12 91 40" fill="none" stroke="#EAF6FF" strokeWidth="2" opacity=".8"/></>}
    {outfit === "futuristic" && <path d="M51 23 L60 15 L69 23" fill="none" stroke="#E8F7FF" strokeWidth="2.5" strokeLinecap="round"/>}
    <circle cx="60" cy="17" r="5" fill="#F4D77B" stroke="#FFF2C1" strokeWidth="1.5"/>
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
    const { data, error: saveError } = await supabase.from("asno_companions").upsert({
      user_id: userId, adoption_status: "adopted", color: selectedColour, outfit: selectedOutfit, display_name: displayName.trim() || null, adopted_at: new Date().toISOString(),
      hibernating: false, food_level: 100, water_level: 100, care_points: 0, form_stage: "baby",
      updated_at: new Date().toISOString()
    }, { onConflict: "user_id" }).select("user_id, adoption_status, color, outfit, display_name, hibernating, food_level, water_level, care_points, form_stage, last_fed_at, last_watered_at").single();
    if (saveError || !data) {
      setError("We couldn't save your ASNO yet. Please try again.");
      setBusy(false);
      return;
    }
    setRecord(data as AsnoRecord);
    setSetupOpen(false);
    setNotice("Your ASNO has been adopted!");
    setBusy(false);
  }

  async function declineAdoption() {
    setBusy(true);
    setError("");
    const { error: saveError } = await supabase.from("asno_companions").upsert({
      user_id: userId, adoption_status: "declined", color: "royal-purple", outfit: "none", display_name: null,
      updated_at: new Date().toISOString()
    }, { onConflict: "user_id" });
    if (saveError) setError("We couldn't save your choice. Please try again.");
    else { setRecord({ user_id: userId, adoption_status: "declined", color: "royal-purple", outfit: "none", display_name: null, hibernating: false, food_level: 100, water_level: 100, care_points: 0, form_stage: "baby", last_fed_at: null, last_watered_at: null }); }
    setBusy(false);
  }

  async function updateCare(kind: "food" | "water" | "hibernate") {
    if (!record) return;
    setBusy(true);
    setError("");
    const patch = kind === "food"
      ? { food_level: Math.min(100, record.food_level + 25), care_points: record.care_points + 1, last_fed_at: new Date().toISOString(), updated_at: new Date().toISOString() }
      : kind === "water"
        ? { water_level: Math.min(100, record.water_level + 25), care_points: record.care_points + 1, last_watered_at: new Date().toISOString(), updated_at: new Date().toISOString() }
        : { hibernating: !record.hibernating, updated_at: new Date().toISOString() };
    const { data, error: updateError } = await supabase.from("asno_companions").update(patch)
      .eq("user_id", userId).select("user_id, adoption_status, color, outfit, display_name, hibernating, food_level, water_level, care_points, form_stage, last_fed_at, last_watered_at").single();
    if (updateError || !data) setError("We couldn't update ASNO's care status. Please try again.");
    else setRecord(data as AsnoRecord);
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

  return <>
    {!adopted && !setupOpen && <div className="asno-adoption-backdrop" role="dialog" aria-modal="true" aria-labelledby="asno-adoption-title">
      <section className="asno-adoption-card">
        <div className="asno-new-label">NEW</div>
        <div className="asno-adoption-art"><AsnoCreature colour={COLOURS[0].value} outfit="none"/></div>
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
        <div className="asno-new-label">NEW</div>
        <div className="asno-adoption-art"><AsnoCreature colour={COLOURS.find(item => item.id === selectedColour)?.value || COLOURS[0].value} outfit={selectedOutfit}/></div>
        <div className="asno-kicker">MAKE YOURS UNIQUE</div>
        <h2 id="asno-setup-title">Customise your ASNO</h2>
        <p>Choose a colour and an outfit. You can change these as you discover more styles.</p>
        <label className="asno-name-field"><span>Give your ASNO a name <small>(optional)</small></span><input value={displayName} onChange={event => setDisplayName(event.target.value.slice(0, 20))} maxLength={20} placeholder="e.g. Nova"/></label>
        <div className="asno-choice-section"><strong>Choose a colour</strong><div className="asno-colour-options">
          {COLOURS.map(item => <button key={item.id} type="button" className={selectedColour === item.id ? "selected" : ""} style={{ "--asno-swatch": item.value } as CSSProperties} onClick={() => setSelectedColour(item.id)} aria-label={item.name} aria-pressed={selectedColour === item.id}/>)}
        </div><div className="asno-choice-caption">{COLOURS.find(item => item.id === selectedColour)?.name}</div></div>
        <div className="asno-choice-section"><strong>Choose a dress code</strong><div className="asno-outfit-options">
          {OUTFITS.map(item => <button key={item.id} type="button" className={selectedOutfit === item.id ? "selected" : ""} onClick={() => setSelectedOutfit(item.id)} aria-pressed={selectedOutfit === item.id}><span>{item.name}</span><small>{item.detail}</small></button>)}
        </div></div>
        {error && <p className="asno-error" role="alert">{error}</p>}
        <button type="button" className="asno-primary asno-save-adoption" onClick={() => void saveAdoption()} disabled={busy}>{busy ? "Saving…" : "Adopt my ASNO"}</button>
      </section>
    </div>}

    {adopted && <button type="button" className="asno-floating-trigger" aria-label="Open ASNO companion" style={{ transform: `translate3d(${position.x}px, ${position.y}px, 0)` }} onPointerDown={(event: ReactPointerEvent<HTMLButtonElement>) => { dragRef.current = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, originX: position.x, originY: position.y }; draggedRef.current = false; event.currentTarget.setPointerCapture(event.pointerId); }} onPointerMove={(event: ReactPointerEvent<HTMLButtonElement>) => { const drag = dragRef.current; if (!drag || drag.pointerId !== event.pointerId) return; const dx = event.clientX - drag.startX, dy = event.clientY - drag.startY; if (Math.abs(dx) + Math.abs(dy) > 5) draggedRef.current = true; if (!draggedRef.current) return; const x = Math.max(-window.innerWidth + 58, Math.min(0, drag.originX + dx)); const y = Math.max(0, Math.min(window.innerHeight - 62, drag.originY + dy)); setPosition({ x, y }); }} onPointerUp={(event: ReactPointerEvent<HTMLButtonElement>) => { if (dragRef.current?.pointerId === event.pointerId) { dragRef.current = null; try { localStorage.setItem("passogram:asno-position:v1", JSON.stringify(position)); } catch { /* Position remains available for this session. */ } }}} onClick={() => { if (draggedRef.current) { draggedRef.current = false; try { localStorage.setItem("passogram:asno-position:v1", JSON.stringify(position)); } catch { /* Optional position persistence. */ } return; } setPanelOpen(value => !value); }}>
      <AsnoCreature colour={colour.value} outfit={outfit} sleepy={Boolean(record?.hibernating)} small/>
      {record?.hibernating && <span className="asno-sleep-indicator">zZ</span>}
    </button>}

    {adopted && panelOpen && <div className="asno-panel-backdrop" onClick={() => setPanelOpen(false)}>
      <section className="asno-panel" ref={panelRef} role="dialog" aria-modal="true" aria-label="ASNO companion" onClick={event => event.stopPropagation()}>
        <header><div><span className="asno-kicker">YOUR COMPANION</span><h2>{record?.display_name || "ASNO"}</h2></div><button type="button" onClick={() => setPanelOpen(false)} aria-label="Close ASNO"><X size={19}/></button></header>
        <div className="asno-panel-creature"><AsnoCreature colour={colour.value} outfit={outfit} sleepy={Boolean(record?.hibernating)}/><strong>{record?.hibernating ? "Hibernating" : "Happy to see you"}</strong><small>{record?.form_stage || "baby"} form</small></div>
        <div className="asno-status-bars">
          <div><span>Food</span><strong>{record?.food_level ?? 100}%</strong><i><b style={{ width: (record?.food_level ?? 100) + "%" }}/></i></div>
          <div><span>Water</span><strong>{record?.water_level ?? 100}%</strong><i><b className="water" style={{ width: (record?.water_level ?? 100) + "%" }}/></i></div>
        </div>
        <div className="asno-action-grid">
          <button type="button" onClick={() => void updateCare("food")} disabled={busy || record?.hibernating}><Utensils size={18}/>Feed</button>
          <button type="button" onClick={() => void updateCare("water")} disabled={busy || record?.hibernating}><Droplets size={18}/>Give water</button>
          <button type="button" onClick={() => void updateCare("hibernate")} disabled={busy}><Moon size={18}/>{record?.hibernating ? "Wake up" : "Hibernate"}</button>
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
      <div className="asno-world-scene"><div className="asno-world-stars"/><AsnoCreature colour={colour.value} outfit={outfit} sleepy={Boolean(record?.hibernating)}/><h1>{record?.display_name || "ASNO"}</h1><p>{record?.hibernating ? "Resting safely in hibernation." : "Your little companion is ready to explore."}</p><div className="asno-world-stats"><span><Heart size={16}/> {record?.care_points ?? 0} care moments</span><span><History size={16}/> {record?.form_stage || "Baby"} stage</span></div></div>
      <div className="asno-world-actions"><button type="button" onClick={() => void updateCare("food")} disabled={busy || record?.hibernating}><Utensils/> Feed</button><button type="button" onClick={() => void updateCare("water")} disabled={busy || record?.hibernating}><Droplets/> Water</button><button type="button" onClick={() => void updateCare("hibernate")} disabled={busy}><Moon/> {record?.hibernating ? "Wake up" : "Hibernate"}</button></div>
      {error && <p className="asno-error" role="alert">{error}</p>}
    </div>}
  </>;
}
