import { useEffect, useRef } from "react";
import type { CSSProperties } from "react";

type CreatureProps = {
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

function colourParts(value: string) {
  const hex = value.replace("#", "");
  const safe = /^[0-9a-fA-F]{6}$/.test(hex) ? hex : "8174DF";
  return [0, 2, 4].map(index => parseInt(safe.slice(index, index + 2), 16));
}

export function AsnoCreature3D({
  colour,
  outfit,
  sleepy = false,
  small = false,
  stage = "baby",
  action = "idle",
  need = null,
  eyeColour,
  accessory = "none"
}: CreatureProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const propsRef = useRef({ colour, outfit, sleepy, stage, action, need, eyeColour, accessory });
  propsRef.current = { colour, outfit, sleepy, stage, action, need, eyeColour, accessory };

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;

    let frame = 0;
    let alive = true;
    const start = performance.now();

    const ellipse = (x: number, y: number, rx: number, ry: number, fill: string | CanvasGradient) => {
      ctx.beginPath();
      ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
      ctx.fillStyle = fill;
      ctx.fill();
    };

    const draw = (now: number) => {
      if (!alive) return;
      const props = propsRef.current;
      const [red, green, blue] = colourParts(props.colour);
      const fur = `rgb(${red}, ${green}, ${blue})`;
      const lightFur = `rgb(${Math.min(255, red + 42)}, ${Math.min(255, green + 42)}, ${Math.min(255, blue + 42)})`;
      const deepFur = `rgb(${Math.max(0, red - 42)}, ${Math.max(0, green - 42)}, ${Math.max(0, blue - 42)})`;
      const stageLevel = ({ baby: 0, young: 1, advanced: 2, rare: 3, legendary: 4 } as Record<string, number>)[props.stage] ?? 0;
      const t = (now - start) / 1000;
      const phase = t % 3;
      const blinking = props.action === "sleep" || phase < 0.13;
      const bob = Math.sin(t * 2.1) * 5;
      const wave = props.action === "wave" ? Math.sin(t * 10) * 0.55 : 0;
      const jumping = props.action === "jump" ? Math.max(0, Math.sin((t % 1.05) * Math.PI / 1.05)) * 34 : 0;
      const bouncing = props.action === "bounce" ? Math.abs(Math.sin(t * 5.2)) * 29 : 0;
      const walking = props.action === "walk";
      const walkCycle = walking ? Math.sin(t * 9) : 0;
      const flying = ["fly","glide","plane","web"].includes(props.action) ? Math.sin(t * 2.8) * 18 - 13 : 0;
      const nod = props.action === "nod" ? Math.sin(t * 9) * 0.055 : 0;
      const sitting = props.action === "sit" ? 17 : 0;
      const standing = props.action === "stand" ? -7 : 0;
      const turning = props.action === "spin" ? Math.max(0.12, Math.abs(Math.cos(t * 2.8))) : 1;
      const sleepyScale = props.action === "sleep" ? 1 + Math.sin(t * 1.25) * 0.012 : props.sleepy ? 0.985 : 1;
      const earTwitch = Math.sin(t * 1.7) * 0.07 + (props.action === "celebrate" ? Math.sin(t * 9) * 0.16 : 0);
      const tailWag = Math.sin(t * 4.2) * 0.32;
      const centerY = 246 + bob - jumping - bouncing + flying + sitting + standing + (props.action === "eat" ? Math.sin(t * 7) * 2 : 0);

      ctx.clearRect(0, 0, 480, 480);

      // A soft pool of light keeps the character readable without a mechanical frame.
      const aura = ctx.createRadialGradient(240, 250, 25, 240, 250, 215);
      aura.addColorStop(0, `rgba(${red}, ${green}, ${blue}, .25)`);
      aura.addColorStop(1, `rgba(${red}, ${green}, ${blue}, 0)`);
      ellipse(240, 260, 205, 205, aura);
      ellipse(240, 411, 95, 15, "rgba(5, 5, 20, .22)");

      ctx.save();
      ctx.translate(240, centerY);
      ctx.scale(turning, sleepyScale);
      ctx.rotate(nod);

      // A tiny tail sits behind the body and gently swishes.
      ctx.save();
      ctx.translate(0, 105);
      ctx.rotate(tailWag);
      ellipse(0, 38, 18, 34, deepFur);
      ellipse(0, 35, 12, 25, lightFur);
      ctx.restore();

      // Tiny ears and soft ear interiors; their angle changes subtly with movement.
      ctx.save();
      ctx.rotate(-0.18 - earTwitch);
      ellipse(-91, -103, 43, 48, deepFur);
      ellipse(-91, -105, 31, 36, lightFur);
      ellipse(-91, -104, 17, 23, "rgba(244, 174, 205, .72)");
      ctx.restore();
      ctx.save();
      ctx.rotate(0.18 + earTwitch);
      ellipse(91, -103, 43, 48, deepFur);
      ellipse(91, -105, 31, 36, lightFur);
      ellipse(91, -104, 17, 23, "rgba(244, 174, 205, .72)");
      ctx.restore();

      // Subtle care cues: water ripples for bathing, a cup for drinking, and a small snack.
      if (props.action === "bath") {
        ctx.strokeStyle = "rgba(173,229,235,.68)";
        ctx.lineWidth = 2;
        const ripple = (t % 2.4) / 2.4;
        ctx.beginPath();
        ctx.ellipse(0, 151, 24 + ripple * 72, 8 + ripple * 13, 0, 0, Math.PI * 2);
        ctx.stroke();
        for (let i = 0; i < 4; i++) {
          const dx = Math.sin(t * 2 + i * 1.7) * (95 + i * 8);
          const dy = 105 + Math.cos(t * 2.4 + i) * 17;
          ellipse(dx, dy, 3.5, 5.5, "rgba(191,239,244,.72)");
        }
      }
      if (props.action === "drink") {
        ctx.save();
        ctx.translate(92, 98);
        ctx.fillStyle = "rgba(164,222,235,.72)";
        ctx.strokeStyle = "rgba(224,246,250,.9)";
        ctx.lineWidth = 3;
        ctx.beginPath(); ctx.rect(-15, -22, 29, 39); ctx.fill(); ctx.stroke();
        ctx.beginPath(); ctx.ellipse(0, -22, 14, 4, 0, 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
      }
      if (props.action === "eat") {
        ellipse(0, 108 + Math.sin(t * 7) * 3, 12, 10, "#D98B69");
      }

      // One round plush silhouette: no armour, plates, panels or exposed machinery.
      const bodyGradient = ctx.createRadialGradient(-55, -91, 12, 4, 15, 215);
      bodyGradient.addColorStop(0, lightFur);
      bodyGradient.addColorStop(0.72, fur);
      bodyGradient.addColorStop(1, deepFur);
      ellipse(0, 5, 139, 153, bodyGradient);

      // Small, soft fur scallops around the outline.
      for (let i = 0; i < 34; i++) {
        const angle = (Math.PI * 2 * i) / 34;
        const x = Math.cos(angle) * 132;
        const y = 5 + Math.sin(angle) * 146;
        ellipse(x, y, 10 + (i % 3), 12 + (i % 2) * 2, i % 2 ? fur : lightFur);
      }

      // A little top tuft gives Baby ASNO its recognisable silhouette.
      ctx.fillStyle = lightFur;
      ctx.beginPath();
      ctx.moveTo(-29, -126);
      ctx.quadraticCurveTo(-42, -163, -20, -158);
      ctx.quadraticCurveTo(-8, -183, 4, -151);
      ctx.quadraticCurveTo(27, -167, 27, -128);
      ctx.quadraticCurveTo(1, -140, -29, -126);
      ctx.fill();

      // Soft little arms finish in readable paws with three rounded fingers.
      const drawPaw = (side: number, rotation: number) => {
        ctx.save();
        ctx.translate(side * 119, 65);
        ctx.rotate(rotation);
        ellipse(0, 5, 24, 34, deepFur);
        ellipse(-1, 2, 19, 27, lightFur);
        ellipse(-13, -20, 7, 10, lightFur);
        ellipse(0, -25, 7, 11, lightFur);
        ellipse(13, -20, 7, 10, lightFur);
        ellipse(0, 8, 11, 8, "rgba(255,255,255,.13)");
        ctx.restore();
      };
      drawPaw(-1, props.action === "wave" ? 0.42 : ["fly","glide","plane","web"].includes(props.action) ? -0.5 : props.action === "juggle" ? -0.72 : walking ? walkCycle * 0.42 : Math.sin(t * 2) * 0.045);
      drawPaw(1, props.action === "wave" ? -0.95 + wave : ["fly","glide","plane","web"].includes(props.action) ? -0.5 : props.action === "juggle" ? 0.72 : walking ? -walkCycle * 0.42 : Math.sin(t * 2 + 0.7) * 0.045);

      // Rounded feet remain visible under the plush body; sitting spreads them gently.
      for (const side of [-1, 1]) {
        ctx.save();
        ctx.translate(side * (props.action === "sit" ? 61 : 49), props.action === "sit" ? 139 : 132);
        ctx.rotate(walking ? side * walkCycle * 0.48 : props.action === "sit" ? side * 0.12 : 0);
        ellipse(0, 0, 23, 25, deepFur);
        ellipse(side * 1, 19, 37, 21, deepFur);
        ellipse(side * 1, 15, 28, 13, lightFur);
        ellipse(-9, 13, 3.2, 5, "rgba(255,255,255,.2)");
        ellipse(0, 11, 3.2, 5, "rgba(255,255,255,.2)");
        ellipse(9, 13, 3.2, 5, "rgba(255,255,255,.2)");
        ctx.restore();
      }

      // Big, glossy eyes with gentle colour-coded care signals.
      const eyeGlow = props.eyeColour || (props.need === "food" ? "#FFC46A" : props.need === "water" ? "#72DFFF" : "#C7B5FF");
      const eyeY = -13;
      for (const eyeX of [-53, 53]) {
        ellipse(eyeX, eyeY, 29, blinking ? 3 : 34, "rgba(42, 28, 67, .28)");
        if (!blinking) {
          const iris = ctx.createRadialGradient(eyeX - 7, eyeY - 10, 2, eyeX, eyeY, 27);
          iris.addColorStop(0, "#FFFFFF");
          iris.addColorStop(0.16, eyeGlow);
          iris.addColorStop(0.58, "#55418F");
          iris.addColorStop(1, "#211936");
          ellipse(eyeX, eyeY, 23, 28, iris);
          ellipse(eyeX - 7, eyeY - 10, 7, 8, "rgba(255,255,255,.98)");
          ellipse(eyeX + 8, eyeY + 9, 3.5, 4, "rgba(255,255,255,.8)");
        } else {
          ctx.strokeStyle = "#49315E";
          ctx.lineWidth = 5;
          ctx.lineCap = "round";
          ctx.beginPath();
          ctx.moveTo(eyeX - 18, eyeY);
          ctx.quadraticCurveTo(eyeX, eyeY + 8, eyeX + 18, eyeY);
          ctx.stroke();
        }
      }

      // Rosy cheeks, tiny nose and a friendly little smile.
      ellipse(-91, 43, 22, 11, "rgba(255, 151, 190, .34)");
      ellipse(91, 43, 22, 11, "rgba(255, 151, 190, .34)");
      ellipse(0, 42, 10, 7, "#5C3B67");
      ctx.strokeStyle = "#68465F";
      ctx.lineWidth = 4;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(0, 51);
      ctx.quadraticCurveTo(-4, 66, -17, 62);
      ctx.moveTo(0, 51);
      ctx.quadraticCurveTo(4, 66, 17, 62);
      ctx.stroke();

      // Accessories only: legacy selection values are rendered on the head, never as clothing.
      if (props.outfit !== "none") {
        const accessory = props.outfit === "royal" ? "#E9C76D" : props.outfit === "space-explorer" ? "#86D9F2" : props.outfit === "casual" ? "#F0A5C5" : "#C7CBE2";
        if (props.outfit === "royal") {
          // Small floating crown.
          ctx.fillStyle = accessory;
          ctx.beginPath();
          ctx.moveTo(-31, -133); ctx.lineTo(-27, -158); ctx.lineTo(-10, -143);
          ctx.lineTo(0, -165); ctx.lineTo(12, -143); ctx.lineTo(29, -158);
          ctx.lineTo(32, -132); ctx.closePath(); ctx.fill();
          ellipse(0, -132, 32, 7, "#F7DFA0");
        } else {
          // A small decorative headband/gem sits above the eyes.
          ctx.strokeStyle = accessory;
          ctx.lineWidth = 9;
          ctx.lineCap = "round";
          ctx.beginPath(); ctx.arc(0, -111, 53, Math.PI * 1.12, Math.PI * 1.88); ctx.stroke();
          ellipse(0, -161, 9, 10, accessory);
          ellipse(-3, -164, 3, 3, "rgba(255,255,255,.9)");
        }
      }

      // User-selected accessories sit around the existing silhouette without hiding the face.
      if (props.accessory && props.accessory !== "none") {
        ctx.save();
        if (props.accessory === "star") {
          ctx.fillStyle = "#F3D47C";
          ctx.beginPath(); ctx.moveTo(0,-181); ctx.lineTo(7,-166); ctx.lineTo(23,-164); ctx.lineTo(11,-153); ctx.lineTo(14,-137); ctx.lineTo(0,-145); ctx.lineTo(-14,-137); ctx.lineTo(-11,-153); ctx.lineTo(-23,-164); ctx.lineTo(-7,-166); ctx.closePath(); ctx.fill();
        } else if (props.accessory === "bow") {
          ctx.fillStyle = "#E9A8C7";
          ctx.beginPath(); ctx.moveTo(-8,-148); ctx.quadraticCurveTo(-43,-176,-39,-143); ctx.quadraticCurveTo(-24,-128,-8,-148); ctx.moveTo(8,-148); ctx.quadraticCurveTo(43,-176,39,-143); ctx.quadraticCurveTo(24,-128,8,-148); ctx.fill();
          ellipse(0,-148,8,8,"#F5C2D8");
        } else if (props.accessory === "leaf") {
          ctx.fillStyle = "#86C99E";
          ctx.beginPath(); ctx.ellipse(0,-158,10,23,-.55,0,Math.PI*2); ctx.fill();
          ctx.strokeStyle = "#D4F0D9"; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(-8,-143); ctx.lineTo(8,-172); ctx.stroke();
        } else if (props.accessory === "halo") {
          ctx.strokeStyle = "#F1D78C"; ctx.lineWidth = 5; ctx.beginPath(); ctx.ellipse(0,-176,35,9,0,0,Math.PI*2); ctx.stroke();
        } else if (props.accessory === "scarf") {
          ctx.fillStyle = "#B8A5E9"; ctx.beginPath(); ctx.roundRect(-47,91,94,15,8); ctx.fill();
          ctx.beginPath(); ctx.moveTo(28,99); ctx.lineTo(43,128); ctx.lineTo(20,116); ctx.closePath(); ctx.fill();
        }
        ctx.restore();
      }

      // Later forms gain a few delicate sparkles, while retaining the same cute shape.
      if (stageLevel > 0) {
        ctx.fillStyle = stageLevel >= 3 ? "rgba(255,224,151,.9)" : "rgba(221,207,255,.85)";
        const sparkleCount = stageLevel + 1;
        for (let i = 0; i < sparkleCount; i++) {
          const sx = i % 2 === 0 ? -153 - i * 3 : 153 + i * 3;
          const sy = -42 + i * 37;
          ctx.beginPath();
          ctx.moveTo(sx, sy - 8);
          ctx.lineTo(sx + 3, sy - 3);
          ctx.lineTo(sx + 9, sy);
          ctx.lineTo(sx + 3, sy + 3);
          ctx.lineTo(sx, sy + 9);
          ctx.lineTo(sx - 3, sy + 3);
          ctx.lineTo(sx - 9, sy);
          ctx.lineTo(sx - 3, sy - 3);
          ctx.closePath();
          ctx.fill();
        }
      }

      // Props make the activity unmistakable while keeping the original soft character.
      if (props.action === "juggle") {
        for (let i = 0; i < 3; i++) {
          const phase = t * 5 + i * (Math.PI * 2 / 3);
          const bx = Math.sin(phase) * 66;
          const by = -174 - Math.cos(phase) * 28;
          const ball = ["#F6C96B","#A9D9FF","#D8B9FF"][i];
          ellipse(bx, by, 11, 11, ball);
          ellipse(bx - 3, by - 4, 3, 3, "rgba(255,255,255,.9)");
        }
      }
      if (props.action === "plane") {
        const px = Math.sin(t * 3.4) * 76;
        const py = -155 + Math.cos(t * 3.4) * 18;
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(-0.18 + Math.sin(t * 3.4) * 0.12);
        ctx.fillStyle = "#F4F1FF";
        ctx.beginPath();
        ctx.moveTo(-25, 0); ctx.lineTo(27, -8); ctx.lineTo(5, 7); ctx.lineTo(-25, 0);
        ctx.moveTo(-5, 1); ctx.lineTo(4, 18); ctx.lineTo(8, 5); ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
      if (props.action === "web") {
        ctx.save();
        ctx.strokeStyle = "rgba(235,241,255,.88)";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(0, -145);
        ctx.quadraticCurveTo(Math.sin(t * 3) * 24, -190, Math.sin(t * 3.2) * 44, -226);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(Math.sin(t * 3.2) * 44, -226, 8, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
      ctx.restore();
      frame = requestAnimationFrame(draw);
    };

    frame = requestAnimationFrame(draw);
    return () => {
      alive = false;
      cancelAnimationFrame(frame);
    };
  }, []);

  const classes = [
    "asno-creature-3d",
    small ? "is-small" : "",
    "asno-stage-" + stage,
    "asno-action-" + action,
    sleepy ? "is-sleepy" : "",
    outfit !== "none" ? "has-outfit" : ""
  ].filter(Boolean).join(" ");

  return (
    <canvas
      ref={canvasRef}
      className={classes}
      role="img"
      aria-label={`ASNO, a cute fluffy ${stage} companion`}
      style={{ "--asno-render-colour": colour } as CSSProperties}
      width={480}
      height={480}
    />
  );
}
