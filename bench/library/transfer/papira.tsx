import { El, scene, Stage, shapeBounds, textShape } from "continuity";

const wall = { position: "absolute", inset: 0 } as const;
const cobalt = "#1c39aa", poppy = "#f24737", cream = "#fff4d8", graphite = "#28272c";
const paper = "#fffbf1", bench = "#e3dace";

// The same hand-drawn lettering is registered to both ink separations.
function Script() {
  return <g transform="translate(249 288) scale(.93) rotate(-8 520 180)" fillRule="evenodd">
    {/* F */}
    <path d="M296 62 C268 130 258 201 219 293 C183 379 74 410 27 349 Q6 317 26 286 Q52 252 92 275
      C56 319 85 368 118 336 C166 289 162 185 219 91 Q248 63 296 62Z"/>
    <path d="M120 144 C94 183 32 149 42 100 C58 8 283 7 459 31 C449 83 399 91 318 76
      C187 53 89 58 120 144Z"/>
    <path d="M87 205 Q113 146 321 172 Q304 221 247 214 Q169 206 87 221Z"/>
    {/* l */}
    <path d="M498 271 C447 382 291 385 312 282 C329 197 386 97 453 24 C553 -64 595 38 521 129
      Q461 201 401 222 C343 350 403 353 479 255Z
      M418 186 Q459 153 505 91 C546 28 516 12 490 50 Q455 95 418 186Z"/>
    {/* o */}
    <path d="M592 151 C705 147 688 297 568 346 C444 393 412 247 525 173 Q558 150 592 151Z
      M612 177 C580 161 493 305 539 324 C572 338 655 201 612 177Z"/>
    <path d="M615 184 Q671 228 747 169 Q688 274 612 226Z"/>
    {/* r */}
    <path d="M643 350 C676 279 699 200 728 159 Q756 146 797 155 L776 205
      Q831 130 880 167 L839 234 C822 212 786 211 760 249 L719 350Z"/>
    {/* a */}
    <path d="M1041 158 L985 282 C953 358 1025 299 1065 248 L1082 264 C1024 359 937 394 911 321
      C798 425 746 287 877 185 Q946 126 970 178 Q990 150 1041 158Z
      M951 192 C929 179 845 303 879 315 C909 329 986 204 951 192Z"/>
    <path d="M297 412 C462 342 891 359 990 434 C841 391 523 400 297 448Z"/>
  </g>;
}

function Poppy({ x, y, s, turn, outline }: { x: number; y: number; s: number; turn: number; outline: boolean }) {
  return <g transform={"translate(" + x + " " + y + ") scale(" + s + ") rotate(" + turn + ")"}>
    <g fill={outline ? paper : poppy}>
      {Array.from({ length: 10 }, (_, n) =>
        <path key={n} transform={"rotate(" + n * 36 + ")"} d="M-19 0 Q-88 -186 -24 -184 Q-11 -185 0 -169 Q58 -204 45 -122 Q35 -61 14 0Z"/>
      )}
      <circle r="49"/>
    </g>
    <circle r="41" fill={outline ? paper : cobalt}/>
    <g fill={outline ? cobalt : cream} stroke="none">
      {Array.from({ length: 13 }, (_, n) => <circle key={n} cx="0" cy="-29" r="3.9" transform={"rotate(" + 360 * n / 13 + ")"}/>)}
    </g>
    <circle r="10" fill={outline ? cobalt : cream}/>
  </g>;
}

// The proof and both inks share one registration. The nested layers move
// together even when the camera travels in the opposite direction.
function Art({ outline }: { outline: boolean }) {
  return <svg style={wall} viewBox="0 0 1520 916" width="1520" height="916">
    <rect width="1520" height="916" fill={outline ? paper : cream} />
    <g fill={outline ? paper : cobalt} stroke={outline ? "#9aa6b5" : "none"} strokeWidth="2.25">
      <g stroke={outline ? "#9aa6b5" : cobalt} fill="none" strokeWidth={outline ? 2 : 12}>
        <path d="M-22 785 C172 611 74 276 297 160 M138 407 Q216 282 354 328
          M-32 233 C319 -92 608 148 772 -76 M595 61 Q517 117 527 205
          M1582 801 Q1303 563 1330 306 M1368 570 Q1287 506 1178 553
          M878 967 Q1008 734 1348 764 M1087 808 Q1199 826 1229 907
          M1406 136 Q1250 159 1201 -28 M-110 985 Q132 751 417 895" />
      </g>
      <path d="M122 591 Q85 354 -60 294 Q-60 503 122 591
        M141 444 Q176 324 45 248 Q54 400 141 444
        M168 370 Q278 421 335 317 Q260 279 168 370
        M132 240 Q250 254 281 110 Q198 126 132 240
        M85 690 Q265 690 255 503 Q141 552 85 690
        M25 201 Q-25 43 114 4 Q175 46 25 201
        M485 58 Q522 -44 706 -64 Q673 40 485 58
        M562 84 Q681 57 754 203 Q597 239 562 84
        M595 51 Q746 31 836 -64 Q618 -57 595 51
        M893 -22 Q1014 218 1129 141 Q1090 1 893 -22
        M1233 66 Q1399 32 1457 -68 Q1240 -37 1233 66
        M1366 167 Q1136 225 1103 60 Q1289 63 1366 167
        M1332 397 Q1320 251 1148 278 Q1202 401 1332 397
        M1344 453 Q1398 249 1588 332 Q1516 465 1344 453
        M1367 575 Q1384 450 1537 408 Q1559 575 1367 575
        M1449 696 Q1422 539 1216 616 Q1251 726 1449 696
        M1293 760 Q1194 594 1030 735 Q1105 821 1293 760
        M1076 825 Q1209 858 1242 954 Q1042 949 1076 825
        M1198 765 Q1267 844 1353 836 Q1358 729 1198 765
        M138 833 Q54 705 260 720 Q284 802 138 833
        M295 851 Q425 704 572 772 Q480 892 295 851
        M289 850 Q383 975 500 973 Q421 855 289 850" />
      <Script/>
      <Poppy x={272} y={140} s={1.26} turn={17} outline={outline}/>
      <Poppy x={536} y={211} s={.53} turn={-3} outline={outline}/>
      <Poppy x={889} y={51} s={.76} turn={12} outline={outline}/>
      <Poppy x={1378} y={156} s={1.16} turn={14} outline={outline}/>
      <Poppy x={1376} y={790} s={1.4} turn={-4} outline={outline}/>
      <Poppy x={82} y={823} s={1.03} turn={-14} outline={outline}/>
      <Poppy x={367} y={852} s={.57} turn={-6} outline={outline}/>
      <Poppy x={855} y={961} s={.98} turn={18} outline={outline}/>
      <g fill={outline ? paper : poppy}>
        <path d="M1034 167 Q1040 240 1102 247 Q1040 250 1034 318 Q1022 249 967 248 Q1025 239 1034 167Z
          M702 759 Q708 824 760 826 Q712 832 702 890 Q697 832 645 829 Q695 821 702 759Z"/>
        <circle cx="933" cy="228" r="17"/><circle cx="1096" cy="186" r="12"/><circle cx="628" cy="796" r="13"/>
      </g>
    </g>
  </svg>;
}

function Proof() {
  const logo = textShape("Papira", { size: 37, weight: 600, tracking: -.045 });
  const box = shapeBounds(logo);
  return <El ct="proof" data-ct-ui="" data-layout-allow-overflow=""
    style={{ position: "absolute", width: 1520, height: 916, top: 82, left: 200, background: paper,
      boxShadow: "0 2px 3px #4e291540, 0 19px 49px #593a1e2b" }}>
    <svg style={{ position: "absolute", top: -82, left: 0 }} viewBox="0 0 1520 82" width="1520" height="82">
      <path d={logo} transform={"translate(" + (760 - box.width / 2) + " 17)"} fill={graphite}/>
    </svg>
    <Art outline/>
    <El ct="press" style={wall}><Art outline={false}/></El>
    <El ct="bar" style={{ position: "absolute", top: 0, bottom: 0, left: -2, width: 4, background: graphite,
      boxShadow: "0 0 0 2px #fff9, 3px 4px 5px #0001" }}>
      <El ct="handle" style={{ position:"absolute", top: 415, left: -41, width: 86, height: 86, borderRadius: "50%",
        background: graphite, boxShadow: "0 2px 0 3px #fff, 0 5px 15px #1a1b2070" }}>
        <svg viewBox="0 0 86 86" width="86" height="86">
          <path d="M32 32 L21 43 L32 54 M54 32 L65 43 L54 54" fill="none" stroke={cream} strokeWidth="5" strokeLinecap="round" strokeLinejoin="round"/>
        </svg>
      </El>
    </El>
  </El>;
}

export function shot(tracking: boolean) {
  return scene({
    view: () => <Stage bg="none" grain={.085} style={{ background: bench }}><Proof/></Stage>,
    motion(m) {
      m.tween("press", { clipRight: [79, 0] }, { at: .29, duration: 2.27, ease: "inOut" });
      m.tween("bar", { x: [319.2, 1520] }, { at: .29, duration: 2.27, ease: "inOut" });
      m.tween("handle", { scale: [1, .84] }, { at: .07, duration: .22, ease: "inOut" });
      m.tween("handle", { scale: [.84, 1] }, { at: 2.48, duration: .2, ease: "out" });
      m.tween("bar", { opacity: [1, 0] }, { at: 2.75, duration: .26, ease: "out" });
      if (tracking) {
        m.tween("proof", { scale: [1.69, 1.53], x: [660, -390], y: [98, 6] }, { at: .29, duration: 1.99, ease: "inOut" });
        m.tween("proof", { scale: [1.53, 1], x: [-390, 0], y: [6, 0] }, { at: 2.28, duration: .8, ease: "inOut" });
      } else {
        m.tween("proof", { scale: [.88, 1] }, { at: 0, duration: 4, ease: "inOut" });
      }
    },
  });
}
