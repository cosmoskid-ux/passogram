import { useEffect, useRef } from "react";
import type { CSSProperties } from "react";

const vertex = `
attribute vec2 aPosition;
varying vec2 vUv;
void main(){ vUv=aPosition*.5+.5; gl_Position=vec4(aPosition,0.,1.); }
`;

const fragment = `
precision highp float;
varying vec2 vUv;
uniform vec2 uResolution;
uniform float uTime;
uniform float uBlink;
uniform float uStage;
uniform vec3 uTint;
uniform float uAction;
uniform float uNeed;
uniform float uOutfit;
#define MAX_STEPS 72
#define MAX_DIST 8.0
#define SURF 0.0015
float hash(vec3 p){p=fract(p*.3183099+.1);p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
float noise(vec3 x){vec3 i=floor(x),f=fract(x);f=f*f*(3.-2.*f);return mix(mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x),mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y),f.z);}
float sdEllipsoid(vec3 p,vec3 r){float k0=length(p/r);float k1=length(p/(r*r));return k0*(k0-1.)/k1;}
float sdSphere(vec3 p,float r){return length(p)-r;}
float sdRoundBox(vec3 p,vec3 b,float r){vec3 q=abs(p)-b;return length(max(q,0.))+min(max(q.x,max(q.y,q.z)),0.)-r;}
float smin(float a,float b,float k){float h=max(k-abs(a-b),0.)/k;return min(a,b)-h*h*k*.25;}
float mapScene(vec3 p){
  float bob=sin(uTime*1.7)*.025;
  p.y-=bob;
  float body=sdEllipsoid(p-vec3(0.,-.08,0.),vec3(.72,.78,.53));
  float head=sdEllipsoid(p-vec3(0.,.37,.015),vec3(.67,.59,.52));
  float d=smin(body,head,.18);
  for(int i=0;i<9;i++){
    float a=float(i)*.698;
    vec3 tuft=vec3(cos(a)*.57,.35+sin(a*1.7)*.22,sin(a)*.39);
    d=smin(d,sdSphere(p-tuft,.19),.12);
  }
  float waveLift=(1.-step(.08,abs(uAction-2.)))*.30*(.5+.5*sin(uTime*8.));
  d=smin(d,sdEllipsoid(p-vec3(-.58,-.19+waveLift,.08),vec3(.16,.24,.22)),.11);
  d=smin(d,sdEllipsoid(p-vec3(.58,-.19,.08),vec3(.16,.24,.22)),.11);
  d=smin(d,sdEllipsoid(p-vec3(-.34,-.69,.12),vec3(.28,.13,.34)),.1);
  d=smin(d,sdEllipsoid(p-vec3(.34,-.69,.12),vec3(.28,.13,.34)),.1);
  // Soft, tailored torso panel; it follows the body's curvature instead of hanging like a cloak.
  float vest=sdEllipsoid(p-vec3(0.,-.42,.405),vec3(.49,.31,.19));
  if(uOutfit>.5) d=smin(d,vest,.035);
  // Face muzzle and tiny nose.
  d=smin(d,sdEllipsoid(p-vec3(0.,.12,.49),vec3(.22,.14,.105)),.09);
  d=smin(d,sdSphere(p-vec3(0.,.19,.585),.045),.025);
  // Glossy inset eyes; eyelids close for a short pulse every three seconds.
  float blink=smoothstep(.015,.075,uBlink)*(1.-smoothstep(.075,.14,uBlink));
  float eyeY=.37;
  float eyeOpen=mix(.125,.012,blink);
  float left=sdEllipsoid(p-vec3(-.245,eyeY,.485),vec3(.105,max(.012,eyeOpen),.055));
  float right=sdEllipsoid(p-vec3(.245,eyeY,.485),vec3(.105,max(.012,eyeOpen),.055));
  d=min(d,min(left,right));
  // Integrated energy core above the forehead.
  d=min(d,sdSphere(p-vec3(0.,.94,.04),.105));
  return d;
}
vec3 calcNormal(vec3 p){vec2 e=vec2(.0015,0.);return normalize(vec3(mapScene(p+e.xyy)-mapScene(p-e.xyy),mapScene(p+e.yxy)-mapScene(p-e.yxy),mapScene(p+e.yyx)-mapScene(p-e.yyx)));}
float rayMarch(vec3 ro,vec3 rd,out vec3 pos){float t=0.;for(int i=0;i<MAX_STEPS;i++){pos=ro+rd*t;float h=mapScene(pos);if(h<SURF||t>MAX_DIST)break;t+=h*.82;}return t;}
void main(){
  vec2 uv=(vUv-.5)*vec2(uResolution.x/uResolution.y,1.);
  vec3 ro=vec3(0.,.05,3.25),rd=normalize(vec3(uv,-1.75));
  float yaw=sin(uTime*.22)*.10;
  if(uAction>6.5) yaw=sin(uTime*2.5)*.35;
  float cs=cos(yaw),sn=sin(yaw);rd.xz=mat2(cs,-sn,sn,cs)*rd.xz;
  vec3 pos;float t=rayMarch(ro,rd,pos);
  vec3 bg=mix(vec3(.025,.025,.065),vec3(.10,.075,.17),vUv.y);
  vec3 col=bg;
  if(t<MAX_DIST){
    vec3 n=calcNormal(pos),light=normalize(vec3(-.55,.85,1.2));
    float diff=max(dot(n,light),0.);
    float rim=pow(1.-max(dot(n,-rd),0.),2.4);
    float fur=noise(pos*vec3(95.,115.,95.))*.11+noise(pos*210.)*.035;
    float edge=abs(mapScene(pos+ n*.012));
    vec3 base=uTint*(.76+fur);
    vec3 face=vec3(.82,.72,.72);
    if(pos.y>.02&&pos.y<.62&&abs(pos.x)<.48&&pos.z>.32) base=mix(base,face,.83);
    if(uOutfit>.5&&pos.y<-.25&&pos.z>.38) base=mix(base,uOutfit>3.5?vec3(.55,.72,.79):uOutfit>2.5?vec3(.67,.39,.53):uOutfit>1.5?vec3(.34,.22,.55):vec3(.22,.34,.48),.78);
    // stage-dependent metallic sheen
    float metal=clamp((uStage-.5)*.18,0.,.55);
    vec3 reflected=reflect(rd,n);
    float spec=pow(max(dot(reflected,light),0.),mix(18.,72.,metal));
    col=base*(.25+.83*diff)+vec3(.34,.45,.68)*rim*.55+vec3(1.,.83,.56)*spec*(.18+metal);
    col+=vec3(.22,.68,.9)*pow(max(dot(n,normalize(vec3(.8,.1,-1.))),0.),5.)*.12;
    // Bright eye glints and core bloom are added by localized lighting.
    float core=exp(-length(pos-vec3(0.,.94,.04))*19.);
    col+=vec3(1.,.66,.25)*core*(.7+.3*sin(uTime*3.));
    float eyes=exp(-length(pos-vec3(-.245,.37,.49))*32.)+exp(-length(pos-vec3(.245,.37,.49))*32.);
    vec3 eyeTone=uNeed<1.5?vec3(.98,.66,.18):vec3(.22,.78,1.);
    if(uNeed>.5) col=mix(col,eyeTone,smoothstep(.25,.9,eyes));
    col+=vec3(.18,.72,1.)*eyes*.35;
    float shade=1.-smoothstep(.0,.8,length(pos.xy-vec2(0.,-.1)))*.22;
    col*=shade;
  }
  float vignette=1.-smoothstep(.35,.95,length((vUv-.5)*vec2(1.1,.9)));
  col*=.72+.28*vignette;
  gl_FragColor=vec4(pow(max(col,0.),vec3(.88)),1.);
}
`;

function compile(gl: WebGLRenderingContext, type: number, source: string) {
  const shader=gl.createShader(type);
  if(!shader) throw new Error("Unable to create ASNO shader.");
  gl.shaderSource(shader,source);gl.compileShader(shader);
  if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS)){const message=gl.getShaderInfoLog(shader)||"Shader compilation failed";gl.deleteShader(shader);throw new Error(message);}
  return shader;
}

export function AsnoCreature3D({ colour, outfit, sleepy=false, small=false, stage="baby", action="idle", need=null }: {colour:string;outfit:string;sleepy?:boolean;small?:boolean;stage?:string;action?:string;need?:"food"|"water"|null}) {
  const canvasRef=useRef<HTMLCanvasElement>(null);
  const stageIndex=({baby:0,young:1,advanced:2,rare:3,legendary:4} as Record<string,number>)[stage]??0;
  const outfitIndex=({none:0,"space-explorer":1,royal:2,casual:3,futuristic:4} as Record<string,number>)[outfit]??0;
  const actionIndex=({idle:0,sit:1,wave:2,stand:3,jump:4,fly:5,nod:6,spin:7} as Record<string,number>)[action]??0;
  const needIndex=need==="food"?1:need==="water"?2:0;
  const actionRef=useRef(actionIndex);actionRef.current=actionIndex;
  const needRef=useRef(needIndex);needRef.current=needIndex;
  const outfitRef=useRef(outfitIndex);outfitRef.current=outfitIndex;
  useEffect(()=>{
    const canvas=canvasRef.current;if(!canvas)return;
    const gl=canvas.getContext("webgl",{alpha:true,antialias:true,premultipliedAlpha:true});
    if(!gl)return;
    let program:WebGLProgram|null=null,frame=0,alive=true;
    try{
      const vs=compile(gl,gl.VERTEX_SHADER,vertex),fs=compile(gl,gl.FRAGMENT_SHADER,fragment);
      program=gl.createProgram();if(!program)throw new Error("Unable to create ASNO program.");
      gl.attachShader(program,vs);gl.attachShader(program,fs);gl.linkProgram(program);
      if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw new Error(gl.getProgramInfoLog(program)||"ASNO shader link failed");
      gl.useProgram(program);
      const buffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
      gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,1,1]),gl.STATIC_DRAW);
      const loc=gl.getAttribLocation(program,"aPosition");gl.enableVertexAttribArray(loc);gl.vertexAttribPointer(loc,2,gl.FLOAT,false,0,0);
      const resolution=gl.getUniformLocation(program,"uResolution"),time=gl.getUniformLocation(program,"uTime"),blink=gl.getUniformLocation(program,"uBlink"),stageLoc=gl.getUniformLocation(program,"uStage"),tint=gl.getUniformLocation(program,"uTint"),act=gl.getUniformLocation(program,"uAction"),needLoc=gl.getUniformLocation(program,"uNeed"),outfitLoc=gl.getUniformLocation(program,"uOutfit");
      const raw=colour.replace("#",""),rgb=[0,2,4].map(i=>parseInt(raw.slice(i,i+2),16)/255);
      const start=performance.now();
      const draw=(now:number)=>{
        if(!alive)return;
        const dpr=Math.min(window.devicePixelRatio||1,1.25),w=Math.max(1,Math.round(canvas.clientWidth*dpr)),h=Math.max(1,Math.round(canvas.clientHeight*dpr));
        if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;gl.viewport(0,0,w,h);}
        gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
        gl.uniform2f(resolution,w,h);const seconds=(now-start)/1000;
        gl.uniform1f(time,seconds);gl.uniform1f(blink,(seconds%3)/3);
        gl.uniform1f(stageLoc,stageIndex);gl.uniform3f(tint,rgb[0],rgb[1],rgb[2]);
        gl.uniform1f(act,actionRef.current);gl.uniform1f(needLoc,needRef.current);gl.uniform1f(outfitLoc,outfitRef.current);
        gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
        frame=requestAnimationFrame(draw);
      };
      frame=requestAnimationFrame(draw);
    }catch(error){console.error("ASNO WebGL renderer unavailable; showing fallback surface.",error);}
    return()=>{alive=false;cancelAnimationFrame(frame);if(program)gl.deleteProgram(program);};
  },[colour,stageIndex]);
  const classes=["asno-creature-3d",small?"is-small":"", "asno-stage-"+stage,"asno-action-"+action,sleepy?"is-sleepy":"",outfit!=="none"?"has-outfit":"",outfit==="royal"?"outfit-royal":""].filter(Boolean).join(" ");
  return <canvas ref={canvasRef} className={classes} role="img" aria-label={`ASNO, a dimensional ${stage} companion`} style={{"--asno-render-colour":colour} as CSSProperties}/>;
}
