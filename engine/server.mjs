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
const BUCKET = process.env.SPOTLIGHT_BUCKET || "spotlight-media";
const MAX_INPUT_BYTES = Number(process.env.MAX_INPUT_BYTES || 250 * 1024 * 1024);
const MAX_DURATION_SECONDS = Number(process.env.MAX_DURATION_SECONDS || 600);
const SIGNED_URL_SECONDS = Number(process.env.SIGNED_URL_SECONDS || 86400);
const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!url || !key) throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required.");
if (![PORT, MAX_INPUT_BYTES, MAX_DURATION_SECONDS, SIGNED_URL_SECONDS].every(Number.isFinite)) {
  throw new Error("Invalid numeric engine configuration.");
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

async function downloadSource(sourcePath, target) {
  const { data, error } = await db.storage.from(BUCKET).createSignedUrl(sourcePath, 600);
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

async function storeHls(output, base, expiry) {
  const files = await walk(output);
  if (!files.some(f => f.endsWith("master.m3u8"))) throw new Error("FFmpeg did not create the master playlist.");
  const paths = new Map();
  for (const file of files) {
    const rel = path.relative(output, file).split(path.sep).join("/");
    const dest = `${base}/${rel}`;
    paths.set(rel, dest);
    const type = rel.endsWith(".m3u8") ? "application/vnd.apple.mpegurl" : "video/mp2t";
    const { error } = await db.storage.from(BUCKET).upload(dest, await readFile(file), {
      contentType: type, cacheControl: rel.endsWith(".m3u8") ? "60" : "31536000", upsert: true
    });
    if (error) throw error;
  }
  const signed = new Map();
  for (const [rel, dest] of paths) {
    const { data, error } = await db.storage.from(BUCKET).createSignedUrl(dest, expiry);
    if (error || !data?.signedUrl) throw error || new Error(`Could not sign ${rel}`);
    signed.set(rel, data.signedUrl);
  }
  for (const file of files.filter(f => f.endsWith(".m3u8"))) {
    const rel = path.relative(output, file).split(path.sep).join("/");
    const content = (await readFile(file, "utf8")).split(/\r?\n/).map(line => {
      const entry = line.trim();
      if (!entry || entry.startsWith("#") || /^https?:\/\//i.test(entry)) return line;
      const child = path.posix.normalize(path.posix.join(path.posix.dirname(rel), entry));
      const target = signed.get(child);
      if (!target) throw new Error(`Missing HLS resource: ${entry}`);
      return target;
    }).join("\n");
    const { error } = await db.storage.from(BUCKET).upload(paths.get(rel), Buffer.from(content), {
      contentType: "application/vnd.apple.mpegurl", cacheControl: "60", upsert: true
    });
    if (error) throw error;
  }
  return { hls_path: `${base}/master.m3u8`, low: `${base}/low/index.m3u8`,
    medium: `${base}/medium/index.m3u8`, high: `${base}/high/index.m3u8` };
}

async function runJob(job) {
  if (![job.id, job.spotlight_id, job.owner_id].every(isUuid)) throw new Error("Invalid queue identifiers.");
  if (typeof job.source_path !== "string" || !job.source_path || job.source_path.startsWith("/")) {
    throw new Error("Invalid source storage path.");
  }
  const temp = await mkdtemp(path.join(os.tmpdir(), "passogram-engine-"));
  try {
    const source = path.join(temp, "source");
    const output = path.join(temp, "hls");
    await mkdir(output, { recursive: true });
    await downloadSource(job.source_path, source);
    const hasAudio = await inspect(source);
    await encode(source, output, hasAudio);
    const { data: row, error: lookupError } = await db.from("spotlights")
      .select("expires_at").eq("id", job.spotlight_id).eq("owner_id", job.owner_id).single();
    if (lookupError || !row) throw lookupError || new Error("Spotlight not found.");
    const remaining = Math.floor((new Date(row.expires_at).getTime() - Date.now()) / 1000);
    if (!Number.isFinite(remaining) || remaining < 60) throw new Error("Spotlight expired during processing.");
    const base = `${job.owner_id}/spotlights/${job.spotlight_id}/adaptive`;
    const variants = await storeHls(output, base, Math.min(remaining, SIGNED_URL_SECONDS));
    const { error: readyError } = await db.from("spotlights")
      .update({ processing_status: "ready", playback_variants: variants, processing_error: null })
      .eq("id", job.spotlight_id).eq("owner_id", job.owner_id);
    if (readyError) throw readyError;
    const { error: doneError } = await db.from("spotlight_processing_jobs")
      .update({ status: "completed", progress: 100, error_message: null, updated_at: new Date().toISOString() })
      .eq("id", job.id).eq("status", "processing");
    if (doneError) throw doneError;
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}

async function processOne() {
  if (busy) return { status: "busy" };
  busy = true;
  try {
    const { data, error } = await db.from("spotlight_processing_jobs")
      .select("id,spotlight_id,owner_id,source_path,attempts")
      .eq("status", "queued").order("created_at", { ascending: true }).limit(1);
    if (error) throw error;
    if (!data?.length) return { status: "empty" };
    const job = data[0];
    const { data: claim, error: claimError } = await db.from("spotlight_processing_jobs")
      .update({ status: "processing", attempts: Number(job.attempts || 0) + 1, progress: 1, updated_at: new Date().toISOString() })
      .eq("id", job.id).eq("status", "queued").select("id").maybeSingle();
    if (claimError) throw claimError;
    if (!claim) return { status: "already-claimed" };
    try {
      await runJob(job);
      return { status: "completed", spotlightId: job.spotlight_id };
    } catch (error) {
      const message = String(error?.message || error).slice(0, 1000);
      await db.from("spotlights").update({ processing_status: "failed", processing_error: message }).eq("id", job.spotlight_id);
      await db.from("spotlight_processing_jobs").update({
        status: "failed", error_message: message, updated_at: new Date().toISOString()
      }).eq("id", job.id).eq("status", "processing");
      console.error("Spotlight processing failed", { spotlightId: job.spotlight_id, message });
      return { status: "failed", message };
    }
  } finally {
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
