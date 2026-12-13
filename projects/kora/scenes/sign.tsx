import {scene} from "continuity";
import {Unit,orange,press} from "../lib/product.js";
import {Set,Title,intro} from "../lib/layout.js";
export default scene({
 view:({text})=><Set bg={orange}>
   <div class="kbody"><Unit color={1}/></div><Title text={text} brand/>
 </Set>,
 motion:m=>{
  intro(m,true);
  m.tween("unit",{scale:[1.24,1.025],x:[426,410],y:[35,-8],rotate:[-14,6],rotateX:[30,5],rotateY:[-32,-12]},{at:0,duration:3.5,ease:"out"});
  m.tween("head",{x:[0,300]},{at:0,duration:3.5,ease:"linear",allow:["ease-linear"]});
  [4,5,6,7,15].forEach((v,i)=>press(m,v,i<4?i*.167:1.5));
 }
});
