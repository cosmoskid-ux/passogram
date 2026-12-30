import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.120.0";
import * as AgoraToken from "npm:agora-token@2.0.7";

const APP_ID = Deno.env.get("AGORA_APP_ID") ?? "43c591e67cda426cb0c4ef1434e54df1";
const TOKEN_TTL_SECONDS = 60 * 60;

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};

function json(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), { status, headers: corsHeaders });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json(405, { error: "Method not allowed" });

  const authorization = req.headers.get("Authorization");
  if (!authorization?.startsWith("Bearer ")) {
    return json(401, { error: "Sign in to Passogram before joining a call." });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const appCertificate = Deno.env.get("AGORA_APP_CERTIFICATE");
  if (!supabaseUrl || !anonKey || !appCertificate || !APP_ID) {
    return json(503, { error: "The secure voice-call service is not configured." });
  }

  let callId = "";
  try {
    const body = await req.json();
    callId = typeof body?.callId === "string" ? body.callId : "";
  } catch {
    return json(400, { error: "A valid call ID is required." });
  }
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(callId)) {
    return json(400, { error: "A valid call ID is required." });
  }

  const accessToken = authorization.slice("Bearer ".length);
  const supabase = createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: authorization } },
  });

  const { data: authData, error: authError } = await supabase.auth.getUser(accessToken);
  if (authError || !authData.user) return json(401, { error: "Your Passogram session has expired. Sign in again." });

  const { data: call, error: callError } = await supabase
    .from("call_sessions")
    .select("id, caller_id, callee_id, call_kind, status, expires_at, ended_at")
    .eq("id", callId)
    .maybeSingle();

  if (callError || !call) return json(404, { error: "This call could not be found." });
  const userId = authData.user.id;
  if (call.caller_id !== userId && call.callee_id !== userId) {
    return json(403, { error: "You are not a participant in this call." });
  }
  if (call.call_kind !== "voice") return json(400, { error: "Agora tokens are only issued for voice calls." });

  // The recipient's account-level call preference is enforced server-side.
  if (call.callee_id === userId) {
    const { data: callPreferences, error: preferencesError } = await supabase
      .from("passogram_member_settings")
      .select("allow_voice_calls")
      .eq("user_id", userId)
      .maybeSingle();
    if (preferencesError) return json(503, { error: "Your call preferences could not be checked. Please try again." });
    if (callPreferences?.allow_voice_calls === false) {
      return json(403, { error: "This member is not accepting voice calls right now." });
    }
  }
  if (call.ended_at || !["ringing", "accepted"].includes(call.status)) {
    return json(409, { error: "This call is no longer available." });
  }
  if (call.status === "ringing" && new Date(call.expires_at).getTime() <= Date.now()) {
    return json(410, { error: "This call invitation has expired." });
  }

  const channelName = `passogram-${call.id.replace(/-/g, "")}`;
  const { RtcTokenBuilder, RtcRole } = AgoraToken as unknown as {
    RtcTokenBuilder: {
      buildTokenWithUserAccount: (
        appId: string, certificate: string, channel: string, account: string,
        role: number, tokenExpire: number, privilegeExpire: number
      ) => string;
    };
    RtcRole: { PUBLISHER: number };
  };

  try {
    const token = RtcTokenBuilder.buildTokenWithUserAccount(
      APP_ID,
      appCertificate,
      channelName,
      userId,
      RtcRole.PUBLISHER,
      TOKEN_TTL_SECONDS,
      TOKEN_TTL_SECONDS,
    );
    return json(200, {
      appId: APP_ID,
      channel: channelName,
      uid: userId,
      token,
      expiresIn: TOKEN_TTL_SECONDS,
    });
  } catch (error) {
    console.error("Agora voice token creation failed:", error);
    return json(500, { error: "A secure voice-call token could not be created." });
  }
});
