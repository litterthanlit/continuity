import {El,Stage,type MotionBuilder,type SceneContext} from "continuity";
import type { ComponentChildren } from "preact";
import {Materials,Mark,ink,paper} from "./product.js";
export function Set({bg,children}:{bg:string;children:ComponentChildren}){
 return <Stage bg="none" style={{background:bg}} grain={.035}><Materials/>{children}</Stage>
}
export function Title({text,brand=false,color=ink}:{text:SceneContext["text"];brand?:boolean;color?:string}){
 return <div style={{position:"absolute",left:132,top:brand?369:435,color}}>
  <El ct="title" style={{display:"flex",alignItems:"center",gap:25,fontSize:brand?217:154,fontWeight:500,letterSpacing:brand?-17:-11,lineHeight:1.04}}>
    {brand&&<Mark size={170}/>}{text.title}
  </El>
  {brand&&<El ct="sub" style={{fontSize:55,fontWeight:400,lineHeight:1.2,letterSpacing:-2.3,marginTop:30,marginLeft:7}}>{text.sub}</El>}
 </div>
}
export function intro(m:MotionBuilder,brand=false){
 m.enter("title","wipeRight",{at:.05,duration:"slow",ease:"steep"});
 if(brand)m.enter("sub","rise",{at:.4,duration:"responsive",ease:"out"});
}
export function Rail({step,dark=false}:{step:number;dark?:boolean}){
 return <div data-layout-ignore="" class="font-mono" style={{position:"absolute",left:144,top:365,color:dark?paper:ink,display:"flex",alignItems:"center",gap:10,fontSize:29}}>
 {["01","02","03"].map((n,i)=><div key={i} style={{width:56,height:8,background:"currentColor",opacity:i+1<=step?1:.2}}/>)}<span style={{marginLeft:12}}>0{step}</span>
 </div>
}
