import { useEffect, useRef, useState, type FormEvent, type ChangeEvent, type CSSProperties, type PointerEvent as ReactPointerEvent, type MouseEvent as ReactMouseEvent } from "react";
import { ArrowLeft, Plus, Users, Square, Camera, ClipboardList, ImagePlus, MessageCircle, Shield, Crown, Trash2, X, Pin, UserPlus, Play, Pause, Bookmark, Copy, Pencil, Flag, MapPin, ExternalLink, Share2, Palette, ChevronRight, ChevronDown, Check } from "lucide-react";
import { GroupMessageComposer } from "./GroupMessageComposer";
import { supabase } from "./lib/supabase";
import { PollsPanel } from "./Polls";

type Member={id:string;name:string;role:"Admin"|"Moderator"|"Member";online:boolean;username?:string;avatarUrl?:string};
type Msg={id:string;sender:string;text:string;time:number;system?:boolean;audio?:string;imageUrl?:string;videoUrl?:string;kind?:"sticker"|"drawing"|"gif";reactions?:string[];reactionDetails?:Array<{emoji:string;users:Array<{id:string;name:string}>}>;reply?:string;replyToId?:string;replyToSender?:string;replyToImageUrl?:string;senderId?:string;senderUsername?:string;senderAvatarUrl?:string;attachmentPath?:string;deletedAt?:string;editedAt?:string;pinnedAt?:string;pending?:boolean};
type Poll={id:string;question:string;options:string[];votes:Record<string,string[]>;closed:boolean};
type EventItem={id:string;title:string;date:string;place:string;description:string;response:string};
type BoardItem={id:string;kind:string;title:string;body:string;metadata?:Record<string,any>};
type AlbumItem={id:string;name:string;src:string;video:boolean};
type ScreenDrawing={id:string;senderId:string;url:string;storagePath?:string};
type Group={id:string;name:string;title:string;avatar:string;theme:string;pinned:boolean;members:Member[];messages:Msg[];polls:Poll[];events:EventItem[];board:BoardItem[];album:AlbumItem[];cloud?:boolean;createdBy?:string};
const KEY="passogram-group-prototype-v1";
const THEMES=[{id:"midnight",label:"Midnight Serenity",bg:"#0b1224",panel:"#18223a",composer:"#202b43",accent:"#b5a1e8"},{id:"violet",label:"Lavender Mist",bg:"#171629",panel:"#25233b",composer:"#302d48",accent:"#c4b5e8"},{id:"gold",label:"Warm Horizon",bg:"#1d1a20",panel:"#302a32",composer:"#39323a",accent:"#d8bd91"},{id:"ocean",label:"Ocean Stillness",bg:"#0c1d27",panel:"#19313b",composer:"#203b46",accent:"#8fc5c5"},{id:"rose",label:"Rose Dusk",bg:"#211821",panel:"#362735",composer:"#413040",accent:"#d3a8bd"},{id:"forest",label:"Forest Retreat",bg:"#101f1b",panel:"#1c332b",composer:"#254035",accent:"#9fc1a7"}];
const GROUP_BACKGROUNDS=[{id:"lavender-haze",label:"Lavender Haze",value:"linear-gradient(145deg,#25213d 0%,#302844 48%,#182438 100%)"},{id:"quiet-ocean",label:"Quiet Ocean",value:"linear-gradient(145deg,#132b38 0%,#1b3b45 52%,#182738 100%)"},{id:"soft-dusk",label:"Soft Dusk",value:"linear-gradient(145deg,#302332 0%,#3b2b3d 50%,#202337 100%)"},{id:"sage-garden",label:"Sage Garden",value:"linear-gradient(145deg,#1a3028 0%,#284137 52%,#1a2930 100%)"},{id:"warm-sand",label:"Warm Sand",value:"linear-gradient(145deg,#39302b 0%,#443a36 52%,#292832 100%)"},{id:"night-sky",label:"Night Sky",value:"linear-gradient(145deg,#111b35 0%,#242847 52%,#171d31 100%)"}];
const MEMBERS:Member[]=[{id:"you",name:"You",role:"Admin",online:true},{id:"amara",name:"Amara",role:"Moderator",online:true},{id:"nia",name:"Nia",role:"Member",online:false},{id:"kai",name:"Kai",role:"Member",online:true}];
const SEED:Group={id:"passogram-friends",name:"Passogram Friends",title:"Little moments, shared together",avatar:"PF",theme:"midnight",pinned:true,members:MEMBERS,messages:[{id:"m1",sender:"Amara",text:"Welcome to our group ✨",time:Date.now()-3600000,},{id:"m2",sender:"You",text:"Let's plan something fun!",time:Date.now()-1800000}],polls:[],events:[],board:[{id:"b1",kind:"Announcement",title:"Welcome",body:"Use this board for plans, links and important group updates."}],album:[]};
function readGroups():Group[]{try{const raw=localStorage.getItem(KEY);if(raw===null)return [SEED];const value=JSON.parse(raw);return Array.isArray(value)?value:[SEED]}catch{return [SEED]}}
function id(prefix:string){return prefix+"-"+Math.random().toString(36).slice(2,9)}
function clock(time:number){return new Date(time).toLocaleTimeString([],{hour:"2-digit",minute:"2-digit"})}
function fileData(file:File):Promise<string>{return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result));reader.onerror=()=>reject(reader.error);reader.readAsDataURL(file)})}
function GroupVoicePlayer({src}:{src:string}){
 const audio=useRef<HTMLAudioElement|null>(null),[playing,setPlaying]=useState(false),[speed,setSpeed]=useState(1),[progress,setProgress]=useState(0),[duration,setDuration]=useState(0);
 useEffect(()=>{const node=audio.current;if(!node)return;const tick=()=>setProgress(node.currentTime),meta=()=>setDuration(Number.isFinite(node.duration)?node.duration:0),end=()=>setPlaying(false);node.addEventListener("timeupdate",tick);node.addEventListener("loadedmetadata",meta);node.addEventListener("ended",end);return()=>{node.removeEventListener("timeupdate",tick);node.removeEventListener("loadedmetadata",meta);node.removeEventListener("ended",end)}},[]);
 useEffect(()=>{if(audio.current)audio.current.playbackRate=speed},[speed]);
 function toggle(){const node=audio.current;if(!node)return;if(node.paused)void node.play().then(()=>setPlaying(true)).catch(()=>setPlaying(false));else{node.pause();setPlaying(false)}}
 const format=(n:number)=>Math.floor(n/60)+":"+String(Math.floor(n%60)).padStart(2,"0");
 return <div className="group-voice-player"><audio ref={audio} src={src} preload="metadata"/><button type="button" className="group-voice-play" onClick={toggle} aria-label={playing?"Pause voice note":"Play voice note"}>{playing?<Pause size={17}/>:<Play size={17}/>}</button><div className="group-voice-track"><div className="group-voice-wave">{Array.from({length:30},(_,i)=><i key={i} className={duration&&i/30<=progress/duration?"heard":""} style={{height:(8+((i*13)%20))+"px"}}/>)}</div><input aria-label="Voice note progress" type="range" min="0" max={duration||1} step=".1" value={Math.min(progress,duration||0)} onChange={e=>{if(audio.current){audio.current.currentTime=Number(e.target.value);setProgress(Number(e.target.value))}}}/><small>{format(progress)} / {format(duration)}</small></div><select aria-label="Playback speed" value={speed} onChange={e=>setSpeed(Number(e.target.value))}><option value="1">1×</option><option value="1.5">1.5×</option><option value="2">2×</option></select></div>
}


// Local-first group feature prototype; backend sync and calling providers remain separate integrations.
export default function GroupChatsScreen({onBack,onOpenProfile,initialGroupId}:{onBack:()=>void;onOpenProfile:(profile:{id:string;username:string|null;full_name:string|null;avatar_url:string|null})=>void;initialGroupId?:string|null}){
 const [groups,setGroups]=useState<Group[]>(readGroups),[activeId,setActiveId]=useState<string|null>(null),[tab,setTab]=useState("Chat");
 const [currentUserId,setCurrentUserId]=useState<string|null>(null),[currentProfile,setCurrentProfile]=useState<{username:string;full_name:string;avatar_url:string|null}|null>(null);
 const [selectedDrawing,setSelectedDrawing]=useState<Msg|null>(null),[drawingProfile,setDrawingProfile]=useState<Member|null>(null),[drawingBusy,setDrawingBusy]=useState(false);
 const [addMemberBusy,setAddMemberBusy]=useState(false),[addPeopleOpen,setAddPeopleOpen]=useState(false),[followerCandidates,setFollowerCandidates]=useState<Array<{id:string;username:string|null;full_name:string|null;avatar_url:string|null}>>([]),[selectedFollowerIds,setSelectedFollowerIds]=useState<string[]>([]),[followerSearch,setFollowerSearch]=useState(""),[followersLoading,setFollowersLoading]=useState(false),[screenAnnotation,setScreenAnnotation]=useState<ScreenDrawing|null>(null),[screenDrawingMenuOpen,setScreenDrawingMenuOpen]=useState(false);
 const [createOpen,setCreateOpen]=useState(false),[name,setName]=useState(""),[title,setTitle]=useState(""),[draft,setDraft]=useState("");
 const [profileOpen,setProfileOpen]=useState(false),[themeMenuOpen,setThemeMenuOpen]=useState(false),[backgroundGalleryOpen,setBackgroundGalleryOpen]=useState(false),[editingProfile,setEditingProfile]=useState(false),[profileNameDraft,setProfileNameDraft]=useState(""),[profileTitleDraft,setProfileTitleDraft]=useState(""),[chatBackgrounds,setChatBackgrounds]=useState<Record<string,string>>(()=>{try{return JSON.parse(localStorage.getItem("passogram-group-chat-backgrounds-v1")||"{}")}catch{return {}}}),[backgroundsHydrated,setBackgroundsHydrated]=useState(false),[avatarBusy,setAvatarBusy]=useState(false),[reply,setReply]=useState<Msg|null>(null),[toast,setToast]=useState("");
 const [groupActionTarget,setGroupActionTarget]=useState<Group|null>(null),[groupActionBusy,setGroupActionBusy]=useState(false),[pendingGroupAction,setPendingGroupAction]=useState<"clear"|"delete"|"leave"|null>(null);
 const [selectedMessage,setSelectedMessage]=useState<Msg|null>(null),[selectedReactionList,setSelectedReactionList]=useState<{emoji:string;users:Array<{id:string;name:string}>}|null>(null),[customReactionTarget,setCustomReactionTarget]=useState<Msg|null>(null),[unsendRemaining,setUnsendRemaining]=useState(9),[editingMessage,setEditingMessage]=useState<Msg|null>(null),[swipeMessageId,setSwipeMessageId]=useState<string|null>(null),[swipeOffset,setSwipeOffset]=useState(0);
 const [pollOpen,setPollOpen]=useState(false),[question,setQuestion]=useState(""),[options,setOptions]=useState(["",""]);
 const [pollComposerRequested,setPollComposerRequested]=useState(false),[timelinePolls,setTimelinePolls]=useState<Array<{id:string;createdAt:number;activityAt:number}>>([]);
 const [eventOpen,setEventOpen]=useState(false),[eventName,setEventName]=useState(""),[eventDate,setEventDate]=useState(""),[eventPlace,setEventPlace]=useState(""),[eventDescription,setEventDescription]=useState("");
 const [boardOpen,setBoardOpen]=useState(false),[boardKind,setBoardKind]=useState("Announcement"),[boardTitle,setBoardTitle]=useState(""),[boardBody,setBoardBody]=useState(""),[boardLocation,setBoardLocation]=useState<{latitude:number;longitude:number}|null>(null);
 const [recording,setRecording]=useState(false),[seconds,setSeconds]=useState(0);
 const recorder=useRef<MediaRecorder|null>(null),chunks=useRef<Blob[]>([]),started=useRef(0),fileInput=useRef<HTMLInputElement>(null),avatarInput=useRef<HTMLInputElement>(null),backgroundInput=useRef<HTMLInputElement>(null),messageEnd=useRef<HTMLDivElement>(null),groupMessageContainer=useRef<HTMLDivElement>(null),shouldAutoScrollGroup=useRef(true),pendingOwnGroupScroll=useRef(false),lastScrollGroupId=useRef<string|null>(null),lastScrollTab=useRef<string|null>(null),lastGroupMessageCount=useRef(0),drawingLongPress=useRef<number|null>(null),screenDrawingLongPress=useRef<number|null>(null),screenDrawingPointer=useRef<{pointerId:number;x:number;y:number;drawingId:string}|null>(null),screenAnnotationRef=useRef<ScreenDrawing|null>(null),messageLongPress=useRef<number|null>(null),messageGesture=useRef<{id:string;pointerId:number;startX:number;startY:number;swiping:boolean}|null>(null),groupLongPressTimer=useRef<number|null>(null),groupLongPressOrigin=useRef<{x:number;y:number;pointerId:number}|null>(null),suppressGroupOpen=useRef(false);
 const reactionRequests=useRef(new Set<string>()),sendingText=useRef(false);
 const group=groups.find(item=>item.id===activeId)||null,theme=THEMES.find(item=>item.id===group?.theme)||THEMES[0],admin=group?.cloud?group.createdBy===currentUserId||!!group.members.some(member=>member.id===currentUserId&&member.role==="Admin"):!!group?.members.some(member=>member.id==="you"&&member.role==="Admin");
 const groupTimelineItems=group?[...group.messages.map(message=>({type:"message" as const,id:message.id,time:message.time,message})),...timelinePolls.map(poll=>({type:"poll" as const,id:poll.id,time:poll.activityAt}))].sort((a,b)=>a.time-b.time||(a.type===b.type?0:a.type==="poll"?-1:1)):[];
 useEffect(()=>{try{localStorage.setItem(KEY,JSON.stringify(groups.filter(item=>!item.cloud)))}catch{setToast("Device storage is full; some changes may not persist.")}},[groups]);
 useEffect(()=>{if(!backgroundsHydrated)return;try{const localOnly:Record<string,string>={};for(const item of groups){if(!item.cloud&&chatBackgrounds[item.id])localOnly[item.id]=chatBackgrounds[item.id];}localStorage.setItem("passogram-group-chat-backgrounds-v1",JSON.stringify(localOnly));}catch{notify("A device-only background could not be saved. Choose a smaller image.")}},[groups,chatBackgrounds,backgroundsHydrated]);
 useEffect(()=>{if(!recording)return;const timer=window.setInterval(()=>setSeconds(Math.floor((Date.now()-started.current)/1000)),250);return()=>window.clearInterval(timer)},[recording]);
 useEffect(()=>{
  if(!group||tab!=="Chat")return;
  const groupChanged=lastScrollGroupId.current!==group.id;
  const enteredChat=lastScrollTab.current!=="Chat";
  const countChanged=lastGroupMessageCount.current!==group.messages.length;
  if(groupChanged||enteredChat)shouldAutoScrollGroup.current=true;
  lastScrollGroupId.current=group.id;lastScrollTab.current=tab;lastGroupMessageCount.current=group.messages.length;
  if(!groupChanged&&!enteredChat&&!countChanged&&!pendingOwnGroupScroll.current)return;
  if(!shouldAutoScrollGroup.current&&!pendingOwnGroupScroll.current)return;
  const behavior=pendingOwnGroupScroll.current?"smooth":"auto";
  const frame=window.requestAnimationFrame(()=>{messageEnd.current?.scrollIntoView({behavior,block:"end"});pendingOwnGroupScroll.current=false;});
  return()=>window.cancelAnimationFrame(frame);
 },[group?.id,group?.messages.length,tab]);
 useEffect(()=>{setTimelinePolls([])},[group?.id]);
 useEffect(()=>()=>{if(recorder.current?.state==="recording")recorder.current.stop()},[]);
 function notify(text:string){setToast(text);window.setTimeout(()=>setToast(""),2400)}
 function openBoardAction(action:string){if(action==="Polls"){setTab("Chat");setPollComposerRequested(true);return}if(action==="Events"){setTab("Events");setEventOpen(true);return}setBoardKind(action==="Links"?"Link":action);setBoardTitle("");setBoardBody("");setBoardLocation(null);setTab("Board");setBoardOpen(true)}
 function shareCurrentLocation(){if(!navigator.geolocation){notify("Location sharing is not supported by this browser.");return}navigator.geolocation.getCurrentPosition(position=>{const location={latitude:position.coords.latitude,longitude:position.coords.longitude};setBoardLocation(location);setBoardBody("Location shared with this group.");notify("Location ready. Add a title, then save it to the group.")},()=>notify("Location permission was not granted. You can enter a place manually."),{enableHighAccuracy:true,timeout:12000,maximumAge:30000})}
 function startGroupLongPress(event:ReactPointerEvent<HTMLButtonElement>,item:Group){
  if(event.button!==0)return;
  if(groupLongPressTimer.current!==null)window.clearTimeout(groupLongPressTimer.current);
  groupLongPressOrigin.current={x:event.clientX,y:event.clientY,pointerId:event.pointerId};
  groupLongPressTimer.current=window.setTimeout(()=>{groupLongPressTimer.current=null;groupLongPressOrigin.current=null;suppressGroupOpen.current=true;setPendingGroupAction(null);setGroupActionTarget(item);},520);
 }
 function cancelGroupLongPress(){
  if(groupLongPressTimer.current!==null)window.clearTimeout(groupLongPressTimer.current);
  groupLongPressTimer.current=null;groupLongPressOrigin.current=null;
 }
 function moveGroupLongPress(event:ReactPointerEvent<HTMLButtonElement>){
  const origin=groupLongPressOrigin.current;if(!origin||origin.pointerId!==event.pointerId)return;
  if(Math.abs(event.clientX-origin.x)>12||Math.abs(event.clientY-origin.y)>12)cancelGroupLongPress();
 }
 function openGroup(item:Group){
  if(suppressGroupOpen.current){suppressGroupOpen.current=false;return;}
  setActiveId(item.id);setTab("Chat");
 }
 async function runGroupAction(action:"clear"|"delete"|"leave"){
   const target=groupActionTarget;if(!target||groupActionBusy)return;
   if(action==="clear"&&target.cloud&&(!currentUserId||!(target.createdBy===currentUserId||target.members.some(member=>member.id===currentUserId&&member.role==="Admin")))){notify("Only a group admin can clear this chat.");return;}
   if(action==="delete"&&target.cloud&&(!currentUserId||target.createdBy!==currentUserId)){notify("Only the group creator can delete this group.");return;}
   if(action==="leave"&&target.cloud&&(!currentUserId||target.createdBy===currentUserId)){notify("The group creator must delete the group or transfer ownership before leaving.");return;}
   const previousActiveId=activeId,wasActive=activeId===target.id;
   setGroupActionBusy(true);setGroupActionTarget(null);
   if(action==="clear")setGroups(current=>current.map(item=>item.id===target.id?{...item,messages:[]}:item));
   else{setGroups(current=>current.filter(item=>item.id!==target.id));if(wasActive)setActiveId(null);}
   try{
    if(action==="clear"&&target.cloud){
     const {error}=await supabase.rpc("clear_passogram_group_chat",{target_group_id:target.id});
     if(error)throw error;
     notify("Group chat cleared for everyone.");
    }else if(action==="delete"&&target.cloud){
     const {data,error}=await supabase.from("passogram_groups").delete().eq("id",target.id).eq("created_by",currentUserId).select("id").maybeSingle();
     if(error||!data)throw error??new Error("Group deletion was not authorized.");
     notify("Group deleted for everyone.");
    }else if(action==="leave"&&target.cloud){
     const {data,error}=await supabase.from("passogram_group_members").delete().eq("group_id",target.id).eq("user_id",currentUserId).select("group_id").maybeSingle();
     if(error||!data)throw error??new Error("You could not be removed from this group.");
     notify("You left the group.");
    }else if(action==="clear")notify("Chat cleared on this device.");
    else notify("Group removed from this device.");
   }catch(error){
    setGroups(current=>current.some(item=>item.id===target.id)?current.map(item=>item.id===target.id?target:item):[target,...current]);
    if(wasActive)setActiveId(previousActiveId);
    setGroupActionTarget(target);
    notify(error instanceof Error?error.message:"The group action could not be completed. The previous view has been restored.");
   }finally{setGroupActionBusy(false);setPendingGroupAction(null);}
  }
 async function loadCloudGroups(){
  const {data:authData}=await supabase.auth.getUser();const user=authData.user;
  if(!user||user.is_anonymous)return;
  setCurrentUserId(user.id);
  const [{data:me},{data:rows,error}]=await Promise.all([
   supabase.from("profiles").select("username,full_name,avatar_url").eq("id",user.id).maybeSingle(),
   supabase.from("passogram_groups").select("id,name,description,avatar_path,theme,created_by,created_at").order("created_at",{ascending:false})
  ]);
  if(me)setCurrentProfile(me as {username:string;full_name:string;avatar_url:string|null});
  if(error)throw error;
  const groupRows=rows??[];if(!groupRows.length){setGroups(current=>current.filter(item=>!item.cloud));setBackgroundsHydrated(true);return;}
  const groupIds=groupRows.map((item:any)=>item.id);
  const [membersResult,messagesResult,reactionsResult,boardResult]=await Promise.all([
   supabase.from("passogram_group_members").select("group_id,user_id,role").in("group_id",groupIds),
   supabase.from("passogram_group_messages").select("id,group_id,sender_id,body,attachment_path,attachment_type,attachment_mime_type,created_at,reply_to,deleted_at,edited_at,pinned_at").in("group_id",groupIds).order("created_at",{ascending:true}),
   supabase.from("passogram_group_message_reactions").select("message_id,user_id,emoji").in("group_id",groupIds),
   supabase.from("passogram_group_board_items").select("id,group_id,kind,title,body,metadata,created_at").in("group_id",groupIds).order("created_at",{ascending:false})
  ]);
  const {data:memberRows,error:memberError}=membersResult;
  const {data:messageRows,error:messageError}=messagesResult;
  const {data:reactionRows,error:reactionError}=reactionsResult;
  const {data:boardRows,error:boardError}=boardResult;
  if(memberError)throw memberError;if(messageError)throw messageError;if(reactionError)throw reactionError;if(boardError)throw boardError;
  const userIds=[...new Set((memberRows??[]).map((item:any)=>item.user_id))];
  const {data:profileRows,error:profileError}=await supabase.from("profiles").select("id,username,full_name,avatar_url").in("id",userIds);
  if(profileError)throw profileError;
  const profileMap=new Map((profileRows??[]).map((item:any)=>[item.id,item]));
  const mediaUrls=new Map<string,string>();
  const attachmentPaths=[...new Set((messageRows??[]).map((row:any)=>row.attachment_path).filter((path:any):path is string=>typeof path==="string"&&path.length>0))];
  if(attachmentPaths.length){
   const {data:signedRows,error:signedError}=await supabase.storage.from("passogram-group-media").createSignedUrls(attachmentPaths,3600);
   if(signedError)console.warn("Some group-chat attachments could not be signed:",signedError);
   for(const item of signedRows??[])if(item.path&&item.signedUrl)mediaUrls.set(item.path,item.signedUrl);
  }
  const messagesByGroup=new Map<string,Msg[]>();
  for(const row of messageRows??[]){
   const profile=profileMap.get(row.sender_id) as any;
   const replyTarget=row.reply_to?(messageRows??[]).find((candidate:any)=>candidate.id===row.reply_to):null;
   const replyTargetProfile=replyTarget?profileMap.get(replyTarget.sender_id) as any:null;
   const replyTargetMessage=replyTarget?(messagesByGroup.get(row.group_id)||[]).find(message=>message.id===replyTarget.id):undefined;
   const mediaUrl:string|undefined=row.attachment_path?mediaUrls.get(row.attachment_path):undefined;
   const messageReactions=(reactionRows??[]).filter((reaction:any)=>reaction.message_id===row.id);
   const reactionDetails=Array.from(new Set(messageReactions.map((reaction:any)=>reaction.emoji))).map(emoji=>({emoji,users:messageReactions.filter((reaction:any)=>reaction.emoji===emoji).map((reaction:any)=>{const reactor=profileMap.get(reaction.user_id) as any;return {id:reaction.user_id,name:reactor?.full_name||reactor?.username||"Passogram member"};})}));
   const sysPrefix="[[PASSOGRAM_GROUP_SYSTEM]]";const isSystem=typeof row.body==="string"&&row.body.startsWith(sysPrefix);const msg:Msg={id:row.id,sender:isSystem?"Passogram":profile?.full_name||profile?.username||"Passogram member",system:isSystem,senderId:row.sender_id,senderUsername:profile?.username||undefined,senderAvatarUrl:profile?.avatar_url||undefined,text:row.deleted_at?"This message was deleted":(isSystem?row.body.slice(sysPrefix.length):row.body||row.attachment_type),deletedAt:row.deleted_at||undefined,editedAt:row.edited_at||undefined,pinnedAt:row.pinned_at||undefined,reactions:reactionDetails.map(item=>item.emoji),reactionDetails,time:new Date(row.created_at).getTime(),reply:row.reply_to?(replyTarget?.deleted_at?"This message was deleted":replyTarget?.body||undefined):undefined,replyToId:row.reply_to||undefined,replyToSender:replyTargetProfile?.full_name||replyTargetProfile?.username||undefined,replyToImageUrl:replyTargetMessage?.imageUrl,attachmentPath:row.attachment_path||undefined,kind:row.attachment_mime_type==="image/gif"||row.attachment_path?.toLowerCase().endsWith(".gif")?"gif":row.attachment_type==="drawing"?"drawing":row.attachment_type==="sticker"?"sticker":undefined,audio:row.attachment_type==="voice"?mediaUrl:undefined,imageUrl:["image","drawing","sticker"].includes(row.attachment_type)?mediaUrl:undefined,videoUrl:row.attachment_type==="video"?mediaUrl:undefined};
   const list=messagesByGroup.get(row.group_id)||[];list.push(msg);messagesByGroup.set(row.group_id,list);
  }
  const avatarUrls=new Map<string,string>();
  await Promise.all((groupRows as any[]).filter(row=>row.avatar_path).map(async(row:any)=>{
   const {data:signed}=await supabase.storage.from("passogram-group-media").createSignedUrl(row.avatar_path,3600);
   if(signed?.signedUrl)avatarUrls.set(row.id,signed.signedUrl);
  }));
  const cloudGroups:Group[]=[];
  for(const row of groupRows as any[]){
   const members=(memberRows??[]).filter((m:any)=>m.group_id===row.id).map((m:any)=>{const p=profileMap.get(m.user_id) as any;return {id:m.user_id,name:p?.full_name||p?.username||"Passogram member",username:p?.username||"",avatarUrl:p?.avatar_url||undefined,role:m.role,online:false} as Member;});
   const avatar=avatarUrls.get(row.id)||row.name.slice(0,2).toUpperCase();
   const sharedItems=(boardRows??[]).filter((item:any)=>item.group_id===row.id);
   const polls:Poll[]=sharedItems.filter((item:any)=>item.kind==="Poll").map((item:any)=>({id:item.id,question:item.title,options:Array.isArray(item.metadata?.options)?item.metadata.options:[],votes:item.metadata?.votes&&typeof item.metadata.votes==="object"?item.metadata.votes:{},closed:!!item.metadata?.closed}));
   const events:EventItem[]=sharedItems.filter((item:any)=>item.kind==="Event").map((item:any)=>({id:item.id,title:item.title,date:item.metadata?.date||"",place:item.metadata?.place||"",description:item.body||"",response:item.metadata?.responses?.[user.id]||""}));
   const board:BoardItem[]=sharedItems.filter((item:any)=>item.kind!=="Poll"&&item.kind!=="Event").map((item:any)=>({id:item.id,kind:item.kind,title:item.title,body:item.body||"",metadata:item.metadata||{}}));
   cloudGroups.push({id:row.id,name:row.name,title:row.description||"A space for our group",avatar,theme:row.theme||"midnight",pinned:false,members,messages:messagesByGroup.get(row.id)||[],polls,events,board,album:[],cloud:true,createdBy:row.created_by});
  }
  // Display shared groups immediately; personal background hydration continues afterwards.
  setGroups(current=>[...cloudGroups,...current.filter(item=>!item.cloud)]);
  // Move old local selections into this member's protected Supabase preference.
  let legacy:Record<string,string>={};try{legacy=JSON.parse(localStorage.getItem("passogram-group-chat-backgrounds-v1")||"{}");}catch{}
  const {data:existingPrefs,error:prefLookupError}=await supabase.from("passogram_group_member_preferences").select("group_id").in("group_id",groupIds).eq("user_id",user.id);
  if(prefLookupError)throw prefLookupError;
  const savedIds=new Set((existingPrefs??[]).map((item:any)=>item.group_id));
  for(const groupId of groupIds){
   const oldValue=legacy[groupId];if(!oldValue||savedIds.has(groupId))continue;
   const preset=GROUP_BACKGROUNDS.find(item=>item.value===oldValue);let backgroundPath:string|null=null;
   if(!preset){
    const match=oldValue.match(/^url\(["']?(data:image\/(?:jpeg|png|webp|gif);base64,[^"']+)["']?\)$/);
    if(match?.[1])try{
     const blob=await(await fetch(match[1])).blob();
     if(blob.size<=4000000&&["image/jpeg","image/png","image/webp","image/gif"].includes(blob.type)){
      const ext=blob.type==="image/jpeg"?"jpg":blob.type.split("/")[1];
      backgroundPath=groupId+"/"+user.id+"/backgrounds/"+crypto.randomUUID()+"."+ext;
      const {error}=await supabase.storage.from("passogram-group-member-backgrounds").upload(backgroundPath,blob,{contentType:blob.type,upsert:false});
      if(error)backgroundPath=null;
     }
    }catch{backgroundPath=null;}
   }
   if(preset||backgroundPath){
    const {error}=await supabase.from("passogram_group_member_preferences").upsert({group_id:groupId,user_id:user.id,background_preset:preset?.id??null,background_path:backgroundPath,updated_at:new Date().toISOString()},{onConflict:"group_id,user_id"});
    if(!error){delete legacy[groupId];try{localStorage.setItem("passogram-group-chat-backgrounds-v1",JSON.stringify(legacy));}catch{}}
    else if(backgroundPath)await supabase.storage.from("passogram-group-member-backgrounds").remove([backgroundPath]);
   }
  }
  const {data:preferences,error:preferencesError}=await supabase.from("passogram_group_member_preferences").select("group_id,background_preset,background_path").in("group_id",groupIds).eq("user_id",user.id);
  if(preferencesError)throw preferencesError;
  const loaded:Record<string,string>={};
  for(const pref of preferences??[]){
   if(pref.background_preset){const preset=GROUP_BACKGROUNDS.find(item=>item.id===pref.background_preset);if(preset)loaded[pref.group_id]=preset.value;}
   else if(pref.background_path){const {data:signed,error}=await supabase.storage.from("passogram-group-member-backgrounds").createSignedUrl(pref.background_path,86400);if(!error&&signed?.signedUrl)loaded[pref.group_id]="url("+JSON.stringify(signed.signedUrl)+")";}
  }
  setChatBackgrounds(current=>({...current,...loaded}));
  setBackgroundsHydrated(true);
 }
 async function persistCloudMessage(payload:{text:string;imageUrl?:string;videoUrl?:string;audio?:string;kind?:"sticker"|"drawing"|"gif"},replyOverride?:Msg|null){
  if(!group?.cloud)return false;
  if(!currentUserId)throw new Error("Your Passogram session is not ready. Please retry the upload.");
  const targetGroupId=group.id,replySnapshot=replyOverride===undefined?reply:replyOverride,optimisticId=id("pending");
  const optimistic:Msg={id:optimisticId,sender:currentProfile?.full_name||currentProfile?.username||"You",senderId:currentUserId,senderUsername:currentProfile?.username||undefined,senderAvatarUrl:currentProfile?.avatar_url||undefined,text:payload.text||"",time:Date.now(),imageUrl:payload.imageUrl,videoUrl:payload.videoUrl,audio:payload.audio,kind:payload.kind,reply:replySnapshot?.text,replyToId:replySnapshot?.id,replyToSender:replySnapshot?.sender,pending:true};
  setGroups(current=>current.map(item=>item.id===targetGroupId?{...item,messages:[...item.messages,optimistic]}:item));
  let path:string|null=null,type:"text"|"image"|"video"|"drawing"|"sticker"|"voice"="text",mime:string|null=null;
  try{
   const source=payload.imageUrl||payload.videoUrl||payload.audio;
   if(source){
    const blob=await (await fetch(source)).blob();mime=blob.type||"application/octet-stream";
    type=payload.audio?"voice":payload.videoUrl?"video":payload.kind==="drawing"?"drawing":payload.kind==="sticker"?"sticker":"image";
    const extension=type==="voice"?(mime.includes("ogg")?"ogg":"webm"):type==="video"?(mime.includes("webm")?"webm":"mp4"):mime==="image/gif"?"gif":mime==="image/webp"?"webp":mime==="image/jpeg"?"jpg":"png";
    path=targetGroupId+"/"+currentUserId+"/"+crypto.randomUUID()+"."+extension;
    const {error:uploadError}=await supabase.storage.from("passogram-group-media").upload(path,blob,{contentType:mime,upsert:false});
    if(uploadError)throw uploadError;
   }
   const {data:saved,error}=await supabase.from("passogram_group_messages").insert({group_id:targetGroupId,sender_id:currentUserId,body:payload.text||"",attachment_path:path,attachment_type:type,attachment_mime_type:mime,reply_to:replySnapshot?.id||null}).select("id,created_at").single();
   if(error||!saved)throw error??new Error("The group did not confirm this message.");
   setGroups(current=>current.map(item=>item.id===targetGroupId?{...item,messages:item.messages.map(message=>message.id===optimisticId?{...message,id:saved.id,time:new Date(saved.created_at).getTime(),pending:false}:message)}:item));
   return true;
  }catch(error){
   if(path)await supabase.storage.from("passogram-group-media").remove([path]);
   setGroups(current=>current.map(item=>item.id===targetGroupId?{...item,messages:item.messages.filter(message=>message.id!==optimisticId)}:item));
   throw error;
  }
 }
 function change(fn:(item:Group)=>Group){if(activeId)setGroups(current=>current.map(item=>{if(item.id!==activeId)return item;const next=fn(item);if(item.cloud&&(next.name!==item.name||next.title!==item.title||next.theme!==item.theme))void supabase.from("passogram_groups").update({name:next.name,description:next.title,theme:next.theme}).eq("id",item.id);return next;}))}
 async function saveGroupProfile(){if(!group||!admin)return;const target=group,groupId=group.id,nextName=profileNameDraft.trim(),nextTitle=profileTitleDraft.trim();if(!nextName){notify("A group name is required.");return;}setGroups(current=>current.map(item=>item.id===groupId?{...item,name:nextName,title:nextTitle}:item));setEditingProfile(false);if(target.cloud){const {data,error}=await supabase.from("passogram_groups").update({name:nextName,description:nextTitle}).eq("id",groupId).select("id").maybeSingle();if(error||!data){setGroups(current=>current.map(item=>item.id===groupId?{...item,name:target.name,title:target.title}:item));setEditingProfile(true);notify(error?.message||"Group profile could not be saved. Previous details restored.");return;}}notify("Group profile updated.");}
 async function selectGroupTheme(themeId:string){if(!group)return;const target=group,groupId=group.id,selected=THEMES.find(item=>item.id===themeId);if(!selected)return;setGroups(current=>current.map(item=>item.id===groupId?{...item,theme:themeId}:item));setThemeMenuOpen(false);if(target.cloud){const {data,error}=await supabase.from("passogram_groups").update({theme:themeId}).eq("id",groupId).select("id").maybeSingle();if(error||!data){setGroups(current=>current.map(item=>item.id===groupId?{...item,theme:target.theme}:item));setThemeMenuOpen(true);notify(error?.message||"Theme could not be saved. Previous theme restored.");return;}}notify(selected.label+" applied.");}
 async function setGroupBackground(value:string){
  if(!group)return;
  if(group.cloud){
   if(!currentUserId)throw new Error("Sign in to save your personal group background.");
   const preset=GROUP_BACKGROUNDS.find(item=>item.value===value);
   let uploadedPath:string|null=null;let displayValue=value;
   const match=value.match(/^url\(["']?(data:image\/(?:jpeg|png|webp|gif);base64,[^"']+)["']?\)$/);
   if(!preset){
    if(!match?.[1])throw new Error("That background format is not supported.");
    const blob=await(await fetch(match[1])).blob();
    if(blob.size>4000000||!["image/jpeg","image/png","image/webp","image/gif"].includes(blob.type))throw new Error("Choose a JPG, PNG, WebP or GIF image under 4 MB.");
    const ext=blob.type==="image/jpeg"?"jpg":blob.type.split("/")[1];
    uploadedPath=group.id+"/"+currentUserId+"/backgrounds/"+crypto.randomUUID()+"."+ext;
    const {error:uploadError}=await supabase.storage.from("passogram-group-member-backgrounds").upload(uploadedPath,blob,{contentType:blob.type,upsert:false});
    if(uploadError)throw uploadError;
    const {data:signed,error:signedError}=await supabase.storage.from("passogram-group-member-backgrounds").createSignedUrl(uploadedPath,86400);
    if(signedError||!signed?.signedUrl){await supabase.storage.from("passogram-group-member-backgrounds").remove([uploadedPath]);throw signedError??new Error("The uploaded background could not be previewed.");}
    displayValue="url("+JSON.stringify(signed.signedUrl)+")";
   }
   const {data:previous,error:previousError}=await supabase.from("passogram_group_member_preferences").select("background_path").eq("group_id",group.id).eq("user_id",currentUserId).maybeSingle();
   if(previousError){if(uploadedPath)await supabase.storage.from("passogram-group-member-backgrounds").remove([uploadedPath]);throw previousError;}
   const {data:saved,error:saveError}=await supabase.from("passogram_group_member_preferences").upsert({group_id:group.id,user_id:currentUserId,background_preset:preset?.id??null,background_path:uploadedPath,updated_at:new Date().toISOString()},{onConflict:"group_id,user_id"}).select("group_id").maybeSingle();
   if(saveError||!saved){if(uploadedPath)await supabase.storage.from("passogram-group-member-backgrounds").remove([uploadedPath]);throw saveError??new Error("Supabase did not confirm the background preference.");}
   if(previous?.background_path&&previous.background_path!==uploadedPath){const {error}=await supabase.storage.from("passogram-group-member-backgrounds").remove([previous.background_path]);if(error)console.warn("Old background cleanup failed:",error.message);}
   setChatBackgrounds(current=>({...current,[group.id]:displayValue}));
  }else{
   setChatBackgrounds(current=>({...current,[group.id]:value}));
   try{const local=JSON.parse(localStorage.getItem("passogram-group-chat-backgrounds-v1")||"{}");local[group.id]=value;localStorage.setItem("passogram-group-chat-backgrounds-v1",JSON.stringify(local));}catch{notify("This device could not save that background. Choose a smaller image.");}
  }
  setBackgroundGalleryOpen(false);setThemeMenuOpen(false);notify("Your personal chat background has been saved.");
 }
 async function chooseGroupBackgroundImage(event:ChangeEvent<HTMLInputElement>){
  const file=event.target.files?.[0];event.target.value="";if(!file)return;
  const maxBytes=group?.cloud?4000000:900000;if(!["image/jpeg","image/png","image/webp","image/gif"].includes(file.type)||file.size>maxBytes){notify(group?.cloud?"Choose a JPG, PNG, WebP or GIF image under 4 MB.":"For a device-only group, choose an image under 900 KB.");return;}
  try{const data=await fileData(file);await setGroupBackground("url(\""+data+"\")");}catch(error){notify(error instanceof Error?error.message:"That image could not be saved.");}
 }
 async function resetGroupBackground(){
  if(!group)return;
  if(group.cloud&&currentUserId){
   const {data:previous,error:lookupError}=await supabase.from("passogram_group_member_preferences").select("background_path").eq("group_id",group.id).eq("user_id",currentUserId).maybeSingle();
   if(lookupError){notify(lookupError.message);return;}
   const {error}=await supabase.from("passogram_group_member_preferences").delete().eq("group_id",group.id).eq("user_id",currentUserId);
   if(error){notify(error.message);return;}
   if(previous?.background_path){const {error:removeError}=await supabase.storage.from("passogram-group-member-backgrounds").remove([previous.background_path]);if(removeError)console.warn("Background cleanup failed:",removeError.message);}
  }
  setChatBackgrounds(current=>{const next={...current};delete next[group.id];return next;});
  if(!group.cloud){try{const local=JSON.parse(localStorage.getItem("passogram-group-chat-backgrounds-v1")||"{}");delete local[group.id];localStorage.setItem("passogram-group-chat-backgrounds-v1",JSON.stringify(local));}catch{}}
  setBackgroundGalleryOpen(false);notify("Default background restored.");
 }
 async function createGroup(event:FormEvent){
  event.preventDefault();if(!name.trim())return;if(!currentUserId){notify("Sign in with your Passogram account to create a shared group.");return;}
  const groupName=name.trim(),description=title.trim()||"A space for our group";
  const {data:created,error}=await supabase.from("passogram_groups").insert({name:groupName,description,created_by:currentUserId}).select("id,name,description,theme,created_by").single();
  if(error||!created){notify(error?.message||"The group could not be created.");return;}
  const {error:memberError}=await supabase.from("passogram_group_members").insert({group_id:created.id,user_id:currentUserId,role:"Admin",added_by:currentUserId});
  if(memberError){await supabase.from("passogram_groups").delete().eq("id",created.id);notify("The group was created but membership could not be saved. Please try again.");return;}
  const me=currentProfile;
  const item:Group={id:created.id,name:created.name,title:created.description||description,avatar:created.name.slice(0,2).toUpperCase(),theme:created.theme||"midnight",pinned:false,members:[{id:currentUserId,name:me?.full_name||me?.username||"You",username:me?.username||"",avatarUrl:me?.avatar_url||undefined,role:"Admin",online:true}],messages:[],polls:[],events:[],board:[],album:[],cloud:true,createdBy:currentUserId};
  setGroups(current=>[item,...current.filter(g=>g.id!==item.id)]);setActiveId(item.id);setCreateOpen(false);setName("");setTitle("");setTab("Chat");
 }
 async function send(event?:FormEvent){
  event?.preventDefault();if(!draft.trim())return;
  if(editingMessage){
   const target=editingMessage,targetId=target.id,nextText=draft.trim(),oldText=target.text,editedAt=new Date().toISOString(),groupId=group?.id;
   setGroups(current=>current.map(item=>item.id===groupId?{...item,messages:item.messages.map(message=>message.id===targetId?{...message,text:nextText,editedAt}:message.replyToId===targetId?{...message,reply:nextText}:message)}:item));
   setDraft("");setEditingMessage(null);setSelectedMessage(null);
   if(group?.cloud){
    const {data,error}=await supabase.from("passogram_group_messages").update({body:nextText,edited_at:editedAt}).eq("id",targetId).eq("sender_id",currentUserId).is("deleted_at",null).select("id").maybeSingle();
    if(error||!data){setGroups(current=>current.map(item=>item.id===groupId?{...item,messages:item.messages.map(message=>message.id===targetId?{...message,text:oldText,editedAt:target.editedAt}:message.replyToId===targetId?{...message,reply:oldText}:message)}:item));setDraft(current=>current||nextText);setEditingMessage(target);notify("Message edit could not be saved. Your text is ready to retry.");return;}
   }else change(g=>({...g,messages:g.messages.map(m=>m.id===targetId?{...m,text:nextText,editedAt}:m.replyToId===targetId?{...m,reply:nextText}:m)}));
   notify("Message edited.");return;
  }
  if(group?.cloud){if(sendingText.current)return;sendingText.current=true;pendingOwnGroupScroll.current=true;const messageText=draft.trim(),replySnapshot=reply;setDraft("");setReply(null);try{const sent=await persistCloudMessage({text:messageText},replySnapshot);if(!sent)throw new Error("Your group session is not ready. Please retry.");}catch(error){pendingOwnGroupScroll.current=false;setDraft(current=>current||messageText);setReply(current=>current||replySnapshot);notify(error instanceof Error?error.message:"Message could not be sent. Please retry.");}finally{sendingText.current=false;}return;}
  pendingOwnGroupScroll.current=true;
  const item:Msg={id:id("msg"),sender:"You",text:draft.trim(),time:Date.now(),reply:reply?.text,replyToId:reply?.id,replyToSender:reply?.sender};change(g=>({...g,messages:[...g.messages,item]}));setDraft("");setReply(null);
 }
 async function sendAttachment(item:{text:string;imageUrl?:string;videoUrl?:string;kind?:"sticker"|"drawing"|"gif"}){
  if(!group)return;
  const replySnapshot=reply;
  if(group.cloud){
   pendingOwnGroupScroll.current=true;
   const pending=persistCloudMessage(item,replySnapshot);setReply(null);
   try{const sent=await pending;if(!sent)throw new Error("Your group session is not ready. Please retry the upload.");}
   catch(error){setReply(current=>current||replySnapshot);notify(error instanceof Error?error.message:"Attachment could not be sent. Please retry.");throw error;}
   return;
  }
  pendingOwnGroupScroll.current=true;
  const {text,...attachment}=item;const message:Msg={id:id("msg"),sender:"You",text,time:Date.now(),...attachment,reply:replySnapshot?.text,replyToId:replySnapshot?.id,replyToSender:replySnapshot?.sender};change(g=>({...g,messages:[...g.messages,message]}));setReply(null);
 }
 async function openAddPeople(){
  if(!group?.cloud||!currentUserId){notify("Adding people is available in shared groups.");return;}
  setAddPeopleOpen(true);setSelectedFollowerIds([]);setFollowerSearch("");setFollowersLoading(true);
  try{
   const {data:rows,error}=await supabase.from("follows").select("follower_id").eq("following_id",currentUserId);
   if(error)throw error;
   const ids=[...new Set((rows??[]).map(row=>row.follower_id).filter((id:string)=>id!==currentUserId&&!group.members.some(member=>member.id===id)))];
   if(!ids.length){setFollowerCandidates([]);return;}
   const {data,error:profileError}=await supabase.from("profiles").select("id,username,full_name,avatar_url").in("id",ids).order("full_name",{ascending:true});
   if(profileError)throw profileError;
   setFollowerCandidates(data??[]);
  }catch(error){notify(error instanceof Error?error.message:"Your followers couldn't be loaded.");setFollowerCandidates([]);}
  finally{setFollowersLoading(false);}
 }
 async function addSelectedGroupMembers(){
  if(!group?.cloud||!currentUserId||!selectedFollowerIds.length||addMemberBusy)return;
  setAddMemberBusy(true);
  try{
   const {data,error}=await supabase.rpc("add_passogram_group_members_from_followers",{target_group_id:group.id,target_user_ids:selectedFollowerIds});
   if(error)throw error;
   const count=Number(data??0);setAddPeopleOpen(false);setSelectedFollowerIds([]);await loadCloudGroups();
   notify(count?count+" member"+(count===1?"":"s")+" added to the group.":"Those people are already members.");
  }catch(error){notify(error instanceof Error?error.message:"People couldn't be added. Please try again.");}
  finally{setAddMemberBusy(false);}
 }
 function showDrawingContext(message:Msg){
  if(message.kind!=="drawing")return;
  if(message.senderId===currentUserId||message.sender==="You"){setSelectedDrawing(message);setDrawingProfile(null);}
  else{const member=group?.members.find(item=>item.id===message.senderId)||{id:message.senderId||"",name:message.sender,username:message.senderUsername||"",avatarUrl:message.senderAvatarUrl,role:"Member" as const,online:false};setDrawingProfile(member);setSelectedDrawing(null);}
 }
 function startDrawingLongPress(message:Msg){
  if(message.kind!=="drawing")return;
  if(drawingLongPress.current!==null)window.clearTimeout(drawingLongPress.current);
  drawingLongPress.current=window.setTimeout(()=>{drawingLongPress.current=null;showDrawingContext(message);},480);
 }
 function cancelDrawingLongPress(){if(drawingLongPress.current!==null)window.clearTimeout(drawingLongPress.current);drawingLongPress.current=null;}
 function startMessageGesture(event:ReactPointerEvent<HTMLElement>,message:Msg){
  if(event.button!==0)return;
  if(messageLongPress.current!==null)window.clearTimeout(messageLongPress.current);
  messageGesture.current={id:message.id,pointerId:event.pointerId,startX:event.clientX,startY:event.clientY,swiping:false};
  event.currentTarget.setPointerCapture(event.pointerId);
  messageLongPress.current=window.setTimeout(()=>{const gesture=messageGesture.current;if(gesture?.id!==message.id||gesture.swiping)return;messageLongPress.current=null;messageGesture.current=null;setSwipeMessageId(null);setSwipeOffset(0);setSelectedMessage(message);},480);
 }
 function moveMessageGesture(event:ReactPointerEvent<HTMLElement>,message:Msg){
  const gesture=messageGesture.current;if(!gesture||gesture.id!==message.id||gesture.pointerId!==event.pointerId)return;
  const dx=event.clientX-gesture.startX,dy=event.clientY-gesture.startY;
  if(!gesture.swiping&&Math.abs(dy)>18&&Math.abs(dy)>Math.abs(dx)){cancelMessageGesture();return;}
  if(dx< -12&&Math.abs(dx)>Math.abs(dy)){if(messageLongPress.current!==null)window.clearTimeout(messageLongPress.current);messageLongPress.current=null;gesture.swiping=true;setSwipeMessageId(message.id);setSwipeOffset(Math.max(-76,dx));}
 }
 function finishMessageGesture(event:ReactPointerEvent<HTMLElement>,message:Msg){
  const gesture=messageGesture.current;
  if(messageLongPress.current!==null)window.clearTimeout(messageLongPress.current);
  messageLongPress.current=null;
  if(gesture?.id===message.id&&gesture.pointerId===event.pointerId&&gesture.swiping&&event.clientX-gesture.startX<=-56){setReply(message);setEditingMessage(null);setDraft("");}
  messageGesture.current=null;setSwipeMessageId(null);setSwipeOffset(0);
 }
 function cancelMessageGesture(){
  if(messageLongPress.current!==null)window.clearTimeout(messageLongPress.current);
  messageLongPress.current=null;messageGesture.current=null;setSwipeMessageId(null);setSwipeOffset(0);
 }
 function copyGroupMessage(message:Msg){setSelectedMessage(null);if(!navigator.clipboard?.writeText){notify("Clipboard access is unavailable in this browser.");return;}void navigator.clipboard.writeText(message.text).then(()=>notify("Message copied.")).catch(()=>notify("Clipboard access is unavailable in this browser."));}
 async function reportGroupMessage(message:Msg){
  if(!group?.cloud||!currentUserId){notify("Reporting is available in shared groups.");return;}
  const {error}=await supabase.from("passogram_group_message_reports").insert({message_id:message.id,group_id:group.id,reporter_id:currentUserId,reason:"Other"});
  if(error){notify(error.code==="23505"?"You've already reported this message.":"The report could not be submitted.");return;}
  setSelectedMessage(null);notify("Report submitted to the group moderation queue.");
 }
 function editGroupMessage(message:Msg){if(message.deletedAt)return;setEditingMessage(message);setReply(null);setDraft(message.text);setSelectedMessage(null);}
 async function deleteGroupMessageForEveryone(message:Msg){
  if(message.senderId!==currentUserId&&message.sender!=="You"){notify("You can only delete your own messages.");return;}
  const targetGroupId=group?.id,now=new Date().toISOString(),previous=message;
  setGroups(current=>current.map(item=>item.id===targetGroupId?{...item,messages:item.messages.map(m=>m.id===message.id?{...m,text:"This message was deleted",deletedAt:now,editedAt:undefined,audio:undefined,imageUrl:undefined,videoUrl:undefined,attachmentPath:undefined}:m)}:item));
  setSelectedMessage(null);
  if(group?.cloud){
   const {data,error}=await supabase.from("passogram_group_messages").update({body:"This message was deleted",attachment_path:null,attachment_type:"text",deleted_at:now,edited_at:null}).eq("id",message.id).eq("sender_id",currentUserId).is("deleted_at",null).select("id").maybeSingle();
   if(error||!data){setGroups(current=>current.map(item=>item.id===targetGroupId?{...item,messages:item.messages.map(m=>m.id===previous.id?previous:m)}:item));notify("Delete could not be saved. The original message has been restored.");return;}
   if(message.attachmentPath)void supabase.storage.from("passogram-group-media").remove([message.attachmentPath]);
  }else change(g=>({...g,messages:g.messages.map(m=>m.id===message.id?{...m,text:"This message was deleted",deletedAt:now,editedAt:undefined,audio:undefined,imageUrl:undefined,videoUrl:undefined,attachmentPath:undefined}:m)}));
  notify("Message deleted for everyone.");
}
async function unsendGroupMessage(message:Msg){
  if(message.senderId!==currentUserId){notify("You can only unsend your own messages.");return;}
  if(!group?.cloud||!currentUserId){notify("Account-wide Unsend is available in shared groups.");return;}
  const targetGroupId=group.id,previous=message;
  setGroups(current=>current.map(item=>item.id===targetGroupId?{...item,messages:item.messages.filter(m=>m.id!==message.id)}:item));
  setSelectedMessage(null);setSelectedDrawing(null);
  const {data,error}=await supabase.rpc("unsend_passogram_message",{p_message_id:message.id,p_message_type:"group"});
  if(error){
   setGroups(current=>current.map(item=>item.id===targetGroupId?{...item,messages:[...item.messages.filter(m=>m.id!==previous.id),previous].sort((a,b)=>a.time-b.time)}:item));
   if(error.message?.includes("UNSEND_LIMIT_REACHED"))setUnsendRemaining(0);
   notify(error.message?.includes("UNSEND_LIMIT_REACHED")?"You have used all 9 unsends this hour. Try again as earlier unsends pass the hour.":error.message?.includes("MESSAGE_NOT_OWNED_OR_UNAVAILABLE")?"This message is no longer available to unsend.":"Unsend could not be completed. The message has been restored.");
   return;
  }
  const remaining=Number(data??0);setUnsendRemaining(remaining);
  if(message.attachmentPath)void supabase.storage.from("passogram-group-media").remove([message.attachmentPath]).then(({error:storageError})=>{if(storageError)console.warn("Unsent message media cleanup will need retry:",storageError.message);});
  notify("Message unsent for everyone. "+remaining+" unsends remain this hour.");
}
async function saveDrawingAsSticker(message:Msg){
  if(!currentUserId||(!message.imageUrl&&!message.attachmentPath)||drawingBusy)return;setDrawingBusy(true);
  let path="";
  try{
   const source=message.attachmentPath?await supabase.storage.from("passogram-group-media").download(message.attachmentPath):{data:await(await fetch(message.imageUrl!)).blob(),error:null};if(source.error||!source.data)throw source.error??new Error("Drawing file is unavailable.");const blob=source.data;path=currentUserId+"/"+crypto.randomUUID()+".png";
   const {error:uploadError}=await supabase.storage.from("passogram-user-stickers").upload(path,blob,{contentType:"image/png",upsert:false});
   if(uploadError)throw uploadError;
   const {error}=await supabase.from("passogram_user_saved_stickers").insert({user_id:currentUserId,name:"Group drawing",storage_path:path});
   if(error){await supabase.storage.from("passogram-user-stickers").remove([path]);throw error;}
   setSelectedDrawing(null);notify("Drawing saved to My Saved stickers.");
  }catch(error){notify(error instanceof Error?error.message:"Drawing could not be saved as a sticker.");}
  finally{setDrawingBusy(false);}
 }
 async function deleteGroupDrawing(message:Msg){
  if(drawingBusy)return;
  const targetGroupId=group?.id,previous=message;
  if(group?.cloud){
   if(!currentUserId||message.senderId!==currentUserId){notify("You can only delete a drawing you sent.");return;}
   setDrawingBusy(true);setGroups(current=>current.map(item=>item.id===targetGroupId?{...item,messages:item.messages.filter(m=>m.id!==message.id)}:item));setSelectedDrawing(null);
   const {data,error}=await supabase.from("passogram_group_messages").delete().eq("id",message.id).eq("sender_id",currentUserId).select("id").maybeSingle();
   if(error||!data){setGroups(current=>current.map(item=>item.id===targetGroupId?{...item,messages:[...item.messages.filter(m=>m.id!==previous.id),previous].sort((a,b)=>a.time-b.time)}:item));notify("Drawing delete failed. The drawing has been restored.");setDrawingBusy(false);return;}
   if(message.attachmentPath)void supabase.storage.from("passogram-group-media").remove([message.attachmentPath]);
   notify("Drawing deleted for everyone.");setDrawingBusy(false);return;
  }
  change(g=>({...g,messages:g.messages.filter(m=>m.id!==message.id)}));setSelectedDrawing(null);notify("Drawing deleted from this device.");
}
async function applyScreenDrawing(imageUrl:string){
   if(!group)return;
   const targetGroupId=group.id,previous=screenAnnotation,optimisticId=id("screen-drawing");
   if(!group.cloud||!currentUserId){setScreenAnnotation({id:optimisticId,senderId:"local-you",url:imageUrl});return;}
   setScreenAnnotation({id:optimisticId,senderId:currentUserId,url:imageUrl});
   setScreenDrawingMenuOpen(false);
   let path:string|undefined;
   try{
    const blob=await(await fetch(imageUrl)).blob();
    path=targetGroupId+"/"+currentUserId+"/"+crypto.randomUUID()+".png";
    const {error:uploadError}=await supabase.storage.from("passogram-group-media").upload(path,blob,{contentType:"image/png",upsert:false});
    if(uploadError)throw uploadError;
    const {data:signed,error:signedError}=await supabase.storage.from("passogram-group-media").createSignedUrl(path,3600);
    if(signedError||!signed?.signedUrl)throw signedError??new Error("A temporary drawing link could not be created.");
    const {data:row,error:insertError}=await supabase.from("passogram_group_live_drawings").insert({group_id:targetGroupId,sender_id:currentUserId,storage_path:path}).select("id").single();
    if(insertError||!row)throw insertError??new Error("The drawing could not be shared with this group.");
    setScreenAnnotation(current=>current?.id===optimisticId?{id:row.id,senderId:currentUserId,url:signed.signedUrl,storagePath:path}:current);
   }catch(error){
    if(path)void supabase.storage.from("passogram-group-media").remove([path]);
    setScreenAnnotation(current=>current?.id===optimisticId?previous:current);
    notify(error instanceof Error?error.message:"The drawing could not be shared. Please try again.");
   }
  }
function canManageScreenDrawing(drawing:ScreenDrawing){return drawing.senderId===currentUserId||(!group?.cloud&&drawing.senderId==="local-you");}
 function startScreenDrawingLongPress(event:ReactPointerEvent<HTMLImageElement>){
  const drawing=screenAnnotationRef.current;
  if(!drawing||event.button!==0||!canManageScreenDrawing(drawing))return;
  if(screenDrawingLongPress.current!==null)window.clearTimeout(screenDrawingLongPress.current);
  screenDrawingPointer.current={pointerId:event.pointerId,x:event.clientX,y:event.clientY,drawingId:drawing.id};
  screenDrawingLongPress.current=window.setTimeout(()=>{
   screenDrawingLongPress.current=null;
   const current=screenAnnotationRef.current;
   if(current?.id===drawing.id&&canManageScreenDrawing(current))setScreenDrawingMenuOpen(true);
   screenDrawingPointer.current=null;
  },480);
 }
 function moveScreenDrawingLongPress(event:ReactPointerEvent<HTMLImageElement>){
  const origin=screenDrawingPointer.current;
  if(!origin||origin.pointerId!==event.pointerId)return;
  if(Math.abs(event.clientX-origin.x)>12||Math.abs(event.clientY-origin.y)>12)cancelScreenDrawingLongPress();
 }
 function cancelScreenDrawingLongPress(){
  if(screenDrawingLongPress.current!==null)window.clearTimeout(screenDrawingLongPress.current);
  screenDrawingLongPress.current=null;
  screenDrawingPointer.current=null;
 }
 function showScreenDrawingContext(event:ReactMouseEvent<HTMLImageElement>){
  event.preventDefault();
  const drawing=screenAnnotationRef.current;
  if(drawing&&canManageScreenDrawing(drawing))setScreenDrawingMenuOpen(true);
 }
 async function unsendScreenDrawing(){
   const drawing=screenAnnotation;if(!drawing)return;
   const localDrawing=!group?.cloud&&drawing.senderId==="local-you";
   if(!localDrawing&&drawing.senderId!==currentUserId){notify("Only the person who shared this drawing can unsend it.");return;}
   const targetGroupId=group?.id;
   setScreenAnnotation(null);setScreenDrawingMenuOpen(false);
   if(group?.cloud&&currentUserId){
    const {data:ended,error}=await supabase.from("passogram_group_live_drawings").update({deleted_at:new Date().toISOString()}).eq("id",drawing.id).eq("group_id",targetGroupId).eq("sender_id",currentUserId).is("deleted_at",null).select("id").maybeSingle();
    if(error||!ended){setScreenAnnotation(current=>current??drawing);notify("The drawing could not be unsent. It has been restored.");return;}
    if(drawing.storagePath)void supabase.storage.from("passogram-group-media").remove([drawing.storagePath]);
   }
   notify("Drawing unsent for everyone in this group.");
  }
  useEffect(()=>{screenAnnotationRef.current=screenAnnotation;},[screenAnnotation]);
 useEffect(()=>{cancelScreenDrawingLongPress();setScreenAnnotation(null);setScreenDrawingMenuOpen(false);},[group?.id]);
 useEffect(()=>{if(!group?.cloud||!currentUserId)return;let active=true;void(async()=>{const {data,error}=await supabase.from("passogram_group_live_drawings").select("id,sender_id,storage_path").eq("group_id",group.id).is("deleted_at",null).gt("expires_at",new Date().toISOString()).order("created_at",{ascending:false}).limit(1);if(error)throw error;if(!data?.[0])return;const row=data[0];const {data:signed,error:signedError}=await supabase.storage.from("passogram-group-media").createSignedUrl(row.storage_path,3600);if(signedError||!signed?.signedUrl)throw signedError??new Error("The active drawing could not be loaded.");if(active)setScreenAnnotation({id:row.id,senderId:row.sender_id,url:signed.signedUrl,storagePath:row.storage_path});})().catch(error=>{if(active)notify(error instanceof Error?error.message:"The active group drawing could not be loaded.");});return()=>{active=false;};},[group?.id,group?.cloud,currentUserId]);
 useEffect(()=>()=>{const drawing=screenAnnotationRef.current;if(!drawing||drawing.senderId!==currentUserId||!group?.cloud)return;void supabase.from("passogram_group_live_drawings").update({deleted_at:new Date().toISOString()}).eq("id",drawing.id).eq("group_id",group.id).eq("sender_id",currentUserId).is("deleted_at",null).then(({error})=>{if(!error&&drawing.storagePath)void supabase.storage.from("passogram-group-media").remove([drawing.storagePath]);});},[group?.id,currentUserId]);
 useEffect(()=>{if(!selectedMessage||!currentUserId)return;let active=true;const refreshQuota=()=>{void supabase.rpc("get_passogram_unsend_status").then(({data,error})=>{if(active&&!error)setUnsendRemaining(Number(data?.remaining??9));});};refreshQuota();const timer=window.setInterval(refreshQuota,15000);return()=>{active=false;window.clearInterval(timer);}},[selectedMessage?.id,currentUserId]);
 useEffect(()=>{let active=true;void loadCloudGroups().catch(error=>{if(active)notify(error instanceof Error?error.message:"Shared groups could not be loaded.");});return()=>{active=false;}},[]);
 useEffect(()=>{if(initialGroupId&&groups.some(item=>item.id===initialGroupId))setActiveId(initialGroupId)},[initialGroupId,groups]);
 useEffect(()=>{if(!group?.cloud||!currentUserId)return;const channel=supabase.channel("passogram-group-"+group.id).on("postgres_changes",{event:"*",schema:"public",table:"passogram_group_messages",filter:"group_id=eq."+group.id},()=>{void loadCloudGroups().catch(()=>notify("New group messages could not be refreshed."));}).on("postgres_changes",{event:"*",schema:"public",table:"passogram_group_message_reactions",filter:"group_id=eq."+group.id},()=>{void loadCloudGroups().catch(()=>notify("Message reactions could not be refreshed."));}).on("postgres_changes",{event:"*",schema:"public",table:"passogram_group_board_items",filter:"group_id=eq."+group.id},()=>{void loadCloudGroups().catch(()=>notify("Group Board updates could not be refreshed."));}).on("postgres_changes",{event:"*",schema:"public",table:"passogram_group_live_drawings",filter:"group_id=eq."+group.id},payload=>{const row=(payload.new||payload.old) as {id?:string;sender_id?:string;storage_path?:string;deleted_at?:string|null};if(payload.eventType==="UPDATE"&&row.deleted_at){setScreenAnnotation(current=>current?.id===row.id?null:current);setScreenDrawingMenuOpen(false);return;}if(payload.eventType==="INSERT"&&row.id&&row.sender_id&&row.storage_path&&row.sender_id!==currentUserId){void supabase.storage.from("passogram-group-media").createSignedUrl(row.storage_path,3600).then(({data,error})=>{if(!error&&data?.signedUrl)setScreenAnnotation({id:row.id!,senderId:row.sender_id!,url:data.signedUrl,storagePath:row.storage_path});});}}).subscribe();return()=>{void supabase.removeChannel(channel);};},[group?.id,group?.cloud,currentUserId]);
 async function startRecording(){if(!navigator.mediaDevices?.getUserMedia||typeof MediaRecorder==="undefined"){notify("Voice recording is not supported in this browser.");return}try{const stream=await navigator.mediaDevices.getUserMedia({audio:true}),mediaRecorder=new MediaRecorder(stream);recorder.current=mediaRecorder;chunks.current=[];started.current=Date.now();setSeconds(0);mediaRecorder.ondataavailable=e=>{if(e.data.size)chunks.current.push(e.data)};mediaRecorder.onstop=()=>{stream.getTracks().forEach(track=>track.stop());const blob=new Blob(chunks.current,{type:mediaRecorder.mimeType||"audio/webm"});if(blob.size>3500000){notify("Recording too large for this preview. Try a shorter note.");setRecording(false);return}const reader=new FileReader();reader.onload=()=>{const dataUrl=String(reader.result),messageText="Voice message · "+seconds+"s";if(group?.cloud)void persistCloudMessage({text:messageText,audio:dataUrl}).catch(error=>notify(error instanceof Error?error.message:"Voice message could not be sent."));else{const item:Msg={id:id("voice"),sender:"You",text:messageText,time:Date.now(),audio:dataUrl};change(g=>({...g,messages:[...g.messages,item]}));}};reader.readAsDataURL(blob);setRecording(false)};mediaRecorder.start();setRecording(true)}catch{notify("Microphone permission was not granted. Check Android site permissions.")}}
 async function react(messageId:string,emoji:string){
  const targetGroupId=group?.id;if(!targetGroupId)return;
  const isShared=!!group?.cloud&&!!currentUserId,requestKey=messageId+":"+emoji;
  if(isShared&&reactionRequests.current.has(requestKey))return;
  if(isShared)reactionRequests.current.add(requestKey);
  const target=group?.messages.find(message=>message.id===messageId);if(!target){if(isShared)reactionRequests.current.delete(requestKey);return;}
  const previousDetails=target.reactionDetails,previousReactions=target.reactions??[];
  const userId=currentUserId||"local-you",userName=currentProfile?.full_name||currentProfile?.username||"You";
  const current=target.reactionDetails??previousReactions.map(value=>({emoji:value,users:[{id:"local-you",name:"You"}]}));
  const existing=current.find(item=>item.emoji===emoji);
  const next=existing?(existing.users.some(user=>user.id===userId)?current.map(item=>item.emoji===emoji?{...item,users:item.users.filter(user=>user.id!==userId)}:item).filter(item=>item.users.length):current.map(item=>item.emoji===emoji?{...item,users:[...item.users,{id:userId,name:userName}]}:item)):[...current,{emoji,users:[{id:userId,name:userName}]}];
  setGroups(items=>items.map(item=>item.id===targetGroupId?{...item,messages:item.messages.map(message=>message.id===messageId?{...message,reactionDetails:next,reactions:next.map(item=>item.emoji)}:message)}:item));
  if(isShared){
   try{
    const {data:existingRow,error:lookupError}=await supabase.from("passogram_group_message_reactions").select("id").eq("message_id",messageId).eq("user_id",currentUserId).eq("emoji",emoji).maybeSingle();
    if(lookupError)throw lookupError;
    if(existingRow){const {error}=await supabase.from("passogram_group_message_reactions").delete().eq("id",existingRow.id).eq("user_id",currentUserId);if(error)throw error;}
    else{const {error}=await supabase.from("passogram_group_message_reactions").insert({message_id:messageId,group_id:targetGroupId,user_id:currentUserId,emoji});if(error)throw error;}
   }catch(error){
    setGroups(items=>items.map(item=>item.id===targetGroupId?{...item,messages:item.messages.map(message=>message.id===messageId?{...message,reactionDetails:previousDetails,reactions:previousReactions}:message)}:item));
    notify(error instanceof Error?error.message:"Reaction could not be saved. Please try again.");
   }finally{reactionRequests.current.delete(requestKey);}
  }
}
async function createPoll(event:FormEvent){
  event.preventDefault();const choices=options.map(x=>x.trim()).filter(Boolean);if(!question.trim()||choices.length<2||!group)return;
  const groupId=group.id,tempId=id("poll"),poll:Poll={id:tempId,question:question.trim(),options:choices,votes:{},closed:false},boardItem:BoardItem={id:tempId,kind:"Poll",title:poll.question,body:"",metadata:{options:choices,votes:{},closed:false}};
  setGroups(current=>current.map(item=>item.id===groupId?{...item,polls:[poll,...item.polls],board:[boardItem,...item.board]}:item));
  setQuestion("");setOptions(["",""]);setPollOpen(false);setTab("Polls");
  if(group.cloud){
   const {data,error}=await supabase.from("passogram_group_board_items").insert({group_id:groupId,created_by:currentUserId,kind:"Poll",title:poll.question,body:"",metadata:boardItem.metadata}).select("id").single();
   if(error||!data){setGroups(current=>current.map(item=>item.id===groupId?{...item,polls:item.polls.filter(p=>p.id!==tempId),board:item.board.filter(b=>b.id!==tempId)}:item));notify("Poll could not be saved. It has been removed from this view.");return;}
   setGroups(current=>current.map(item=>item.id===groupId?{...item,polls:item.polls.map(p=>p.id===tempId?{...p,id:data.id}:p),board:item.board.map(b=>b.id===tempId?{...b,id:data.id}:b)}:item));
  }
  notify("Poll created for the group.");
 }
 async function saveBoardMetadata(itemId:string,metadata:Record<string,any>){
  if(!group||!group.cloud)return;const target=group,groupId=group.id,previousBoard=target.board.find(item=>item.id===itemId),previousPoll=target.polls.find(item=>item.id===itemId),previousEvent=target.events.find(item=>item.id===itemId);
  setGroups(current=>current.map(item=>item.id===groupId?{...item,board:item.board.map(board=>board.id===itemId?{...board,metadata}:board),polls:item.polls.map(poll=>poll.id===itemId?{...poll,votes:metadata.votes??poll.votes,closed:metadata.closed??poll.closed}:poll),events:item.events.map(event=>event.id===itemId?{...event,response:metadata.responses?.[currentUserId||""]??event.response}:event)}:item));
  const {error}=await supabase.from("passogram_group_board_items").update({metadata}).eq("id",itemId).eq("group_id",groupId);
  if(error){setGroups(current=>current.map(item=>item.id===groupId?{...item,board:item.board.map(board=>board.id===itemId&&previousBoard?previousBoard:board),polls:item.polls.map(poll=>poll.id===itemId&&previousPoll?previousPoll:poll),events:item.events.map(event=>event.id===itemId&&previousEvent?previousEvent:event)}:item));notify("That group update could not be saved. The previous value was restored.");}
 }
 async function vote(pollId:string,choice:string){
  if(!group)return;const poll=group.polls.find(item=>item.id===pollId);if(!poll||poll.closed)return;const voter=group.cloud?currentUserId||"":"you",old=poll.votes[voter]||[],votes={...poll.votes,[voter]:old.includes(choice)?old.filter(x=>x!==choice):[...old,choice]};
  if(group.cloud)await saveBoardMetadata(pollId,{options:poll.options,votes,closed:poll.closed});else change(g=>({...g,polls:g.polls.map(p=>p.id===pollId?{...p,votes}:p)}));
 }
 async function createEvent(event:FormEvent){
  event.preventDefault();if(!eventName.trim()||!eventDate||!group)return;
  const groupId=group.id,tempId=id("event"),item:EventItem={id:tempId,title:eventName.trim(),date:eventDate,place:eventPlace,description:eventDescription,response:""},boardItem:BoardItem={id:tempId,kind:"Event",title:item.title,body:item.description,metadata:{date:item.date,place:item.place,responses:{}}};
  setGroups(current=>current.map(g=>g.id===groupId?{...g,events:[item,...g.events],board:[boardItem,...g.board]}:g));
  setEventName("");setEventDate("");setEventPlace("");setEventDescription("");setEventOpen(false);setTab("Events");
  if(group.cloud){
   const {data,error}=await supabase.from("passogram_group_board_items").insert({group_id:groupId,created_by:currentUserId,kind:"Event",title:item.title,body:item.description,metadata:boardItem.metadata}).select("id").single();
   if(error||!data){setGroups(current=>current.map(g=>g.id===groupId?{...g,events:g.events.filter(e=>e.id!==tempId),board:g.board.filter(b=>b.id!==tempId)}:g));notify("Event could not be saved. It has been removed from this view.");return;}
   setGroups(current=>current.map(g=>g.id===groupId?{...g,events:g.events.map(e=>e.id===tempId?{...e,id:data.id}:e),board:g.board.map(b=>b.id===tempId?{...b,id:data.id}:b)}:g));
  }
  notify("Event added to the group.");
 }
 async function createBoard(event:FormEvent){
  event.preventDefault();if(!boardTitle.trim()||!boardBody.trim()||!group)return;
  const metadata:Record<string,any>={};if(boardLocation)metadata.location=boardLocation;if(boardKind==="Link"){try{const url=new URL(boardBody.trim());if(!["http:","https:"].includes(url.protocol))throw new Error();metadata.url=url.toString()}catch{notify("Enter a valid http or https link.");return}}
  const groupId=group.id,tempId=id("board"),item:BoardItem={id:tempId,kind:boardKind,title:boardTitle.trim(),body:boardBody.trim(),metadata};
  setGroups(current=>current.map(g=>g.id===groupId?{...g,board:[item,...g.board]}:g));setBoardTitle("");setBoardBody("");setBoardLocation(null);setBoardOpen(false);setTab("Board");
  if(group.cloud){
   const {data,error}=await supabase.from("passogram_group_board_items").insert({group_id:groupId,created_by:currentUserId,kind:boardKind,title:item.title,body:item.body,metadata}).select("id").single();
   if(error||!data){setGroups(current=>current.map(g=>g.id===groupId?{...g,board:g.board.filter(b=>b.id!==tempId)}:g));notify("This Group Board item could not be saved. It has been removed from this view.");return;}
   setGroups(current=>current.map(g=>g.id===groupId?{...g,board:g.board.map(b=>b.id===tempId?{...b,id:data.id}:b)}:g));
  }
  notify(boardKind+" added to the Group Board.");
 }
 async function addMedia(event:ChangeEvent<HTMLInputElement>){const files=Array.from(event.target.files||[]);event.target.value="";for(const file of files.slice(0,6)){if((!file.type.startsWith("image/")&&!file.type.startsWith("video/"))||file.size>1200000)continue;const src=await fileData(file);change(g=>({...g,album:[...g.album,{id:id("album"),name:file.name,src,video:file.type.startsWith("video/")}]}))}notify("Added media to this device's group album preview.")}
 async function setAvatar(event:ChangeEvent<HTMLInputElement>){
  const file=event.target.files?.[0];event.target.value="";if(!file)return;
  if(!file.type.startsWith("image/")||file.size>1200000){notify("Choose an image under 1.2 MB.");return;}
  setAvatarBusy(true);
  try{
   if(group?.cloud){
    if(!currentUserId||!admin)throw new Error("Only group admins can change the group picture.");
    const ext=file.type==="image/jpeg"?"jpg":file.type==="image/png"?"png":file.type==="image/webp"?"webp":file.type==="image/gif"?"gif":"jpg";
    const path=group.id+"/"+currentUserId+"/avatar-"+crypto.randomUUID()+"."+ext;
    const {error:uploadError}=await supabase.storage.from("passogram-group-media").upload(path,file,{contentType:file.type,upsert:false});
    if(uploadError)throw uploadError;
    const {data:signed,error:signedError}=await supabase.storage.from("passogram-group-media").createSignedUrl(path,86400);
    if(signedError||!signed?.signedUrl){await supabase.storage.from("passogram-group-media").remove([path]);throw signedError??new Error("The uploaded group picture could not be previewed.");}
    const {data:saved,error:updateError}=await supabase.from("passogram_groups").update({avatar_path:path}).eq("id",group.id).select("id,avatar_path").maybeSingle();
    if(updateError||!saved){await supabase.storage.from("passogram-group-media").remove([path]);throw updateError??new Error("Supabase did not confirm the group picture update.");}
    setGroups(current=>current.map(item=>item.id===group.id?{...item,avatar:signed.signedUrl}:item));
   }else{
    const src=await fileData(file);change(g=>({...g,avatar:src}));
   }
   notify("Group picture uploaded and saved.");
  }catch(error){notify(error instanceof Error?error.message:"Group picture could not be updated.");}
  finally{setAvatarBusy(false);}
 }
 if(!group)return <section className="group-hub-screen"><header className="group-hub-header"><button className="group-back" onClick={onBack} aria-label="Back"><ArrowLeft size={20}/></button><div><h1>Your groups</h1></div><button className="group-create-icon" onClick={()=>setCreateOpen(true)} aria-label="Create group"><Plus size={20}/></button></header><p className="group-hub-intro"><Users size={19}/> Shared spaces for conversations, plans and memories.</p><div className="group-list">{[...groups].sort((a,b)=>Number(b.pinned)-Number(a.pinned)).map(item=><button className="group-list-row" key={item.id} onPointerDown={event=>startGroupLongPress(event,item)} onPointerUp={cancelGroupLongPress} onPointerMove={moveGroupLongPress} onPointerLeave={cancelGroupLongPress} onPointerCancel={cancelGroupLongPress} onContextMenu={event=>{event.preventDefault();cancelGroupLongPress();setPendingGroupAction(null);setGroupActionTarget(item);}} onClick={()=>openGroup(item)}><span className="group-list-avatar">{item.avatar.startsWith("data:")||item.avatar.startsWith("http")?<img src={item.avatar} alt=""/>:item.avatar}</span><span className="group-list-copy"><strong>{item.name}</strong><small>{item.title}</small><small>{item.members.length} members · {item.messages.length} messages</small></span>{item.pinned&&<Pin size={15}/>}</button>)}</div><button className="group-primary-action" onClick={()=>setCreateOpen(true)}><Plus size={17}/> Create a group</button>{createOpen&&<div className="group-modal-backdrop"><form className="group-modal" onSubmit={createGroup}><div className="group-modal-head"><strong>Create a group</strong><button type="button" onClick={()=>setCreateOpen(false)}><X size={18}/></button></div><label>Group name<input value={name} onChange={e=>setName(e.target.value)} required/></label><label>Group title<input value={title} onChange={e=>setTitle(e.target.value)} placeholder="Optional description"/></label><button className="group-primary-action" type="submit">Create group</button></form></div>}{groupActionTarget&&<div className="group-drawing-menu-backdrop" onClick={()=>{if(!groupActionBusy){setGroupActionTarget(null);setPendingGroupAction(null);}}}><section className="group-drawing-menu" role="dialog" aria-modal="true" aria-label={"Group options for "+groupActionTarget.name} onClick={event=>event.stopPropagation()}><strong>{groupActionTarget.name}</strong>{!pendingGroupAction?<>{(!groupActionTarget.cloud||groupActionTarget.createdBy===currentUserId||groupActionTarget.members.some(member=>member.id===currentUserId&&member.role==="Admin"))&&<button type="button" disabled={groupActionBusy||!groupActionTarget.messages.length} onClick={()=>setPendingGroupAction("clear")}><Trash2 size={17}/>Clear chat</button>}{(!groupActionTarget.cloud||groupActionTarget.createdBy===currentUserId)&&<button type="button" className="destructive" disabled={groupActionBusy} onClick={()=>setPendingGroupAction("delete")}><Trash2 size={17}/>Delete group</button>}{groupActionTarget.cloud&&groupActionTarget.createdBy!==currentUserId&&<button type="button" className="destructive" disabled={groupActionBusy} onClick={()=>setPendingGroupAction("leave")}><ArrowLeft size={17}/>Leave group</button>}</>:<><p>{pendingGroupAction==="clear"?"This removes all messages for everyone in this group.":pendingGroupAction==="delete"?"This permanently deletes the group and removes it for all members.":"You will leave this group and lose access to its messages."}</p><button type="button" className="destructive" disabled={groupActionBusy} onClick={()=>void runGroupAction(pendingGroupAction)}>{pendingGroupAction==="clear"?"Confirm clear chat":pendingGroupAction==="delete"?"Confirm delete group":"Confirm leave group"}</button><button type="button" disabled={groupActionBusy} onClick={()=>setPendingGroupAction(null)}>Go back</button></>}{groupActionBusy&&<small>Working…</small>}<button type="button" disabled={groupActionBusy} onClick={()=>{setGroupActionTarget(null);setPendingGroupAction(null);}}>Cancel</button></section></div>}{toast&&<div className="group-toast">{toast}</div>}</section>;
 if(profileOpen) return <section className="group-profile-screen" style={{"--group-bg":theme.bg,"--group-panel":theme.panel,"--group-accent":theme.accent} as CSSProperties}>
  <header className="group-profile-topbar"><button type="button" className="group-back" onClick={()=>setProfileOpen(false)} aria-label="Back to group chat"><ArrowLeft size={20}/></button><div><span className="group-kicker">YOUR SHARED SPACE</span><strong>Group Profile</strong></div><button type="button" className="group-settings-button" onClick={()=>{setProfileOpen(false);setThemeMenuOpen(false);}} aria-label="Close profile"><X size={18}/></button></header>
  <section className="group-profile-identity">
   <div className="group-profile-identity-main">
    <button type="button" className="group-profile-avatar" disabled={!admin||avatarBusy} onClick={()=>admin&&!avatarBusy&&avatarInput.current?.click()} aria-label={admin?"Change group picture":"Group picture"}>{group.avatar.startsWith("data:")||group.avatar.startsWith("http")?<img src={group.avatar} alt="Group"/>:<span>{group.avatar}</span>}{admin&&<i><Camera size={15}/></i>}</button>
    <div className="group-profile-copy"><h1>{group.name}</h1><p>{group.title||"A place to share moments and conversations."}</p><span>{group.members.length} members <i>·</i> {group.cloud?"Shared group":"On this device"}</span></div>
   </div>
   
  </section>
  <section className="group-profile-actions">
    <button type="button" onClick={()=>{setProfileOpen(false);setTab("Members");void openAddPeople();}}><UserPlus size={17}/><span>Add people</span></button>
    <button type="button" onClick={()=>{setProfileOpen(false);setTab("Members");void openAddPeople();}}><Share2 size={17}/><span>Invite</span></button>
    <button type="button" disabled={!admin} onClick={()=>{setProfileNameDraft(group.name);setProfileTitleDraft(group.title);setEditingProfile(value=>!value);}}><Pencil size={17}/><span>Edit</span></button>
    <button type="button" onClick={()=>setThemeMenuOpen(value=>!value)} aria-expanded={themeMenuOpen}><Palette size={17}/><span>Theme</span></button>
   </section>
  {editingProfile&&<section className="group-profile-card group-profile-edit"><div className="group-profile-section-heading"><strong>Edit group profile</strong><button type="button" onClick={()=>setEditingProfile(false)} aria-label="Cancel editing"><X size={17}/></button></div><label>Group name<input value={profileNameDraft} onChange={event=>setProfileNameDraft(event.target.value)} maxLength={70}/></label><label>Group description<input value={profileTitleDraft} onChange={event=>setProfileTitleDraft(event.target.value)} maxLength={160}/></label><button type="button" className="group-profile-primary" onClick={()=>void saveGroupProfile()}><Check size={17}/> Save changes</button></section>}
  {themeMenuOpen&&<section className="group-profile-card group-theme-menu"><div className="group-profile-section-heading"><div><strong>Choose your atmosphere</strong><small>Calm, coordinated colours for the whole group.</small></div><button type="button" onClick={()=>setThemeMenuOpen(false)} aria-label="Close themes"><X size={17}/></button></div><div className="group-theme-gallery">{THEMES.map(item=><button type="button" key={item.id} className={group.theme===item.id?"selected":""} onClick={()=>void selectGroupTheme(item.id)}><i style={{background:"linear-gradient(135deg,"+item.bg+","+item.panel+" 65%,"+item.accent+")"}}/><span>{item.label}</span>{group.theme===item.id&&<Check size={15}/>}</button>)}</div><button type="button" className="group-background-open" onClick={()=>setBackgroundGalleryOpen(value=>!value)}><ImagePlus size={17}/><span>Chat backgrounds</span><small>Choose a calm background or add your own image</small><ChevronRight size={17}/></button><div className="group-theme-note">The group theme is shared. {group.cloud?"Your personal background is saved to your account and syncs across devices.":"This device-only group keeps its background on this device."}</div></section>}
  {backgroundGalleryOpen&&<section className="group-profile-card group-background-gallery"><div className="group-profile-section-heading"><div><strong>Background collection</strong><small>Only you see your selected chat background.</small></div><button type="button" onClick={()=>setBackgroundGalleryOpen(false)} aria-label="Close backgrounds"><X size={17}/></button></div><div className="group-background-grid">{GROUP_BACKGROUNDS.map(item=><button type="button" key={item.id} className={chatBackgrounds[group.id]===item.value?"selected":""} onClick={()=>void setGroupBackground(item.value).catch(error=>notify(error instanceof Error?error.message:"Background could not be saved."))}><i style={{background:item.value}}/><span>{item.label}</span></button>)}</div><div className="group-background-actions"><button type="button" onClick={()=>backgroundInput.current?.click()}><ImagePlus size={17}/> Add image</button><button type="button" onClick={()=>void resetGroupBackground()}>Reset background</button></div><input ref={backgroundInput} type="file" accept="image/*" hidden onChange={event=>void chooseGroupBackgroundImage(event)}/></section>}
  <section className="group-profile-card group-profile-members"><div className="group-profile-section-heading"><div><strong>Members</strong><small>{group.members.length} people in this group</small></div><button type="button" onClick={()=>{setProfileOpen(false);setTab("Members");}}>View all <ChevronRight size={15}/></button></div>{group.members.slice(0,4).map(member=><div className="group-profile-member" key={member.id}><span className="group-profile-member-avatar">{member.avatarUrl?<img src={member.avatarUrl} alt=""/>:member.name.slice(0,1).toUpperCase()}</span><span><strong>{member.name}</strong><small>{member.role}</small></span>{member.role==="Admin"&&<em>Admin</em>}</div>)}</section>
  <input ref={avatarInput} type="file" accept="image/*" hidden disabled={avatarBusy} onChange={event=>void setAvatar(event)}/>
 </section>;
 return <section className="group-chat-screen" style={{"--group-bg":theme.bg,"--group-panel":theme.panel,"--group-accent":theme.accent,"--group-composer":theme.composer} as CSSProperties}>
 <header className="group-chat-header"><button className="group-back" onClick={()=>setActiveId(null)} aria-label="Back to groups"><ArrowLeft size={20}/></button><button className="group-heading-button" onClick={()=>{setProfileOpen(true);setThemeMenuOpen(false);setBackgroundGalleryOpen(false);}} aria-label="Open group profile"><span className="group-chat-avatar">{group.avatar.startsWith("data:")||group.avatar.startsWith("http")?<img src={group.avatar} alt=""/>:group.avatar}</span><span><strong>{group.name}</strong><small>{group.members.length} members · {group.title}</small></span></button><details className="group-section-dropdown"><summary aria-label="Choose group section" title="Choose group section"><ChevronDown size={20}/></summary><div className="group-section-menu" role="menu" aria-label="Group sections"><button type="button" role="menuitem" className={tab==="Chat"?"active":""} onClick={event=>{setTab("Chat");event.currentTarget.closest("details")?.removeAttribute("open");}}><MessageCircle size={17}/><span>Chat</span></button><button type="button" role="menuitem" className={tab==="Albums"?"active":""} onClick={event=>{setTab("Albums");event.currentTarget.closest("details")?.removeAttribute("open");}}><ImagePlus size={17}/><span>Albums</span></button><button type="button" role="menuitem" className={tab==="Board"?"active":""} onClick={event=>{setTab("Board");event.currentTarget.closest("details")?.removeAttribute("open");}}><ClipboardList size={17}/><span>Board</span></button></div></details></header>
  {tab==="Chat"&&<><div ref={groupMessageContainer} onScroll={event=>{const element=event.currentTarget;shouldAutoScrollGroup.current=element.scrollHeight-element.scrollTop-element.clientHeight<88;}} className="group-messages" style={{backgroundImage:chatBackgrounds[group.id]?(chatBackgrounds[group.id].startsWith("url(")?chatBackgrounds[group.id]:chatBackgrounds[group.id]):undefined,backgroundSize:"cover",backgroundPosition:"center"}}>{groupTimelineItems.map((entry,entryIndex)=>entry.type==="message"?((m)=>{const previousMessage=groupTimelineItems.slice(0,entryIndex).reverse().find(item=>item.type==="message");const previousSender=previousMessage?.type==="message"?previousMessage.message:null;const ownMessage=m.senderId===currentUserId||m.sender==="You";const startsSenderGroup=!previousSender||previousSender.senderId!==m.senderId||previousSender.sender!==m.sender;return <article id={`group-message-${m.id}`} key={m.id} className={`${m.system?"group-message system":ownMessage?"group-message own":"group-message"}${startsSenderGroup?" is-group-start":" is-group-continuation"}${swipeMessageId===m.id?" is-swiping":""}`} onPointerDown={event=>{if(!m.system)startMessageGesture(event,m)}} onPointerMove={event=>{if(!m.system)moveMessageGesture(event,m)}} onPointerUp={event=>{if(!m.system)finishMessageGesture(event,m)}} onPointerCancel={cancelMessageGesture} onContextMenu={event=>{if(m.system||m.kind==="drawing")return;event.preventDefault();cancelMessageGesture();setSelectedMessage(m);}} style={{transform:swipeMessageId===m.id?`translateX(${swipeOffset}px)`:undefined}}>{swipeMessageId===m.id&&<button type="button" className="group-swipe-reply" aria-label={"Reply to "+m.sender} onClick={()=>{setReply(m);setEditingMessage(null);setDraft("");setSwipeMessageId(null);setSwipeOffset(0);}}><MessageCircle size={17}/></button>}{!ownMessage&&!m.system&&startsSenderGroup&&<div className="group-message-identity">{(m.senderAvatarUrl||group.members.find(member=>member.id===m.senderId)?.avatarUrl)?<img src={m.senderAvatarUrl||group.members.find(member=>member.id===m.senderId)?.avatarUrl||""} alt="" loading="lazy"/>:<span className="group-message-avatar-fallback">{(m.sender||"?").trim().slice(0,1).toUpperCase()}</span>}</div>}{!ownMessage&&!m.system&&!startsSenderGroup&&<span className="group-message-identity-space"/>}<div className="group-message-bubble"><span className="group-message-author">{m.senderUsername?"@"+m.senderUsername:m.sender}</span>{m.reply&&<div className="group-reply-quote">{m.replyToSender&&<strong>{m.replyToSender}</strong>}{m.replyToImageUrl?<button type="button" className="group-reply-quote-photo" onClick={()=>{if(m.replyToId)document.getElementById("group-message-"+m.replyToId)?.scrollIntoView({behavior:"smooth",block:"center"});}}><img src={m.replyToImageUrl} alt="Original photo"/><span>Photo · View original</span></button>:<span>{m.reply}</span>}</div>}{m.deletedAt?<p className="group-deleted-message">This message was deleted</p>:m.audio?<GroupVoicePlayer src={m.audio}/>:m.imageUrl?(m.kind==="drawing"?<button type="button" className="group-drawing-pressable" onPointerDown={event=>{event.stopPropagation();startDrawingLongPress(m);}} onPointerUp={event=>{event.stopPropagation();cancelDrawingLongPress();}} onPointerLeave={cancelDrawingLongPress} onPointerCancel={cancelDrawingLongPress} onContextMenu={event=>{event.preventDefault();event.stopPropagation();cancelDrawingLongPress();showDrawingContext(m);}} aria-label={"Drawing by "+m.sender}><img className="private-message-drawing" src={m.imageUrl} alt="Drawing attachment" loading="lazy"/></button>:<img className="private-message-drawing" src={m.imageUrl} alt={m.kind==="gif"?"GIF":m.kind==="sticker"?"Sticker":"Image attachment"} loading="lazy"/>):m.videoUrl?<video className="private-message-drawing" src={m.videoUrl} controls playsInline preload="metadata"/>:null}{m.text&&(m.imageUrl||m.videoUrl)?<p className="group-message-caption">{m.text}</p>:!m.imageUrl&&!m.videoUrl?<p>{m.text}</p>:null}{!m.deletedAt&&(m.reactionDetails?.length||m.reactions?.length)?<div className="group-reactions">{(m.reactionDetails?.length?m.reactionDetails:(m.reactions||[]).map(emoji=>({emoji,users:[{id:"local-you",name:"You"}]}))).map((reaction,i)=><button type="button" className="group-reaction" key={reaction.emoji+i} onClick={event=>{event.stopPropagation();setSelectedReactionList(reaction);}} aria-label={reaction.emoji+" reactions, "+reaction.users.length+" people"}>{reaction.emoji}<small>{reaction.users.length}</small></button>)}</div>:null}<div className="group-message-footer"><time>{clock(m.time)}</time>{m.pending&&<small className="group-pending-label">Sending…</small>}{m.editedAt&&<small className="group-edited-label">Edited</small>}</div></div></article>})(entry.message):<div key={entry.id} id={`group-poll-slot-${entry.id}`} className="group-poll-timeline-slot"/>)}<div ref={messageEnd}/>{group.cloud&&currentUserId&&<PollsPanel key={group.id} contextType="group" contextId={group.id} compact hideHeading hideEmptyState timelineMode onTimelineChange={setTimelinePolls} openComposer={pollComposerRequested} onComposerOpened={()=>setPollComposerRequested(false)} onOpenProfile={onOpenProfile}/>}{!group.messages.length&&!timelinePolls.length&&<p className="group-empty">Start the conversation.</p>}{screenAnnotation&&<div className="private-chat-annotation-layer" aria-label="Group chat screen drawing"><img src={screenAnnotation.url} alt="Drawing over this group chat" draggable={false} onPointerDown={startScreenDrawingLongPress} onPointerMove={moveScreenDrawingLongPress} onPointerUp={cancelScreenDrawingLongPress} onPointerCancel={cancelScreenDrawingLongPress} onContextMenu={showScreenDrawingContext}/></div>}{screenDrawingMenuOpen&&screenAnnotation&&<div className="group-drawing-menu-backdrop" onClick={()=>setScreenDrawingMenuOpen(false)}><section className="group-drawing-menu" role="dialog" aria-modal="true" aria-label="Draw to Screen actions" onClick={event=>event.stopPropagation()}><strong>Draw to Screen</strong><button type="button" className="destructive" onClick={()=>void unsendScreenDrawing()}><X size={17}/>Unsend for everyone</button><button type="button" onClick={()=>setScreenDrawingMenuOpen(false)}>Cancel</button></section></div>}</div><div className="group-composer-wrap" style={{"--group-composer":theme.composer,"--group-accent":theme.accent} as CSSProperties}>{reply&&<div className="group-replying"><span className="group-replying-copy"><strong>{reply.sender}</strong><small>{reply.deletedAt?"This message was deleted":reply.text}</small></span><button type="button" aria-label="Cancel reply" onClick={()=>setReply(null)}><X size={15}/></button></div>}{editingMessage&&<div className="group-replying group-editing"><span className="group-replying-copy"><strong>Editing message</strong><small>{editingMessage.text}</small></span><button type="button" aria-label="Cancel editing" onClick={()=>{setEditingMessage(null);setDraft("");}}><X size={15}/></button></div>}{recording?<div className="group-recording-bar"><i className="recording-dot"/><time>{Math.floor(seconds/60)}:{String(seconds%60).padStart(2,"0")}</time><div className="group-waveform">{Array.from({length:24},(_,i)=><i key={i} style={{height:(10+((i*17+seconds*9)%29))+"px"}}/>)}</div><button onClick={()=>recorder.current?.stop()} aria-label="Stop and send voice note"><Square size={18}/></button></div>:<GroupMessageComposer draft={draft} setDraft={setDraft} onSend={()=>send()} onVoice={()=>void startRecording()} onAttachment={sendAttachment} onScreenDrawing={applyScreenDrawing} onMoreAction={openBoardAction}/>}</div></>}
 {tab==="Board"&&<div className="group-content-panel"><div className="group-section-heading"><div><span className="group-kicker">SHARED SPACE</span><h2>Group Board</h2></div><button className="group-small-action" onClick={()=>setBoardOpen(true)}><Plus size={15}/> Add</button></div>{group.board.map(item=><article className="group-board-card" key={item.id}><span>{item.kind}</span><strong>{item.title}</strong><p>{item.body}</p>{item.kind==="Link"&&item.metadata?.url&&<a href={item.metadata.url} target="_blank" rel="noreferrer"><ExternalLink size={13}/> Open link</a>}{item.kind==="Location"&&item.metadata?.location&&<a href={"https://www.google.com/maps?q="+item.metadata.location.latitude+","+item.metadata.location.longitude} target="_blank" rel="noreferrer"><MapPin size={13}/> Open map</a>}</article>)}{!group.board.length&&<p className="group-empty">No board items yet.</p>}</div>}
 {tab==="Polls"&&<div className="group-content-panel"><div className="group-section-heading"><div><span className="group-kicker">MAKE A DECISION</span><h2>Polls & voting</h2></div><button className="group-small-action" onClick={()=>setPollOpen(true)}><Plus size={15}/> New poll</button></div>{group.polls.map(p=><article className="group-poll-card" key={p.id}><strong>{p.question}</strong>{p.options.map(option=>{const count=Object.values(p.votes).filter(v=>v.includes(option)).length,selected=(p.votes.you||[]).includes(option);return <button className={selected?"group-poll-option selected":"group-poll-option"} key={option} disabled={p.closed} onClick={()=>vote(p.id,option)}><span>{option}</span><b>{count}</b><i style={{width:(count?"100":"0")+"%"}}/></button>})}<small>{Object.values(p.votes).reduce((n,v)=>n+v.length,0)} votes · {p.closed?"Closed":"Tap to vote"}</small>{admin&&<button className="group-text-action" onClick={()=>{if(group.cloud)void saveBoardMetadata(p.id,{options:p.options,votes:p.votes,closed:!p.closed});else change(g=>({...g,polls:g.polls.map(x=>x.id===p.id?{...x,closed:!x.closed}:x)}))}}>{p.closed?"Reopen":"Close"} poll</button>}</article>)}{!group.polls.length&&<p className="group-empty">No polls yet. Create one to get everyone's opinion.</p>}</div>}
 {tab==="Albums"&&<div className="group-content-panel"><div className="group-section-heading"><div><span className="group-kicker">MEMORIES TOGETHER</span><h2>Shared album</h2></div><button className="group-small-action" onClick={()=>fileInput.current?.click()}><Plus size={15}/> Add media</button></div><input ref={fileInput} hidden type="file" accept="image/*,video/*" multiple onChange={e=>void addMedia(e)}/><div className="group-album-grid">{group.album.map(item=><div className="group-album-item" key={item.id}>{item.video?<video src={item.src} controls playsInline/>:<img src={item.src} alt={item.name}/>}</div>)}</div>{!group.album.length&&<p className="group-empty">Photos and videos added here appear together.</p>}</div>}
 {tab==="Events"&&<div className="group-content-panel"><div className="group-section-heading"><div><span className="group-kicker">MAKE A PLAN</span><h2>Group events</h2></div><button className="group-small-action" onClick={()=>setEventOpen(true)}><Plus size={15}/> New event</button></div>{group.events.map(item=><article className="group-event-card" key={item.id}><span className="group-event-date">{new Date(item.date+"T12:00:00").toLocaleDateString([],{month:"short",day:"numeric"})}</span><div><strong>{item.title}</strong><p>{item.description}</p>{item.place&&<small>⌖ {item.place}</small>}<div className="group-event-actions">{["Going","Maybe","Not going"].map(r=><button className={item.response===r?"selected":""} key={r} onClick={()=>{if(group.cloud){const row=group.board.find(x=>x.id===item.id);void saveBoardMetadata(item.id,{...(row?.metadata||{}),date:item.date,place:item.place,responses:{...(row?.metadata?.responses||{}),[currentUserId||""]:r}})}else change(g=>({...g,events:g.events.map(x=>x.id===item.id?{...x,response:r}:x)}))}}>{r}</button>)}</div></div></article>)}{!group.events.length&&<p className="group-empty">No events planned yet.</p>}</div>}
 {tab==="Members"&&<div className="group-content-panel"><div className="group-section-heading"><div><span className="group-kicker">YOUR COMMUNITY</span><h2>Members</h2></div><span className="group-member-count">{group.members.length}</span></div>{group.cloud&&<button type="button" className="group-add-people-trigger" onClick={()=>void openAddPeople()}><UserPlus size={17}/> Add people</button>}{group.members.map(member=><div className="group-member-row" key={member.id}><span className="group-member-avatar">{member.avatarUrl?<img src={member.avatarUrl} alt=""/>:member.name.slice(0,1)}</span><span><strong>{member.name}{member.id===currentUserId?" (You)":""}</strong><small>{member.username?"@"+member.username:member.online?"Active now":"Member"}</small></span><span className="group-role">{member.role==="Admin"?<Crown size={13}/>:member.role==="Moderator"?<Shield size={13}/>:null}{member.role}</span>{admin&&member.id!==currentUserId&&group.cloud&&<select value={member.role} aria-label={"Role for "+member.name} onChange={async e=>{const role=e.target.value as Member["role"];const {error}=await supabase.from("passogram_group_members").update({role}).eq("group_id",group.id).eq("user_id",member.id);if(error){notify("Member role could not be updated.");return;}await loadCloudGroups();}}><option>Member</option><option>Moderator</option><option>Admin</option></select>}{admin&&member.id!==currentUserId&&group.cloud&&<button className="group-remove-member" onClick={async()=>{const {error}=await supabase.from("passogram_group_members").delete().eq("group_id",group.id).eq("user_id",member.id);if(error){notify("Member could not be removed.");return;}await loadCloudGroups();notify("Member removed.");}} aria-label={"Remove "+member.name}><Trash2 size={15}/></button>}</div>)}{!group.cloud&&<p className="group-note">This older group is saved on this device. Create a shared group to add real Passogram accounts.</p>}</div>}
 {addPeopleOpen&&<div className="group-modal-backdrop"><section className="group-modal group-add-people-modal" role="dialog" aria-modal="true" aria-label="Add people"><div className="group-modal-head"><strong>Add people</strong><button type="button" onClick={()=>setAddPeopleOpen(false)} aria-label="Close"><X size={17}/></button></div><p className="group-add-people-caption">People who follow you</p><input className="group-add-people-search" type="search" value={followerSearch} onChange={event=>setFollowerSearch(event.target.value)} placeholder="Search followers by name or username" aria-label="Search followers"/>{followersLoading?<p className="group-empty">Loading your followers…</p>:!followerCandidates.filter(person=>(person.full_name||"").toLowerCase().includes(followerSearch.trim().toLowerCase())||(person.username||"").toLowerCase().includes(followerSearch.trim().replace(/^@/,"").toLowerCase())).length?<p className="group-empty">{followerCandidates.length?"No followers match that search.":"No followers available to add yet."}</p>:<div className="group-add-people-list">{followerCandidates.filter(person=>(person.full_name||"").toLowerCase().includes(followerSearch.trim().toLowerCase())||(person.username||"").toLowerCase().includes(followerSearch.trim().replace(/^@/,"").toLowerCase())).map(person=><label className="group-add-people-row" key={person.id}><span className="group-member-avatar">{person.avatar_url?<img src={person.avatar_url} alt=""/>:(person.full_name||person.username||"P").slice(0,1).toUpperCase()}</span><span className="group-add-people-name"><strong>{person.full_name||person.username||"Passogram member"}</strong><small>{person.username?"@"+person.username:"Passogram member"}</small></span><input type="checkbox" checked={selectedFollowerIds.includes(person.id)} onChange={event=>setSelectedFollowerIds(current=>event.target.checked?[...current,person.id]:current.filter(id=>id!==person.id))}/></label>)}</div>}<button type="button" className="group-primary-action" disabled={addMemberBusy||!selectedFollowerIds.length} onClick={()=>void addSelectedGroupMembers()}>{addMemberBusy?"Adding…":"Add"+(selectedFollowerIds.length?" ("+selectedFollowerIds.length+")":"")}</button></section></div>}{pollOpen&&<div className="group-modal-backdrop"><form className="group-modal" onSubmit={createPoll}><div className="group-modal-head"><strong>Create a poll</strong><button type="button" onClick={()=>setPollOpen(false)}><X size={17}/></button></div><label>Question<input value={question} onChange={e=>setQuestion(e.target.value)} required/></label>{options.map((v,i)=><label key={i}>Option {i+1}<input value={v} onChange={e=>setOptions(current=>current.map((x,j)=>i===j?e.target.value:x))}/></label>)}{options.length<5&&<button type="button" className="group-text-action" onClick={()=>setOptions(current=>[...current,""])}>+ Add option</button>}<button className="group-primary-action" type="submit">Create poll</button></form></div>}
 {eventOpen&&<div className="group-modal-backdrop"><form className="group-modal" onSubmit={createEvent}><div className="group-modal-head"><strong>Create an event</strong><button type="button" onClick={()=>setEventOpen(false)}><X size={17}/></button></div><label>Event name<input value={eventName} onChange={e=>setEventName(e.target.value)} required/></label><label>Date<input type="date" min={new Date().toISOString().slice(0,10)} value={eventDate} onChange={e=>setEventDate(e.target.value)} required/></label><label>Location<input value={eventPlace} onChange={e=>setEventPlace(e.target.value)}/></label><label>Description<textarea rows={3} value={eventDescription} onChange={e=>setEventDescription(e.target.value)}/></label><button className="group-primary-action" type="submit">Create event</button></form></div>}
 {boardOpen&&<div className="group-modal-backdrop"><form className="group-modal" onSubmit={createBoard}><div className="group-modal-head"><strong>Add to Group Board</strong><button type="button" onClick={()=>setBoardOpen(false)}><X size={17}/></button></div><label>Type<select value={boardKind} onChange={e=>setBoardKind(e.target.value)}><option>Announcement</option><option>Link</option><option>Pinned</option><option>Location</option><option>Note</option></select></label><label>{boardKind==="Link"?"Link title":boardKind==="Location"?"Place name":"Title"}<input value={boardTitle} onChange={e=>setBoardTitle(e.target.value)} required/></label><label>{boardKind==="Link"?"URL":boardKind==="Location"?"Place details":"Details"}<textarea rows={3} value={boardBody} onChange={e=>setBoardBody(e.target.value)} required/></label>{boardKind==="Location"&&<button type="button" className="group-text-action" onClick={shareCurrentLocation}><MapPin size={15}/> Share my current location</button>}{boardLocation&&<small>Coordinates ready · {boardLocation.latitude.toFixed(4)}, {boardLocation.longitude.toFixed(4)}</small>}<button className="group-primary-action" type="submit">Add to board</button></form></div>}
 {selectedMessage&&<div className="group-drawing-menu-backdrop" onClick={()=>setSelectedMessage(null)}><section className="group-drawing-menu" role="dialog" aria-modal="true" aria-label="Message actions" onClick={e=>e.stopPropagation()}><strong>{selectedMessage.senderId===currentUserId||selectedMessage.sender==="You"?"Your message":"Message actions"}</strong><div className="group-quick-reactions" aria-label="Choose a reaction">{["❤️","😂","👍","😮","😢","🔥","👏"].map(emoji=><button type="button" key={emoji} aria-label={"React "+emoji} onClick={()=>{void react(selectedMessage.id,emoji);setSelectedMessage(null);}}>{emoji}</button>)}<button type="button" className="group-add-reaction" aria-label="Add another reaction" title="Add another reaction" onClick={()=>{setCustomReactionTarget(selectedMessage);setSelectedMessage(null);}}>＋</button></div><button type="button" onClick={()=>{setReply(selectedMessage);setSelectedMessage(null);}}><MessageCircle size={17}/>Reply</button><button type="button" onClick={()=>void copyGroupMessage(selectedMessage)}><Copy size={17}/>Copy</button>{(selectedMessage.senderId===currentUserId||selectedMessage.sender==="You")&&<>{!selectedMessage.deletedAt&&<><button type="button" onClick={()=>editGroupMessage(selectedMessage)}><Pencil size={17}/>Edit</button><button type="button" className="destructive" onClick={()=>void deleteGroupMessageForEveryone(selectedMessage)}><Trash2 size={17}/>Delete for everyone</button></>}<button type="button" className="destructive" disabled={unsendRemaining<=0} onClick={()=>void unsendGroupMessage(selectedMessage)}><X size={17}/>{unsendRemaining<=0?"Unsend · Limit reached":selectedMessage.imageUrl?"Unsend photo":"Unsend"}</button></>}{!(selectedMessage.senderId===currentUserId||selectedMessage.sender==="You")&&<button type="button" onClick={()=>void reportGroupMessage(selectedMessage)}><Flag size={17}/>Report</button>}<button type="button" onClick={()=>setSelectedMessage(null)}>Cancel</button></section></div>}{selectedReactionList&&<div className="group-drawing-menu-backdrop" onClick={()=>setSelectedReactionList(null)}><section className="group-reaction-people" role="dialog" aria-modal="true" aria-label="People who reacted" onClick={event=>event.stopPropagation()}><strong>{selectedReactionList.emoji} Reactions · {selectedReactionList.users.length}</strong>{selectedReactionList.users.map(user=><div className="group-reaction-person" key={user.id}><span>{user.name}</span></div>)}<button type="button" onClick={()=>setSelectedReactionList(null)}>Done</button></section></div>}{customReactionTarget&&<div className="group-drawing-menu-backdrop" onClick={()=>setCustomReactionTarget(null)}><section className="group-custom-reaction" role="dialog" aria-modal="true" aria-label="Choose a reaction" onClick={event=>event.stopPropagation()}><strong>Choose a reaction</strong><div className="group-reaction-grid">{["❤️","😂","👍","😮","😢","🔥","👏","🥰","🎉","✨","🙏","💯","😍","🤔","😎","🥳","💜","💛","💚","🤍","🙌","👌","🤝","💪","😅","😭","🤣","😇","🤩","😴","🤗","😋","😡","🤯","👀","🫶","🌟","🍀","🎈","💐","🧡","💙","🩷","🫡","🥹","😬","😌","🤷"].map(emoji=><button type="button" key={emoji} aria-label={"React "+emoji} onClick={()=>{void react(customReactionTarget.id,emoji);setCustomReactionTarget(null);}}>{emoji}</button>)}</div><div><button type="button" onClick={()=>setCustomReactionTarget(null)}>Cancel</button></div></section></div>}{selectedDrawing&&<div className="group-drawing-menu-backdrop" onClick={()=>setSelectedDrawing(null)}><section className="group-drawing-menu" role="dialog" aria-modal="true" aria-label="Your drawing options" onClick={e=>e.stopPropagation()}><strong>Your drawing</strong><button type="button" disabled={drawingBusy} onClick={()=>void saveDrawingAsSticker(selectedDrawing)}><Bookmark size={17}/>{drawingBusy?"Saving…":"Save as Sticker"}</button>{group?.cloud?<button type="button" className="destructive" disabled={drawingBusy||unsendRemaining<=0} onClick={()=>void unsendGroupMessage(selectedDrawing)}><X size={17}/>{unsendRemaining<=0?"Unsend · Limit reached":"Unsend Drawing"}</button>:<button type="button" className="destructive" disabled={drawingBusy} onClick={()=>void deleteGroupDrawing(selectedDrawing)}><Trash2 size={17}/>Delete Drawing</button>}<button type="button" onClick={()=>setSelectedDrawing(null)}>Cancel</button></section></div>}{drawingProfile&&<div className="group-drawing-menu-backdrop" onClick={()=>setDrawingProfile(null)}><section className="group-drawing-profile-card" role="dialog" aria-modal="true" aria-label="Drawing creator profile" onClick={e=>e.stopPropagation()}><button type="button" className="group-drawing-profile-close" onClick={()=>setDrawingProfile(null)} aria-label="Close"><X size={18}/></button>{drawingProfile.avatarUrl?<img src={drawingProfile.avatarUrl} alt="Profile photo"/>:<span className="group-drawing-profile-avatar">{drawingProfile.name.slice(0,1).toUpperCase()}</span>}<strong>{drawingProfile.name}</strong><span>@{drawingProfile.username||"Passogram member"}</span><small>Drawing shared in this group</small></section></div>}{toast&&<div className="group-toast" role="status">{toast}</div>}
 </section>;
}
