import { El, scene, shapeBounds, Stage, textShape } from "continuity";

const wall = { position: "absolute", inset: 0 } as const;
// litt-allow: litt-gradient (specular edge on the machined rings)
const bezel = "conic-gradient(from 89deg,#202124,#535459 7%,#17181b 18%,#050506 28%,#383a3f 47%,#707579 57%,#d1d1cb 62%,#343739 69%,#080909 83%,#202124)";
const material = {
  // litt-allow: litt-gradient (incoming daylight behind the aperture)
  light: "radial-gradient(ellipse at 38% 36%,#eefeff 0%,#81eaf7 9%,#3fbfd5 22%,#186891 34%,#102b53 54%,#773552 69%,#071229 77%)",
  // litt-allow: litt-gradient (rear coating on the lens glass)
  coating: "radial-gradient(ellipse at 50% 49%,transparent 42%,#07132570 66%,#020710ed 71%),linear-gradient(139deg,#73c2ce33,transparent 37%,#08051255 60%,#f6552a33)",
  // litt-allow: litt-gradient (moving softbox reflection in the front lens)
  reflection: "radial-gradient(ellipse 29% 42% at 27% 22%,#bafff551,transparent 84%),radial-gradient(ellipse 28% 42% at 74% 73%,#8240ad63,transparent 91%)",
  // litt-allow: litt-gradient (knurling on the focus grip)
  grip: "repeating-conic-gradient(#101012 0deg .24deg,#64666c .34deg,#28292c .67deg,#090a0d 1deg)",
  // litt-allow: litt-gradient (graphite barrel under a strip light)
  surface: "linear-gradient(145deg,#4b4d51,#222325 35%,#0a0b0d 75%)",
  // litt-allow: litt-gradient (machined ridges on the raised grip)
  ridges: "repeating-radial-gradient(circle,#131519 0 2px,#474849 2.5px 4px,#171719 5px 6px)",
  // litt-allow: litt-gradient (painted control surface)
  paint: "linear-gradient(143deg,#323438,#0e0e0f 55%)",
  // litt-allow: litt-gradient (engravings sit on brushed metal)
  ring: "linear-gradient(149deg,#3b3e40,#151619 48%,#070709 84%)",
  // litt-allow: litt-gradient (black filter thread)
  thread: "repeating-radial-gradient(circle,#17191a 0 3px,#070809 4px 7px)",
  // litt-allow: litt-gradient (anodized front rim)
  rim: "linear-gradient(159deg,#2c2f31,#111214 40%,#070709 90%)",
  // litt-allow: litt-gradient (thin dark ring against the glass)
  baffle: "repeating-radial-gradient(circle,#101112 0 2px,#262728 3px 5px)",
  // litt-allow: litt-gradient (raking studio light across the table behind the lens)
  plate: "linear-gradient(126deg,#42474c,#191c21 38%,#07070a 82%)",
};
const circle = (r: number, background: string, boxShadow = "") => ({
  position: "absolute" as const, top: 740 - r, left: 740 - r, width: 2 * r, height: 2 * r,
  borderRadius: "50%", background, boxShadow,
});

// Draw engravings in the plane of the ring. The barrel is allowed to move
// out of shot while the selected f-stop remains visible below the index.
function engraving(text: string, size: number, y: number, ink: string, angle = 0) {
  const d = textShape(text, { size, weight: 500, tracking: -.04 });
  const box = shapeBounds(d);
  return <path fill={ink} d={d} transform={"rotate(" + angle + ") translate(" +
    (-box.x - box.width / 2) + " " + (y - box.y - box.height / 2) + ")"} />;
}

function Scale() {
  const values = ["2", "2.8", "4", "5.6", "8", "11", "16", "22"];
  return <El ct="scale" style={wall}>
    <svg viewBox="-740 -740 1480 1480" width="1480" height="1480">
      {values.map((v, i) => <g key={v} transform={"rotate(" + ((i - 4) * 18) + ")"}>
        {engraving(v, 57, -491, "#faf8e9")}
        <rect x="-3.5" y="-555" width="7" height="25" rx="1" fill="#f3f2e5"/>
        {i < 7 && [6, 12].map(a => <rect key={a} transform={"rotate(" + a + ")"} x="-1.7" y="-555" width="3.4" height="12" fill="#dddcd5"/>)}
      </g>)}
    </svg>
  </El>;
}

// Nine overlapping leaves rotate as the projected pupil expands by two stops at a time.
function Aperture() {
  return <div style={{ ...circle(322, "#040609"), overflow: "hidden" }}>
    <El ct="pupil" style={{
      ...wall,
      background: material.light,
    }}/>
    <El ct="leaves" style={wall}>
      <svg viewBox="-322 -322 644 644" width="644" height="644">
        <defs>
          <linearGradient id="titanium" gradientUnits="userSpaceOnUse" x1="-86" y1="-201" x2="53" y2="-177">
            <stop stopColor="#0c1116"/><stop offset=".46" stopColor="#252b32"/><stop offset=".87" stopColor="#343942"/><stop offset="1" stopColor="#676a6a"/>
          </linearGradient>
        </defs>
        {Array.from({ length: 9 }, (_, i) =>
          <g key={i} transform={"rotate(" + (i * 40) + ")"}>
            <path d="M-21.89 -60.14 Q0 -64 21.89 -60.14 Q14 -181 -59 -383 L-304 -270 Q-106 -147 -21.89 -60.14Z"
              fill="url(#titanium)" stroke="#101214" strokeWidth="1.25"/>
            <path d="M-21.89 -60.14 Q0 -64 21.89 -60.14 Q14 -181 -59 -383"
              fill="none" stroke="#91999c" strokeOpacity=".36" strokeWidth=".8"/>
          </g>
        )}
      </svg>
    </El>
    <div style={{ ...wall, background: material.coating }} />
    <El ct="glass" style={{ ...wall, background: material.reflection }}/>
    <svg style={wall} viewBox="-322 -322 644 644" width="644" height="644" fill="none">
      <path d="M-295 -100 A310 310 0 0 1 -140 -270 Q-240 -204 -295 -100" fill="#77cce6" opacity=".8"/>
      <path d="M302 -63 A316 316 0 0 1 124 279 Q252 193 302 -63" fill="#453eac" opacity=".68"/>
      <path d="M-235 -199 C-193 -244 -153 -263 -102 -277 L-111 -242 Q-183 -216 -235 -199" fill="#c6fafd" opacity=".33"/>
      <path d="M90 228 A246 246 0 0 0 200 141 Q170 211 90 228" fill="#dc7663" opacity=".43"/>
    </svg>
    <div style={{ ...wall, borderRadius: "50%", boxShadow: "inset 4px 5px 16px 9px #000" }} />
  </div>;
}

function Lens() {
  return <El ct="lens" data-ct-ui="" data-layout-allow-overflow=""
    style={{ position: "absolute", left: 220, top: -150, width: 1480, height: 1480 }}>
    <div style={circle(726, bezel, "0 30px 120px #000, inset 0 0 3px #fff8")} />
    <div style={circle(723, material.grip)} />
    <div style={circle(693, bezel, "0 0 12px 3px #000")} />
    <div style={circle(689, material.surface, "inset 1px 3px 4px #d3d3d332")} />
    <div style={circle(657, material.ridges, "inset 0 0 12px #000")} />
    <div style={circle(637, bezel, "0 0 7px 4px #000")} />
    <div style={circle(632, material.paint, "inset 0 0 4px #000")} />
    <div style={circle(582, bezel, "0 0 2px 6px #000")} />
    <div style={circle(576, material.ring, "inset 0 0 8px 3px #000")} />
    <Scale/>
    <div style={circle(451, bezel, "0 0 4px 7px #070708")} />
    <div style={circle(444, material.thread, "inset 1px 2px 8px #000")} />
    <div style={circle(417, bezel, "0 0 4px 4px #000")} />
    <div style={circle(413, material.rim)} />
    <div style={circle(337, bezel, "0 0 9px 5px #000")} />
    <div style={circle(334, material.baffle)} />
    <svg viewBox="-740 -740 1480 1480" width="1480" height="1480" style={wall}>
      <path d="M-22 -621 H22 L0 -591Z" fill="#ff6539" />
      {engraving("Noctra", 54, 371, "#efefe8")}
      {engraving("35 mm", 32, -374, "#ccccbf", -8)}
      {engraving("1:2", 32, -374, "#ccccbf", 6)}
      <circle cx="-375" cy="0" r="7" fill="#ef5827"/>
      <circle cx="375" cy="0" r="7" fill="#ef5827"/>
    </svg>
    <Aperture/>
  </El>;
}

export function shot(tracking: boolean) {
  return scene({
    view: () => <Stage bg="none" grain={0.025} style={{ background: material.plate }}><Lens/></Stage>,
    motion(m) {
      m.tween("scale", { rotate: [0, 72] }, { at: .23, duration: 2.13, ease: "inOut" });
      m.tween("leaves", { rotate: [0, -30], scale: [1, 3.92] }, { at: .23, duration: 2.13, ease: "inOut" });
      m.tween("pupil", { opacity: [.62, 1] }, { at: .23, duration: 2.13, ease: "inOut" });
      m.tween("glass", { x: [-36, 16], y: [-3, 10] }, { at: .08, duration: 3.85, ease: "inOut" });
      if (tracking) {
        m.tween("lens", { scale: [2.28, 1.99], x: [0, -238], y: [965, 759] }, { at: 0, duration: 1.24, ease: "inOut" });
        m.tween("lens", { scale: [1.99, .93], x: [-238, 0], y: [759, 60] }, { at: 1.24, duration: 1.41, ease: "inOut" });
      } else {
        m.tween("lens", { scale: [.83, .93], y: [12, 60] }, { at: 0, duration: 4, ease: "inOut" });
      }
    },
  });
}
