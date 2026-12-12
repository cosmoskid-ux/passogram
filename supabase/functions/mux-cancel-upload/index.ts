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

  let body: { uploadId?: string };
  try { body = await req.json(); } catch { return json({ error: "Invalid request body." }, 400); }
  const uploadId = String(body.uploadId ?? "");
  if (!uploadId || uploadId.length > 255) return json({ error: "Invalid upload reference." }, 400);

  const { data: record, error: recordError } = await ctx.supabaseAdmin
    .from("spotlight_mux_uploads")
    .select("id, spotlight_id, owner_id")
    .eq("mux_upload_id", uploadId).eq("owner_id", userId).maybeSingle();
  if (recordError || !record) return json({ cancelled: true });
  if (record.spotlight_id) return json({ error: "This upload is already attached to a Spotlight." }, 409);

  const tokenId = Deno.env.get("MUX_TOKEN_ID");
  const tokenSecret = Deno.env.get("MUX_TOKEN_SECRET");
  if (!tokenId || !tokenSecret) return json({ error: "Mux is not configured on Preview yet." }, 503);
  const authorization = `Basic ${btoa(`${tokenId}:${tokenSecret}`)}`;
  const uploadResponse = await fetch(`https://api.mux.com/video/v1/uploads/${encodeURIComponent(uploadId)}`, {
    headers: { Authorization: authorization }
  });
  if (uploadResponse.ok) {
    const upload = (await uploadResponse.json()).data;
    if (upload.status === "waiting") {
      await fetch(`https://api.mux.com/video/v1/uploads/${encodeURIComponent(uploadId)}/cancel`, {
        method: "PUT", headers: { Authorization: authorization, "Content-Type": "application/json" }
      });
    } else if (upload.status === "asset_created" && upload.asset_id) {
      await fetch(`https://api.mux.com/video/v1/assets/${encodeURIComponent(upload.asset_id)}`, {
        method: "DELETE", headers: { Authorization: authorization }
      });
    }
  }

  const { error: deleteError } = await ctx.supabaseAdmin
    .from("spotlight_mux_uploads").delete().eq("id", record.id);
  if (deleteError) return json({ error: "Mux upload was cancelled, but its local record could not be removed." }, 500);
  return json({ cancelled: true });
});

Deno.serve((req) => {
  if (req.method === "OPTIONS") {
    if (req.headers.get("origin") !== ALLOWED_ORIGIN) return new Response("forbidden", { status: 403 });
    return new Response("ok", { headers: corsHeaders });
  }
  return handler(req);
});
