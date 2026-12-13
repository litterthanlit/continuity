import {scene,El} from "continuity";
import {Set} from "../lib/layout.js";
import {ink,orange,ids,paper} from "../lib/product.js";
export default scene({
 view:({text})=><Set bg={ink}>
  <El ct="field" style={{position:"absolute",inset:0,display:"flex",alignItems:"center",justifyContent:"center",gap:10}}>
   {ids(61).map(i=><El key={i} ct={"bar"+i} style={{width:16,height:16,borderRadius:8,background:i<11||i>49?orange:"transparent"}}/>)}
  </El>
  <El ct="title" style={{position:"absolute",left:120,width:1680,textAlign:"center",top:390,color:paper,fontSize:237,letterSpacing:-17,fontWeight:500,lineHeight:1.13}}>{text.title}</El>
 </Set>,
 motion:m=>{
   m.enter("title","wipeRight",{at:0,duration:"slow",ease:"steep"});
   m.tween("field",{scale:[1.13,1.27]},{at:0,duration:2,ease:"inOut"});
   for(const i of ids(61)){
     const left=i<11,right=i>49;
     if(!left&&!right)continue;
     const j=left?i:60-i;
     for(let k=0;k<4;k++){
       const t=.1+.38*k+.009*(10-j);
       const peak=1+(9+18*Math.abs(Math.sin(j*3.82+k*13)))*Math.sin(j*Math.PI/11)**2*(k===1||k===3?.67:1);
       m.tween("bar"+i,{scaleY:[1,peak]},{at:t,duration:.1,ease:"out"});
       m.tween("bar"+i,{scaleY:[peak,1]},{at:t+.1,duration:.26,ease:"inOut"});
     }
   }
   m.tween("field",{opacity:[1,0]},{at:1.73,duration:.26,ease:"out"});
 }
});
