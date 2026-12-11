import { useEffect, useRef, useState, type PointerEvent } from "react";
import { X, Check, Undo2, Redo2, Crop, SlidersHorizontal, Sparkles, Type, Pencil, Sticker, RotateCw } from "lucide-react";

type Props = { imageUrl: string; onCancel: () => void; onApply: (imageDataUrl: string) => void };
type Tool = "Crop" | "Filters" | "Adjust" | "Text" | "Draw" | "Stickers";
const filters = [
  {name:"Original",value:"none"},
  {name:"Soft",value:"brightness(1.06) contrast(.94) saturate(.88)"},
  {name:"Warm",value:"sepia(.24) saturate(1.18)"},
  {name:"Golden",value:"sepia(.32) saturate(1.28) contrast(1.04)"},
  {name:"Film",value:"contrast(1.12) saturate(.78) sepia(.12)"},
  {name:"Fade",value:"contrast(.86) brightness(1.08) saturate(.76)"},
  {name:"Cinematic",value:"contrast(1.24) saturate(.78) brightness(.96)"},
  {name:"Moody",value:"contrast(1.2) saturate(.72) brightness(.88)"},
  {name:"Cool",value:"saturate(.92) hue-rotate(12deg) contrast(1.06)"},
  {name:"Dreamy",value:"brightness(1.1) contrast(.88) saturate(1.08)"},
  {name:"Vivid",value:"saturate(1.42) contrast(1.08)"},
  {name:"Bright",value:"brightness(1.12) contrast(1.04) saturate(1.05)"},
  {name:"Noir",value:"grayscale(1) contrast(1.32) brightness(.9)"},
  {name:"Mono",value:"grayscale(1) contrast(1.08)"},
  {name:"Silver",value:"grayscale(1) contrast(.92) brightness(1.08)"},
  {name:"Vintage",value:"sepia(.42) contrast(.92) saturate(.82)"}
];

export function PhotoQuickEditor({ imageUrl, onCancel, onApply }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imageRef = useRef<HTMLImageElement | null>(null);
  const filterBaseRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const historyRef = useRef<string[]>([]);
  const historyIndexRef = useRef(0);
  const [tool,setTool] = useState<Tool>("Filters");
  const [filter,setFilter] = useState("none");
  const [filterIntensity,setFilterIntensity] = useState(100);
  const [brightness,setBrightness] = useState(100);
  const [contrast,setContrast] = useState(100);
  const [saturation,setSaturation] = useState(100);
  const [brushColour,setBrushColour] = useState("#ffffff");
  const [brushSize,setBrushSize] = useState(7);
  const [textValue,setTextValue] = useState("");
  const [canUndo,setCanUndo] = useState(false);
  const [canRedo,setCanRedo] = useState(false);
  const [ready,setReady] = useState(false);
  const [loadError,setLoadError] = useState(false);

  function saveHistory() {
    const canvas=canvasRef.current;
    if(!canvas)return;
    const snap=canvas.toDataURL("image/png");
    const next=historyRef.current.slice(0,historyIndexRef.current+1);
    next.push(snap);
    if(next.length>20)next.shift();
    historyRef.current=next;
    historyIndexRef.current=next.length-1;
    setCanUndo(next.length>1);setCanRedo(false);
  }
  function restoreSnapshot(index:number) {
    const canvas=canvasRef.current;const snap=historyRef.current[index];
    if(!canvas||!snap)return;
    const image=new Image();image.onload=()=>{const ctx=canvas.getContext("2d");if(ctx){ctx.clearRect(0,0,canvas.width,canvas.height);ctx.drawImage(image,0,0,canvas.width,canvas.height);}};
    image.src=snap;historyIndexRef.current=index;setCanUndo(index>0);setCanRedo(index<historyRef.current.length-1);
  }
  useEffect(()=>{
    let active=true;
    setReady(false);setLoadError(false);
    const image=new Image();image.onload=()=>{
      if(!active)return;
      imageRef.current=image;const canvas=canvasRef.current;if(!canvas){setLoadError(true);return;}
      const scale=Math.min(1,1600/image.naturalWidth,1600/image.naturalHeight);
      canvas.width=Math.max(1,Math.round(image.naturalWidth*scale));canvas.height=Math.max(1,Math.round(image.naturalHeight*scale));
      const ctx=canvas.getContext("2d");if(ctx){ctx.drawImage(image,0,0,canvas.width,canvas.height);}
      const filterBase=document.createElement("canvas");filterBase.width=canvas.width;filterBase.height=canvas.height;filterBase.getContext("2d")?.drawImage(canvas,0,0);filterBaseRef.current=filterBase;
      historyRef.current=[canvas.toDataURL("image/png")];historyIndexRef.current=0;setFilter("none");setFilterIntensity(100);setCanUndo(false);setCanRedo(false);setReady(true);
    };image.onerror=()=>{if(active){setReady(false);setLoadError(true);}};image.src=imageUrl;
    return ()=>{active=false;image.onload=null;image.onerror=null;};
  },[imageUrl]);
  function renderFilter(value:string,intensity:number) {
    const canvas=canvasRef.current;const base=filterBaseRef.current;if(!canvas||!base)return;
    const ctx=canvas.getContext("2d");if(!ctx)return;
    ctx.clearRect(0,0,canvas.width,canvas.height);ctx.drawImage(base,0,0);
    if(value!=="none"&&intensity>0){
      const filtered=document.createElement("canvas");filtered.width=base.width;filtered.height=base.height;
      const filteredCtx=filtered.getContext("2d");if(!filteredCtx)return;
      filteredCtx.filter=value;filteredCtx.drawImage(base,0,0);filteredCtx.filter="none";
      ctx.save();ctx.globalAlpha=Math.max(0,Math.min(100,intensity))/100;ctx.drawImage(filtered,0,0);ctx.restore();
    }
    setFilter(value);setFilterIntensity(intensity);
  }
  function applyFilter(value:string) {
    renderFilter(value,100);
    saveHistory();
  }
  function rotatePhoto() {
    const canvas=canvasRef.current;if(!canvas)return;
    const old=document.createElement("canvas");old.width=canvas.width;old.height=canvas.height;old.getContext("2d")?.drawImage(canvas,0,0);
    const ctx=canvas.getContext("2d");if(!ctx)return;
    const w=old.width,h=old.height;canvas.width=h;canvas.height=w;ctx.translate(h/2,w/2);ctx.rotate(Math.PI/2);ctx.drawImage(old,-w/2,-h/2);saveHistory();
  }
  function cropSquare() {
    const canvas=canvasRef.current;if(!canvas)return;
    const side=Math.min(canvas.width,canvas.height);const x=(canvas.width-side)/2,y=(canvas.height-side)/2;
    const cropped=document.createElement("canvas");cropped.width=side;cropped.height=side;
    cropped.getContext("2d")?.drawImage(canvas,x,y,side,side,0,0,side,side);
    canvas.width=side;canvas.height=side;canvas.getContext("2d")?.drawImage(cropped,0,0);saveHistory();
  }
  function applyAdjustments() {
    const canvas=canvasRef.current;if(!canvas)return;const ctx=canvas.getContext("2d");if(!ctx)return;
    const image=ctx.getImageData(0,0,canvas.width,canvas.height);const factor=(259*(contrast+255))/(255*(259-contrast));const sat=saturation/100;
    for(let i=0;i<image.data.length;i+=4){let r=image.data[i]*brightness/100,g=image.data[i+1]*brightness/100,b=image.data[i+2]*brightness/100;r=factor*(r-128)+128;g=factor*(g-128)+128;b=factor*(b-128)+128;const l=.299*r+.587*g+.114*b;r=l+(r-l)*sat;g=l+(g-l)*sat;b=l+(b-l)*sat;image.data[i]=Math.max(0,Math.min(255,r));image.data[i+1]=Math.max(0,Math.min(255,g));image.data[i+2]=Math.max(0,Math.min(255,b));}
    ctx.putImageData(image,0,0);setBrightness(100);setContrast(100);setSaturation(100);saveHistory();
  }
  function addText() {
    const canvas=canvasRef.current;if(!canvas||!textValue.trim())return;const ctx=canvas.getContext("2d");if(!ctx)return;
    const size=Math.max(28,Math.round(canvas.width*.055));ctx.font=`700 ${size}px system-ui, sans-serif`;ctx.textAlign="center";ctx.lineWidth=Math.max(3,size*.09);ctx.strokeStyle="rgba(0,0,0,.7)";ctx.fillStyle="#fff";
    ctx.strokeText(textValue.trim(),canvas.width/2,canvas.height*.82);ctx.fillText(textValue.trim(),canvas.width/2,canvas.height*.82);setTextValue("");saveHistory();
  }
  function addSticker(value:string) {
    const canvas=canvasRef.current;if(!canvas)return;const ctx=canvas.getContext("2d");if(!ctx)return;ctx.font=`${Math.round(canvas.width*.16)}px Apple Color Emoji, Segoe UI Emoji, sans-serif`;ctx.textAlign="center";ctx.fillText(value,canvas.width/2,canvas.height/2);saveHistory();
  }
  function point(event:PointerEvent<HTMLCanvasElement>) {
    const canvas=event.currentTarget;const rect=canvas.getBoundingClientRect();return {x:(event.clientX-rect.left)*canvas.width/rect.width,y:(event.clientY-rect.top)*canvas.height/rect.height};
  }
  function startDraw(event:PointerEvent<HTMLCanvasElement>) {
    if(tool!=="Draw")return;const canvas=event.currentTarget;const ctx=canvas.getContext("2d");if(!ctx)return;drawingRef.current=true;canvas.setPointerCapture(event.pointerId);const p=point(event);ctx.beginPath();ctx.moveTo(p.x,p.y);ctx.strokeStyle=brushColour;ctx.lineWidth=brushSize*Math.max(1,canvas.width/500);ctx.lineCap="round";ctx.lineJoin="round";
  }
  function moveDraw(event:PointerEvent<HTMLCanvasElement>) {if(!drawingRef.current)return;const ctx=event.currentTarget.getContext("2d");if(!ctx)return;const p=point(event);ctx.lineTo(p.x,p.y);ctx.stroke();}
  function endDraw(){if(drawingRef.current){drawingRef.current=false;saveHistory();}}
  function undo(){if(historyIndexRef.current>0)restoreSnapshot(historyIndexRef.current-1);}
  function redo(){if(historyIndexRef.current<historyRef.current.length-1)restoreSnapshot(historyIndexRef.current+1);}
  function apply(){const canvas=canvasRef.current;if(canvas)onApply(canvas.toDataURL("image/jpeg",.92));}
  const tools: {name:Tool;icon:typeof Crop}[]=[{name:"Crop",icon:Crop},{name:"Filters",icon:Sparkles},{name:"Adjust",icon:SlidersHorizontal},{name:"Text",icon:Type},{name:"Draw",icon:Pencil},{name:"Stickers",icon:Sticker}];

  return <div className="photo-quick-editor" role="dialog" aria-modal="true" aria-label="Edit photo">
    <header className="photo-editor-topbar"><button type="button" onClick={onCancel} aria-label="Close editor"><X size={21}/></button><strong>Edit photo</strong><div><button type="button" onClick={undo} disabled={!canUndo} aria-label="Undo"><Undo2 size={19}/></button><button type="button" onClick={redo} disabled={!canRedo} aria-label="Redo"><Redo2 size={19}/></button><button type="button" className="photo-editor-done" onClick={apply} disabled={!ready}><Check size={18}/> Done</button></div></header>
    <div className="photo-editor-canvas-wrap"><canvas ref={canvasRef} onPointerDown={startDraw} onPointerMove={moveDraw} onPointerUp={endDraw} onPointerCancel={endDraw} className={tool==="Draw"?"is-drawing":""} style={{visibility:ready?"visible":"hidden"}}/>{!ready&&<span>{loadError?"This photo could not be opened. Please close the editor and try again.":"Loading photo…"}</span>}</div>
    <nav className="photo-editor-tools">{tools.map(item=><button type="button" key={item.name} className={tool===item.name?"active":""} onClick={()=>setTool(item.name)}><item.icon size={18}/><span>{item.name}</span></button>)}</nav>
    <div className="photo-editor-panel">
      {tool==="Crop"&&<div className="photo-editor-control-row"><button type="button" onClick={rotatePhoto}><RotateCw size={17}/> Rotate</button><button type="button" onClick={cropSquare}><Crop size={17}/> Square crop</button></div>}
      {tool==="Filters"&&<div className="photo-editor-filters-panel">
        <div className="photo-editor-filter-list" aria-label="Photo filters">
          {filters.map(item=><button type="button" key={item.name} className={filter===item.value?"selected":""} aria-pressed={filter===item.value} onClick={()=>applyFilter(item.value)}>
            <span className="photo-filter-thumb"><img src={imageUrl} alt="" style={{filter:item.value==="none"?"none":item.value}}/></span>
            <span>{item.name}</span>
          </button>)}
        </div>
        <label className="photo-editor-filter-intensity"><span>Intensity</span><input aria-label="Filter intensity" type="range" min="0" max="100" value={filterIntensity} disabled={filter==="none"} onChange={e=>renderFilter(filter,Number(e.target.value))} onPointerUp={saveHistory} onTouchEnd={saveHistory}/><output>{filter==="none"?"—":`${filterIntensity}%`}</output></label>
      </div>}
      {tool==="Adjust"&&<div className="photo-editor-sliders"><label>Brightness <input type="range" min="50" max="150" value={brightness} onChange={e=>setBrightness(Number(e.target.value))}/></label><label>Contrast <input type="range" min="50" max="150" value={contrast} onChange={e=>setContrast(Number(e.target.value))}/></label><label>Saturation <input type="range" min="0" max="200" value={saturation} onChange={e=>setSaturation(Number(e.target.value))}/></label><button type="button" onClick={applyAdjustments}>Apply adjustments</button></div>}
      {tool==="Text"&&<div className="photo-editor-control-row"><input value={textValue} onChange={e=>setTextValue(e.target.value)} placeholder="Add text to your photo"/><button type="button" onClick={addText} disabled={!textValue.trim()}>Add text</button></div>}
      {tool==="Draw"&&<div className="photo-editor-draw-controls"><div>{["#ffffff","#d9b45f","#a98af5","#ff8da8","#63c9b2","#111111"].map(colour=><button key={colour} type="button" className={brushColour===colour?"selected":""} style={{background:colour}} aria-label={`Brush colour ${colour}`} onClick={()=>setBrushColour(colour)}/>)}</div><label>Brush size <input type="range" min="2" max="22" value={brushSize} onChange={e=>setBrushSize(Number(e.target.value))}/></label></div>}
      {tool==="Stickers"&&<div className="photo-editor-stickers">{["✨","❤️","⭐","😂","🌸","🔥","💜","☀️","🦋","🎉"].map(item=><button type="button" key={item} onClick={()=>addSticker(item)}>{item}</button>)}</div>}
    </div>
  </div>;
}
