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
  need = null
}: CreatureProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const propsRef = useRef({ colour, outfit, sleepy, stage, action, need });
  propsRef.current = { colour, outfit, sleepy, stage, action, need };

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
      const blinking = phase < 0.13;
      const bob = Math.sin(t * 2.1) * 5;
      const wave = props.action === "wave" ? Math.sin(t * 10) * 0.55 : 0;
      const jumping = props.action === "jump" ? Math.max(0, Math.sin((t % 1.45) * Math.PI / 1.45)) * 28 : 0;
      const flying = props.action === "fly" ? Math.sin(t * 2.8) * 18 - 13 : 0;
      const nod = props.action === "nod" ? Math.sin(t * 9) * 0.055 : 0;
      const sitting = props.action === "sit" ? 9 : 0;
      const standing = props.action === "stand" ? -7 : 0;
      const turning = props.action === "spin" ? Math.max(0.12, Math.abs(Math.cos(t * 2.8))) : 1;
      const sleepyScale = props.sleepy ? 0.985 : 1;
      const centerY = 246 + bob - jumping + flying + sitting + standing;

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

      // Tiny ears and soft ear interiors.
      ctx.save();
      ctx.rotate(-0.18);
      ellipse(-91, -103, 43, 48, deepFur);
      ellipse(-91, -105, 31, 36, lightFur);
      ellipse(-91, -104, 17, 23, "rgba(244, 174, 205, .72)");
      ctx.restore();
      ctx.save();
      ctx.rotate(0.18);
      ellipse(91, -103, 43, 48, deepFur);
      ellipse(91, -105, 31, 36, lightFur);
      ellipse(91, -104, 17, 23, "rgba(244, 174, 205, .72)");
      ctx.restore();

      // One round plush silhouette: no armour, plates, panels or exposed machinery.
      const bodyGradient = ctx.createRadialGradient(185, -91, 12, 244, 15, 215);
      bodyGradient.addColorStop(0, lightFur);
      bodyGradient.addColorStop(0.72, fur);
      bodyGradient.addColorStop(1, deepFur);
      ellipse(240, 5, 139, 153, bodyGradient);

      // Small, soft fur scallops around the outline.
      for (let i = 0; i < 34; i++) {
        const angle = (Math.PI * 2 * i) / 34;
        const x = 240 + Math.cos(angle) * 132;
        const y = 5 + Math.sin(angle) * 146;
        ellipse(x, y, 10 + (i % 3), 12 + (i % 2) * 2, i % 2 ? fur : lightFur);
      }

      // A little top tuft gives Baby ASNO its recognisable silhouette.
      ctx.fillStyle = lightFur;
      ctx.beginPath();
      ctx.moveTo(211, -126);
      ctx.quadraticCurveTo(198, -163, 220, -158);
      ctx.quadraticCurveTo(232, -183, 244, -151);
      ctx.quadraticCurveTo(267, -167, 267, -128);
      ctx.quadraticCurveTo(241, -140, 211, -126);
      ctx.fill();

      // Tiny paws; one lifts naturally during the wave gesture.
      ellipse(-125, 70, 29, 38, deepFur);
      ctx.save();
      ctx.translate(125, 69);
      ctx.rotate(props.action === "wave" ? -0.95 + wave : props.action === "fly" ? -0.45 : 0.22);
      ellipse(0, 0, 28, 37, deepFur);
      ellipse(0, 0, 22, 30, lightFur);
      ctx.restore();
      ellipse(-50, 139, 39, 22, deepFur);
      ellipse(50, 139, 39, 22, deepFur);
      ellipse(-50, 136, 29, 14, lightFur);
      ellipse(50, 136, 29, 14, lightFur);

      // Big, glossy eyes with gentle colour-coded care signals.
      const eyeGlow = props.need === "food" ? "#FFC46A" : props.need === "water" ? "#72DFFF" : "#C7B5FF";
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

      // Optional outfit choices become a tiny soft neck accessory, never a suit.
      if (props.outfit !== "none") {
        const accessory = props.outfit === "royal" ? "#E9C76D" : props.outfit === "space-explorer" ? "#86D9F2" : props.outfit === "casual" ? "#F0A5C5" : "#C7CBE2";
        ctx.fillStyle = accessory;
        ctx.beginPath();
        ctx.moveTo(-38, 91);
        ctx.quadraticCurveTo(0, 110, 38, 91);
        ctx.lineTo(25, 112);
        ctx.quadraticCurveTo(0, 124, -25, 112);
        ctx.closePath();
        ctx.fill();
        ellipse(0, 108, 8, 8, "#FFF0C6");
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
