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
  if (!ctx.userClaims?.id) return json({ error: "Sign in first." }, 401);

  let body: { mediaItemId?: string };
  try { body = await req.json(); } catch { return json({ error: "Invalid request body." }, 400); }
  const mediaItemId = String(body.mediaItemId ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(mediaItemId)) return json({ error: "Invalid Reel reference." }, 400);

  const { data: media, error: mediaError } = await ctx.supabase
    .from("media_items")
    .select("id, owner_id, content_type, media_path, media_mime_type, processing_status, mux_playback_id")
    .eq("id", mediaItemId).eq("owner_id", String(ctx.userClaims.id)).maybeSingle();
  if (mediaError || !media) return json({ error: "Reel is unavailable." }, 404);
  if (media.content_type !== "Reel" || !String(media.media_mime_type).startsWith("video/")) {
    return json({ error: "Only video Reels can be migrated." }, 415);
  }
  if (media.processing_status === "ready" && media.mux_playback_id) return json({ status: "ready" });
  if (String(media.media_path).startsWith("mux://asset/")) return json({ status: "ready" });

  const { data: existing, error: existingError } = await ctx.supabaseAdmin
    .from("spotlight_mux_uploads")
    .select("id, status")
    .eq("media_item_id", mediaItemId).maybeSingle();
  if (existingError) return json({ error: "Could not check the Reel's Mux migration." }, 500);
  if (existing && !["errored", "cancelled", "timed_out"].includes(existing.status)) {
    return json({ status: existing.status === "ready" ? "ready" : "processing" }, 202);
  }
  if (existing) {
    const { error: staleError } = await ctx.supabaseAdmin.from("spotlight_mux_uploads")
      .delete().eq("id", existing.id);
    if (staleError) return json({ error: "Could not clear the previous failed migration." }, 500);
  }

  const tokenId = Deno.env.get("MUX_TOKEN_ID");
  const tokenSecret = Deno.env.get("MUX_TOKEN_SECRET");
  if (!tokenId || !tokenSecret) return json({ error: "Mux is not configured." }, 503);

  const { data: signed, error: signedError } = await ctx.supabaseAdmin.storage
    .from("passogram-media").createSignedUrl(media.media_path, 3600);
  if (signedError || !signed?.signedUrl) return json({ error: "Could not securely read this Reel for processing." }, 500);

  const pendingId = crypto.randomUUID();
  const uploadReference = `migration:${pendingId}`;
  const { error: insertError } = await ctx.supabaseAdmin.from("spotlight_mux_uploads").insert({
    id: pendingId,
    owner_id: media.owner_id,
    media_item_id: mediaItemId,
    mux_upload_id: uploadReference,
    status: "waiting"
  });
  if (insertError) return json({ error: "Could not reserve the Reel's Mux migration." }, 500);

  const { error: processingStateError } = await ctx.supabaseAdmin.from("media_items").update({
    processing_status: "processing", processing_error: null, updated_at: new Date().toISOString()
  }).eq("id", mediaItemId);
  if (processingStateError) return json({ error: "Could not mark this Reel as processing." }, 500);

  let muxResponse: Response;
  try {
    muxResponse = await fetch("https://api.mux.com/video/v1/assets", {
      method: "POST",
      headers: {
        "Authorization": `Basic ${btoa(`${tokenId}:${tokenSecret}`)}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        input: signed.signedUrl,
        playback_policies: ["signed"],
        video_quality: "basic",
        passthrough: pendingId
      })
    });
  } catch {
    await ctx.supabaseAdmin.from("spotlight_mux_uploads").update({
      status: "errored", error_message: "Mux could not be reached during Reel migration."
    }).eq("id", pendingId);
    return json({ error: "Mux could not be reached." }, 502);
  }

  const payload = await muxResponse.json().catch(() => null);
  const assetId = payload?.data?.id;
  if (!muxResponse.ok || !assetId) {
    const message = payload?.error?.messages?.join("; ") ?? "Mux could not import this Reel.";
    await ctx.supabaseAdmin.from("spotlight_mux_uploads").update({
      status: "errored", error_message: message
    }).eq("id", pendingId);
    await ctx.supabaseAdmin.from("media_items").update({
      processing_status: "failed", processing_error: message
    }).eq("id", mediaItemId);
    return json({ error: message }, 502);
  }

  const { error: updateError } = await ctx.supabaseAdmin.from("spotlight_mux_uploads").update({
    mux_asset_id: assetId, status: "asset_created", updated_at: new Date().toISOString()
  }).eq("id", pendingId);
  if (updateError) return json({ error: "Mux import started, but Passogram could not save its asset reference." }, 500);

  return json({ status: "processing" }, 202);
});

Deno.serve((req) => {
  if (req.method === "OPTIONS") {
    if (req.headers.get("origin") !== ALLOWED_ORIGIN) return new Response("forbidden", { status: 403 });
    return new Response("ok", { headers: corsHeaders });
  }
  return handler(req);
});
