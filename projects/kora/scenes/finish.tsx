import {scene} from "continuity";
import {Unit,paper,press} from "../lib/product.js";
import {Set} from "../lib/layout.js";
export default scene({
 view:()=><Set bg={paper}>
    <div class="kbody"><Unit color={1} prefix="black"/></div>
    <div class="kbody"><Unit color={2} prefix="red"/></div>
    <div class="kbody"><Unit/></div>
 </Set>,
 motion:m=>{
  for(const [p,side] of [["black",-1],["red",1],["",0]] as const){
    const t=side===-1?.14:side===1?.36:0;
    m.tween(p+"unit",{scale:side?[.72,.88]:[1.46,1],x:side?[0,side*557]:[0,0],y:side?[40,0]:[155,0],rotate:side?[0,side*9]:[-12,0],rotateY:side?[0,-side*14]:[-25,0],rotateX:[32,4]},{at:t,duration:1.4,ease:"inOut"});
    m.tween(p+"unit",{rotateY:[side*-14,side*-3],rotate:[side*9,side*3],scale:[side?.88:1,side?.94:1.04]},{at:1.8,duration:1.7,ease:"inOut"});
    m.tween(p+"head",{x:[0,300]},{at:0,duration:3.5,ease:"linear",allow:["ease-linear"]});
    m.tween(p+"dial",{rotate:[-90,60]},{at:0,duration:3.5,ease:"out"});
    [6,8,7,10,5,9,11].forEach((v,i)=>press(m,v,i*.5,p));
  }
 }
});
