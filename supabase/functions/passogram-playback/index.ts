import { withSupabase } from "npm:@supabase/server@1.10.0";
import { createClient } from "npm:@supabase/supabase-js@2.120.0";

const ALLOWED_ORIGIN = "https://cosmoskid-ux.github.io";
const URL_TTL_SECONDS = 3600;
const corsHeaders = {
  "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin"
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" }
  });

function safeRelativePath(parent: string, reference: string): string {
  const clean = reference.split(/[?#]/, 1)[0].trim();
  if (!clean || clean.startsWith("/") || clean.includes("\\") || clean.includes("\0")) {
    throw new Error("Invalid HLS resource reference.");
  }
  const parts = [...parent.split("/").filter(Boolean)];
  for (const part of clean.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") {
      if (!parts.length) throw new Error("HLS resource path escaped its media folder.");
      parts.pop();
    } else {
      if (part.includes(":")) throw new Error("External HLS resources are not allowed.");
      parts.push(part);
    }
  }
  return parts.join("/");
}

function playlistDirectory(path: string): string {
  const slash = path.lastIndexOf("/");
  return slash < 0 ? "" : path.slice(0, slash);
}

async function signedObjectUrl(
  storage: ReturnType<typeof createClient<any>>,
  bucket: string,
  objectPath: string
): Promise<string> {
  const { data, error } = await storage.storage.from(bucket).createSignedUrl(objectPath, URL_TTL_SECONDS);
  if (error || !data?.signedUrl) throw error ?? new Error("Could not sign an HLS resource.");
  return data.signedUrl;
}

async function readPlaylist(
  storage: ReturnType<typeof createClient<any>>,
  bucket: string,
  path: string,
  allowedPrefix: string
): Promise<string> {
  if (!path.startsWith(allowedPrefix) || !path.endsWith(".m3u8")) {
    throw new Error("HLS playlist is outside the authorized media folder.");
  }
  const url = await signedObjectUrl(storage, bucket, path);
  const response = await fetch(url);
  if (!response.ok) throw new Error("Could not load an HLS playlist.");
  const text = await response.text();
  if (text.length > 256 * 1024 || !text.startsWith("#EXTM3U")) {
    throw new Error("HLS playlist is invalid or too large.");
  }
  return text;
}

async function rewriteVariantPlaylist(
  storage: ReturnType<typeof createClient<any>>,
  bucket: string,
  playlistPath: string,
  allowedPrefix: string
): Promise<string> {
  const original = await readPlaylist(storage, bucket, playlistPath, allowedPrefix);
  const parent = playlistDirectory(playlistPath);
  const lines = original.split(/\r?\n/);
  // Sign independent HLS segments in small concurrent batches. Sequential
  // signing delayed startup; unbounded concurrency could overload Storage.
  const rewritten: string[] = [];
  for (let offset = 0; offset < lines.length; offset += 8) {
    const batch = lines.slice(offset, offset + 8);
    const signedBatch = await Promise.all(batch.map(async line => {
      const value = line.trim();
      if (!value || value.startsWith("#")) return line;
      const objectPath = safeRelativePath(parent, value);
      if (!objectPath.startsWith(allowedPrefix)) throw new Error("HLS segment escaped its authorized media folder.");
      if (objectPath.endsWith(".m3u8")) throw new Error("Nested HLS playlists are not supported.");
      return signedObjectUrl(storage, bucket, objectPath);
    }));
    rewritten.push(...signedBatch);
  }
  return rewritten.join("\n");
}

export default {
  fetch: withSupabase({ auth: ["user", "none"] }, async (req, ctx) => {
  if (req.method === "OPTIONS") {
    if (req.headers.get("origin") !== ALLOWED_ORIGIN) return new Response("forbidden", { status: 403 });
    return new Response("ok", { headers: corsHeaders });
  }
  if (ctx.authMode !== "user") return json({ error: "Sign in first." }, 401);
  if (req.method !== "POST") return json({ error: "Method not allowed." }, 405);
  if (req.headers.get("origin") !== ALLOWED_ORIGIN) return json({ error: "Origin not allowed." }, 403);
  const viewerId = String(ctx.userClaims?.id ?? "");
  if (!viewerId) return json({ error: "Sign in first." }, 401);

  let body: { mediaItemId?: string; spotlightId?: string };
  try { body = await req.json(); } catch { return json({ error: "Invalid request body." }, 400); }
  const mediaItemId = String(body.mediaItemId ?? "");
  const spotlightId = String(body.spotlightId ?? "");
  if (Boolean(mediaItemId) === Boolean(spotlightId)) {
    return json({ error: "Provide exactly one video reference." }, 400);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceKey) return json({ error: "Playback service is not configured." }, 503);
  const storage = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false }
  });

  let targetId = "";
  let targetType: "media_item" | "spotlight";
  let ownerId = "";
  let variants: Record<string, unknown> | null = null;
  let bucket = "";
  if (mediaItemId) {
    if (!/^[0-9a-f-]{36}$/i.test(mediaItemId)) return json({ error: "Invalid media reference." }, 400);
    const { data, error } = await ctx.supabase.from("media_items")
      .select("id, owner_id, content_type, media_mime_type, processing_status, playback_variants")
      .eq("id", mediaItemId).maybeSingle();
    if (error || !data) return json({ error: "Media item is unavailable." }, 404);
    if (!["Moments", "Post", "Reel"].includes(data.content_type) || !String(data.media_mime_type).startsWith("video/")) {
      return json({ error: "This media item is not a supported video." }, 415);
    }
    if (data.processing_status !== "ready") return json({ error: "Video is still processing." }, 409);
    targetId = data.id;
    targetType = "media_item";
    ownerId = data.owner_id;
    variants = data.playback_variants;
    bucket = "passogram-media";
  } else {
    if (!/^[0-9a-f-]{36}$/i.test(spotlightId)) return json({ error: "Invalid Spotlight reference." }, 400);
    const { data, error } = await ctx.supabase.from("spotlights")
      .select("id, owner_id, expires_at, media_type, processing_status, playback_variants")
      .eq("id", spotlightId).maybeSingle();
    if (error || !data) return json({ error: "Spotlight is unavailable or has expired." }, 404);
    if (new Date(data.expires_at).getTime() <= Date.now()) return json({ error: "Spotlight has expired." }, 410);
    if (!String(data.media_type).startsWith("video/")) return json({ error: "This Spotlight is not a video." }, 415);
    if (data.processing_status !== "ready") return json({ error: "Video is still processing." }, 409);
    targetId = data.id;
    targetType = "spotlight";
    ownerId = data.owner_id;
    variants = data.playback_variants;
    bucket = "spotlight-media";
  }

  // The row lookup above deliberately uses the caller's JWT and existing RLS:
  // media_items -> can_view_media(); spotlights -> expiry + can_view_profile_content().
  // The service-role client is used only after that authorization succeeds.
  const expectedPrefix = `${ownerId}/engine/${targetType}/${targetId}/`;
  const masterPath = typeof variants?.hls_path === "string" ? variants.hls_path : "";
  if (!masterPath.startsWith(expectedPrefix) || !masterPath.endsWith("/master.m3u8")) {
    return json({ error: "Processed playback files are missing." }, 409);
  }

  try {
    const master = await readPlaylist(storage, bucket, masterPath, expectedPrefix);
    const masterLines = master.split(/\r?\n/);
    const variantPaths: string[] = [];
    for (let i = 0; i < masterLines.length; i++) {
      const value = masterLines[i].trim();
      if (!value || value.startsWith("#")) continue;
      const variantPath = safeRelativePath(playlistDirectory(masterPath), value);
      if (!variantPath.startsWith(expectedPrefix) || !variantPath.endsWith(".m3u8")) {
        throw new Error("Master playlist references an unauthorized variant.");
      }
      variantPaths.push(variantPath);
    }
    if (!variantPaths.length || variantPaths.length > 3) {
      return json({ error: "Processed playback variants are invalid." }, 500);
    }
    const playlists: Record<string, string> = {};
    for (const variantPath of variantPaths) {
      const name = variantPath.slice(expectedPrefix.length);
      if (!["low/index.m3u8", "medium/index.m3u8", "high/index.m3u8"].includes(name)) {
        throw new Error("Unexpected HLS variant path.");
      }
      playlists[name] = await rewriteVariantPlaylist(storage, bucket, variantPath, expectedPrefix);
    }
    return json({
      targetType,
      targetId,
      expiresAt: Math.floor(Date.now() / 1000) + URL_TTL_SECONDS,
      masterPlaylist: master,
      variantPlaylists: playlists
    });
  } catch (error) {
    console.error("Passogram Engine playback authorization failed:", error);
    return json({ error: "Could not prepare a secure playback playlist." }, 500);
  }
  })
};
