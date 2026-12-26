import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.0";

type EventInput = { table?: string; id?: string };
type Recipient = { userId: string; category: string; title: string; body: string; avatar?: string | null; url: string };

const PROJECT_ID = "passogram";
const PUBLIC_API_KEY = "sb_publishable_0Inhuii6EtHS0QSqUIpHHw_ok-dG7FU";
const BASE_URL = "https://cosmoskid-ux.github.io/passogram/";
const encoder = new TextEncoder();
let cachedAccessToken: { value: string; expiresAt: number } | null = null;

function base64Url(value: string | Uint8Array) {
  const bytes = typeof value === "string" ? encoder.encode(value) : value;
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function categoryFor(type: string) {
  if (type === "follow") return "follows";
  if (type.includes("comment")) return "comments";
  if (type.includes("mention")) return "mentions";
  if (type === "announcement") return "announcements";
  if (type.includes("group")) return "groups";
  return "likes";
}

function activityText(type: string) {
  const labels: Record<string, string> = {
    follow: "started following you",
    post_like: "liked your post",
    reel_like: "liked your Reel",
    moment_like: "liked your Moment",
    spotlight_like: "liked your Spotlight",
    post_comment: "commented on your post",
    reel_comment: "commented on your Reel",
    moment_comment: "commented on your Moment",
    spotlight_comment: "replied to your Spotlight",
    post_repost: "reposted your post",
    reel_repost: "reposted your Reel",
    poll_votes_batch: "Your poll has new votes"
  };
  return labels[type] || "interacted with you on Passogram";
}

async function firebaseAccessToken(serviceAccount: Record<string, string>) {
  if (cachedAccessToken && cachedAccessToken.expiresAt > Date.now() + 60_000) return cachedAccessToken.value;
  const now = Math.floor(Date.now() / 1000);
  const header = base64Url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = base64Url(JSON.stringify({
    iss: serviceAccount.client_email,
    scope: "https://www.googleapis.com/auth/firebase.messaging",
    aud: "https://oauth2.googleapis.com/token",
    iat: now,
    exp: now + 3600
  }));
  const unsigned = header + "." + claims;
  const pem = serviceAccount.private_key.replace(/\\n/g, "\n");
  const binary = atob(pem.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g, ""));
  const keyBytes = Uint8Array.from(binary, character => character.charCodeAt(0));
  const key = await crypto.subtle.importKey(
    "pkcs8",
    keyBytes,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, encoder.encode(unsigned));
  const assertion = unsigned + "." + base64Url(new Uint8Array(signature));
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion
    })
  });
  const result = await response.json();
  if (!response.ok || !result.access_token) throw new Error("Firebase authentication failed.");
  cachedAccessToken = { value: result.access_token, expiresAt: Date.now() + Number(result.expires_in || 3600) * 1000 };
  return result.access_token as string;
}

async function deliver(
  admin: ReturnType<typeof createClient>,
  serviceAccount: Record<string, string>,
  recipient: Recipient,
  eventKey: string
) {
  const { data: preference } = await admin.from("push_notification_preferences")
    .select("paused,messages,likes,comments,follows,mentions,groups,announcements")
    .eq("user_id", recipient.userId).maybeSingle();
  if (preference?.paused || (preference && preference[recipient.category] === false)) return { skipped: true };

  const { data: devices, error: devicesError } = await admin.from("push_notification_devices")
    .select("id,fcm_token").eq("user_id", recipient.userId);
  if (devicesError) throw devicesError;
  if (!devices?.length) return { skipped: true };

  const { data: inserted, error: logError } = await admin.from("push_notification_deliveries")
    .insert({ event_key: eventKey, recipient_id: recipient.userId, category: recipient.category, status: "sending" })
    .select("event_key").maybeSingle();
  if (logError && logError.code !== "23505") throw logError;
  if (!inserted) return { duplicate: true };

  const accessToken = await firebaseAccessToken(serviceAccount);
  let sent = 0;
  const invalidTokens: string[] = [];
  for (const device of devices) {
    const response = await fetch(
      `https://fcm.googleapis.com/v1/projects/${PROJECT_ID}/messages:send`,
      {
        method: "POST",
        headers: { Authorization: "Bearer " + accessToken, "Content-Type": "application/json" },
        body: JSON.stringify({
          message: {
            token: device.fcm_token,
            data: {
              title: recipient.title,
              body: recipient.body,
              category: recipient.category,
              avatar: recipient.avatar || "",
              url: recipient.url,
              eventKey
            },
            webpush: {
              fcm_options: { link: recipient.url },
              notification: {
                title: recipient.title,
                body: recipient.body,
                icon: BASE_URL + "passogram-logo.jpg",
                badge: BASE_URL + "passogram-logo.jpg",
                ...(recipient.avatar ? { image: recipient.avatar } : {}),
                tag: eventKey,
                data: { url: recipient.url, category: recipient.category }
              }
            }
          }
        })
      }
    );
    const payload = await response.json().catch(() => ({}));
    if (response.ok) sent++;
    else if (JSON.stringify(payload).includes("UNREGISTERED") || JSON.stringify(payload).includes("registration-token-not-registered")) {
      invalidTokens.push(device.fcm_token);
    }
  }

  if (invalidTokens.length) {
    await admin.from("push_notification_devices").delete().in("fcm_token", invalidTokens);
  }
  await admin.from("push_notification_deliveries")
    .update({ status: sent > 0 ? "sent" : "failed", delivered_devices: sent })
    .eq("event_key", eventKey);
  return { sent, invalid: invalidTokens.length };
}

async function resolveRecipients(admin: ReturnType<typeof createClient>, table: string, id: string): Promise<Recipient[]> {
  if (table === "direct_messages") {
    const { data: message, error } = await admin.from("direct_messages")
      .select("id,sender_id,recipient_id,created_at").eq("id", id).maybeSingle();
    if (error) throw error;
    if (!message || message.sender_id === message.recipient_id) return [];
    const { data: sender } = await admin.from("profiles")
      .select("username,full_name,avatar_url").eq("id", message.sender_id).maybeSingle();
    const name = sender?.full_name || sender?.username || "Passogram member";
    return [{
      userId: message.recipient_id,
      category: "messages",
      title: name,
      body: "You have a new message.",
      avatar: sender?.avatar_url,
      url: BASE_URL + "?push=message&userId=" + encodeURIComponent(message.sender_id)
    }];
  }

  if (table === "passogram_group_messages") {
    const { data: message, error } = await admin.from("passogram_group_messages")
      .select("id,group_id,sender_id").eq("id", id).maybeSingle();
    if (error) throw error;
    if (!message) return [];
    const [{ data: members }, { data: group }, { data: sender }] = await Promise.all([
      admin.from("passogram_group_members").select("user_id").eq("group_id", message.group_id).neq("user_id", message.sender_id),
      admin.from("passogram_groups").select("name").eq("id", message.group_id).maybeSingle(),
      admin.from("profiles").select("full_name,username,avatar_url").eq("id", message.sender_id).maybeSingle()
    ]);
    const name = sender?.full_name || sender?.username || "Passogram member";
    return (members || []).map(member => ({
      userId: member.user_id,
      category: "groups",
      title: group?.name || "Passogram group",
      body: name + " sent a new group message.",
      avatar: sender?.avatar_url,
      url: BASE_URL + "?push=group&groupId=" + encodeURIComponent(message.group_id)
    }));
  }

  if (table === "notifications") {
    const { data: notification, error } = await admin.from("notifications")
      .select("id,recipient_id,actor_id,type,entity_type,entity_id,announcement_id")
      .eq("id", id).maybeSingle();
    if (error) throw error;
    if (!notification || notification.recipient_id === notification.actor_id) return [];
    const category = categoryFor(notification.type);
    if (notification.actor_id) {
      const { data: actor } = await admin.from("profiles")
        .select("username,full_name,avatar_url").eq("id", notification.actor_id).maybeSingle();
      const name = actor?.full_name || actor?.username || "Passogram member";
      return [{
        userId: notification.recipient_id,
        category,
        title: name,
        body: activityText(notification.type),
        avatar: actor?.avatar_url,
        url: BASE_URL + "?push=notifications&notificationId=" + encodeURIComponent(notification.id)
      }];
    }
    if (notification.announcement_id) {
      const { data: announcement } = await admin.from("announcements")
        .select("title,body").eq("id", notification.announcement_id).maybeSingle();
      if (!announcement) return [];
      return [{
        userId: notification.recipient_id,
        category: "announcements",
        title: announcement.title,
        body: announcement.body.slice(0, 160),
        url: BASE_URL + "?push=announcement&announcementId=" + encodeURIComponent(notification.announcement_id)
      }];
    }
  }
  return [];
}

Deno.serve(async request => {
  if (request.method !== "POST") return new Response("Method not allowed", { status: 405 });
  if (request.headers.get("apikey") !== PUBLIC_API_KEY) return new Response("Unauthorized", { status: 401 });

  try {
    const input = await request.json() as EventInput;
    const allowedTables = new Set(["notifications", "direct_messages", "passogram_group_messages"]);
    if (!input.id || !input.table || !allowedTables.has(input.table)) {
      return Response.json({ error: "Invalid push event." }, { status: 400 });
    }
    const serviceAccountRaw = Deno.env.get("FIREBASE_SERVICE_ACCOUNT");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    if (!serviceAccountRaw || !serviceRoleKey || !supabaseUrl) {
      return Response.json({ error: "Push service is not configured." }, { status: 503 });
    }
    const serviceAccount = JSON.parse(serviceAccountRaw) as Record<string, string>;
    if (serviceAccount.project_id !== PROJECT_ID || !serviceAccount.client_email || !serviceAccount.private_key) {
      return Response.json({ error: "Firebase service-account configuration is invalid." }, { status: 503 });
    }
    const admin = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const recipients = await resolveRecipients(admin, input.table, input.id);
    const results = [];
    for (const recipient of recipients) {
      results.push(await deliver(admin, serviceAccount, recipient, input.table + ":" + input.id + ":" + recipient.userId));
    }
    return Response.json({ ok: true, processed: recipients.length, results });
  } catch (error) {
    console.error("Passogram push delivery failed:", error);
    return Response.json({ error: "Push delivery failed." }, { status: 500 });
  }
});
