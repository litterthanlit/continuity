import { El, type MotionBuilder } from "continuity";

export const orange = "rgb(255,77,18)";
export const ink = "rgb(22,22,21)";
export const paper = "rgb(240,239,231)";
export const ids = (n:number) => Array.from({length:n},(_,i)=>i);
export function Mark({size=88}:{size?:number}){
  return <svg width={size} height={size} viewBox="0 0 100 100" fill="currentColor">
    <path d="M3 9H28V91H3ZM34 9H58V43L73 9H100L80 50L100 91H73L58 57V91H34Z"/>
  </svg>
}
// Four damped glass strikes on an amber dot-matrix display.
export function Wave({light,offset=0}:{light:string;offset?:number}){
  return <svg width="100%" height="100%" viewBox="0 0 300 88" preserveAspectRatio="none">
    {ids(100).map(i=>{
      const phase=i%25;
      const amp=(0.54+0.46*Math.abs(Math.cos(i*13.8)))*Math.exp(-phase/10)*[1,.76,.93,.67][Math.floor(i/25)];
      const h=3+amp*82;
      return <rect key={i} x={i*3+offset} y={44-h/2} width={2.2} height={h} rx={1} fill={light}/>;
    })}
  </svg>
}
export function Screen({prefix:p,mode}:{prefix:string;mode:string}){
  const cut=mode==="cut", take=mode==="take";
  return <div class="kscreen">
    <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",fontSize:14,letterSpacing:1}}>
      <span>{take?"● REC":cut?"SLICE":"▶ PLAY"}　01</span><span>{cut?"1 / 4":"120 BPM"}　▰▰▰</span>
    </div>
    <div style={{position:"absolute",left:17,top:39,width:300,height:88}}>
      <div style={{position:"absolute",inset:0,opacity:.18}}><Wave light={ink}/></div>
      <El ct={p+"wave"} style={{position:"absolute",inset:0}}><Wave light={ink}/></El>
      {cut && ids(3).map(i=><El key={i} ct={"slice"+i} style={{position:"absolute",top:-7,left:(i+1)*75-2,height:103,width:3,background:ink}}><div style={{width:9,height:8,background:ink}}/></El>)}
      <El ct={p+"head"} style={{position:"absolute",top:-5,left:0,width:2,height:98,background:"white",boxShadow:"0 0 4px white"}}/>
    </div>
    <div style={{position:"absolute",left:17,right:17,bottom:9,display:"flex",justifyContent:"space-between",fontSize:13}}>
      {ids(4).map(i=><span key={i} style={{width:75,borderTop:"1px solid",paddingTop:3}}>0{i+1}</span>)}
    </div>
  </div>
}
// Fixed material shaders for the casing, milled dial, key walls and LCD glass.
// litt-allow: litt-gradient (physical materials on the instrument)
const metal="conic-gradient(from 25deg,#f6f5f0,#aaa9a1,#f8f8f4,#aba9a4,#e7e6df,#b5b3ac,#f6f5f0)";
// litt-allow: litt-gradient (brushed metal)
const rings="repeating-radial-gradient(circle,#fff4 0 0.4px,#0001 0.7px 1.1px,transparent 1.2px 2px)";
// litt-allow: litt-gradient (shell)
const sheen="linear-gradient(145deg,#fff3,transparent 48%,#231e150e)";
// litt-allow: litt-gradient (keycap)
const keylight="linear-gradient(130deg,#ffffff13,#ffffff03 55%,#00000012)";
// Use a single repeating, beveled grille tile instead of 24 gradient layers.
const holes = 'url("data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><circle cx="5" cy="5.6" r="3.15" fill="white" opacity=".52"/><circle cx="5" cy="5" r="2.85" fill="black" opacity=".4"/><circle cx="5" cy="4.85" r="2.42" fill="#121210"/></svg>') + '")';
// litt-allow: litt-gradient (amber display)
const lcd="linear-gradient(145deg,#ff7235,#ff5516 52%,#ff7b32)";
// litt-allow: litt-gradient (knurled dial)
const knurl="repeating-conic-gradient(#282723 0deg 1.7deg,#65645f 1.8deg 3deg)";
export function Materials(){
 return <style>{`
 .kbase {position:absolute;width:560px;height:824px;left:680px;top:128px;transform-style:preserve-3d}
 .kshell {position:absolute;inset:0;border-radius:49px}
 .kface {position:absolute;inset:0;border-radius:49px;box-shadow:inset 1.5px 2px 2px #ffffffe0,inset -2px -3px 4px #0004,inset 0 0 0 5px #ffffff18;background-image:${sheen}}
 .kscreen{position:absolute;left:31px;top:87px;width:334px;height:166px;background:${lcd};border-radius:11px;padding:10px 17px;color:rgb(34,28,24);box-shadow:inset 0 2px 7px #0006,0 0 0 7px #1f1f1e,0 0 0 9px #111,0 2px 1px 10px #fff8,0 0 14px #ff5b1922}
 .kpad{position:absolute;width:116px;height:99px;border-radius:15px;box-shadow:0 0 0 3px #151514,0 2px 0 4px #fff6,0 6px 6px #0005}
 .kcap{position:absolute;inset:0 0 5px;border-radius:14px;box-shadow:inset 1px 1px 1px #fff7,inset -1px -2px 2px #0002,inset 0 0 0 2px #ffffff09;background-image:${keylight}}
 .kbody{position:absolute;inset:0;perspective:2550px;transform-style:preserve-3d}
 `}</style>
}
export function Unit({mode="play",prefix:p="",color=0}:{mode?:string;prefix?:string;color?:number}){
 const dark=color===1, spicy=color===2;
 const text=dark?paper:ink;
 const body=dark?"rgb(53,54,55)":spicy?orange:"rgb(223,222,215)";
 const side=dark?"rgb(33,33,32)":spicy?"rgb(198,53,8)":"rgb(182,180,171)";
 return <El ct={p+"unit"} class="kbase" data-ct-ui="" data-layout-ignore="" style={{color:text}}>
  <div class="kshell" style={{transform:"translateZ(-42px)",background:side,boxShadow:"16px 48px 52px -5px #21160547,4px 14px 14px #22170645"}}/>
  {ids(11).map(i=><div key={i} class="kshell" style={{transform:"translateZ("+(-40+4*i)+"px)",background:i===4?"rgb(49,46,42)":i>9?body:side}}/>)}
  <div class="kface" style={{backgroundColor:body,transform:"translateZ(1px)"}}>
    <div style={{position:"absolute",top:20,left:28,display:"flex",alignItems:"center",gap:8,fontSize:32,fontWeight:600,letterSpacing:-1.9}}><Mark size={30}/>Kora</div>
    <div class="font-mono" style={{position:"absolute",top:31,left:169,fontSize:14,letterSpacing:1}}>K–01　 /　 SAMPLER</div>
    <div style={{position:"absolute",top:23,right:30,width:130,height:30,backgroundImage:holes,backgroundSize:"10px 10px"}}/>
    <div class="font-mono"><Screen prefix={p} mode={mode}/></div>
    <div style={{position:"absolute",left:382,top:86,width:166,height:166}}>
      {ids(31).map(i=><i key={i} style={{position:"absolute",top:2,left:82,width:2,height:i%5===0?10:5,background:text,transformOrigin:"1px 81px",transform:"rotate("+(i*9-135)+"deg)"}}/>)}
      <div style={{position:"absolute",inset:18,borderRadius:"50%",background:knurl,boxShadow:"2px 7px 5px #0007,4px 15px 13px #0005"}}/>
      <div style={{position:"absolute",inset:22,top:15,bottom:29,borderRadius:"50%",background:rings+","+metal,boxShadow:"inset 1px 2px 1px #fff,inset -1px -2px 1px #0005,0 2px 3px #0006"}}>
        <El ct={p+"dial"} style={{position:"absolute",inset:0}}><div style={{position:"absolute",width:6,height:25,top:3,left:58,background:ink,borderRadius:3}}/></El>
      </div>
      <div style={{position:"absolute",width:"100%",bottom:-1,fontSize:13,letterSpacing:1,textAlign:"center",fontWeight:600}}>TUNE</div>
    </div>
    {ids(16).map(i=>{
      const accent=i===12 || i===15;
      const black=i<4 || dark || spicy;
      const cap=accent?orange:black?"rgb(52,52,52)":"rgb(242,241,233)";
      return <div key={i} class="kpad" style={{left:30+128*(i%4),top:292+112*Math.floor(i/4),background:accent?"rgb(180,46,0)":black?ink:"rgb(163,161,152)"}}>
        <El ct={p+"pad"+i} class="kcap" style={{backgroundColor:cap,color:black||accent?paper:ink}}>
          <El ct={p+"lit"+i} style={{position:"absolute",inset:0,borderRadius:14,background:accent?"rgb(255,182,98)":orange,opacity:0,boxShadow:"0 0 28px #ff551baa,inset 0 0 15px #fff8"}}/>
          <div class="font-mono" style={{position:"absolute",left:11,top:9,fontSize:15,fontWeight:500,letterSpacing:-.8}}>{String(i+1).padStart(2,"0")}</div>
          <div style={{position:"absolute",right:13,top:14,width:13,height:4,background:black?"rgb(170,170,170)":"rgb(136,136,136)",borderRadius:8}}/>
          <div style={{position:"absolute",bottom:9,left:12,fontSize:19,letterSpacing:-.6,fontWeight:500}}>{["Kick","Snare","Hat","Clap","","","","","","","","","● Rec","Stop","Loop","▶ Play"][i]}</div>
        </El>
      </div>
    })}
    <div style={{position:"absolute",left:31,right:31,top:759,display:"flex",alignItems:"center",justifyContent:"space-between"}}>
      <div style={{width:184,height:36,backgroundImage:holes,backgroundSize:"9px 9px"}}/>
      <div style={{width:60,height:35,backgroundImage:holes,backgroundSize:"9px 9px"}}/>
      <div class="font-mono" style={{fontSize:14,letterSpacing:1}}>16 PAD　/　STEREO</div>
    </div>
  </div>
 </El>
}
export function press(m:MotionBuilder,i:number,t:number,p=""){
 const id=p+"pad"+i, led=p+"lit"+i;
 m.tween(id,{y:[0,4],scale:[1,.976]},{at:t,duration:.1,ease:"out"});
 m.tween(id,{y:[4,0],scale:[.976,1]},{at:t+.1,duration:.15,ease:"out"});
 m.tween(led,{opacity:[0,1]},{at:t,duration:.034,ease:"out"});
 m.tween(led,{opacity:[1,0]},{at:t+.06,duration:.18,ease:"inOut"});
}
