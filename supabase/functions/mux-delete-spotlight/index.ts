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
    .from("spotlights").select("id, owner_id")
    .eq("id", spotlightId).eq("owner_id", userId).maybeSingle();
  if (spotlightError || !spotlight) return json({ error: "Spotlight not found." }, 404);

  const { data: asset, error: assetError } = await ctx.supabaseAdmin
    .from("spotlight_mux_assets").select("mux_asset_id")
    .eq("spotlight_id", spotlightId).maybeSingle();
  if (assetError) return json({ error: "Could not load Mux asset details." }, 500);
  if (!asset?.mux_asset_id) return json({ deleted: true, hadMuxAsset: false });

  const tokenId = Deno.env.get("MUX_TOKEN_ID");
  const tokenSecret = Deno.env.get("MUX_TOKEN_SECRET");
  if (!tokenId || !tokenSecret) return json({ error: "Mux is not configured." }, 503);
  const response = await fetch(`https://api.mux.com/video/v1/assets/${encodeURIComponent(asset.mux_asset_id)}`, {
    method: "DELETE",
    headers: { "Authorization": `Basic ${btoa(`${tokenId}:${tokenSecret}`)}` }
  });
  if (!response.ok && response.status !== 404) {
    console.error("Mux asset deletion failed:", response.status);
    return json({ error: "Mux could not delete this Spotlight video yet." }, 502);
  }
  return json({ deleted: true, hadMuxAsset: true });
});

Deno.serve((req) => {
  if (req.method === "OPTIONS") {
    if (req.headers.get("origin") !== ALLOWED_ORIGIN) return new Response("forbidden", { status: 403 });
    return new Response("ok", { headers: corsHeaders });
  }
  return handler(req);
});
