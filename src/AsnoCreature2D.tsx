import { useId } from "react";
import type { CSSProperties } from "react";

type AsnoCreatureProps = {
  colour: string;
  outfit: string;
  sleepy?: boolean;
  small?: boolean;
  stage?: string;
  action?: string;
  need?: "food" | "water" | null;
  eyeColour?: string;
  accessory?: string;
};

const DEFAULT_MINT = "#BFE9D9";
const DEFAULT_EYE = "#B9A4FF";

function safeColour(value: string, fallback: string) {
  return /^#[0-9a-f]{6}$/i.test(value) ? value : fallback;
}

/** Lightweight SVG character renderer for ASNO's new plush, four-featured baby form. */
export function AsnoCreature2D({
  colour,
  outfit,
  sleepy = false,
  small = false,
  stage = "baby",
  action = "idle",
  need = null,
  eyeColour = DEFAULT_EYE,
  accessory = "none"
}: AsnoCreatureProps) {
  const rawId = useId();
  const id = rawId.replace(/:/g, "");
  const bodyColour = safeColour(colour, DEFAULT_MINT);
  const irisColour = safeColour(eyeColour, DEFAULT_EYE);
  const flying = ["fly", "glide", "plane", "web", "cruise", "playful-flight", "expressive-flight"].includes(action);
  const resting = sleepy || action === "sleep";
  const classes = [
    "asno-creature-2d",
    small ? "is-small" : "",
    "asno-stage-" + stage,
    "asno-action-" + action,
    resting ? "is-sleepy" : "",
    flying ? "is-flying" : "",
    outfit !== "none" ? "has-outfit outfit-" + outfit : ""
  ].filter(Boolean).join(" ");

  const furLines = [
    "M104 116l-9-8 M123 98l-4-10 M147 91l-2-10 M177 91l2-10 M202 98l4-10 M224 116l9-8",
    "M82 151l-11-3 M77 183l-11 1 M81 218l-10 5 M99 250l-8 9 M126 274l-4 10 M160 285l-1 9",
    "M216 274l4 10 M243 250l8 9 M261 218l10 5 M265 183l11 1 M260 151l11-3",
    "M112 132l-5-7 M137 119l-2-8 M184 119l2-8 M209 132l5-7",
    "M99 190l-8-2 M104 226l-7 4 M129 255l-4 7 M191 255l4 7 M216 226l7 4 M231 190l8-2"
  ];

  return (
    <svg
      className={classes}
      viewBox="0 0 340 340"
      role="img"
      aria-label="ASNO, a fluffy round alien with glossy violet eyes, rabbit ears, glowing antennae and two tentacles"
      style={{ "--asno-render-colour": bodyColour, "--asno-eye-colour": irisColour } as CSSProperties}
      focusable="false"
    >
      <defs>
        <radialGradient id={id + "-fur"} cx="35%" cy="24%" r="78%">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity=".98"/>
          <stop offset="35%" stopColor={bodyColour}/>
          <stop offset="78%" stopColor={bodyColour}/>
          <stop offset="100%" stopColor="#648E82"/>
        </radialGradient>
        <radialGradient id={id + "-iris"} cx="32%" cy="23%">
          <stop offset="0%" stopColor="#FFFFFF"/>
          <stop offset="13%" stopColor={irisColour}/>
          <stop offset="52%" stopColor={irisColour}/>
          <stop offset="80%" stopColor="#5B3FA6"/>
          <stop offset="100%" stopColor="#1A0F2E"/>
        </radialGradient>
        <linearGradient id={id + "-ear-inner"} x1="0" y1="0" x2="0.8" y2="1">
          <stop offset="0%" stopColor="#E8BFD5" stopOpacity=".82"/>
          <stop offset="100%" stopColor="#B48AE7" stopOpacity=".42"/>
        </linearGradient>
        <radialGradient id={id + "-tip"} cx="35%" cy="30%">
          <stop offset="0%" stopColor="#FFFFFF"/>
          <stop offset="35%" stopColor="#E6DCFF"/>
          <stop offset="100%" stopColor="#9C7BFF"/>
        </radialGradient>
        <radialGradient id={id + "-shade"} cx="36%" cy="28%" r="74%">
          <stop offset="55%" stopColor="#0F2E33" stopOpacity="0"/>
          <stop offset="82%" stopColor="#0F2E33" stopOpacity=".14"/>
          <stop offset="100%" stopColor="#0F2E33" stopOpacity=".34"/>
        </radialGradient>
        <radialGradient id={id + "-light"}>
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity=".55"/>
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0"/>
        </radialGradient>
        <filter id={id + "-glow"} x="-250%" y="-250%" width="600%" height="600%">
          <feGaussianBlur stdDeviation="5" result="blur"/>
          <feMerge><feMergeNode in="blur"/><feMergeNode in="SourceGraphic"/></feMerge>
        </filter>
        <filter id={id + "-soft-shadow"} x="-80%" y="-80%" width="260%" height="260%">
          <feGaussianBlur stdDeviation="7"/>
        </filter>
        <clipPath id={id + "-body-clip"}>
          <circle cx="170" cy="208" r="91"/>
        </clipPath>
      </defs>

      {/* Ground shadow remains visible while the creature floats. */}
      <ellipse className="asno-2d-shadow" cx="170" cy="313" rx="72" ry="9" fill="#09091B" opacity=".30" filter={"url(#" + id + "-soft-shadow)"}/>

      {/* The antennae sit behind the ears and lean outwards. */}
      <g className="asno-2d-antennae">
        <g className="asno-2d-antenna asno-2d-antenna-left">
          <path d="M143 137 C127 93 86 57 39 29" fill="none" stroke="#83B9A7" strokeWidth="13" strokeLinecap="round" opacity=".25"/>
          <path d="M143 137 C127 93 86 57 39 29" fill="none" stroke={"url(#" + id + "-fur)"} strokeWidth="8" strokeLinecap="round"/>
          <path d="M143 137 C127 93 86 57 39 29" fill="none" stroke="#F2FFF8" strokeWidth="2" strokeLinecap="round" opacity=".72"/>
          <g className="asno-2d-antenna-tip" filter={"url(#" + id + "-glow)"}>
            <circle cx="39" cy="29" r="13" fill="#A58AFF" opacity=".48"/>
            <circle cx="39" cy="29" r="6.5" fill={"url(#" + id + "-tip)"}/>
          </g>
        </g>
        <g className="asno-2d-antenna asno-2d-antenna-right">
          <path d="M197 137 C213 93 254 57 301 29" fill="none" stroke="#83B9A7" strokeWidth="13" strokeLinecap="round" opacity=".25"/>
          <path d="M197 137 C213 93 254 57 301 29" fill="none" stroke={"url(#" + id + "-fur)"} strokeWidth="8" strokeLinecap="round"/>
          <path d="M197 137 C213 93 254 57 301 29" fill="none" stroke="#F2FFF8" strokeWidth="2" strokeLinecap="round" opacity=".72"/>
          <g className="asno-2d-antenna-tip" filter={"url(#" + id + "-glow)"}>
            <circle cx="301" cy="29" r="13" fill="#A58AFF" opacity=".48"/>
            <circle cx="301" cy="29" r="6.5" fill={"url(#" + id + "-tip)"}/>
          </g>
        </g>
      </g>

      {/* Long soft rabbit ears: separate from the antennae. */}
      <g className="asno-2d-ears">
        <g className="asno-2d-ear asno-2d-ear-left">
          <path d="M137 153 C104 139 76 105 81 56 C84 25 105 25 119 54 C137 88 151 122 154 148Z" fill={"url(#" + id + "-fur)"} stroke="#E9FFF5" strokeWidth="3"/>
          <path d="M112 54 C112 83 126 113 143 133 C127 126 99 96 96 62 C94 43 105 39 112 54Z" fill={"url(#" + id + "-ear-inner)"}/>
          <path d="M105 47Q108 87 139 132" fill="none" stroke="#F7FFF9" strokeWidth="2" opacity=".6"/>
        </g>
        <g className="asno-2d-ear asno-2d-ear-right">
          <path d="M203 153 C236 139 264 105 259 56 C256 25 235 25 221 54 C203 88 189 122 186 148Z" fill={"url(#" + id + "-fur)"} stroke="#E9FFF5" strokeWidth="3"/>
          <path d="M228 54 C228 83 214 113 197 133 C213 126 241 96 244 62 C246 43 235 39 228 54Z" fill={"url(#" + id + "-ear-inner)"}/>
          <path d="M235 47Q232 87 201 132" fill="none" stroke="#F7FFF9" strokeWidth="2" opacity=".6"/>
        </g>
      </g>

      {/* Exactly two soft, flexible tentacles. They are the waving limbs. */}
      <g className="asno-2d-tentacles">
        <g className="asno-2d-tentacle asno-2d-tentacle-left">
          <path d="M111 247 C75 252 57 270 68 292 C75 306 94 304 101 290" fill="none" stroke="#679889" strokeWidth="23" strokeLinecap="round" opacity=".2"/>
          <path d="M111 247 C75 252 57 270 68 292 C75 306 94 304 101 290" fill="none" stroke={"url(#" + id + "-fur)"} strokeWidth="18" strokeLinecap="round"/>
          <path d="M102 257Q77 263 76 282" fill="none" stroke="#F0FFF7" strokeWidth="2" strokeLinecap="round" opacity=".7"/>
        </g>
        <g className="asno-2d-tentacle asno-2d-tentacle-right">
          <path d="M229 247 C265 252 283 270 272 292 C265 306 246 304 239 290" fill="none" stroke="#679889" strokeWidth="23" strokeLinecap="round" opacity=".2"/>
          <path d="M229 247 C265 252 283 270 272 292 C265 306 246 304 239 290" fill="none" stroke={"url(#" + id + "-fur)"} strokeWidth="18" strokeLinecap="round"/>
          <path d="M238 257Q263 263 264 282" fill="none" stroke="#F0FFF7" strokeWidth="2" strokeLinecap="round" opacity=".7"/>
        </g>
      </g>

      {/* Round plush body with layered soft fur and directional highlights. */}
      <g className="asno-2d-body">
        <circle cx="170" cy="208" r="91" fill={"url(#" + id + "-fur)"} stroke="#E8FFF5" strokeWidth="3"/>
        <circle cx="170" cy="208" r="87" fill="none" stroke="#FFFFFF" strokeOpacity=".18" strokeWidth="2"/>
        <g clipPath={"url(#" + id + "-body-clip)"}>
          <ellipse cx="137" cy="142" rx="66" ry="35" fill="#FFFFFF" opacity=".12"/>
          {furLines.map((d, index) => <path key={index} d={d} fill="none" stroke="#F1FFF8" strokeWidth="2.2" strokeLinecap="round" opacity={index < 2 ? ".54" : ".38"}/>)}
          <g className="asno-2d-belly"><ellipse cx="170" cy="237" rx="55" ry="39" fill="#FFFFFF" opacity=".15"/><path d="M126 224Q139 211 151 222 M118 238Q133 226 145 239 M127 253Q140 242 151 253 M157 267Q170 254 183 267 M189 253Q201 242 213 253 M195 239Q207 226 222 238 M189 222Q201 211 214 224" fill="none" stroke="#FFFFFF" strokeWidth="2.5" strokeLinecap="round" opacity=".48"/><path d="M145 231q8-7 15 0 M179 231q8-7 15 0 M151 249q8-7 15 0 M174 249q8-7 15 0" fill="none" stroke="#F7FFF9" strokeWidth="2" strokeLinecap="round" opacity=".36"/></g>
          <path d="M84 163Q95 104 155 117" fill="none" stroke="#FFFFFF" strokeWidth="4" opacity=".17" strokeLinecap="round"/>
          <circle cx="170" cy="208" r="91" fill={"url(#" + id + "-shade)"}/>
          <ellipse cx="135" cy="155" rx="48" ry="30" fill={"url(#" + id + "-light)"} transform="rotate(-24 135 155)"/>
          <ellipse cx="170" cy="117" rx="62" ry="17" fill="#173F40" opacity=".20" filter={"url(#" + id + "-soft-shadow)"}/>
          <path d="M231 265Q205 293 166 297" fill="none" stroke="#C9B8FF" strokeWidth="4" opacity=".42" strokeLinecap="round"/>
          <path d="M253 230Q235 280 184 292" fill="none" stroke="#416F63" strokeWidth="5" opacity=".10" strokeLinecap="round"/>
        </g>
      </g>

      {/* Glossy, dimensional eyes with deep violet rims and multiple catchlights. */}
      <g className="asno-2d-eyes">
        <g className="asno-2d-eye asno-2d-eye-left">
          <ellipse cx="136" cy="202" rx="27" ry="36" fill="#302047" opacity=".96"/>
          <ellipse cx="136" cy="201" rx="22" ry="31" fill={"url(#" + id + "-iris)"}/>
          <ellipse cx="136" cy="199" rx="11" ry="16" fill="#150B28" opacity=".82"/>
          <path d="M120 214Q136 234 152 214Q136 224 120 214Z" fill="#E3D6FF" opacity=".62"/>
          <ellipse cx="128" cy="189" rx="7.5" ry="10" fill="#FFFFFF"/>
          <ellipse cx="145" cy="213" rx="3.2" ry="4.2" fill="#E6DCFF"/>
          <path d="M115 185Q126 167 145 175" fill="none" stroke="#FFFFFF" strokeWidth="2" opacity=".32" strokeLinecap="round"/>
        </g>
        <g className="asno-2d-eye asno-2d-eye-right">
          <ellipse cx="204" cy="202" rx="27" ry="36" fill="#302047" opacity=".96"/>
          <ellipse cx="204" cy="201" rx="22" ry="31" fill={"url(#" + id + "-iris)"}/>
          <ellipse cx="204" cy="199" rx="11" ry="16" fill="#150B28" opacity=".82"/>
          <path d="M188 214Q204 234 220 214Q204 224 188 214Z" fill="#E3D6FF" opacity=".62"/>
          <ellipse cx="196" cy="189" rx="7.5" ry="10" fill="#FFFFFF"/>
          <ellipse cx="213" cy="213" rx="3.2" ry="4.2" fill="#E6DCFF"/>
          <path d="M183 185Q194 167 213 175" fill="none" stroke="#FFFFFF" strokeWidth="2" opacity=".32" strokeLinecap="round"/>
        </g>
        <g className="asno-2d-expression"><path className="asno-2d-cheek asno-2d-cheek-left" d="M105 232q8-5 16 0" fill="none" stroke="#E99DBA" strokeWidth="4" strokeLinecap="round" opacity=".38"/><path className="asno-2d-cheek asno-2d-cheek-right" d="M219 232q8-5 16 0" fill="none" stroke="#E99DBA" strokeWidth="4" strokeLinecap="round" opacity=".38"/><path className="asno-2d-mouth" d="M157 243 C163 252 177 252 183 243" fill="none" stroke="#668D80" strokeWidth="3.2" strokeLinecap="round"/></g>
      </g>

      {/* Optional existing accessory choices remain available without changing the body. */}
      <g className="asno-2d-accessory">
        {outfit === "royal" && <g fill="#E9D18E" stroke="#FFF0C8" strokeWidth="1.5"><path d="M145 132l5-16 10 11 10-14 10 19Z"/><path d="M145 132h35v7h-35Z"/></g>}
        {outfit === "space-explorer" && <g><circle cx="170" cy="260" r="10" fill="#8EDCF0" stroke="#E7FFFF" strokeWidth="2"/><path d="M165 260l5-5 5 5-5 5Z" fill="#FFFFFF"/></g>}
        {outfit === "casual" && <path d="M119 266Q170 284 221 266" fill="none" stroke="#E9A8C7" strokeWidth="7" strokeLinecap="round"/>}
        {outfit === "futuristic" && <path d="M130 265Q170 278 210 265" fill="none" stroke="#E7F4EF" strokeWidth="3" strokeLinecap="round"/>}
        {accessory === "halo" && <ellipse cx="170" cy="91" rx="33" ry="7" fill="none" stroke="#E9D18E" strokeWidth="4"/>}
        {accessory === "star" && <path d="M170 77l5 11 12 2-9 8 2 12-10-6-10 6 2-12-9-8 12-2Z" fill="#E9D18E"/>}
        {accessory === "bow" && <g fill="#E9A8C7"><ellipse cx="128" cy="126" rx="13" ry="8"/><ellipse cx="151" cy="126" rx="13" ry="8"/><circle cx="140" cy="126" r="5" fill="#F5C2D8"/></g>}
        {accessory === "leaf" && <path d="M180 112Q215 84 208 120Q198 135 180 112Z" fill="#86C99E" stroke="#D9F5E9" strokeWidth="2"/>}
        {accessory === "scarf" && <path d="M112 264Q170 285 228 264" fill="none" stroke="#B8A5E9" strokeWidth="9" strokeLinecap="round"/>}
      </g>

      {/* Small light fragments appear only during flight. */}
      <g className="asno-2d-light-trail" filter={"url(#" + id + "-glow)"}>
        <path d="M32 201l7-9 7 9-7 9Z" fill="#C4B0FF"/>
        <path d="M58 240l5-7 6 7-6 7Z" fill="#D8FFF0"/>
        <path d="M85 188l4-6 5 6-5 6Z" fill="#A98AFF"/>
        <path d="M51 160l3-5 5 5-5 5Z" fill="#E8DFFF"/>
        <circle cx="103" cy="224" r="3.5" fill="#BBA5FF"/>
        <circle cx="27" cy="263" r="2.5" fill="#D8FFF0"/>
      </g>

      {need && !resting && <g className="asno-2d-need-indicator"><circle cx="263" cy="146" r="12" fill="#241B3E" stroke="#D9CCFF" strokeWidth="2"/><text x="263" y="151" textAnchor="middle" fontSize="13" fill="#FFFFFF">{need === "food" ? "♥" : "✦"}</text></g>}
      {resting && <g className="asno-2d-sleep-mark"><text x="253" y="114" fill="#D8CCFF" fontSize="17" fontWeight="700">z</text><text x="269" y="98" fill="#D8CCFF" fontSize="12" fontWeight="700">z</text></g>}
    </svg>
  );
}
