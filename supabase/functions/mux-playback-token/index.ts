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

function concatBytes(...parts: Uint8Array[]): Uint8Array {
  const output = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    output.set(part, offset);
    offset += part.length;
  }
  return output;
}

function derLength(length: number): Uint8Array {
  if (length < 128) return new Uint8Array([length]);
  const bytes: number[] = [];
  let remaining = length;
  while (remaining > 0) {
    bytes.unshift(remaining & 0xff);
    remaining >>>= 8;
  }
  return new Uint8Array([0x80 | bytes.length, ...bytes]);
}

function der(tag: number, content: Uint8Array): Uint8Array {
  return concatBytes(new Uint8Array([tag]), derLength(content.length), content);
}

function readDerTag(bytes: Uint8Array, offset: number): { tag: number; contentStart: number; next: number } {
  if (offset + 2 > bytes.length) throw new Error("The Mux signing key has invalid DER encoding.");
  const tag = bytes[offset];
  let length = bytes[offset + 1];
  let headerLength = 2;
  if (length & 0x80) {
    const count = length & 0x7f;
    if (!count || count > 4 || offset + 2 + count > bytes.length) {
      throw new Error("The Mux signing key has invalid DER length encoding.");
    }
    length = 0;
    for (let i = 0; i < count; i++) length = (length * 256) + bytes[offset + 2 + i];
    headerLength += count;
  }
  return { tag, contentStart: offset + headerLength, next: offset + headerLength + length };
}

function pkcs1ToPkcs8(pkcs1: Uint8Array): Uint8Array {
  const outer = readDerTag(pkcs1, 0);
  if (outer.tag !== 0x30 || outer.next !== pkcs1.length) {
    throw new Error("The RSA signing key has invalid PKCS#1 structure.");
  }
  const first = readDerTag(pkcs1, outer.contentStart);
  const second = readDerTag(pkcs1, first.next);
  if (first.tag !== 0x02 || second.tag !== 0x02) {
    throw new Error("The supplied RSA key is not a PKCS#1 private key.");
  }

  // PrivateKeyInfo ::= SEQUENCE { version, rsaEncryption AlgorithmIdentifier, privateKey OCTET STRING }
  const version = new Uint8Array([0x02, 0x01, 0x00]);
  const rsaEncryptionOid = new Uint8Array([0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01]);
  const algorithm = der(0x30, concatBytes(rsaEncryptionOid, new Uint8Array([0x05, 0x00])));
  return der(0x30, concatBytes(version, algorithm, der(0x04, pkcs1)));
}

function pemFromDer(label: string, bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  const base64 = btoa(binary);
  const lines = base64.match(/.{1,64}/g)?.join("\n") ?? base64;
  return `-----BEGIN ${label}-----\n${lines}\n-----END ${label}-----`;
}

function decodeSigningKey(storedValue: string): string {
  const stored = storedValue.trim();
  let candidate = stored;
  if (!candidate.includes("-----BEGIN")) {
    let decoded: string;
    try {
      decoded = atob(candidate.replace(/\s/g, ""));
    } catch {
      throw new Error("MUX_SIGNING_PRIVATE_KEY must contain a PEM key or base64-encoded key.");
    }
    candidate = decoded.includes("-----BEGIN") ? decoded : "";
    if (!candidate) {
      const bytes = Uint8Array.from(decoded, char => char.charCodeAt(0));
      const outer = readDerTag(bytes, 0);
      const first = readDerTag(bytes, outer.contentStart);
      const second = readDerTag(bytes, first.next);
      return pemFromDer("PRIVATE KEY", second.tag === 0x02 ? pkcs1ToPkcs8(bytes) : bytes);
    }
  }

  const match = candidate.match(/-----BEGIN ([^-]+)-----([\s\S]+?)-----END \1-----/);
  if (!match) throw new Error("MUX_SIGNING_PRIVATE_KEY contains an unsupported PEM format.");
  const label = match[1].trim();
  const base64 = match[2].replace(/\s/g, "");
  const bytes = Uint8Array.from(atob(base64), char => char.charCodeAt(0));
  if (label === "RSA PRIVATE KEY") return pemFromDer("PRIVATE KEY", pkcs1ToPkcs8(bytes));
  if (label === "PRIVATE KEY") return pemFromDer("PRIVATE KEY", bytes);
  throw new Error("Mux signing key must be an RSA PRIVATE KEY or PKCS#8 PRIVATE KEY.");
}

const handler = withSupabase({ auth: "user" }, async (req, ctx) => {
  if (req.method !== "POST") return json({ error: "Method not allowed." }, 405);
  if (req.headers.get("origin") !== ALLOWED_ORIGIN) return json({ error: "Origin not allowed." }, 403);
  const userId = String(ctx.userClaims?.id ?? "");
  if (!userId) return json({ error: "Sign in first." }, 401);

  let body: { spotlightId?: string; mediaItemId?: string };
  try { body = await req.json(); } catch { return json({ error: "Invalid request body." }, 400); }

  let playbackId = "";
  let expiresAt = Math.floor(Date.now() / 1000) + 60 * 60;
  const mediaItemId = String(body.mediaItemId ?? "");
  const spotlightId = String(body.spotlightId ?? "");

  if (mediaItemId) {
    if (!/^[0-9a-f-]{36}$/i.test(mediaItemId)) return json({ error: "Invalid media item reference." }, 400);
    const { data: media, error: mediaError } = await ctx.supabase
      .from("media_items").select("id, content_type, mux_playback_id, processing_status, media_mime_type")
      .eq("id", mediaItemId).maybeSingle();
    if (mediaError || !media) return json({ error: "Media item is unavailable." }, 404);
    if (!["Moments", "Post", "Reel"].includes(media.content_type) || !String(media.media_mime_type).startsWith("video/")) {
      return json({ error: "This media item is not a video Moment, Post or Reel." }, 415);
    }
    if (media.processing_status !== "ready" || !media.mux_playback_id) {
      return json({ error: "Mux video is still processing." }, 409);
    }
    playbackId = media.mux_playback_id;
  } else {
    if (!/^[0-9a-f-]{36}$/i.test(spotlightId)) return json({ error: "Invalid Spotlight reference." }, 400);
    const { data: spotlight, error: spotlightError } = await ctx.supabase
      .from("spotlights").select("id, expires_at")
      .eq("id", spotlightId).maybeSingle();
    if (spotlightError || !spotlight) return json({ error: "Spotlight is unavailable or has expired." }, 404);

    const { data: asset, error: assetError } = await ctx.supabase
      .from("spotlight_mux_assets").select("mux_playback_id, status")
      .eq("spotlight_id", spotlightId).maybeSingle();
    if (assetError || !asset || asset.status !== "ready") return json({ error: "Mux video is still processing." }, 409);
    playbackId = asset.mux_playback_id;
    const remainingExpiry = Math.floor(new Date(spotlight.expires_at).getTime() / 1000);
    expiresAt = Math.min(remainingExpiry, expiresAt);
    if (expiresAt <= Math.floor(Date.now() / 1000)) return json({ error: "Spotlight has expired." }, 410);
  }

  const keyId = Deno.env.get("MUX_SIGNING_KEY_ID");
  const privateKeyValue = Deno.env.get("MUX_SIGNING_PRIVATE_KEY");
  if (!keyId || !privateKeyValue) return json({ error: "Mux playback signing is not configured on Preview yet." }, 503);

  try {
    const pem = decodeSigningKey(privateKeyValue);
    const signingKey = await importPKCS8(pem, "RS256");
    const token = await new SignJWT({ aud: "v", kid: keyId })
      .setProtectedHeader({ alg: "RS256" })
      .setSubject(playbackId)
      .setExpirationTime(expiresAt)
      .sign(signingKey);
    return json({
      playbackUrl: `https://stream.mux.com/${encodeURIComponent(playbackId)}.m3u8?token=${encodeURIComponent(token)}`,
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
