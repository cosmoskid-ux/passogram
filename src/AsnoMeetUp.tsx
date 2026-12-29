import { useEffect, useState } from "react";
import { supabase } from "./lib/supabase";
import { AsnoCreature2D } from "./AsnoCreature2D";
import "./asno-meet-up.css";

type MeetUpAsno = {
  user_id: string;
  color: string;
  outfit: string;
  display_name: string | null;
  form_stage: string;
  eye_color: string;
  accessory: string;
};

const FUR_COLOURS: Record<string, string> = {
  "mint-green": "#9BE2C5",
  "royal-purple": "#8174DF",
  "ocean-blue": "#45BCE6",
  emerald: "#5DC49A",
  golden: "#DDBB67",
  rose: "#D889B1",
  silver: "#B8C6D8"
};

const EYE_COLOURS: Record<string, string> = {
  violet: "#B9A4FF",
  blue: "#77C9F4",
  green: "#80D6A7",
  amber: "#E6BD70",
  rose: "#E5A4C7",
  silver: "#C7D4E4"
};

export function AsnoMeetUp({ userId, peerId }: { userId: string; peerId: string }) {
  const [companions, setCompanions] = useState<MeetUpAsno[]>([]);
  const [pattern, setPattern] = useState(0);

  useEffect(() => {
    let active = true;
    let interval = 0;
    const refresh = async () => {
      if (document.visibilityState !== "visible") {
        if (active) setCompanions([]);
        return;
      }
      const { data, error } = await supabase.rpc("get_private_chat_asno_meet_up", {
        p_peer_user_id: peerId
      });
      if (!active) return;
      if (error) {
        console.warn("ASNO Meet Up status could not be refreshed:", error);
        setCompanions([]);
        return;
      }
      const next = Array.isArray(data) && data.length === 2 ? data as MeetUpAsno[] : [];
      setCompanions(current => {
        if (current.length === next.length && current.every((item, index) => item.user_id === next[index]?.user_id)) return current;
        return next;
      });
    };
    void refresh();
    interval = window.setInterval(() => { void refresh(); }, 5000);
    const onVisibility = () => { if (document.visibilityState === "visible") void refresh(); else setCompanions([]); };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      active = false;
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [userId, peerId]);

  useEffect(() => {
    if (companions.length === 2) setPattern(Math.floor(Math.random() * 4));
  }, [companions.length]);

  if (companions.length !== 2) return null;
  const own = companions.find(item => item.user_id === userId);
  const peer = companions.find(item => item.user_id === peerId);
  if (!own || !peer) return null;

  const renderAsno = (item: MeetUpAsno, side: "left" | "right") => (
    <div className={`asno-meet-up-creature asno-meet-up-${side}`} key={item.user_id}>
      <span className="asno-meet-up-trail" aria-hidden="true"/>
      <AsnoCreature2D
        colour={FUR_COLOURS[item.color] || FUR_COLOURS["royal-purple"]}
        outfit={item.outfit || "none"}
        stage={item.form_stage || "baby"}
        action="playful-flight"
        small
        eyeColour={EYE_COLOURS[item.eye_color] || EYE_COLOURS.violet}
        accessory={item.accessory || "none"}
      />
    </div>
  );

  return (
    <div className="asno-meet-up" data-pattern={pattern} aria-hidden="true">
      <div className="asno-meet-up-aura"/>
      <div className="asno-meet-up-particles">
        <i/><i/><i/><i/><i/><i/><i/><i/>
      </div>
      {renderAsno(own, "left")}
      {renderAsno(peer, "right")}
      <div className="asno-meet-up-stars"><i>✦</i><i>✧</i><i>✦</i><i>✧</i></div>
    </div>
  );
}
