import {scene} from "continuity";
import {Unit,press,ink,paper} from "../lib/product.js";
import {Set,Title,Rail,intro} from "../lib/layout.js";
export default scene({
 view:({text})=><Set bg={ink}>
   <div class="kbody"><Unit/></div><Rail step={3} dark/><Title text={text} color={paper}/>
 </Set>,
 motion:(m,{direction})=>{
  intro(m);
  const close=direction?.profile==="cinematic";
  m.tween("unit",{scale:close?[1.6,1.82]:[.96,1.08],x:[393,336],y:close?[-194,-232]:[0,0],rotate:close?[-14,1]:[0,0],rotateX:close?[24,4]:[0,0],rotateY:close?[-15,0]:[0,0]},{at:0,duration:4,ease:"out"});
  m.tween("dial",{rotate:[-46,56]},{at:0,duration:4,ease:"inOut"});
  m.tween("head",{x:[0,300]},{at:0,duration:4,ease:"linear",allow:["ease-linear"]});
  const notes=[4,6,9,10,7,5,8,11,4,9,10,5,8,6,7,11];
  notes.forEach((v,i)=>press(m,v,i*.25));
  for(let i=0;i<8;i++){press(m,i%2, i*.5);press(m,2,i*.5+.25)}
 }
});
