import { createClient } from "https://esm.sh/@supabase/supabase-js@2.120.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Cache-Control": "no-store"
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" }
  });
}

function getPublishableKey() {
  const direct = Deno.env.get("SUPABASE_PUBLISHABLE_KEY") || Deno.env.get("SUPABASE_ANON_KEY");
  if (direct) return direct;
  try {
    const keys = JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") || "{}");
    return typeof keys.default === "string" ? keys.default : "";
  } catch {
    return "";
  }
}

Deno.serve(async request => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return jsonResponse({ error: "Method not allowed." }, 405);

  try {
    const authorization = request.headers.get("Authorization");
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const publishableKey = getPublishableKey();
    if (!authorization?.startsWith("Bearer ") || !supabaseUrl || !publishableKey) {
      return jsonResponse({ error: "Authentication is required." }, 401);
    }

    const userClient = createClient(supabaseUrl, publishableKey, {
      global: { headers: { Authorization: authorization } },
      auth: { persistSession: false, autoRefreshToken: false }
    });
    const { data: userData, error: userError } = await userClient.auth.getUser();
    if (userError || !userData.user) return jsonResponse({ error: "Authentication is required." }, 401);
    if (userData.user.is_anonymous) return jsonResponse({ error: "A registered Passogram account is required for calls." }, 403);

    const turnKeyId = Deno.env.get("CLOUDFLARE_TURN_KEY_ID");
    const turnKeySecret = Deno.env.get("CLOUDFLARE_TURN_KEY_SECRET");
    if (!turnKeyId || !turnKeySecret) {
      return jsonResponse({ error: "The Passogram call relay has not been configured yet." }, 503);
    }

    const ttl = 43200;
    const cloudflareResponse = await fetch(
      `https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(turnKeyId)}/credentials/generate-ice-servers`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${turnKeySecret}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({ ttl })
      }
    );
    if (!cloudflareResponse.ok) {
      console.error("Cloudflare TURN credential request failed with status:", cloudflareResponse.status);
      return jsonResponse({ error: "Passogram could not prepare the call relay." }, 502);
    }

    const result = await cloudflareResponse.json();
    if (!Array.isArray(result?.iceServers) || !result.iceServers.some((server: { urls?: string | string[] }) => {
      const urls = Array.isArray(server.urls) ? server.urls : [server.urls];
      return urls.some(url => typeof url === "string" && (url.startsWith("turn:") || url.startsWith("turns:")));
    })) {
      console.error("Cloudflare returned an invalid TURN ICE server configuration.");
      return jsonResponse({ error: "Passogram received an invalid call relay configuration." }, 502);
    }

    return jsonResponse({ iceServers: result.iceServers, expiresIn: ttl });
  } catch (error) {
    console.error("Passogram TURN credential service failed:", error);
    return jsonResponse({ error: "Passogram could not prepare the call relay." }, 500);
  }
});
