import { createClient } from "@supabase/supabase-js";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const run = promisify(execFile);
const supabaseUrl = process.env.SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!supabaseUrl || !serviceKey) throw new Error("Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY.");
const supabase = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });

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

async function processJob(job) {
  const work = await mkdtemp(path.join(tmpdir(), "passogram-spotlight-"));
  const source = path.join(work, "source-video");
  const output = path.join(work, "hls");
  await mkdir(output, { recursive: true });
  try {
    const { data: blob, error: downloadError } = await supabase.storage
      .from("spotlight-media").download(job.source_path);
    if (downloadError || !blob) throw downloadError ?? new Error("Source video download failed.");
    await writeFile(source, Buffer.from(await blob.arrayBuffer()));
    const probe = await run("ffprobe", ["-v","error","-select_streams","a:0","-show_entries","stream=index","-of","csv=p=0",source]);
    const hasAudio = Boolean(probe.stdout.trim());
    const args = [
      "-y","-i",source,
      "-filter_complex",
      "[0:v:0]split=3[v0][v1][v2];[v0]scale=w=\u0027trunc(iw*min(1\\,240/ih)/2)*2\u0027:h=\u0027trunc(ih*min(1\\,240/ih)/2)*2\u0027[vlow];[v1]scale=w=\u0027trunc(iw*min(1\\,480/ih)/2)*2\u0027:h=\u0027trunc(ih*min(1\\,480/ih)/2)*2\u0027[vmid];[v2]scale=w=\u0027trunc(iw*min(1\\,720/ih)/2)*2\u0027:h=\u0027trunc(ih*min(1\\,720/ih)/2)*2\u0027[vhigh]",
      "-map","[vlow]", ...(hasAudio ? ["-map","0:a:0"] : []),
      "-map","[vmid]", ...(hasAudio ? ["-map","0:a:0"] : []),
      "-map","[vhigh]", ...(hasAudio ? ["-map","0:a:0"] : []),
      "-c:v","libx264","-preset","veryfast","-pix_fmt","yuv420p",
      "-b:v:0","350k","-maxrate:v:0","450k","-bufsize:v:0","700k",
      "-b:v:1","900k","-maxrate:v:1","1100k","-bufsize:v:1","1800k",
      "-b:v:2","1800k","-maxrate:v:2","2200k","-bufsize:v:2","3600k",
      ...(hasAudio ? ["-c:a","aac","-b:a","96k","-ac","2"] : []),
      "-f","hls","-hls_time","4","-hls_playlist_type","vod",
      "-hls_flags","independent_segments",
      "-hls_segment_filename",path.join(output,"%v","segment_%03d.ts"),
      "-master_pl_name","master.m3u8",
      "-var_stream_map",hasAudio
        ? "v:0,a:0,name:low v:1,a:1,name:medium v:2,a:2,name:high"
        : "v:0,name:low v:1,name:medium v:2,name:high",
      path.join(output,"%v","index.m3u8")
    ];
    await mkdir(path.join(output,"low"),{recursive:true});
    await mkdir(path.join(output,"medium"),{recursive:true});
    await mkdir(path.join(output,"high"),{recursive:true});
    await run("ffmpeg",args,{maxBuffer:10*1024*1024});
    // Keep derived playback files outside the temporary /preparing upload area.
    // Source uploads are staged there; adaptive assets need a stable, independent path.
    const adaptiveBase = `${job.owner_id}/spotlights/${job.spotlight_id}/adaptive`;
    const files = await walk(output);
    const storagePaths = new Map();
    for (let i=0;i<files.length;i++) {
      const file=files[i];
      const relative=path.relative(output,file).split(path.sep).join("/");
      const destination=`${adaptiveBase}/${relative}`;
      storagePaths.set(relative,destination);
      const contentType=relative.endsWith(".m3u8")?"application/vnd.apple.mpegurl":"video/mp2t";
      const {error}=await supabase.storage.from("spotlight-media").upload(destination,await readFile(file),{
        contentType,cacheControl:"31536000",upsert:true
      });
      if(error) throw error;
      const progress=Math.min(80,Math.round(((i+1)/files.length)*80));
      await supabase.from("spotlight_processing_jobs").update({progress,updated_at:new Date().toISOString()}).eq("id",job.id);
    }
    // The bucket is private: embed time-limited signed URLs for every child
    // playlist and segment so HLS.js can fetch the complete stream securely.
    const {data:spotlightRow,error:spotlightLookupError}=await supabase.from("spotlights").select("expires_at").eq("id",job.spotlight_id).single();
    if(spotlightLookupError || !spotlightRow) throw spotlightLookupError ?? new Error("Spotlight record not found.");
    const signedExpiry=Math.floor((new Date(spotlightRow.expires_at).getTime()-Date.now())/1000);
    if(signedExpiry<60) throw new Error("Spotlight expired before adaptive processing completed.");
    const signedPaths = new Map();
    for (const [relative,destination] of storagePaths) {
      const {data,error}=await supabase.storage.from("spotlight-media").createSignedUrl(destination, signedExpiry);
      if(error || !data?.signedUrl) throw error ?? new Error(`Could not sign ${relative}`);
      signedPaths.set(relative,data.signedUrl);
    }
    for (const file of files.filter(file=>file.endsWith(".m3u8"))) {
      const relative=path.relative(output,file).split(path.sep).join("/");
      const original=await readFile(file,"utf8");
      const rewritten=original.split(/\r?\n/).map(line=>{
        const entry=line.trim();
        if(!entry || entry.startsWith("#") || /^https?:\/\//i.test(entry)) return line;
        const resourcePath=path.posix.normalize(path.posix.join(path.posix.dirname(relative),entry));
        const signed=signedPaths.get(resourcePath);
        if(!signed) throw new Error(`Missing signed HLS resource for ${entry}`);
        return signed;
      }).join("\n");
      const destination=storagePaths.get(relative);
      const {error}=await supabase.storage.from("spotlight-media").upload(destination,Buffer.from(rewritten),{
        contentType:"application/vnd.apple.mpegurl",cacheControl:"60",upsert:true
      });
      if(error) throw error;
    }
    await supabase.from("spotlight_processing_jobs").update({progress:95,updated_at:new Date().toISOString()}).eq("id",job.id);
    // Verify the master playlist and a media segment can actually be read
    // back before marking this Spotlight ready for adaptive playback.
    const {data:masterCheck,error:masterCheckError}=await supabase.storage
      .from("spotlight-media").download(`${adaptiveBase}/master.m3u8`);
    if(masterCheckError || !masterCheck) throw masterCheckError ?? new Error("Adaptive master playlist could not be read back.");
    const masterText=await masterCheck.text();
    if(!masterText.includes("https://") || !masterText.includes(".m3u8")) {
      throw new Error("Adaptive master playlist did not contain valid signed variant links.");
    }
    const {data:segmentCheck,error:segmentCheckError}=await supabase.storage
      .from("spotlight-media").download(`${adaptiveBase}/low/segment_000.ts`);
    if(segmentCheckError || !segmentCheck || segmentCheck.size===0) {
      throw segmentCheckError ?? new Error("Adaptive video segment could not be read back.");
    }
    const variants={
      hls_path:`${adaptiveBase}/master.m3u8`,
      low:`${adaptiveBase}/low/index.m3u8`,
      medium:`${adaptiveBase}/medium/index.m3u8`,
      high:`${adaptiveBase}/high/index.m3u8`
    };
    const {error:spotlightError}=await supabase.from("spotlights")
      .update({processing_status:"ready",playback_variants:variants,processing_error:null})
      .eq("id",job.spotlight_id);
    if(spotlightError) throw spotlightError;
    await supabase.from("spotlight_processing_jobs")
      .update({status:"completed",progress:100,updated_at:new Date().toISOString(),error_message:null})
      .eq("id",job.id);
    console.log(`Prepared Spotlight ${job.spotlight_id} into three adaptive qualities.`);
  } catch(error) {
    const message=String(error?.message ?? error).slice(0,1000);
    await supabase.from("spotlights").update({processing_status:"failed",processing_error:message}).eq("id",job.spotlight_id);
    await supabase.from("spotlight_processing_jobs")
      .update({status:"failed",error_message:message,updated_at:new Date().toISOString()}).eq("id",job.id);
    throw error;
  } finally {
    await rm(work,{recursive:true,force:true});
  }
}

const {data:jobs,error}=await supabase.from("spotlight_processing_jobs")
  .select("id,spotlight_id,owner_id,source_path,attempts")
  .eq("status","queued").order("created_at",{ascending:true}).limit(1);
if(error) throw error;
if(!jobs?.length) { console.log("No queued Spotlight videos."); process.exit(0); }
const job=jobs[0];
const {data:claimed,error:claimError}=await supabase.from("spotlight_processing_jobs")
  .update({status:"processing",attempts:job.attempts+1,progress:1,updated_at:new Date().toISOString()})
  .eq("id",job.id).eq("status","queued").select("id").maybeSingle();
if(claimError) throw claimError;
if(!claimed) { console.log("Another worker claimed the job."); process.exit(0); }
await processJob(job);
