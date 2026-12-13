import {scene} from "continuity";
import {Unit,ink,paper} from "../lib/product.js";
import {Set,Title,Rail,intro} from "../lib/layout.js";
export default scene({
 view:({text})=><Set bg={ink}>
   <div class="kbody"><Unit mode="take"/></div><Rail step={1} dark/><Title text={text} color={paper}/>
 </Set>,
 motion:m=>{
  intro(m);
  m.tween("unit",{scale:[2.18,2.78],x:[542,644],y:[525,683],rotate:[11,0],rotateX:[7,0],rotateY:[-18,0]},{at:0,duration:3,ease:"out"});
  // Recording and playback clock must be phase accurate.
  m.tween("wave",{clipRight:[100,0]},{at:.5,duration:2,ease:"linear",allow:["ease-linear"]});
  m.tween("head",{x:[0,300]},{at:.5,duration:2,ease:"linear",allow:["ease-linear"]});
  m.tween("dial",{rotate:[-50,25]},{at:0,duration:3,ease:"inOut"});
 }
});
