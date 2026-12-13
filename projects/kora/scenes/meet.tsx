import {scene} from "continuity";
import {Unit,orange,press} from "../lib/product.js";
import {Set,Title,intro} from "../lib/layout.js";
export default scene({
 view:({text})=><Set bg={orange}>
   <div class="kbody"><Unit/></div><Title text={text} brand/>
 </Set>,
 motion:m=>{
  intro(m,true);
  m.tween("unit",{scale:[1.65,1.03],x:[540,373],y:[255,-18],rotate:[27,10],rotateX:[45,14],rotateY:[-36,-17]},{at:0,duration:1.4,ease:"out"});
  m.tween("unit",{scale:[1.03,1.07],rotate:[10,4],rotateY:[-17,-5]},{at:1.4,duration:1.6,ease:"inOut"});
  m.tween("dial",{rotate:[-105,34]},{at:.1,duration:2.9,ease:"out"});
  m.tween("head",{x:[0,300]},{at:0,duration:3,ease:"linear",allow:["ease-linear"]});
  [0,1,6,9,0,12].forEach((v,i)=>press(m,v,i*.5));
 }
});
