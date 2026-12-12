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
  const userId = String(ctx.userClaims?.sub ?? "");
  if (!userId) return json({ error: "Sign in first." }, 401);

  let body: { spotlightId?: string; uploadId?: string };
  try { body = await req.json(); } catch { return json({ error: "Invalid request body." }, 400); }
  const spotlightId = String(body.spotlightId ?? "");
  const uploadId = String(body.uploadId ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(spotlightId) || !uploadId || uploadId.length > 255) {
    return json({ error: "Invalid Spotlight or upload reference." }, 400);
  }

  const { data: spotlight, error: spotlightError } = await ctx.supabase
    .from("spotlights").select("id, owner_id, expires_at")
    .eq("id", spotlightId).eq("owner_id", userId).maybeSingle();
  if (spotlightError || !spotlight) return json({ error: "Spotlight not found or not owned by this account." }, 404);
  if (new Date(spotlight.expires_at).getTime() <= Date.now()) return json({ error: "This Spotlight has expired." }, 410);

  const { data: upload, error: uploadError } = await ctx.supabaseAdmin
    .from("spotlight_mux_uploads")
    .select("id, owner_id, spotlight_id, mux_asset_id, mux_playback_id, status")
    .eq("mux_upload_id", uploadId).eq("owner_id", userId).maybeSingle();
  if (uploadError || !upload) return json({ error: "Upload record not found." }, 404);
  if (upload.spotlight_id && upload.spotlight_id !== spotlightId) return json({ error: "This upload is already linked to another Spotlight." }, 409);
  if (upload.status === "errored" || upload.status === "cancelled" || upload.status === "timed_out") {
    return json({ error: "This Mux upload did not complete." }, 409);
  }

  const { error: linkError } = await ctx.supabaseAdmin.from("spotlight_mux_uploads")
    .update({ spotlight_id: spotlightId, updated_at: new Date().toISOString() })
    .eq("id", upload.id);
  if (linkError) return json({ error: "Could not link the upload to this Spotlight." }, 500);

  if (upload.status === "ready" && upload.mux_asset_id && upload.mux_playback_id) {
    const { error: assetError } = await ctx.supabaseAdmin.from("spotlight_mux_assets").upsert({
      spotlight_id: spotlightId,
      owner_id: userId,
      mux_asset_id: upload.mux_asset_id,
      mux_playback_id: upload.mux_playback_id,
      status: "ready",
      updated_at: new Date().toISOString()
    }, { onConflict: "spotlight_id" });
    if (assetError) return json({ error: "Upload linked, but playback metadata could not be saved." }, 500);
  }

  return json({ linked: true, status: upload.status });
});

Deno.serve((req) => {
  if (req.method === "OPTIONS") {
    if (req.headers.get("origin") !== ALLOWED_ORIGIN) return new Response("forbidden", { status: 403 });
    return new Response("ok", { headers: corsHeaders });
  }
  return handler(req);
});
