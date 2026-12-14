import { useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "./lib/supabase";
import { Search, Upload, Gift, X, BadgeCheck } from "lucide-react";
import "./sticker-library.css";

type StickerRow = { id:string; name:string; storage_path:string; creator_id:string; pack_id:string; is_donation:boolean };
type Props = { mode:"editor"|"chat"; onSelect:(sticker:{id:string;name:string;url:string})=>void; onClose:()=>void };
const categories=["Active","Community","Reactions","Funny","Love","Animals","Greetings","Art"];
type ActiveSticker = {id:string;name:string;preview:string;url:string};
const formatFileSize=(bytes:number)=>bytes<1024*1024?`${(bytes/1024).toFixed(1)} KB`:`${(bytes/(1024*1024)).toFixed(2)} MB`;

export function StickerLibrary({mode,onSelect,onClose}:Props) {
  const [items,setItems]=useState<StickerRow[]>([]);
  const [activeStickers,setActiveStickers]=useState<ActiveSticker[]>([]);
  const [activeLoading,setActiveLoading]=useState(false);
  const [activeError,setActiveError]=useState("");
  const [query,setQuery]=useState("");
  const [category,setCategory]=useState("Community");
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState("");
  const [uploadOpen,setUploadOpen]=useState(false);
  const [packName,setPackName]=useState("");
  const [donate,setDonate]=useState(true);
  const fileRef=useRef<HTMLInputElement>(null);
  const [userId,setUserId]=useState<string|null>(null);
  const [badge,setBadge]=useState(false);
  const [progress,setProgress]=useState({stickers:0,users:0});
  const [previewFiles,setPreviewFiles]=useState<File[]>([]);
  const previewUrls=useMemo(()=>previewFiles.map(file=>({file,url:URL.createObjectURL(file)})),[previewFiles]);
  useEffect(()=>()=>previewUrls.forEach(item=>URL.revokeObjectURL(item.url)),[previewUrls]);

  const load=async()=>{
    const {data:auth}=await supabase.auth.getUser();
    const uid=auth.user?.id??null; setUserId(uid);
    const {data,error}=await supabase.from("stickers").select("id,name,storage_path,creator_id,pack_id,is_donation").eq("status","approved").order("created_at",{ascending:false}).limit(120);
    if(error){setMessage("Community stickers are temporarily unavailable.");return;}
    setItems((data??[]) as StickerRow[]);
    if(uid){
      const {data:b}=await supabase.from("sticker_donator_badges").select("user_id").eq("user_id",uid).maybeSingle();setBadge(!!b);
      const {data:mine}=await supabase.from("stickers").select("id").eq("creator_id",uid).eq("is_donation",true).eq("status","approved");
      const {count}=await supabase.from("sticker_usage").select("user_id",{count:"exact",head:true}).in("sticker_id",(mine??[]).map(x=>x.id));
      setProgress({stickers:mine?.length??0,users:count??0});
    }
  };
  useEffect(()=>{void load();},[]);
  useEffect(()=>{
    if(category!=="Active")return;
    const apiKey=import.meta.env.VITE_GIPHY_API_KEY;
    if(!apiKey){setActiveStickers([]);setActiveError("Active stickers are temporarily unavailable.");return;}
    const controller=new AbortController();let alive=true;
    const fetchActive=async()=>{
      setActiveLoading(true);setActiveError("");
      try{
        const params=new URLSearchParams({api_key:apiKey,rating:"g",limit:"24"});
        const response=await fetch("https://api.giphy.com/v1/stickers/trending?"+params.toString(),{signal:controller.signal});
        if(!response.ok)throw new Error("GIPHY request failed");
        const payload=await response.json() as {data?:Array<{id:string;title?:string;images?:{fixed_width_small?:{url?:string};fixed_height?:{url?:string};downsized_medium?:{url?:string}}}>};
        const results=(payload.data??[]).flatMap(sticker=>{
          const preview=sticker.images?.fixed_width_small?.url??sticker.images?.fixed_height?.url;
          const url=sticker.images?.downsized_medium?.url??preview;
          return preview&&url?[{id:sticker.id,name:sticker.title||"Active sticker",preview,url}]:[];
        });
        if(alive){setActiveStickers(results);if(!results.length)setActiveError("No active stickers are available right now.");}
      }catch(error){if(alive&&!(error instanceof DOMException&&error.name==="AbortError")){setActiveStickers([]);setActiveError("Could not load active stickers. Please try again.");}}
      finally{if(alive)setActiveLoading(false);}
    };
    void fetchActive();return()=>{alive=false;controller.abort();};
  },[category]);
  const visible=useMemo(()=>items.filter(item=>(category==="Community"||category==="Active"||item.name.toLowerCase().includes(category.toLowerCase()))&&item.name.toLowerCase().includes(query.toLowerCase())),[items,query,category]);
  const publicUrl=(path:string)=>supabase.storage.from("passogram-stickers").getPublicUrl(path).data.publicUrl;
  const choose=async(item:StickerRow)=>{
    if(userId) await supabase.from("sticker_usage").upsert({sticker_id:item.id,user_id:userId},{onConflict:"sticker_id,user_id",ignoreDuplicates:true});
    onSelect({id:item.id,name:item.name,url:publicUrl(item.storage_path)});
  };
  const submit=async()=>{
    const files=Array.from(fileRef.current?.files??[]);
    if(!userId){setMessage("Sign in to upload or donate stickers.");return;}
    if(!packName.trim()||!files.length){setMessage("Add a pack name and choose at least one sticker.");return;}
    if(files.length>30){setMessage("A pack can contain up to 30 stickers.");return;}
    const invalid=files.find(file=>!["image/png","image/webp","image/gif","image/jpeg"].includes(file.type)||file.size>20*1024*1024);
    if(invalid){setMessage("Use PNG, WebP, GIF or JPG/JPEG files up to 20 MB each.");return;}
    setBusy(true);setMessage("");
    try{
      const {data:pack,error:packError}=await supabase.from("sticker_packs").insert({creator_id:userId,name:packName.trim(),category, status:"pending",is_donation:donate}).select("id").single();
      if(packError||!pack)throw packError??new Error("Could not create sticker pack.");
      for(const file of files){
        const path=userId+"/"+crypto.randomUUID()+"-"+file.name.replace(/[^a-zA-Z0-9._-]/g,"_");
        const {error:uploadError}=await supabase.storage.from("passogram-stickers").upload(path,file,{contentType:file.type,upsert:false});
        if(uploadError)throw uploadError;
        const {error:rowError}=await supabase.from("stickers").insert({pack_id:pack.id,creator_id:userId,name:file.name.replace(/\\.[^.]+$/,"").slice(0,60)||"Sticker",storage_path:path,mime_type:file.type,status:"pending",is_donation:donate});
        if(rowError)throw rowError;
      }
      setMessage("Submitted for moderation. Your pack will appear after approval.");
      setUploadOpen(false);setPackName("");setPreviewFiles([]);if(fileRef.current)fileRef.current.value="";
    }catch(error){setMessage(error instanceof Error?error.message:"Upload failed. Please try again.");}
    finally{setBusy(false);}
  };
  return <div className="pg-sticker-backdrop" role="dialog" aria-modal="true" aria-label="Passogram stickers">
    <section className="pg-sticker-panel" data-mode={mode}>
      <header><div><strong>Passogram Stickers</strong><small>One community library for Editor and Chat</small></div><button onClick={onClose} aria-label="Close"><X/></button></header>
      <label className="pg-sticker-search"><Search size={17}/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search community stickers"/></label>
      <div className="pg-sticker-categories">{categories.map(c=><button className={category===c?"active":""} key={c} onClick={()=>setCategory(c)}>{c}</button>)}</div>
      {badge&&<div className="pg-sticker-badge"><BadgeCheck size={17}/> Verified Passogram Sticker Donator</div>}
      {category==="Active"?<div className="pg-sticker-grid">{activeStickers.filter(item=>item.name.toLowerCase().includes(query.toLowerCase())).map(item=><button key={item.id} onClick={()=>onSelect({id:"giphy-"+item.id,name:item.name,url:item.url})} title={item.name}><img src={item.preview} alt={item.name} loading="lazy"/><small>{item.name}</small></button>)}</div>:<div className="pg-sticker-grid">{visible.map(item=><button key={item.id} onClick={()=>void choose(item)} title={item.name}><img src={publicUrl(item.storage_path)} alt={item.name} loading="lazy"/><small>{item.name}</small></button>)}</div>}
      {category==="Active"&&activeLoading&&<p className="pg-sticker-empty">Loading active stickers…</p>}
      {category==="Active"&&activeError&&<p className="pg-sticker-empty">{activeError}</p>}
      {category!=="Active"&&!visible.length&&<p className="pg-sticker-empty">No approved community stickers yet. Be the first to contribute.</p>}
      <div className="pg-sticker-actions"><button onClick={()=>setUploadOpen(v=>!v)}><Upload size={17}/> Upload stickers</button><button onClick={()=>{setDonate(true);setUploadOpen(true);}}><Gift size={17}/> Donate stickers</button></div>
      {uploadOpen&&<div className="pg-sticker-upload">
        <strong>Contribute a sticker pack</strong>
        <input value={packName} onChange={e=>setPackName(e.target.value)} placeholder="Pack name"/>
        <select value={category} onChange={e=>setCategory(e.target.value)}>{categories.filter(c=>c!=="Community"&&c!=="Active").map(c=><option key={c}>{c}</option>)}</select>
        <label className="pg-sticker-file">Choose PNG, WebP, GIF or JPG/JPEG files · up to 20 MB each<input ref={fileRef} type="file" accept="image/png,image/webp,image/gif,image/jpeg,.jpg,.jpeg" multiple onChange={e=>setPreviewFiles(Array.from(e.target.files??[]))}/></label>
        {previewUrls.length>0&&<div className="pg-sticker-donation-preview"><div className="pg-sticker-preview-heading"><strong>Donation preview</strong><span>{previewUrls.length} sticker{previewUrls.length===1?"":"s"} · {formatFileSize(previewFiles.reduce((total,file)=>total+file.size,0))} total</span></div><div className="pg-sticker-preview-grid">{previewUrls.map(({file,url})=><div className="pg-sticker-preview-item" key={file.name+file.size+file.lastModified}><img src={url} alt={file.name}/><small>{file.name}</small><small className="pg-sticker-file-size">{formatFileSize(file.size)}</small><button type="button" onClick={()=>{const next=previewFiles.filter(item=>item!==file);setPreviewFiles(next);if(fileRef.current){const dt=new DataTransfer();next.forEach(item=>dt.items.add(item));fileRef.current.files=dt.files;}}} aria-label={"Remove "+file.name}>×</button></div>)}</div></div> }
        <label className="pg-sticker-donate"><input type="checkbox" checked={donate} onChange={e=>setDonate(e.target.checked)}/> Donate to the public Passogram library</label>
        <p>Donated stickers are reviewed before publishing. Only approved donated stickers count toward donator verification.</p>
        <button disabled={busy} onClick={()=>void submit()}>{busy?"Submitting…":"Submit for review"}</button>
      </div>}
      {userId&&<div className="pg-sticker-progress"><strong>Donator progress</strong><span>{progress.stickers}/10 approved donated stickers · {progress.users}/201+ unique users reached</span></div>}
      {message&&<p className="pg-sticker-message">{message}</p>}
    </section>
  </div>;
}
