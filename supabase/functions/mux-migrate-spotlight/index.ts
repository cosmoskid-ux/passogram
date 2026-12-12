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

  let body: { spotlightId?: string };
  try { body = await req.json(); } catch { return json({ error: "Invalid request body." }, 400); }
  const spotlightId = String(body.spotlightId ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(spotlightId)) return json({ error: "Invalid Spotlight reference." }, 400);

  const { data: spotlight, error: spotlightError } = await ctx.supabase
    .from("spotlights").select("id, owner_id, media_path, media_type, expires_at")
    .eq("id", spotlightId).eq("owner_id", userId).maybeSingle();
  if (spotlightError || !spotlight) return json({ error: "Spotlight not found." }, 404);
  if (!String(spotlight.media_type).startsWith("video/")) return json({ error: "Only video Spotlights can be migrated." }, 415);
  if (new Date(spotlight.expires_at).getTime() <= Date.now()) return json({ error: "Spotlight has expired." }, 410);
  if (String(spotlight.media_path).startsWith("mux://")) return json({ status: "already_mux" });

  const { data: readyAsset, error: readyError } = await ctx.supabase
    .from("spotlight_mux_assets").select("status").eq("spotlight_id", spotlightId).maybeSingle();
  if (readyError) return json({ error: "Could not check existing Mux asset." }, 500);
  if (readyAsset?.status === "ready") return json({ status: "ready" });

  const { data: existing, error: existingError } = await ctx.supabaseAdmin
    .from("spotlight_mux_uploads").select("id, status").eq("spotlight_id", spotlightId).maybeSingle();
  if (existingError) return json({ error: "Could not check existing Mux migration." }, 500);
  if (existing && !["errored", "cancelled", "timed_out"].includes(existing.status)) {
    return json({ status: "processing" });
  }
  if (existing) {
    const { error: staleDeleteError } = await ctx.supabaseAdmin
      .from("spotlight_mux_uploads").delete().eq("id", existing.id);
    if (staleDeleteError) return json({ error: "Could not clear the failed Mux migration record." }, 500);
  }

  const tokenId = Deno.env.get("MUX_TOKEN_ID");
  const tokenSecret = Deno.env.get("MUX_TOKEN_SECRET");
  if (!tokenId || !tokenSecret) return json({ error: "Mux is not configured." }, 503);

  const { data: signed, error: signedError } = await ctx.supabaseAdmin.storage
    .from("spotlight-media").createSignedUrl(spotlight.media_path, 3600);
  if (signedError || !signed?.signedUrl) return json({ error: "Could not securely read the existing video for migration." }, 500);

  const pendingId = crypto.randomUUID();
  const muxUploadReference = `migration:${pendingId}`;
  const { error: insertError } = await ctx.supabaseAdmin.from("spotlight_mux_uploads").insert({
    id: pendingId,
    owner_id: userId,
    spotlight_id: spotlightId,
    mux_upload_id: muxUploadReference,
    status: "waiting"
  });
  if (insertError) {
    const { data: racedRecord } = await ctx.supabaseAdmin.from("spotlight_mux_uploads")
      .select("id, status").eq("spotlight_id", spotlightId).maybeSingle();
    if (racedRecord && !["errored", "cancelled", "timed_out"].includes(racedRecord.status)) {
      return json({ status: "processing" }, 202);
    }
    return json({ error: "Could not reserve the Mux migration record." }, 500);
  }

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
      status: "errored", error_message: "Mux could not be reached during migration."
    }).eq("id", pendingId);
    await ctx.supabaseAdmin.from("spotlights").update({
      processing_status: "failed", processing_error: "Mux could not be reached during migration."
    }).eq("id", spotlightId).eq("owner_id", userId);
    return json({ error: "Mux could not be reached." }, 502);
  }

  const payload = await muxResponse.json().catch(() => null);
  const assetId = payload?.data?.id;
  if (!muxResponse.ok || !assetId) {
    const message = payload?.error?.messages?.join("; ") ?? "Mux could not import the existing video.";
    await ctx.supabaseAdmin.from("spotlight_mux_uploads").update({
      status: "errored", error_message: message
    }).eq("id", pendingId);
    await ctx.supabaseAdmin.from("spotlights").update({
      processing_status: "failed", processing_error: message
    }).eq("id", spotlightId).eq("owner_id", userId);
    return json({ error: message }, 502);
  }

  const { error: updateError } = await ctx.supabaseAdmin.from("spotlight_mux_uploads").update({
    mux_asset_id: assetId, status: "asset_created", updated_at: new Date().toISOString()
  }).eq("id", pendingId).neq("status", "ready");
  if (updateError) {
    console.error("Mux migration started but its asset reference could not be saved:", updateError.message);
    return json({ error: "Mux import started, but Passogram could not save its asset reference." }, 500);
  }
  return json({ status: "processing" }, 202);
});

Deno.serve((req) => {
  if (req.method === "OPTIONS") {
    if (req.headers.get("origin") !== ALLOWED_ORIGIN) return new Response("forbidden", { status: 403 });
    return new Response("ok", { headers: corsHeaders });
  }
  return handler(req);
});
