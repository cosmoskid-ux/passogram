import { createClient } from "npm:@supabase/supabase-js@2";

function adminClient() {
  const url = Deno.env.get("SUPABASE_URL");
  const secretsJson = Deno.env.get("SUPABASE_SECRET_KEYS");
  const legacySecret = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  let secret = legacySecret;
  if (secretsJson) {
    try { secret = JSON.parse(secretsJson).default ?? secret; } catch { /* use legacy key if available */ }
  }
  if (!url || !secret) throw new Error("Supabase server credentials are unavailable.");
  return createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });
}

function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function verifyMuxSignature(rawBody: string, header: string, secret: string) {
  const parts = header.split(",");
  const timestamp = parts.find(part => part.trim().startsWith("t="))?.trim().slice(2);
  const signature = parts.find(part => part.trim().startsWith("v1="))?.trim().slice(3);
  if (!timestamp || !signature || !/^\d+$/.test(timestamp)) return false;
  if (Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) return false;
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]
  );
  const signed = `${timestamp}.${rawBody}`;
  const digest = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(signed)));
  const expected = Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("");
  return safeEqual(expected, signature.toLowerCase());
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("method not allowed", { status: 405 });
  const secret = Deno.env.get("MUX_WEBHOOK_SECRET");
  if (!secret) return Response.json({ error: "Webhook secret is not configured." }, { status: 503 });

  const rawBody = await req.text();
  const signature = req.headers.get("mux-signature") ?? "";
  if (!await verifyMuxSignature(rawBody, signature, secret)) {
    return Response.json({ error: "Invalid webhook signature." }, { status: 401 });
  }

  let event: any;
  try { event = JSON.parse(rawBody); } catch { return Response.json({ error: "Invalid JSON." }, { status: 400 }); }
  const db = adminClient();
  const data = event?.data ?? {};

  if (event.type === "video.upload.asset_created" && data.id && data.asset_id) {
    const { error } = await db.from("spotlight_mux_uploads").update({
      mux_asset_id: data.asset_id,
      status: "asset_created",
      updated_at: new Date().toISOString()
    }).eq("mux_upload_id", data.id).neq("status", "ready");
    if (error) {
      console.error("Mux upload asset_created update failed:", error.message);
      return Response.json({ error: "Could not update upload state." }, { status: 500 });
    }
  } else if (event.type === "video.upload.errored" && data.id) {
    const message = data.error?.message ?? "Mux upload failed.";
    const { data: upload } = await db.from("spotlight_mux_uploads")
      .update({ status: "errored", error_message: message, updated_at: new Date().toISOString() })
      .eq("mux_upload_id", data.id)
      .select("spotlight_id, owner_id, media_item_id")
      .maybeSingle();
    if (upload?.spotlight_id) {
      await db.from("spotlights").update({
        processing_status: "failed", processing_error: message
      }).eq("id", upload.spotlight_id).eq("owner_id", upload.owner_id);
    }
    if (upload?.media_item_id) {
      await db.from("media_items").update({
        processing_status: "failed", processing_error: message, updated_at: new Date().toISOString()
      }).eq("id", upload.media_item_id).eq("owner_id", upload.owner_id);
    }
  } else if (event.type === "video.asset.ready" && data.id) {
    const playbackId = Array.isArray(data.playback_ids)
      ? data.playback_ids.find((item: any) => item.policy === "signed")?.id
      : undefined;
    if (!playbackId) {
      console.error("Mux asset ready event did not contain a signed playback ID.");
      return Response.json({ received: true, warning: "No signed playback ID was present." });
    }
    let { data: upload, error: findError } = await db.from("spotlight_mux_uploads")
      .select("id, owner_id, spotlight_id, media_item_id")
      .eq("mux_asset_id", data.id).maybeSingle();
    if (findError) return Response.json({ error: "Could not find upload record." }, { status: 500 });
    // Mux events can arrive out of order. The random passthrough ID links an
    // asset-ready event even if upload.asset_created has not arrived yet.
    if (!upload && data.passthrough) {
      const fallback = await db.from("spotlight_mux_uploads")
        .select("id, owner_id, spotlight_id, media_item_id")
        .eq("id", data.passthrough).maybeSingle();
      upload = fallback.data;
      findError = fallback.error;
    }
    if (findError) return Response.json({ error: "Could not find upload record." }, { status: 500 });
    if (!upload) return Response.json({ received: true, pending: true });
    const { error: updateError } = await db.from("spotlight_mux_uploads").update({
      mux_asset_id: data.id,
      mux_playback_id: playbackId,
      status: "ready",
      updated_at: new Date().toISOString()
    }).eq("id", upload.id);
    if (updateError) return Response.json({ error: "Could not mark upload ready." }, { status: 500 });

    // Re-read after marking the upload ready. The upload-link request may have
    // committed concurrently, so the earlier lookup can contain a stale null media_item_id.
    const { data: refreshedUpload, error: refreshError } = await db.from("spotlight_mux_uploads")
      .select("id, owner_id, spotlight_id, media_item_id")
      .eq("id", upload.id).maybeSingle();
    if (refreshError) return Response.json({ error: "Could not refresh linked upload state." }, { status: 500 });
    upload = refreshedUpload;

    if (upload?.media_item_id) {
      const { error: mediaReadyError } = await db.from("media_items").update({
        media_path: `mux://asset/${data.id}`,
        mux_asset_id: data.id,
        mux_playback_id: playbackId,
        processing_status: "ready",
        processing_error: null,
        updated_at: new Date().toISOString()
      }).eq("id", upload.media_item_id).eq("owner_id", upload.owner_id);
      if (mediaReadyError) return Response.json({ error: "Could not save Reel playback metadata." }, { status: 500 });
    }
    if (upload?.spotlight_id) {
      const { error: assetError } = await db.from("spotlight_mux_assets").upsert({
        spotlight_id: upload.spotlight_id,
        owner_id: upload.owner_id,
        mux_asset_id: data.id,
        mux_playback_id: playbackId,
        status: "ready",
        updated_at: new Date().toISOString()
      }, { onConflict: "spotlight_id" });
      if (assetError) return Response.json({ error: "Could not save playback metadata." }, { status: 500 });
      const { data: linkedSpotlight } = await db.from("spotlights")
        .select("media_path")
        .eq("id", upload.spotlight_id)
        .eq("owner_id", upload.owner_id)
        .maybeSingle();
      const legacyStoragePath = linkedSpotlight?.media_path && !String(linkedSpotlight.media_path).startsWith("mux://")
        ? String(linkedSpotlight.media_path)
        : null;
      await db.from("spotlights").update({
        media_path: `mux://asset/${data.id}`,
        processing_status: "ready",
        processing_error: null
      }).eq("id", upload.spotlight_id).eq("owner_id", upload.owner_id);
      if (legacyStoragePath) {
        const { error: cleanupError } = await db.storage.from("spotlight-media").remove([legacyStoragePath]);
        if (cleanupError) console.warn("Mux playback is ready, but the legacy Spotlight source needs cleanup:", cleanupError.message);
      }
    }
  } else if (event.type === "video.asset.errored" && data.id) {
    const message = data.errors?.messages?.join("; ") ?? "Mux could not process this video.";
    let { data: upload } = await db.from("spotlight_mux_uploads")
      .select("id, spotlight_id, owner_id, media_item_id").eq("mux_asset_id", data.id).maybeSingle();
    if (!upload && data.passthrough) {
      const fallback = await db.from("spotlight_mux_uploads")
        .select("id, spotlight_id, owner_id, media_item_id").eq("id", data.passthrough).maybeSingle();
      upload = fallback.data;
    }
    if (upload) {
      await db.from("spotlight_mux_uploads").update({
        mux_asset_id: data.id, status: "errored", error_message: message, updated_at: new Date().toISOString()
      }).eq("id", upload.id);
    }
    if (upload?.spotlight_id) {
      await db.from("spotlights").update({
        processing_status: "failed", processing_error: message
      }).eq("id", upload.spotlight_id).eq("owner_id", upload.owner_id);
    }
    if (upload?.media_item_id) {
      await db.from("media_items").update({
        processing_status: "failed", processing_error: message, updated_at: new Date().toISOString()
      }).eq("id", upload.media_item_id).eq("owner_id", upload.owner_id);
    }
  }

  return Response.json({ received: true });
});
