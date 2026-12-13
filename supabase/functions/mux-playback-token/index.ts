import { withSupabase } from "npm:@supabase/server";
import { importPKCS8, SignJWT } from "npm:jose@5.9.6";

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
    .from("spotlights").select("id, expires_at")
    .eq("id", spotlightId).maybeSingle();
  if (spotlightError || !spotlight) return json({ error: "Spotlight is unavailable or has expired." }, 404);

  const { data: asset, error: assetError } = await ctx.supabase
    .from("spotlight_mux_assets").select("mux_playback_id, status")
    .eq("spotlight_id", spotlightId).maybeSingle();
  if (assetError || !asset || asset.status !== "ready") return json({ error: "Mux video is still processing." }, 409);

  const keyId = Deno.env.get("MUX_SIGNING_KEY_ID");
  const privateKeyBase64 = Deno.env.get("MUX_SIGNING_PRIVATE_KEY");
  if (!keyId || !privateKeyBase64) return json({ error: "Mux playback signing is not configured on Preview yet." }, 503);

  const remainingExpiry = Math.floor(new Date(spotlight.expires_at).getTime() / 1000);
  const expiresAt = Math.min(remainingExpiry, Math.floor(Date.now() / 1000) + 60 * 60);
  if (expiresAt <= Math.floor(Date.now() / 1000)) return json({ error: "Spotlight has expired." }, 410);

  try {
    // Accept the private key in the common Mux/Supabase formats:
    // raw PEM, base64-encoded PEM, or base64-encoded PKCS#8 DER.
    const storedKey = privateKeyBase64.trim();
    let pem: string;
    if (storedKey.includes("-----BEGIN")) {
      pem = storedKey;
    } else {
      let decoded = "";
      try {
        decoded = atob(storedKey.replace(/\\s/g, ""));
      } catch {
        throw new Error("MUX_SIGNING_PRIVATE_KEY must be a PEM key or base64-encoded PKCS#8 key.");
      }
      if (decoded.includes("-----BEGIN")) {
        pem = decoded;
      } else {
        const body = /^[A-Za-z0-9+/]+={0,2}$/.test(decoded.trim()) ? decoded.trim() : storedKey.replace(/\\s/g, "");
        const wrapped = body.match(/.{1,64}/g)?.join("\\n") ?? body;
        pem = "-----BEGIN PRIVATE KEY-----\\n" + wrapped + "\\n-----END PRIVATE KEY-----";
      }
    }
    if (pem.includes("-----BEGIN RSA PRIVATE KEY-----")) {
      throw new Error("Mux signing key is PKCS#1; a PKCS#8 PRIVATE KEY is required.");
    }
    const signingKey = await importPKCS8(pem, "RS256");
    const token = await new SignJWT({ aud: "v", kid: keyId })
      .setProtectedHeader({ alg: "RS256" })
      .setSubject(asset.mux_playback_id)
      .setExpirationTime(expiresAt)
      .sign(signingKey);
    return json({
      playbackUrl: `https://stream.mux.com/${encodeURIComponent(asset.mux_playback_id)}.m3u8?token=${encodeURIComponent(token)}`,
      expiresAt
    });
  } catch (error) {
    console.error("Mux playback token signing failed:", error);
    return json({ error: "Could not create a secure playback link." }, 500);
  }
});

Deno.serve((req) => {
  if (req.method === "OPTIONS") {
    if (req.headers.get("origin") !== ALLOWED_ORIGIN) return new Response("forbidden", { status: 403 });
    return new Response("ok", { headers: corsHeaders });
  }
  return handler(req);
});
