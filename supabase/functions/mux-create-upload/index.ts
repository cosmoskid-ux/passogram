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
  if (!userId) return json({ error: "Sign in before uploading a Spotlight." }, 401);

  const tokenId = Deno.env.get("MUX_TOKEN_ID");
  const tokenSecret = Deno.env.get("MUX_TOKEN_SECRET");
  if (!tokenId || !tokenSecret) return json({ error: "Mux is not configured on Preview yet." }, 503);

  let body: { mimeType?: string; size?: number };
  try { body = await req.json(); } catch { return json({ error: "Invalid request body." }, 400); }
  const mimeType = typeof body.mimeType === "string" ? body.mimeType : "";
  const size = Number(body.size ?? 0);
  if (!mimeType.startsWith("video/")) return json({ error: "Only video uploads are supported." }, 415);
  if (!Number.isFinite(size) || size <= 0 || size > 250 * 1024 * 1024) {
    return json({ error: "The video must be smaller than 250 MB." }, 413);
  }

  const pendingId = crypto.randomUUID();
  const auth = btoa(`${tokenId}:${tokenSecret}`);
  let muxResponse: Response;
  try {
    muxResponse = await fetch("https://api.mux.com/video/v1/uploads", {
      method: "POST",
      headers: { "Authorization": `Basic ${auth}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        cors_origin: ALLOWED_ORIGIN,
        timeout: 3600,
        new_asset_settings: {
          playback_policies: ["signed"],
          video_quality: "basic",
          passthrough: pendingId
        }
      })
    });
  } catch {
    return json({ error: "Mux could not be reached. Your original upload is still available as a fallback." }, 502);
  }

  const muxPayload = await muxResponse.json().catch(() => null);
  if (!muxResponse.ok || !muxPayload?.data?.id || !muxPayload?.data?.url) {
    console.error("Mux direct upload creation failed:", muxPayload?.error?.messages ?? muxResponse.status);
    return json({ error: "Mux could not create an upload. Please use the existing upload fallback." }, 502);
  }

  const { error: saveError } = await ctx.supabaseAdmin.from("spotlight_mux_uploads").insert({
    id: pendingId,
    owner_id: userId,
    mux_upload_id: muxPayload.data.id,
    status: "waiting"
  });

  if (saveError) {
    await fetch(`https://api.mux.com/video/v1/uploads/${encodeURIComponent(muxPayload.data.id)}/cancel`, {
      method: "PUT",
      headers: { "Authorization": `Basic ${auth}`, "Content-Type": "application/json" }
    }).catch(() => undefined);
    console.error("Could not save pending Mux upload:", saveError.message);
    return json({ error: "Passogram could not save the upload record." }, 500);
  }

  return json({ uploadId: muxPayload.data.id, uploadUrl: muxPayload.data.url });
});

Deno.serve((req) => {
  if (req.method === "OPTIONS") {
    if (req.headers.get("origin") !== ALLOWED_ORIGIN) return new Response("forbidden", { status: 403 });
    return new Response("ok", { headers: corsHeaders });
  }
  return handler(req);
});
