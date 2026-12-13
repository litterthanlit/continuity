import {scene} from "continuity";
import {Unit,ink,paper} from "../lib/product.js";
import {Set,Title,Rail,intro} from "../lib/layout.js";
export default scene({
 view:({text})=><Set bg={ink}>
   <div class="kbody"><Unit mode="cut"/></div><Rail step={2} dark/><Title text={text} color={paper}/>
 </Set>,
 motion:m=>{
  intro(m);
  m.tween("unit",{scale:[2.78,2.44],x:[644,583],y:[683,566],rotate:[0,-6],rotateY:[0,12]},{at:0,duration:2,ease:"inOut"});
  m.tween("dial",{rotate:[25,140]},{at:0,duration:2,ease:"out"});
  m.tween("head",{x:[0,300]},{at:0,duration:2,ease:"linear",allow:["ease-linear"]});
  [0,1,2].forEach(i=>m.tween("slice"+i,{scaleY:[0,1]},{at:.43+i*.5,duration:.2,ease:"responsive"}));
 }
});
