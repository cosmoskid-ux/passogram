import { useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "./lib/supabase";
import { Search, Upload, Gift, X, BadgeCheck } from "lucide-react";
import "./sticker-library.css";

type StickerRow = { id:string; name:string; storage_path:string; creator_id:string; pack_id:string; is_donation:boolean };
type Props = { mode:"editor"|"chat"; onSelect:(sticker:{id:string;name:string;url:string})=>void; onClose:()=>void };
const categories=["Community","Reactions","Funny","Love","Animals","Greetings","Art"];

export function StickerLibrary({mode,onSelect,onClose}:Props) {
  const [items,setItems]=useState<StickerRow[]>([]);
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
  const visible=useMemo(()=>items.filter(item=>(category==="Community"||item.name.toLowerCase().includes(category.toLowerCase()))&&item.name.toLowerCase().includes(query.toLowerCase())),[items,query,category]);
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
    setBusy(true);setMessage("");
    try{
      const {data:pack,error:packError}=await supabase.from("sticker_packs").insert({creator_id:userId,name:packName.trim(),category, status:"pending",is_donation:donate}).select("id").single();
      if(packError||!pack)throw packError??new Error("Could not create sticker pack.");
      for(const file of files){
        if(!["image/png","image/webp","image/gif"].includes(file.type)||file.size>5*1024*1024)throw new Error("Use PNG, WebP or GIF files up to 5 MB each.");
        const path=userId+"/"+crypto.randomUUID()+"-"+file.name.replace(/[^a-zA-Z0-9._-]/g,"_");
        const {error:uploadError}=await supabase.storage.from("passogram-stickers").upload(path,file,{contentType:file.type,upsert:false});
        if(uploadError)throw uploadError;
        const {error:rowError}=await supabase.from("stickers").insert({pack_id:pack.id,creator_id:userId,name:file.name.replace(/\\.[^.]+$/,"").slice(0,60)||"Sticker",storage_path:path,mime_type:file.type,status:"pending",is_donation:donate});
        if(rowError)throw rowError;
      }
      setMessage("Submitted for moderation. Your pack will appear after approval.");
      setUploadOpen(false);setPackName("");if(fileRef.current)fileRef.current.value="";
    }catch(error){setMessage(error instanceof Error?error.message:"Upload failed. Please try again.");}
    finally{setBusy(false);}
  };
  return <div className="pg-sticker-backdrop" role="dialog" aria-modal="true" aria-label="Passogram stickers">
    <section className="pg-sticker-panel" data-mode={mode}>
      <header><div><strong>Passogram Stickers</strong><small>One community library for Editor and Chat</small></div><button onClick={onClose} aria-label="Close"><X/></button></header>
      <label className="pg-sticker-search"><Search size={17}/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search community stickers"/></label>
      <div className="pg-sticker-categories">{categories.map(c=><button className={category===c?"active":""} key={c} onClick={()=>setCategory(c)}>{c}</button>)}</div>
      {badge&&<div className="pg-sticker-badge"><BadgeCheck size={17}/> Verified Passogram Sticker Donator</div>}
      <div className="pg-sticker-grid">{visible.map(item=><button key={item.id} onClick={()=>void choose(item)} title={item.name}><img src={publicUrl(item.storage_path)} alt={item.name} loading="lazy"/><small>{item.name}</small></button>)}</div>
      {!visible.length&&<p className="pg-sticker-empty">No approved stickers found yet. Be the first to contribute.</p>}
      <div className="pg-sticker-actions"><button onClick={()=>setUploadOpen(v=>!v)}><Upload size={17}/> Upload stickers</button><button onClick={()=>{setDonate(true);setUploadOpen(true);}}><Gift size={17}/> Donate stickers</button></div>
      {uploadOpen&&<div className="pg-sticker-upload">
        <strong>Contribute a sticker pack</strong>
        <input value={packName} onChange={e=>setPackName(e.target.value)} placeholder="Pack name"/>
        <select value={category} onChange={e=>setCategory(e.target.value)}>{categories.filter(c=>c!=="Community").map(c=><option key={c}>{c}</option>)}</select>
        <label className="pg-sticker-file">Choose PNG, WebP or GIF files<input ref={fileRef} type="file" accept="image/png,image/webp,image/gif" multiple/></label>
        <label className="pg-sticker-donate"><input type="checkbox" checked={donate} onChange={e=>setDonate(e.target.checked)}/> Donate to the public Passogram library</label>
        <p>Donated stickers are reviewed before publishing. Only approved donated stickers count toward donator verification.</p>
        <button disabled={busy} onClick={()=>void submit()}>{busy?"Submitting…":"Submit for review"}</button>
      </div>}
      {userId&&<div className="pg-sticker-progress"><strong>Donator progress</strong><span>{progress.stickers}/10 approved donated stickers · {progress.users}/201+ unique users reached</span></div>}
      {message&&<p className="pg-sticker-message">{message}</p>}
    </section>
  </div>;
}
