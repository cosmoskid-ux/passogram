import { createClient } from "npm:@supabase/supabase-js@2";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const handler = async (req: Request) => {
  if (req.method !== "POST") return json({ error: "Method not allowed." }, 405);
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const suppliedKey = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!serviceKey || suppliedKey !== serviceKey) return json({ error: "Unauthorized." }, 401);
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  if (!supabaseUrl) return json({ error: "Supabase is not configured." }, 503);
  const db = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

  const tokenId = Deno.env.get("MUX_TOKEN_ID");
  const tokenSecret = Deno.env.get("MUX_TOKEN_SECRET");
  if (!tokenId || !tokenSecret) return json({ error: "Mux is not configured." }, 503);
  const authorization = `Basic ${btoa(`${tokenId}:${tokenSecret}`)}`;
  const now = new Date().toISOString();
  const summary = { expiredSpotlightsDeleted: 0, muxAssetsDeleted: 0, abandonedUploadsDeleted: 0, storageFilesDeleted: 0, skipped: 0 };

  async function deleteMuxAsset(assetId: string): Promise<"deleted" | "shared" | "failed"> {
    // A Reel may share an asset in future; never delete an asset still referenced by media_items.
    const { data: reel, error: reelError } = await db.from("media_items")
      .select("id").eq("mux_asset_id", assetId).limit(1).maybeSingle();
    if (reelError) return "failed";
    if (reel) return "shared";
    const response = await fetch(`https://api.mux.com/video/v1/assets/${encodeURIComponent(assetId)}`, {
      method: "DELETE", headers: { Authorization: authorization }
    });
    return response.ok || response.status === 404 ? "deleted" : "failed";
  }

  async function cancelOrDeleteUpload(uploadId: string, knownAssetId?: string | null): Promise<boolean> {
    if (knownAssetId) return (await deleteMuxAsset(knownAssetId)) !== "failed";
    const response = await fetch(`https://api.mux.com/video/v1/uploads/${encodeURIComponent(uploadId)}`, {
      headers: { Authorization: authorization }
    });
    if (response.status === 404) return true;
    if (!response.ok) return false;
    const payload = await response.json().catch(() => null);
    const upload = payload?.data;
    if (upload?.status === "waiting") {
      const cancel = await fetch(`https://api.mux.com/video/v1/uploads/${encodeURIComponent(uploadId)}/cancel`, {
        method: "PUT", headers: { Authorization: authorization }
      });
      return cancel.ok || cancel.status === 404;
    }
    if (upload?.asset_id) return (await deleteMuxAsset(String(upload.asset_id))) !== "failed";
    return upload?.status === "cancelled" || upload?.status === "errored" || upload?.status === "timed_out";
  }

  const { data: expiredSpotlights, error: expiredError } = await db
    .from("spotlights")
    .select("id, media_path, media_type")
    .lte("expires_at", now)
    .order("expires_at", { ascending: true })
    .limit(100);
  if (expiredError) return json({ error: "Could not load expired Spotlights." }, 500);

  for (const spotlight of expiredSpotlights ?? []) {
    const mediaPath = String(spotlight.media_path ?? "");
    if (mediaPath.startsWith("mux://")) {
      const { data: assetRow, error: assetError } = await db
        .from("spotlight_mux_assets").select("mux_asset_id")
        .eq("spotlight_id", spotlight.id).maybeSingle();
      if (assetError) { summary.skipped++; continue; }
      let assetId = assetRow?.mux_asset_id ? String(assetRow.mux_asset_id) : null;
      if (!assetId && mediaPath.startsWith("mux://asset/")) assetId = mediaPath.slice("mux://asset/".length);
      if (!assetId && mediaPath.startsWith("mux://upload/")) {
        const uploadId = mediaPath.slice("mux://upload/".length);
        const { data: uploadRow, error: uploadError } = await db
          .from("spotlight_mux_uploads").select("mux_asset_id")
          .eq("mux_upload_id", uploadId).maybeSingle();
        if (uploadError || !await cancelOrDeleteUpload(uploadId, uploadRow?.mux_asset_id ?? null)) {
          summary.skipped++; continue;
        }
      } else if (assetId) {
        const deletion = await deleteMuxAsset(assetId);
        if (deletion === "failed") { summary.skipped++; continue; }
        if (deletion === "deleted") summary.muxAssetsDeleted++;
      }
    } else if (mediaPath) {
      const paths = [mediaPath];
      const base = mediaPath.replace(/\.[^/.]+$/, "");
      let storageListFailed = false;
      for (const folder of ["adaptive", "adaptive/low", "adaptive/medium", "adaptive/high"]) {
        const { data, error: listError } = await db.storage.from("spotlight-media")
          .list(base + "/" + folder, { limit: 1000 });
        if (listError) { storageListFailed = true; break; }
        for (const item of data ?? []) if (item.id) paths.push(base + "/" + folder + "/" + item.name);
      }
      if (storageListFailed) { summary.skipped++; continue; }
      const { error: storageError } = await db.storage.from("spotlight-media").remove(paths);
      if (storageError) { summary.skipped++; continue; }
      summary.storageFilesDeleted += paths.length;
    }

    await db.from("passogram_video_jobs")
      .delete().eq("target_type", "spotlight").eq("target_id", spotlight.id);
    const { error: deleteError } = await db.from("spotlights").delete().eq("id", spotlight.id);
    if (deleteError) { summary.skipped++; continue; }
    summary.expiredSpotlightsDeleted++;
  }

  // Only clean uploads that were never linked to a Spotlight or a Reel.
  // media_item_id is intentionally excluded so published Reels remain untouched.
  const { data: abandonedUploads, error: uploadsError } = await db
    .from("spotlight_mux_uploads")
    .select("id, mux_upload_id, mux_asset_id")
    .is("spotlight_id", null)
    .is("media_item_id", null)
    .lte("expires_at", now)
    .limit(100);
  if (uploadsError) return json({ error: "Could not load abandoned uploads.", summary }, 500);

  for (const upload of abandonedUploads ?? []) {
    if (!await cancelOrDeleteUpload(String(upload.mux_upload_id), upload.mux_asset_id ? String(upload.mux_asset_id) : null)) {
      summary.skipped++; continue;
    }
    const { error: removeError } = await db.from("spotlight_mux_uploads").delete().eq("id", upload.id);
    if (removeError) summary.skipped++;
    else summary.abandonedUploadsDeleted++;
  }

  return json({ success: true, summary });
};

Deno.serve((req) => {
  if (req.method === "OPTIONS") return new Response("ok");
  return handler(req);
});
