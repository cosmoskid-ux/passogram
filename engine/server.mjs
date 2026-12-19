import http from "node:http";
import os from "node:os";
import path from "node:path";
import { mkdtemp, mkdir, readFile, readdir, rm } from "node:fs/promises";
import { createWriteStream } from "node:fs";
import { pipeline } from "node:stream/promises";
import { Transform } from "node:stream";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { createClient } from "@supabase/supabase-js";

const exec = promisify(execFile);
const PORT = Number(process.env.PORT || 8080);
// The existing private buckets have a 100 MiB object limit. Keep the worker
// below that limit until a reviewed storage-limit change is approved.
const MAX_INPUT_BYTES = Number(process.env.MAX_INPUT_BYTES || 100 * 1024 * 1024);
const MAX_DURATION_SECONDS = Number(process.env.MAX_DURATION_SECONDS || 600);
const LEASE_HEARTBEAT_MS = Number(process.env.LEASE_HEARTBEAT_MS || 60_000);
const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!url || !key) throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required.");
if (![PORT, MAX_INPUT_BYTES, MAX_DURATION_SECONDS, LEASE_HEARTBEAT_MS].every(Number.isFinite)) {
  throw new Error("Invalid numeric engine configuration.");
}
if (MAX_INPUT_BYTES > 100 * 1024 * 1024) {
  throw new Error("MAX_INPUT_BYTES cannot exceed the currently verified 100 MiB bucket limit.");
}
const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
let busy = false;

const isUuid = value => /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(value || ""));

async function walk(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...await walk(full));
    else files.push(full);
  }
  return files;
}

async function downloadSource(bucket, sourcePath, target) {
  if (!["passogram-media", "spotlight-media"].includes(bucket)) throw new Error("Unsupported source bucket.");
  if (typeof sourcePath !== "string" || !sourcePath || sourcePath.startsWith("/") || sourcePath.includes("..")) {
    throw new Error("Invalid source storage path.");
  }
  const { data, error } = await db.storage.from(bucket).createSignedUrl(sourcePath, 600);
  if (error || !data?.signedUrl) throw error || new Error("Could not sign source video.");
  const response = await fetch(data.signedUrl);
  if (!response.ok || !response.body) throw new Error(`Source download failed: HTTP ${response.status}`);
  const declared = Number(response.headers.get("content-length") || 0);
  if (declared > MAX_INPUT_BYTES) throw new Error("Video exceeds the configured size limit.");
  let total = 0;
  const limiter = new Transform({
    transform(chunk, encoding, callback) {
      total += chunk.length;
      callback(total > MAX_INPUT_BYTES ? new Error("Video exceeded the configured size limit.") : null, chunk);
    }
  });
  await pipeline(response.body, limiter, createWriteStream(target, { flags: "wx" }));
  if (!total) throw new Error("Downloaded video is empty.");
}

async function inspect(source) {
  const { stdout } = await exec("ffprobe", [
    "-v", "error", "-show_entries", "format=duration",
    "-show_entries", "stream=codec_type", "-of", "json", source
  ], { timeout: 30000, maxBuffer: 1024 * 1024 });
  const info = JSON.parse(stdout);
  const duration = Number(info.format?.duration);
  if (!Number.isFinite(duration) || duration <= 0 || duration > MAX_DURATION_SECONDS) {
    throw new Error("Video duration is invalid or exceeds the configured limit.");
  }
  if (!(info.streams || []).some(s => s.codec_type === "video")) throw new Error("File has no video stream.");
  return (info.streams || []).some(s => s.codec_type === "audio");
}

async function encode(source, output, audio) {
  for (const q of ["low", "medium", "high"]) await mkdir(path.join(output, q), { recursive: true });
  const filter = [
    "[0:v:0]split=3[v0][v1][v2]",
    "[v0]scale=w='trunc(iw*min(1,426/ih)/2)*2':h='trunc(ih*min(1,426/ih)/2)*2'[vlow]",
    "[v1]scale=w='trunc(iw*min(1,720/ih)/2)*2':h='trunc(ih*min(1,720/ih)/2)*2'[vmid]",
    "[v2]scale=w='trunc(iw*min(1,1280/ih)/2)*2':h='trunc(ih*min(1,1280/ih)/2)*2'[vhigh]"
  ].join(";");
  const args = [
    "-y", "-i", source, "-filter_complex", filter,
    "-map", "[vlow]", ...(audio ? ["-map", "0:a:0"] : []),
    "-map", "[vmid]", ...(audio ? ["-map", "0:a:0"] : []),
    "-map", "[vhigh]", ...(audio ? ["-map", "0:a:0"] : []),
    "-c:v", "libx264", "-preset", "veryfast", "-pix_fmt", "yuv420p",
    // Force aligned keyframes so HLS can cut every rendition into ~4-second segments.
    "-force_key_frames", "expr:gte(t,n_forced*4)",
    "-b:v:0", "350k", "-maxrate:v:0", "450k", "-bufsize:v:0", "700k",
    "-b:v:1", "900k", "-maxrate:v:1", "1100k", "-bufsize:v:1", "1800k",
    "-b:v:2", "1800k", "-maxrate:v:2", "2200k", "-bufsize:v:2", "3600k",
    ...(audio ? ["-c:a", "aac", "-b:a", "96k", "-ac", "2"] : []),
    "-f", "hls", "-hls_time", "4", "-hls_playlist_type", "vod",
    "-hls_flags", "independent_segments",
    "-hls_segment_filename", path.join(output, "%v", "segment_%03d.ts"),
    "-master_pl_name", "master.m3u8",
    "-var_stream_map", audio
      ? "v:0,a:0,name:low v:1,a:1,name:medium v:2,a:2,name:high"
      : "v:0,name:low v:1,name:medium v:2,name:high",
    path.join(output, "%v", "index.m3u8")
  ];
  await exec("ffmpeg", args, { timeout: 1200000, maxBuffer: 8 * 1024 * 1024 });
}

async function storeHls(output, bucket, base) {
  const files = await walk(output);
  if (!files.some(f => f.endsWith("master.m3u8"))) throw new Error("FFmpeg did not create the master playlist.");
  for (const file of files) {
    const rel = path.relative(output, file).split(path.sep).join("/");
    const dest = `${base}/${rel}`;
    const type = rel.endsWith(".m3u8") ? "application/vnd.apple.mpegurl" : "video/mp2t";
    const { error } = await db.storage.from(bucket).upload(dest, await readFile(file), {
      contentType: type,
      cacheControl: rel.endsWith(".m3u8") ? "60" : "31536000",
      upsert: true
    });
    if (error) throw error;
  }
  // Store stable object paths only. Signed URLs are deliberately not persisted:
  // a trusted playback endpoint must mint fresh, audience-checked HLS URLs.
  return {
    hls_path: `${base}/master.m3u8`,
    low: `${base}/low/index.m3u8`,
    medium: `${base}/medium/index.m3u8`,
    high: `${base}/high/index.m3u8`
  };
}

async function runJob(job) {
  if (![job.id, job.target_id, job.owner_id, job.claim_token].every(isUuid)) {
    throw new Error("Invalid shared queue identifiers.");
  }
  if (!["media_item", "spotlight"].includes(job.target_type)) throw new Error("Invalid target type.");
  if (!["passogram-media", "spotlight-media"].includes(job.source_bucket)) throw new Error("Invalid source bucket.");
  if ((job.target_type === "media_item" && job.source_bucket !== "passogram-media")
    || (job.target_type === "spotlight" && job.source_bucket !== "spotlight-media")) {
    throw new Error("Target and source bucket do not match.");
  }

  if (!job.source_path.startsWith(`${job.owner_id}/`)) {
    throw new Error("Source object belongs to another owner.");
  }

  const targetTable = job.target_type === "media_item" ? "media_items" : "spotlights";
  const targetFields = job.target_type === "media_item"
    ? "media_path, media_mime_type"
    : "media_path, media_type, expires_at";
  const { data: row, error: targetError } = await db.from(targetTable)
    .select(targetFields).eq("id", job.target_id).eq("owner_id", job.owner_id).maybeSingle();
  if (targetError) throw targetError;
  if (!row) throw new Error("Source media record is unavailable.");
  if (row.media_path !== job.source_path) throw new Error("Source media path changed after enqueue.");
  const mimeType = job.target_type === "media_item" ? row.media_mime_type : row.media_type;
  if (!String(mimeType || "").toLowerCase().startsWith("video/")) {
    throw new Error("Source record is not a video.");
  }
  if (job.target_type === "spotlight" && new Date(row.expires_at).getTime() <= Date.now()) {
    throw new Error("Spotlight expired before processing.");
  }

  const temp = await mkdtemp(path.join(os.tmpdir(), "passogram-engine-"));
  try {
    const source = path.join(temp, "source");
    const output = path.join(temp, "hls");
    await mkdir(output, { recursive: true });
    await downloadSource(job.source_bucket, job.source_path, source);
    const hasAudio = await inspect(source);
    await encode(source, output, hasAudio);
    const base = `${job.owner_id}/engine/${job.target_type}/${job.target_id}`;
    const variants = await storeHls(output, job.source_bucket, base);
    const { data: completed, error } = await db.rpc("complete_passogram_video_job", {
      p_job_id: job.id,
      p_claim_token: job.claim_token,
      p_playback_variants: variants
    });
    if (error) throw error;
    if (completed !== true) throw new Error("Processing lease was lost before completion.");
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}

async function processOne() {
  if (busy) return { status: "busy" };
  busy = true;
  let job = null;
  let heartbeat = null;
  let leaseLost = false;
  try {
    const { data, error } = await db.rpc("claim_passogram_video_job");
    if (error) throw error;
    job = Array.isArray(data) ? data[0] : data;
    if (!job) return { status: "empty" };

    heartbeat = setInterval(async () => {
      try {
        const { data: ok, error: beatError } = await db.rpc("heartbeat_passogram_video_job", {
          p_job_id: job.id,
          p_claim_token: job.claim_token
        });
        if (beatError || ok !== true) leaseLost = true;
      } catch {
        leaseLost = true;
      }
    }, LEASE_HEARTBEAT_MS);

    await runJob(job);
    return { status: "completed", targetType: job.target_type, targetId: job.target_id };
  } catch (error) {
    const message = String(error?.message || error).slice(0, 1000);
    if (job?.id && job?.claim_token) {
      const permanent = /exceed(?:s|ed) the configured size|duration is invalid|no video stream|expired before processing|invalid shared queue|invalid target type|invalid source bucket|do not match|invalid source storage path|belongs to another owner|record is unavailable|path changed after enqueue|record is not a video|target media record no longer available|spotlight expired or unavailable before completion/i.test(message);
      try {
        const { data: status, error: failError } = await db.rpc("fail_passogram_video_job", {
          p_job_id: job.id,
          p_claim_token: job.claim_token,
          p_error_message: message,
          p_retryable: !permanent && !leaseLost
        });
        if (failError) console.error("Could not record Engine job failure", failError);
        else console.error("Passogram Engine job failed", { jobId: job.id, status, message });
      } catch (failError) {
        console.error("Could not record Engine job failure", failError);
      }
    } else {
      console.error("Passogram Engine queue request failed", message);
    }
    return { status: "failed", message: "Video processing could not be completed." };
  } finally {
    if (heartbeat) clearInterval(heartbeat);
    busy = false;
  }
}

const server = http.createServer(async (req, res) => {
  if (req.method === "GET" && req.url === "/healthz") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ ok: true, service: "passogram-engine" }));
    return;
  }
  if (req.method === "POST" && req.url === "/process") {
    try {
      const result = await processOne();
      res.writeHead(result.status === "failed" ? 500 : 200, { "content-type": "application/json" });
      res.end(JSON.stringify(result));
    } catch (error) {
      console.error("Engine request failed", error);
      res.writeHead(500, { "content-type": "application/json" });
      res.end(JSON.stringify({ status: "error", message: "Engine could not process the queue." }));
    }
    return;
  }
  res.writeHead(404, { "content-type": "application/json" });
  res.end(JSON.stringify({ error: "Not found" }));
});
server.listen(PORT, "0.0.0.0", () => console.info(`Passogram Engine listening on ${PORT}`));
