import { useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "./lib/supabase";
import { ArrowLeft, Search, Upload, Gift, X, BadgeCheck, ChartNoAxesCombined, ImagePlus, ChevronDown, Star, TrendingUp, ShieldCheck } from "lucide-react";
import "./sticker-library.css";

type StickerRow = { id:string; name:string; storage_path:string; creator_id:string; pack_id:string; is_donation:boolean; sticker_packs?:{destinations?:string[];category?:string}|null };
type Props = { mode:"editor"|"chat"; onSelect:(sticker:{id:string;name:string;url:string})=>void; onClose:()=>void };
const categories=["Active","Community","Reactions","Love","Animals","Greetings","Art"];
type Reward = {sticker_id:string;distinct_users:number;repeat_users:number};
type Submission = {id:string;name:string;status:string;created_at:string;is_donation:boolean;review_note?:string|null;sticker_packs?:{destinations?:string[]}|null};
type ModerationItem = {pack_id:string;sticker_id:string;pack_name:string;sticker_name:string;storage_path:string;mime_type:string;creator_id:string;creator_username:string|null;creator_avatar_url:string|null;destinations:string[];is_donation:boolean;submitted_at:string};
type Analytics = {sticker_id:string;sticker_name:string;storage_path:string;destinations:string[];total_uses:number;distinct_users:number;repeat_users:number;has_star_watermark:boolean;has_verified_star:boolean};
const formatCount=(value:number)=>new Intl.NumberFormat().format(value);

export function StickerLibrary({mode,onSelect,onClose}:Props) {
  const [items,setItems]=useState<StickerRow[]>([]);
  const [activeStickers,setActiveStickers]=useState<Array<{id:string;name:string;preview:string;url:string}>>([]);
  const [savedStickers,setSavedStickers]=useState<Array<{id:string;name:string;url:string}>>([]);
  const [savedLoading,setSavedLoading]=useState(false);
  const [activeLoading,setActiveLoading]=useState(false);
  const [activeError,setActiveError]=useState("");
  const [query,setQuery]=useState("");
  const [category,setCategory]=useState("Community");
  const [screen,setScreen]=useState<"studio"|"upload"|"donate"|"track"|"destinations"|"submissions"|"moderation">("studio");
  const [contributorMode,setContributorMode]=useState<"upload"|"donate">("upload");
  const [destinations,setDestinations]=useState<string[]>(["Community"]);
  const [selectedFile,setSelectedFile]=useState<File|null>(null);
  const [stickerName,setStickerName]=useState("");
  const [username,setUsername]=useState("");
  const [userId,setUserId]=useState<string|null>(null);
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState("");
  const [analytics,setAnalytics]=useState<Analytics[]>([]);
  const [submissions,setSubmissions]=useState<Submission[]>([]);
  const [submissionsLoading,setSubmissionsLoading]=useState(false);
  const [isModerator,setIsModerator]=useState(false);
  const [moderationItems,setModerationItems]=useState<ModerationItem[]>([]);
  const [moderationLoading,setModerationLoading]=useState(false);
  const [moderationBusyId,setModerationBusyId]=useState("");
  const [reviewNote,setReviewNote]=useState("");
  const [categoryRewards,setCategoryRewards]=useState<Reward[]>([]);
  const [badge,setBadge]=useState(false);
  const fileRef=useRef<HTMLInputElement>(null);
  const screenHistory=useRef<Array<"studio"|"upload"|"donate"|"track"|"destinations"|"submissions"|"moderation">>([]);
  const navigate=(next:"studio"|"upload"|"donate"|"track"|"destinations"|"submissions"|"moderation")=>{screenHistory.current.push(screen);window.history.pushState({passogramSticker:true},"","#passogram-stickers");setScreen(next)};
  const previewUrl=useMemo(()=>selectedFile?URL.createObjectURL(selectedFile):"",[selectedFile]);
  useEffect(()=>()=>{if(previewUrl)URL.revokeObjectURL(previewUrl)},[previewUrl]);

  const load=async()=>{
    const {data:auth}=await supabase.auth.getUser();
    const uid=auth.user?.id??null;setUserId(uid);
    if(uid){
      const {data:moderator,error:moderatorError}=await supabase.rpc("is_sticker_moderator");
      setIsModerator(!moderatorError&&moderator===true);
    }else setIsModerator(false);
    if(uid){
      const {data:profile}=await supabase.from("profiles").select("username").eq("id",uid).maybeSingle();
      setUsername(profile?.username??"");
      const {data:b}=await supabase.from("sticker_donator_badges").select("user_id").eq("user_id",uid).maybeSingle();setBadge(!!b);
    }
    const {data,error}=await supabase.from("stickers").select("id,name,storage_path,creator_id,pack_id,is_donation,sticker_packs(destinations,category)").eq("status","approved").order("created_at",{ascending:false}).limit(300);
    if(error){setMessage("Community stickers are temporarily unavailable.");return;}
    setItems((data??[]) as StickerRow[]);
  };
  const loadSubmissions=async()=>{
    if(!userId){setSubmissions([]);return}
    setSubmissionsLoading(true);
    const {data,error}=await supabase.from("stickers").select("id,name,status,created_at,is_donation,review_note,sticker_packs(destinations)").eq("creator_id",userId).order("created_at",{ascending:false}).limit(50);
    if(error){setMessage("Submission status is temporarily unavailable. Please try again.");}
    else setSubmissions((data??[]) as Submission[]);
    setSubmissionsLoading(false);
  };
  const loadModeration=async()=>{
    if(!isModerator){setModerationItems([]);return;}
    setModerationLoading(true);
    const {data,error}=await supabase.rpc("get_pending_sticker_moderation");
    if(error){setMessage("The moderation queue could not be loaded. Please refresh and try again.");}
    else setModerationItems((data??[]) as ModerationItem[]);
    setModerationLoading(false);
  };
  const reviewSubmission=async(item:ModerationItem,decision:"approved"|"rejected")=>{
    setModerationBusyId(item.pack_id);setMessage("");
    const {error}=await supabase.rpc("review_sticker_submission",{target_pack_id:item.pack_id,decision,review_note:decision==="rejected"?reviewNote.trim():null});
    if(error){setMessage(error.message||"This sticker could not be reviewed. Please try again.");}
    else{
      setMessage(decision==="approved"?"Sticker approved and added to its selected sections.":"Sticker rejected. The creator can see the review note.");
      setReviewNote("");
      await Promise.all([loadModeration(),load()]);
    }
    setModerationBusyId("");
  };
  const loadAnalytics=async()=>{
    const {data,error}=await supabase.rpc("get_my_sticker_analytics");
    if(error){setMessage("Sticker tracking is temporarily unavailable. Please try again.");return;}
    setAnalytics((data??[]) as Analytics[]);
  };
  useEffect(()=>{
    window.history.pushState({passogramStickerRoot:true},"","#passogram-stickers");
    const handleBack=()=>{
      const previous=screenHistory.current.pop();
      if(previous){setScreen(previous);setMessage("");}
      window.history.pushState({passogramSticker:true},"","#passogram-stickers");
    };
    window.addEventListener("popstate",handleBack);
    return()=>window.removeEventListener("popstate",handleBack);
  },[]);
  useEffect(()=>{void load()},[]);
  useEffect(()=>{if(category==="Active"||category==="My Saved")return;let alive=true;void supabase.rpc("get_category_sticker_rewards",{category_name:category}).then(({data,error})=>{if(!alive)return;if(error){console.warn("Sticker reward markers could not be loaded:",error.message);return}setCategoryRewards((data??[]) as Reward[])});return()=>{alive=false}},[category]);
  useEffect(()=>{if(category!=="My Saved"||!userId){setSavedStickers([]);return;}let alive=true;setSavedLoading(true);void (async()=>{const {data,error}=await supabase.from("passogram_user_saved_stickers").select("id,name,storage_path").eq("user_id",userId).order("created_at",{ascending:false});if(error)throw error;const saved=await Promise.all((data??[]).map(async(item:any)=>{const {data:signed}=await supabase.storage.from("passogram-user-stickers").createSignedUrl(item.storage_path,3600);return signed?.signedUrl?{id:item.id,name:item.name,url:signed.signedUrl}:null;}));if(alive)setSavedStickers(saved.filter(Boolean) as Array<{id:string;name:string;url:string}>);})().catch(()=>{if(alive)setMessage("Your saved stickers could not be loaded. Please try again.");}).finally(()=>{if(alive)setSavedLoading(false)});return()=>{alive=false}},[category,userId]);
  useEffect(()=>{if(screen==="track")void loadAnalytics();if(screen==="submissions")void loadSubmissions();if(screen==="moderation")void loadModeration()},[screen,userId,isModerator]);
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
        const results=(payload.data??[]).flatMap(sticker=>{const preview=sticker.images?.fixed_width_small?.url??sticker.images?.fixed_height?.url;const url=sticker.images?.downsized_medium?.url??preview;return preview&&url?[{id:sticker.id,name:sticker.title||"Active sticker",preview,url}]:[]});
        if(alive){setActiveStickers(results);if(!results.length)setActiveError("No active stickers are available right now.");}
      }catch(error){if(alive&&!(error instanceof DOMException&&error.name==="AbortError")){setActiveStickers([]);setActiveError("Could not load active stickers. Please try again.");}}
      finally{if(alive)setActiveLoading(false)}
    };
    void fetchActive();return()=>{alive=false;controller.abort()};
  },[category]);
  const publicUrl=(path:string)=>supabase.storage.from("passogram-stickers").getPublicUrl(path).data.publicUrl;
  const rewardById=useMemo(()=>new Map(categoryRewards.map(item=>[item.sticker_id,item])),[categoryRewards]);
  const visible=useMemo(()=>items.filter(item=>(item.sticker_packs?.destinations?.includes(category)||item.sticker_packs?.category===category)&&item.name.toLowerCase().includes(query.toLowerCase())).sort((a,b)=>Number((rewardById.get(b.id)?.distinct_users??0)>=10000)-Number((rewardById.get(a.id)?.distinct_users??0)>=10000)),[items,query,category,rewardById]);
  const choose=async(item:StickerRow)=>{
    if(userId){
      const {error}=await supabase.from("sticker_usage_events").insert({sticker_id:item.id,user_id:userId});
      if(error)console.warn("Sticker use event was not recorded:",error.message);
      await supabase.from("sticker_usage").upsert({sticker_id:item.id,user_id:userId},{onConflict:"sticker_id,user_id",ignoreDuplicates:true});
    }
    onSelect({id:item.id,name:item.name,url:publicUrl(item.storage_path)});
  };
  const toggleDestination=(value:string)=>setDestinations(current=>current.includes(value)?current.filter(item=>item!==value):[...current,value]);
  const openContributor=(donation:boolean)=>{
    setContributorMode(donation?"donate":"upload");navigate(donation?"donate":"upload");setSelectedFile(null);setStickerName("");setMessage("");
    setDestinations([categories.includes(category)&&category!=="Active"?category:"Community"]);
  };
  const submit=async()=>{
    if(!userId){setMessage("Sign in to upload or donate stickers.");return}
    if(!selectedFile){setMessage("Choose a sticker image from your gallery first.");return}
    if(!destinations.length){setMessage("Choose at least one destination.");return}
    if(!["image/png","image/webp","image/gif","image/jpeg"].includes(selectedFile.type)||selectedFile.size>20*1024*1024){setMessage("Use PNG, WebP, GIF or JPG/JPEG files up to 20 MB.");return}
    if(screen==="upload"&&!stickerName.trim()){setMessage("Enter a name for your sticker.");return}
    if(screen==="donate"&&!username.trim()){setMessage("Your Passogram username could not be loaded. Please sign in again.");return}
    setBusy(true);setMessage("");
    let uploadedPath="";
    try{
      const donation=screen==="donate";
      const {data:pack,error:packError}=await supabase.from("sticker_packs").insert({
        creator_id:userId,name:donation?username.trim():stickerName.trim(),category:destinations[0],
        destinations,status:"pending",is_donation:donation
      }).select("id").single();
      if(packError||!pack)throw packError??new Error("Could not create the sticker submission.");
      uploadedPath=userId+"/"+crypto.randomUUID()+"-"+selectedFile.name.replace(/[^a-zA-Z0-9._-]/g,"_");
      const {error:uploadError}=await supabase.storage.from("passogram-stickers").upload(uploadedPath,selectedFile,{contentType:selectedFile.type,upsert:false});
      if(uploadError)throw uploadError;
      const name=donation?(selectedFile.name.replace(/\.[^.]+$/,"").slice(0,60)||"Sticker"):stickerName.trim().slice(0,60);
      const {error:rowError}=await supabase.from("stickers").insert({pack_id:pack.id,creator_id:userId,name,storage_path:uploadedPath,mime_type:selectedFile.type,status:"pending",is_donation:donation});
      if(rowError)throw rowError;
      setMessage(donation?"Donation submitted for moderation. Your username is attached as the donor.":"Sticker submitted for moderation.");
      setSelectedFile(null);setStickerName("");if(fileRef.current)fileRef.current.value="";
      await load();
    }catch(error){setMessage(error instanceof Error?error.message:"Sticker submission failed. Please try again.")}
    finally{setBusy(false)}
  };
  const back=()=>{setScreen("studio");screenHistory.current=[];setMessage("")};
  const totalReach=analytics.reduce((sum,item)=>sum+Number(item.distinct_users),0);
  const totalRepeatUsers=analytics.reduce((sum,item)=>sum+Number(item.repeat_users),0);
  return <div className="pg-sticker-backdrop" role="dialog" aria-modal="true" aria-label="Passogram Sticker Studio">
    <section className="pg-sticker-panel" data-mode={mode}>
      {screen==="studio"?<>
        <header><div><strong>Sticker Studio</strong><small>Your stickers, your community.</small></div><button onClick={onClose} aria-label="Close"><X/></button></header>
        <label className="pg-sticker-search"><Search size={17}/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search stickers"/></label>
        <div className="pg-sticker-categories">{categories.map(c=><button className={category===c?"active":""} key={c} onClick={()=>setCategory(c)}>{c}</button>)}<button className={category==="My Saved"?"active":""} onClick={()=>setCategory("My Saved")}>My Saved</button></div>
        {badge&&<div className="pg-sticker-badge"><BadgeCheck size={17}/> Verified Passogram Sticker Donator</div>}
        {category==="Active"?<div className="pg-sticker-grid">{activeStickers.filter(item=>item.name.toLowerCase().includes(query.toLowerCase())).map(item=><button key={item.id} onClick={()=>onSelect({id:"giphy-"+item.id,name:item.name,url:item.url})} title={item.name}><img src={item.preview} alt={item.name} loading="lazy"/><small>{item.name}</small></button>)}</div>:category==="My Saved"?<div className="pg-sticker-grid">{savedStickers.filter(item=>item.name.toLowerCase().includes(query.toLowerCase())).map(item=><button key={item.id} onClick={()=>onSelect({id:item.id,name:item.name,url:item.url})} title={item.name}><img src={item.url} alt={item.name} loading="lazy"/><small>{item.name}</small></button>)}</div>:<div className="pg-sticker-grid">{visible.map(item=><button key={item.id} onClick={()=>void choose(item)} title={item.name}><img src={publicUrl(item.storage_path)} alt={item.name} loading="lazy"/><small>{item.name}</small>{(rewardById.get(item.id)?.distinct_users??0)>=1000&&<span className="pg-sticker-card-star" aria-label={(rewardById.get(item.id)?.repeat_users??0)>=1000?"Verified star watermark":"Star watermark"}>⭐{(rewardById.get(item.id)?.repeat_users??0)>=1000&&<b>✓</b>}</span>}</button>)}</div>}
        {category==="Active"&&activeLoading&&<p className="pg-sticker-empty">Loading active stickers…</p>}
        {category==="Active"&&activeError&&<p className="pg-sticker-empty">{activeError}</p>}
        {category==="My Saved"&&savedLoading&&<p className="pg-sticker-empty">Loading your saved stickers…</p>}
        {category==="My Saved"&&!savedLoading&&!savedStickers.length&&<p className="pg-sticker-empty">Your saved drawings will appear here.</p>}
        {category!=="Active"&&category!=="My Saved"&&!visible.length&&<p className="pg-sticker-empty">No approved stickers in this section yet.</p>}
        <div className="pg-sticker-actions"><button onClick={()=>openContributor(false)}><Upload size={17}/> Upload stickers</button><button onClick={()=>openContributor(true)}><Gift size={17}/> Donate stickers</button></div>
        <button className="pg-sticker-track-button" onClick={()=>{setMessage("");navigate("submissions")}}>View submission process</button>
        {isModerator&&<button className="pg-sticker-track-button pg-sticker-moderation-entry" onClick={()=>{setMessage("");navigate("moderation")}}><ShieldCheck size={18}/> Moderation Centre</button>}
        <button className="pg-sticker-track-button" onClick={()=>{setMessage("");navigate("track")}}><ChartNoAxesCombined size={18}/> Track</button>
        {message&&<p className="pg-sticker-message">{message}</p>}
      </>:screen==="submissions"?<>
        <header><button className="pg-sticker-back" onClick={back} aria-label="Back"><ArrowLeft/></button><div><strong>Submission process</strong><small>Follow the progress of your stickers.</small></div><button onClick={()=>void loadSubmissions()} aria-label="Refresh status"><TrendingUp/></button></header>
        <div className="pg-sticker-submission-intro">Every sticker is checked before it appears publicly. Pending stickers stay private until approved.</div>
        {submissionsLoading?<p className="pg-sticker-empty">Loading your submissions…</p>:!submissions.length?<p className="pg-sticker-empty">You have no sticker submissions yet.</p>:<div className="pg-sticker-submission-list">{submissions.map(item=>{const status=item.status.toLowerCase();const approved=status==="approved";const rejected=status==="rejected";return <article className="pg-sticker-submission-card" key={item.id}><div className="pg-sticker-submission-top"><strong>{item.name}</strong><span data-status={approved?"approved":rejected?"rejected":"pending"}>{approved?"Approved":rejected?"Not approved":"Under review"}</span></div><small>{item.is_donation?"Donation":"Upload"} · {(item.sticker_packs?.destinations??[]).join(", ")||"Community"} · {new Date(item.created_at).toLocaleDateString()}</small><div className="pg-sticker-process-steps"><div className="done"><i/> <span>Submitted</span></div><div className={approved||rejected?"done":"current"}><i/> <span>{rejected?"Review completed":approved?"Review approved":"Moderation review"}</span></div><div className={approved?"done":""}><i/> <span>{approved?"Published in selected section":"Appears after approval"}</span></div></div>{rejected&&<p className="pg-sticker-submission-note">{item.review_note||"This sticker was not approved. You can make changes and submit it again."}</p>}</article>})}</div>}
        {message&&<p className="pg-sticker-message">{message}</p>}
      </>:screen==="moderation"?<>
        <header><button className="pg-sticker-back" onClick={back} aria-label="Back"><ArrowLeft/></button><div><strong>Moderation Centre</strong><small>Review community sticker submissions.</small></div><button onClick={()=>void loadModeration()} aria-label="Refresh moderation queue"><TrendingUp/></button></header>
        <div className="pg-sticker-submission-intro">Check each sticker before approving it. Approved stickers appear in the creator’s selected sections.</div>
        {moderationLoading?<p className="pg-sticker-empty">Loading moderation queue…</p>:!moderationItems.length?<p className="pg-sticker-empty">No pending stickers. You’re all caught up.</p>:<div className="pg-sticker-moderation-list">{moderationItems.map(item=><article className="pg-sticker-moderation-card" key={`${item.pack_id}-${item.sticker_id}`}>
          <div className="pg-sticker-moderation-preview"><img src={publicUrl(item.storage_path)} alt={item.sticker_name}/><div><strong>{item.pack_name}</strong><small>{item.sticker_name}</small><small>By @{item.creator_username||"Passogram member"} · {item.is_donation?"Donation":"Upload"}</small><small>{new Date(item.submitted_at).toLocaleString()}</small></div></div>
          <div className="pg-sticker-tags">{(item.destinations??[]).map(tag=><span key={tag}>{tag}</span>)}</div>
          <input className="pg-sticker-review-note" value={reviewNote} onChange={e=>setReviewNote(e.target.value)} placeholder="Optional note if rejecting"/>
          <div className="pg-sticker-moderation-actions"><button disabled={!!moderationBusyId} onClick={()=>void reviewSubmission(item,"approved")}>Approve</button><button disabled={!!moderationBusyId} onClick={()=>void reviewSubmission(item,"rejected")}>Reject</button></div>
        </article>)}</div>}
        {message&&<p className="pg-sticker-message">{message}</p>}
      </>:screen==="track"?<>
        <header><button className="pg-sticker-back" onClick={back} aria-label="Back"><ArrowLeft/></button><div><strong>Sticker Tracker</strong><small>See how far your stickers have travelled.</small></div><button onClick={onClose} aria-label="Close"><X/></button></header>
        <div className="pg-sticker-reach-card"><span>Combined sticker reach</span><strong>{formatCount(totalReach)}</strong><div className="pg-sticker-progress-track"><i style={{width:`${Math.min(100,totalReach/10000*100)}%`}}/></div><small>{formatCount(Math.max(0,10000-totalReach))} more to the 10,000-user Category Spotlight milestone</small></div>
        <div className="pg-sticker-milestones">
          <div><Star size={20}/><strong>1,000 users</strong><small>Gold star watermark</small></div>
          <div><BadgeCheck size={20}/><strong>1,000 repeat users</strong><small>Purple tick inside the star</small></div>
          <div><Gift size={20}/><strong>10 stickers + 201 users</strong><small>Donator verification</small></div>
          <div><TrendingUp size={20}/><strong>10,000 users</strong><small>Pin first in selected categories</small></div>
        </div>
        <h3 className="pg-sticker-section-title">Most Used Stickers</h3>
        <p className="pg-sticker-subtitle">Ranked by total recorded uses.</p>
        {!analytics.length?<p className="pg-sticker-empty">Your approved donated stickers and their performance will appear here.</p>:<div className="pg-sticker-analytics-list">{analytics.map((item,index)=><article className="pg-sticker-analytics-item" key={item.sticker_id}><img src={publicUrl(item.storage_path)} alt={item.sticker_name}/><div className="pg-sticker-analytics-copy"><strong>#{index+1} · {item.sticker_name}</strong><small>{formatCount(Number(item.total_uses))} uses · {formatCount(Number(item.distinct_users))} distinct users</small><small>{formatCount(Number(item.repeat_users))} users used it repeatedly</small><div className="pg-sticker-tags">{(item.destinations??[]).map(tag=><span key={tag}>{tag}</span>)}</div></div>{item.has_verified_star?<span className="pg-sticker-star-mark" title="Verified star">⭐<b>✓</b></span>:item.has_star_watermark?<span className="pg-sticker-star-mark" title="Star watermark">⭐</span>:null}</article>)}</div>}
        <p className="pg-sticker-subtitle">Repeat-user progress across your stickers: {formatCount(totalRepeatUsers)} qualifying repeat users.</p>
        {message&&<p className="pg-sticker-message">{message}</p>}
      </>:<>
        <header><button className="pg-sticker-back" onClick={back} aria-label="Back"><ArrowLeft/></button><div><strong>{contributorMode==="donate"?"Donate Stickers":"Upload Stickers"}</strong><small>{screen==="donate"?"Share your sticker with the Passogram community.":"Add a sticker to your own library."}</small></div><button onClick={onClose} aria-label="Close"><X/></button></header>
        <div className="pg-sticker-builder">
          <div className="pg-sticker-builder-left">
            <button className="pg-sticker-gallery-button" onClick={()=>fileRef.current?.click()}><ImagePlus size={19}/>Choose from gallery</button>
            <button className="pg-sticker-destination-button" onClick={()=>navigate("destinations")}><span>Destination</span><ChevronDown size={17}/><small>{destinations.length?destinations.join(", "):"Choose sections"}</small></button>
          </div>
          <div className="pg-sticker-builder-right">
            <div className="pg-sticker-image-preview">{previewUrl?<img src={previewUrl} alt="Selected sticker preview"/>:<><ImagePlus size={30}/><small>Sticker preview</small></>}</div>
            {contributorMode==="upload"?<label className="pg-sticker-name-field">Sticker name<input value={stickerName} onChange={e=>setStickerName(e.target.value)} placeholder="Enter sticker name"/></label>:<div className="pg-sticker-name-field"><span>Your username</span><strong>@{username||"Loading…"}</strong></div>}
          </div>
        </div>
        <input ref={fileRef} className="pg-sticker-hidden-file" type="file" accept="image/png,image/webp,image/gif,image/jpeg,.jpg,.jpeg" onChange={e=>setSelectedFile(e.target.files?.[0]??null)}/>
        {screen==="destinations"?null:<button className="pg-sticker-submit" disabled={busy} onClick={()=>void submit()}>{busy?"Submitting…":screen==="donate"?"Donate Stickers":"Upload Stickers"}</button>}
        {screen==="destinations"&&<div className="pg-sticker-destination-sheet"><strong>Choose destinations</strong><small>Select one or more Passogram sections.</small>{categories.filter(c=>c!=="Active").map(c=><label key={c}><span>{c}</span><input type="checkbox" checked={destinations.includes(c)} onChange={()=>toggleDestination(c)}/></label>)}<button onClick={()=>navigate(contributorMode)}>Done</button></div>}
        {message&&<p className="pg-sticker-message">{message}</p>}
      </>}
    </section>
  </div>;
}
