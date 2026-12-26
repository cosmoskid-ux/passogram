import { useCallback, useEffect, useState } from "react";
import { Bell, MessageCircle, Heart, MessageSquare, UserPlus, AtSign, Users, Megaphone } from "lucide-react";
import { supabase } from "./lib/supabase";

type Preferences = {
  paused: boolean;
  messages: boolean;
  likes: boolean;
  comments: boolean;
  follows: boolean;
  mentions: boolean;
  groups: boolean;
  announcements: boolean;
};

const defaults: Preferences = {
  paused: false, messages: true, likes: true, comments: true,
  follows: true, mentions: true, groups: true, announcements: true
};

const categories = [
  { key: "messages", label: "Messages", description: "New private messages", Icon: MessageCircle },
  { key: "likes", label: "Likes", description: "When someone likes your content", Icon: Heart },
  { key: "comments", label: "Comments", description: "Comments on your posts", Icon: MessageSquare },
  { key: "follows", label: "New followers", description: "When someone follows you", Icon: UserPlus },
  { key: "mentions", label: "Mentions", description: "When someone mentions you", Icon: AtSign },
  { key: "groups", label: "Group activity", description: "Activity in your groups", Icon: Users },
  { key: "announcements", label: "Announcements", description: "Passogram news and updates", Icon: Megaphone }
] as const;

export function PushNotificationSettings() {
  const [preferences, setPreferences] = useState<Preferences>(defaults);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");

  useEffect(() => {
    let active = true;
    void (async () => {
      const { data: authData, error: authError } = await supabase.auth.getUser();
      if (authError) throw authError;
      const user = authData.user;
      if (!user) return;
      const { data, error: readError } = await supabase
        .from("push_notification_preferences")
        .select("paused,messages,likes,comments,follows,mentions,groups,announcements")
        .eq("user_id", user.id).maybeSingle();
      if (readError) throw readError;
      if (!active) return;
      if (data) setPreferences({ ...defaults, ...data });
      else {
        const { error: insertError } = await supabase.from("push_notification_preferences")
          .upsert({ user_id: user.id, ...defaults }, { onConflict: "user_id" });
        if (insertError) throw insertError;
      }
    })().catch(value => {
      if (active) setError(value instanceof Error ? value.message : "Notification preferences couldn't be loaded.");
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  const save = useCallback(async (next: Preferences) => {
    setPreferences(next);
    setSaving(true);
    setError("");
    setStatus("");
    try {
      const { data: authData, error: authError } = await supabase.auth.getUser();
      if (authError) throw authError;
      if (!authData.user) throw new Error("Please sign in again to update notification settings.");
      const { error: writeError } = await supabase.from("push_notification_preferences")
        .upsert({ user_id: authData.user.id, ...next }, { onConflict: "user_id" });
      if (writeError) throw writeError;
      setStatus("Notification preferences saved.");
    } catch (value) {
      setPreferences(preferences);
      setError(value instanceof Error ? value.message : "Your changes couldn't be saved.");
    } finally {
      setSaving(false);
    }
  }, [preferences]);

  const update = (key: keyof Preferences, value: boolean) => {
    void save({ ...preferences, [key]: value });
  };

  return (
    <div className="privacy-settings-card push-notification-settings">
      <div className="section-kicker">PUSH NOTIFICATIONS</div>
      <h2 className="appearance-section-title"><Bell size={18}/> Notification preferences</h2>
      <p className="appearance-intro">Choose which Passogram alerts you're happy to receive. These settings apply to every device signed into your account.</p>
      {loading ? <p className="privacy-status">Loading notification preferences…</p> : <>
        <label className="privacy-toggle-row push-pause-row">
          <span><strong>Pause All Notifications</strong><small>Temporarily pause every Passogram push notification. Your category choices will be kept.</small></span>
          <input type="checkbox" checked={preferences.paused} onChange={event => update("paused", event.target.checked)} disabled={saving}/>
        </label>
        <div className={preferences.paused ? "push-category-list is-paused" : "push-category-list"}>
          {categories.map(({ key, label, description, Icon }) => (
            <label className="privacy-toggle-row push-category-row" key={key}>
              <span className="push-category-icon"><Icon size={18}/></span>
              <span className="push-category-copy"><strong>{label}</strong><small>{description}</small></span>
              <input type="checkbox" checked={preferences[key]} onChange={event => update(key, event.target.checked)} disabled={saving || preferences.paused}/>
            </label>
          ))}
        </div>
      </>}
      {saving && <p className="privacy-status" role="status">Saving preferences…</p>}
      {status && !saving && <p className="privacy-status" role="status">{status}</p>}
      {error && <p className="privacy-error" role="alert">{error}</p>}
      <p className="push-settings-note">Android push delivery will be activated after the secure Firebase connection is configured.</p>
    </div>
  );
}
