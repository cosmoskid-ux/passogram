import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowLeft, Bath, BedDouble, Compass, Footprints, Heart, Map, Moon, Sparkles, Star, Utensils, Droplets, Trophy, WandSparkles } from "lucide-react";
import { supabase } from "./lib/supabase";
import { AsnoCreature3D } from "./AsnoCreature3D";
import type { CSSProperties } from "react";

type Companion = { user_id: string; color: string; outfit: string; display_name: string | null; hibernating: boolean; food_level: number; water_level: number; care_points: number; form_stage: string; };
type Discovery = { id: string; name: string; environment: string; found_at: string; };
type Milestone = { id: string; title: string; detail: string; achieved_at: string; };
type WorldState = { user_id: string; cleanliness: number; energy: number; happiness: number; eye_color: string; accessory: string; personality: string; active_environment: string; unlocked_environments: string[]; discoveries: Discovery[]; milestones: Milestone[]; exploration_mode: "direct" | "autonomous"; last_rest_started_at: string | null; rest_completes_at: string | null; hibernation_started_at: string | null; };
type Props = { userId: string; record: Companion; carePointPopup: boolean; onCare: (kind: "food" | "water" | "hibernate" | "wake") => Promise<void>; onCustomize: () => void; onClose: () => void; onAppearanceChange: (eyeColour: string, accessory: string) => void; };

const ENVIRONMENTS = [
  { id: "garden", name: "Whispering Garden", stage: "baby", detail: "ASNO's peaceful first home", icon: "🌿" },
  { id: "forest", name: "Mosslight Forest", stage: "young", detail: "Quiet paths and hidden plants", icon: "🌳" },
  { id: "lakeside", name: "Moonwater Lake", stage: "advanced", detail: "Water reflections and tiny creatures", icon: "💧" },
  { id: "sky-sanctuary", name: "Cloudtop Sanctuary", stage: "rare", detail: "Floating islands and high paths", icon: "☁️" },
  { id: "crystal-valley", name: "Crystal Valley", stage: "legendary", detail: "A rare place filled with discoveries", icon: "💎" }
] as const;
const STAGES = ["baby", "young", "advanced", "rare", "legendary"];
const FOODS = ["Apple slices", "Blueberries", "Warm porridge", "Sweet pear"];
const DISCOVERIES = ["A moonlit feather", "A tiny glowing seed", "A smooth river stone", "A curious little beetle", "A fallen star charm", "A hidden flower"];
const EYES: Record<string, string> = { violet: "#B9A4FF", blue: "#78C8FF", green: "#8FE0B6", amber: "#F5C66F", rose: "#F3A9C8", silver: "#D8E4F0" };
const defaults = (userId: string): WorldState => ({ user_id: userId, cleanliness: 100, energy: 100, happiness: 100, eye_color: "violet", accessory: "none", personality: "curious", active_environment: "garden", unlocked_environments: ["garden"], discoveries: [], milestones: [], exploration_mode: "direct", last_rest_started_at: null, rest_completes_at: null, hibernation_started_at: null });

export function AsnoLivingWorld({ userId, record, carePointPopup, onCare, onCustomize, onClose, onAppearanceChange }: Props) {
  const [world, setWorld] = useState<WorldState>(() => defaults(userId));
  const [screen, setScreen] = useState<"home" | "care" | "customize" | "evolution" | "activities" | "world" | "memories">("home");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [animation, setAnimation] = useState("idle");
  const [selectedFood, setSelectedFood] = useState(FOODS[0]);
  const [selectedDrink, setSelectedDrink] = useState("Fresh water");
  const [clock, setClock] = useState(Date.now());

  const persist = useCallback(async (next: WorldState) => {
    setSaving(true);
    const { error } = await supabase.from("asno_world_state").upsert(next, { onConflict: "user_id" });
    if (error) { console.error("ASNO world save failed", error); setMessage("That change couldn't be saved. Please try again."); }
    else { setWorld(next); onAppearanceChange(EYES[next.eye_color] || EYES.violet, next.accessory); setMessage("Saved to ASNO's world."); }
    setSaving(false);
  }, [onAppearanceChange]);

  useEffect(() => {
    let active = true;
    const load = async () => {
      const { data, error } = await supabase.from("asno_world_state").select("*").eq("user_id", userId).maybeSingle();
      if (!active) return;
      if (error) { setMessage("ASNO's world could not be loaded right now."); setLoading(false); return; }
      let next = data ? ({ ...defaults(userId), ...data } as WorldState) : defaults(userId);
      const stageIndex = Math.max(0, STAGES.indexOf(record.form_stage));
      const available = ENVIRONMENTS.slice(0, stageIndex + 1).map(item => item.id);
      const unlocked = Array.from(new Set([...next.unlocked_environments, ...available]));
      const stageMilestoneId = "evolution-" + record.form_stage;
      if (!next.milestones.some(item => item.id === stageMilestoneId)) {
        next = { ...next, milestones: [...next.milestones, {
          id: stageMilestoneId,
          title: record.form_stage[0].toUpperCase() + record.form_stage.slice(1) + " stage",
          detail: "ASNO reached a new evolution milestone.",
          achieved_at: new Date().toISOString()
        }] };
      }
      next = { ...next, unlocked_environments: unlocked, active_environment: unlocked.includes(next.active_environment) ? next.active_environment : "garden" };
      if (next.rest_completes_at && new Date(next.rest_completes_at).getTime() <= Date.now()) next = { ...next, energy: 100, last_rest_started_at: null, rest_completes_at: null };
      if (!data || JSON.stringify(next) !== JSON.stringify({ ...defaults(userId), ...data })) {
        const { error: saveError } = await supabase.from("asno_world_state").upsert(next, { onConflict: "user_id" });
        if (saveError) console.error("ASNO world initialization failed", saveError);
      }
      if (active) { setWorld(next); setLoading(false); }
    };
    void load();
    return () => { active = false; };
  }, [userId, record.form_stage]);

  useEffect(() => {
    let active = true;
    void supabase.from("asno_world_state").select("*").eq("user_id", userId).maybeSingle()
      .then(({ data, error }) => {
        if (!active || error || !data) return;
        setWorld({ ...defaults(userId), ...data } as WorldState);
      });
    return () => { active = false; };
  }, [record.hibernating, userId]);

  useEffect(() => {
    if (!world.rest_completes_at || record.hibernating) return;
    const timer = window.setInterval(() => setClock(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [world.rest_completes_at, record.hibernating]);

  const stageIndex = Math.max(0, STAGES.indexOf(record.form_stage));
  const evolution = useMemo(() => {
    const thresholds = [0, 100, 300, 600, 1000];
    const nextThreshold = thresholds[Math.min(4, stageIndex + 1)];
    const progress = stageIndex === 4 ? 100 : Math.min(100, Math.max(0, ((record.care_points - thresholds[stageIndex]) / (nextThreshold - thresholds[stageIndex])) * 100));
    return { progress, next: nextThreshold - record.care_points };
  }, [record.care_points, stageIndex]);
  const remaining = world.rest_completes_at ? Math.max(0, new Date(world.rest_completes_at).getTime() - clock) : 0;
  const resting = remaining > 0;
  useEffect(() => {
    if (!world.rest_completes_at || record.hibernating || remaining > 0 || world.energy === 100) return;
    void persist({ ...world, energy: 100, last_rest_started_at: null, rest_completes_at: null });
  }, [world.rest_completes_at, remaining, world.energy, world, persist, record.hibernating]);
  const restLabel = Math.floor(remaining / 3600000) + "h " + Math.floor((remaining % 3600000) / 60000) + "m";
  const place = ENVIRONMENTS.find(item => item.id === world.active_environment) || ENVIRONMENTS[0];
  const creature = <AsnoCreature3D colour={record.color} outfit={record.outfit} stage={record.form_stage} sleepy={record.hibernating || resting} eyeColour={EYES[world.eye_color] || EYES.violet} accessory={world.accessory} action={animation}/>;
  const change = (patch: Partial<WorldState>) => void persist({ ...world, ...patch });

  const wakeAsno = async () => {
    await onCare("wake");
    const { data, error } = await supabase.from("asno_world_state").select("*").eq("user_id", userId).maybeSingle();
    if (!error && data) {
      setWorld({ ...defaults(userId), ...data } as WorldState);
      if (!data.rest_completes_at) setAnimation("wave");
    }
  };

  const bathe = () => {
    if (record.hibernating || saving) return;
    setAnimation("bath");
    void persist({ ...world, cleanliness: 100, happiness: Math.min(100, world.happiness + 8) });
    setMessage("Bath time! ASNO is fresh and happy.");
  };
  const sleep = () => {
    if (record.hibernating || saving || resting) return;
    setAnimation("sleep");
    const started = new Date().toISOString();
    const completes = new Date(Date.now() + 6 * 60 * 60 * 1000).toISOString();
    void persist({ ...world, energy: 5, last_rest_started_at: started, rest_completes_at: completes });
    setMessage("ASNO is settling in for a restful sleep. Rest continues while Passogram is closed.");
  };
  const discover = (environment: string) => {
    if (record.hibernating || saving) return;
    setAnimation("discover");
    const name = DISCOVERIES[(world.discoveries.length * 3 + clock) % DISCOVERIES.length];
    const item = { id: String(clock), name, environment, found_at: new Date().toISOString() };
    const hasMilestone = world.milestones.some(item => item.id === "first-discovery");
    const milestones = hasMilestone ? world.milestones : [...world.milestones, { id: "first-discovery", title: "First discovery", detail: "ASNO found something special while exploring.", achieved_at: new Date().toISOString() }];
    void persist({ ...world, discoveries: [item, ...world.discoveries], happiness: Math.min(100, world.happiness + 4), milestones });
    setMessage("ASNO discovered " + name + "!");
  };
  const explore = () => {
    if (record.hibernating || saving) return;
    setAnimation("walk");
    const unlocked = ENVIRONMENTS.filter(item => world.unlocked_environments.includes(item.id));
    const target = unlocked[Math.floor(Math.random() * unlocked.length)] || ENVIRONMENTS[0];
    const name = DISCOVERIES[(world.discoveries.length * 3 + clock) % DISCOVERIES.length];
    const item = { id: String(clock), name, environment: target.id, found_at: new Date().toISOString() };
    const hasMilestone = world.milestones.some(item => item.id === "first-discovery");
    const milestones = hasMilestone ? world.milestones : [...world.milestones, { id: "first-discovery", title: "First discovery", detail: "ASNO found something special while exploring.", achieved_at: new Date().toISOString() }];
    void persist({ ...world, active_environment: target.id, discoveries: [item, ...world.discoveries], happiness: Math.min(100, world.happiness + 4), milestones });
    setMessage("ASNO explored " + target.name + " and discovered " + name + "!");
  };

  if (loading) return <div className="asno-world-loading">Preparing ASNO's world…</div>;

  return <div className="asno-living-world" role="dialog" aria-modal="true" aria-label="ASNO living world">
    <header className="asno-world-header">
      <button type="button" onClick={screen === "home" ? onClose : () => setScreen("home")} aria-label={screen === "home" ? "Close ASNO world" : "Back to ASNO home"}><ArrowLeft size={19}/></button>
      <div><span>ASNO'S WORLD</span><strong>{screen === "home" ? place.name : screen[0].toUpperCase() + screen.slice(1)}</strong></div>
      <span className="asno-world-stage">{record.form_stage}</span>
    </header>
    {resting && !record.hibernating && <button type="button" className="asno-world-sleep-wake" aria-label="Wake ASNO" onClick={() => void wakeAsno()}>{creature}<span>Tap to wake</span></button>}
    {carePointPopup && <span className="asno-care-point-pop asno-world-care-point-pop" aria-hidden="true">+1</span>}
    {screen === "home" && <main className="asno-world-home">
      <div className="asno-world-scene" data-environment={place.id}><span className="asno-world-scenery">{place.icon}</span>{creature}<div className="asno-world-place"><strong>{place.name}</strong><small>{place.detail}</small></div></div>
      <div className="asno-world-home-status"><span>{record.display_name || "ASNO"}</span><span>{record.hibernating ? "Hibernating" : resting ? "Sleeping · " + restLabel : "Curious and ready"}</span></div>
      <div className="asno-world-evolution"><div><strong>{record.care_points} care points</strong><span>{stageIndex === 4 ? "All stages reached" : Math.max(0, evolution.next) + " points to next stage"}</span></div><i><b style={{ width: evolution.progress + "%" }}/></i></div>
      <div className="asno-world-nav">
        <button onClick={() => setScreen("care")}><Heart/><span>Care</span></button>
        <button onClick={() => setScreen("customize")}><WandSparkles/><span>Customize</span></button>
        <button onClick={() => setScreen("evolution")}><Sparkles/><span>Evolution</span></button>
        <button onClick={() => setScreen("activities")}><Compass/><span>Activities</span></button>
      </div>
      <button className="asno-world-map-link" onClick={() => setScreen("world")}><Map size={17}/> Explore ASNO's world <ArrowLeft size={15}/></button>
    </main>}
    {screen === "care" && <main className="asno-world-section">
      <div className="asno-world-character-row">{creature}<div><strong>{record.display_name || "ASNO"}</strong><small>{record.hibernating ? "Hibernating" : "Needs gentle care"}</small></div></div>
      <div className="asno-world-meters">
        {([["Fullness", record.food_level], ["Hydration", record.water_level], ["Cleanliness", world.cleanliness], ["Energy", resting ? Math.min(100, world.energy + (1 - remaining / (6 * 3600000)) * (100 - world.energy)) : world.energy], ["Happiness", world.happiness]] as Array<[string, number]>).map(([label, value]) => <div key={label}><span>{label}</span><strong>{Math.round(value)}%</strong><i><b style={{ width: Math.max(0, Math.min(100, value)) + "%" }}/></i></div>)}
      </div>
      <section className="asno-world-options"><h3>Choose food</h3><div className="asno-world-chips">
        {FOODS.map(food => <button key={food} className={selectedFood === food ? "selected" : ""} onClick={() => setSelectedFood(food)}>{food}</button>)}
        {stageIndex >= 1 && <button className={selectedFood === "Honey berries" ? "selected" : ""} onClick={() => setSelectedFood("Honey berries")}>Honey berries · treat</button>}
        {stageIndex >= 2 && <button className={selectedFood === "Moonberry tart" ? "selected" : ""} onClick={() => setSelectedFood("Moonberry tart")}>Moonberry tart · treat</button>}
      </div></section>
      <section className="asno-world-options"><h3>Choose a drink</h3><div className="asno-world-chips">
        <button className={selectedDrink === "Fresh water" ? "selected" : ""} onClick={() => setSelectedDrink("Fresh water")}>Fresh water</button>
        {world.discoveries.length >= 1 && <button className={selectedDrink === "Berry juice" ? "selected" : ""} onClick={() => setSelectedDrink("Berry juice")}>Berry juice</button>}
        {stageIndex >= 2 && <button className={selectedDrink === "Fruit juice" ? "selected" : ""} onClick={() => setSelectedDrink("Fruit juice")}>Fruit juice</button>}
      </div></section>
      <div className="asno-world-care-actions">
        <button disabled={record.hibernating || saving} onClick={() => { setAnimation("eat"); onCare("food"); setMessage("ASNO is enjoying " + selectedFood + "."); }}><Utensils/>Feed ASNO<small>{selectedFood}</small></button>
        <button disabled={record.hibernating || saving} onClick={() => { setAnimation("drink"); onCare("water"); setMessage("ASNO is having " + selectedDrink + "."); }}><Droplets/>Give a drink<small>{selectedDrink}</small></button>
        <button disabled={record.hibernating || saving} onClick={bathe}><Bath/>Bath time<small>Gentle warm water</small></button>
        {resting
          ? <button disabled={saving || record.hibernating} onClick={() => void wakeAsno()}><BedDouble/>Wake ASNO<small>End the rest and wake ASNO</small></button>
          : <button disabled={record.hibernating || saving} onClick={sleep}><BedDouble/>Sleep<small>A peaceful six-hour rest</small></button>}
        <button disabled={saving} onClick={() => onCare("hibernate")}><Moon/>{record.hibernating ? "Wake from hibernation" : "Hibernate"}<small>Preserve ASNO's current state</small></button>
      </div>
      <p className="asno-world-note">Care changes are gentle. Hibernation preserves ASNO's state while you're away.</p>
    </main>}
    {screen === "customize" && <main className="asno-world-section">
      <div className="asno-world-preview">{creature}<strong>Live appearance preview</strong><small>ASNO keeps the same recognizable face and shape.</small></div>
      <button className="asno-world-primary" onClick={onCustomize}>Change fur colour, name and outfit</button>
      <section className="asno-world-options"><h3>Eye colour</h3><div className="asno-world-swatches">{Object.entries(EYES).map(([id, value]) => <button key={id} aria-label={id} aria-pressed={world.eye_color === id} style={{ "--asno-swatch": value } as CSSProperties} onClick={() => change({ eye_color: id })}/>)}</div></section>
      <section className="asno-world-options"><h3>Accessories</h3><div className="asno-world-chips">{["none","star","bow","leaf","halo","scarf"].map(id => <button key={id} className={world.accessory === id ? "selected" : ""} onClick={() => change({ accessory: id })}>{id === "none" ? "None" : id}</button>)}</div></section>
      <section className="asno-world-options"><h3>Personality</h3><div className="asno-world-chips">{["curious","gentle","playful","brave","calm"].map(id => <button key={id} className={world.personality === id ? "selected" : ""} onClick={() => change({ personality: id })}>{id}</button>)}</div></section>
      <section className="asno-world-options"><h3>Environment</h3><div className="asno-world-chips">{ENVIRONMENTS.filter(item => world.unlocked_environments.includes(item.id)).map(item => <button key={item.id} className={world.active_environment === item.id ? "selected" : ""} onClick={() => change({ active_environment: item.id })}>{item.name}</button>)}</div></section>
    </main>}
    {screen === "evolution" && <main className="asno-world-section">
      <div className="asno-world-preview">{creature}<strong>{record.form_stage[0].toUpperCase() + record.form_stage.slice(1)} ASNO</strong><small>Evolution keeps ASNO's original identity.</small></div>
      <div className="asno-world-evolution"><div><strong>{record.care_points} care points</strong><span>{stageIndex === 4 ? "All stages reached" : Math.max(0, evolution.next) + " points to next stage"}</span></div><i><b style={{ width: evolution.progress + "%" }}/></i></div>
      <div className="asno-world-stage-list">{ENVIRONMENTS.map((item, index) => <div key={item.id} className={index <= stageIndex ? "unlocked" : "locked"}><span>{index <= stageIndex ? "✦" : "🔒"}</span><div><strong>{STAGES[index][0].toUpperCase() + STAGES[index].slice(1)}</strong><small>{item.name}</small></div></div>)}</div>
      <button className="asno-world-secondary" onClick={() => setScreen("memories")}><Trophy/> ASNO Memories</button>
    </main>}
    {screen === "activities" && <main className="asno-world-section">
      <div className="asno-world-preview">{creature}<strong>What shall we discover?</strong><small>Choose a path or let ASNO explore independently.</small></div>
      <div className="asno-world-mode"><button className={world.exploration_mode === "direct" ? "selected" : ""} onClick={() => change({ exploration_mode: "direct" })}><Footprints/>Direct control</button><button className={world.exploration_mode === "autonomous" ? "selected" : ""} onClick={() => change({ exploration_mode: "autonomous" })}><Compass/>Autonomous</button></div>
      {world.exploration_mode === "direct" && <div className="asno-world-chips">{ENVIRONMENTS.filter(item => world.unlocked_environments.includes(item.id)).map(item => <button key={item.id} onClick={() => { change({ active_environment: item.id }); setMessage("ASNO is heading to " + item.name + "."); }}>{item.name}</button>)}</div>}
      <div className="asno-world-care-actions"><button disabled={record.hibernating || saving} onClick={explore}><Compass/>{world.exploration_mode === "autonomous" ? "Let ASNO explore" : "Explore this place"}<small>Find a new discovery</small></button><button disabled={record.hibernating || saving} onClick={() => discover(world.active_environment)}><Star/>Discover nearby<small>Look closely around ASNO</small></button><button onClick={() => setScreen("memories")}><Trophy/>Collection & Memories<small>{world.discoveries.length} discoveries saved</small></button></div>
    </main>}
    {screen === "world" && <main className="asno-world-section">
      <div className="asno-world-preview">{creature}<strong>Places ASNO knows</strong><small>Every unlocked place stays available.</small></div>
      <div className="asno-world-place-list">{ENVIRONMENTS.map(item => <button key={item.id} disabled={!world.unlocked_environments.includes(item.id)} className={world.active_environment === item.id ? "selected" : ""} onClick={() => change({ active_environment: item.id })}><span>{world.unlocked_environments.includes(item.id) ? item.icon : "🔒"}</span><div><strong>{item.name}</strong><small>{world.unlocked_environments.includes(item.id) ? item.detail : "Unlock at " + item.stage + " stage"}</small></div></button>)}</div>
    </main>}
    {screen === "memories" && <main className="asno-world-section">
      <div className="asno-world-preview"><Trophy size={38}/><strong>ASNO Memories</strong><small>Discoveries and milestones stay with ASNO.</small></div>
      <h3>Discoveries</h3>
      {world.discoveries.length ? world.discoveries.map(item => <div className="asno-world-memory" key={item.id}><Star/><div><strong>{item.name}</strong><small>{ENVIRONMENTS.find(place => place.id === item.environment)?.name || item.environment} · {new Date(item.found_at).toLocaleDateString()}</small></div></div>) : <p className="asno-world-note">ASNO's collection is waiting for its first discovery.</p>}
      <h3>Milestones</h3>
      {world.milestones.length ? world.milestones.map(item => <div className="asno-world-memory" key={item.id}><Sparkles/><div><strong>{item.title}</strong><small>{item.detail}</small></div></div>) : <p className="asno-world-note">Evolution and exploration milestones will appear here.</p>}
    </main>}
    {message && <p className="asno-world-message" role="status">{message}</p>}
    <footer className="asno-world-footer"><span>{saving ? "Saving…" : place.name}</span><span>{world.discoveries.length} discoveries</span></footer>
  </div>;
}
