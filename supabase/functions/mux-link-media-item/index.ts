import { withSupabase } from "npm:@supabase/server";

const ALLOWED_ORIGIN = "https://cosmoskid-ux.github.io";
const corsHeaders = {
  "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin"
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

const handler = withSupabase({ auth: "user" }, async (req, ctx) => {
  if (req.method !== "POST") return json({ error: "Method not allowed." }, 405);
  if (req.headers.get("origin") !== ALLOWED_ORIGIN) return json({ error: "Origin not allowed." }, 403);
  const userId = String(ctx.userClaims?.id ?? "");
  if (!userId) return json({ error: "Sign in first." }, 401);

  let body: { mediaItemId?: string; uploadId?: string };
  try { body = await req.json(); } catch { return json({ error: "Invalid request body." }, 400); }
  const mediaItemId = String(body.mediaItemId ?? "");
  const uploadId = String(body.uploadId ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(mediaItemId) || !uploadId || uploadId.length > 255) {
    return json({ error: "Invalid media item or upload reference." }, 400);
  }

  const { data: media, error: mediaError } = await ctx.supabase
    .from("media_items")
    .select("id, owner_id, content_type, media_mime_type")
    .eq("id", mediaItemId).eq("owner_id", userId).maybeSingle();
  if (mediaError || !media) return json({ error: "Media item not found or not owned by this account." }, 404);
  if (!["Moments", "Post", "Reel"].includes(media.content_type) || !String(media.media_mime_type).startsWith("video/")) {
    return json({ error: "Only video Moments, Posts and Reels can use Mux streaming." }, 415);
  }

  const { data: upload, error: uploadError } = await ctx.supabaseAdmin
    .from("spotlight_mux_uploads")
    .select("id, owner_id, media_item_id, mux_asset_id, mux_playback_id, status")
    .eq("mux_upload_id", uploadId).eq("owner_id", userId).maybeSingle();
  if (uploadError || !upload) return json({ error: "Mux upload record not found." }, 404);
  if (upload.media_item_id && upload.media_item_id !== mediaItemId) {
    return json({ error: "This upload is already linked to another media item." }, 409);
  }
  if (["errored", "cancelled", "timed_out"].includes(upload.status)) {
    return json({ error: "This Mux upload did not complete." }, 409);
  }

  const { error: processingError } = await ctx.supabaseAdmin.from("media_items").update({
    processing_status: "processing",
    processing_error: null,
    updated_at: new Date().toISOString()
  }).eq("id", mediaItemId).eq("owner_id", userId);
  if (processingError) return json({ error: "Could not mark this media item as processing." }, 500);

  const { error: linkError } = await ctx.supabaseAdmin.from("spotlight_mux_uploads")
    .update({ media_item_id: mediaItemId, updated_at: new Date().toISOString() })
    .eq("id", upload.id);
  if (linkError) return json({ error: "Could not link the Mux upload to this media item." }, 500);

  // Re-read after linking. If Mux's asset-ready webhook completed at the same
  // time as this request, the original upload snapshot may still say processing.
  const { data: linkedUpload, error: linkedUploadError } = await ctx.supabaseAdmin
    .from("spotlight_mux_uploads")
    .select("status, mux_asset_id, mux_playback_id")
    .eq("id", upload.id).maybeSingle();
  if (linkedUploadError) return json({ error: "Could not refresh linked upload state." }, 500);

  if (linkedUpload?.status === "ready" && linkedUpload.mux_asset_id && linkedUpload.mux_playback_id) {
    const { error: readyError } = await ctx.supabaseAdmin.from("media_items").update({
      media_path: `mux://asset/${linkedUpload.mux_asset_id}`,
      mux_asset_id: linkedUpload.mux_asset_id,
      mux_playback_id: linkedUpload.mux_playback_id,
      processing_status: "ready",
      processing_error: null,
      updated_at: new Date().toISOString()
    }).eq("id", mediaItemId).eq("owner_id", userId);
    if (readyError) return json({ error: "Mux is ready, but media playback metadata could not be saved." }, 500);
  }

  return json({ linked: true, status: linkedUpload?.status ?? upload.status });
});

Deno.serve((req) => {
  if (req.method === "OPTIONS") {
    if (req.headers.get("origin") !== ALLOWED_ORIGIN) return new Response("forbidden", { status: 403 });
    return new Response("ok", { headers: corsHeaders });
  }
  return handler(req);
});
