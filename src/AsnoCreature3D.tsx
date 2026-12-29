import { useEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import * as THREE from "three";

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

type CreatureRig = {
  root: THREE.Group;
  body: THREE.Mesh;
  head: THREE.Mesh;
  ears: THREE.Group[];
  arms: THREE.Group[];
  armTethers: THREE.Mesh[];
  legs: THREE.Group[];
  feet: THREE.Group[];
  eyes: THREE.Group[];
  eyeLids: THREE.Mesh[];
  tail: THREE.Group;
  core: THREE.Mesh;
  coreLight: THREE.PointLight;
  hoverPads: THREE.Group[];
  mouth: THREE.Mesh;
  accessory: THREE.Group;
};

const DEFAULT_MINT = "#BFE9D9";
const VIOLET = "#8C72E8";

function safeColour(value: string, fallback = DEFAULT_MINT) {
  return /^#[0-9a-f]{6}$/i.test(value) ? value : fallback;
}

function material(colour: string, roughness = 0.34, metalness = 0.02) {
  return new THREE.MeshPhysicalMaterial({
    color: colour,
    roughness,
    metalness,
    clearcoat: 0.62,
    clearcoatRoughness: 0.22,
    sheen: 0.35,
    sheenRoughness: 0.5
  });
}

function sphere(
  geometry: THREE.SphereGeometry,
  mat: THREE.Material,
  position: [number, number, number],
  scale: [number, number, number]
) {
  const mesh = new THREE.Mesh(geometry, mat);
  mesh.position.set(...position);
  mesh.scale.set(...scale);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function makeLeafGeometry() {
  const shape = new THREE.Shape();
  shape.moveTo(0, -0.48);
  shape.bezierCurveTo(-0.46, -0.12, -0.42, 0.42, 0, 0.58);
  shape.bezierCurveTo(0.42, 0.42, 0.46, -0.12, 0, -0.48);
  return new THREE.ExtrudeGeometry(shape, { depth: 0.08, bevelEnabled: true, bevelSegments: 3, steps: 1, bevelSize: 0.035, bevelThickness: 0.035, curveSegments: 18 });
}

function makeInnerLeaf() {
  const shape = new THREE.Shape();
  shape.moveTo(0, -0.34);
  shape.bezierCurveTo(-0.27, -0.08, -0.25, 0.31, 0, 0.43);
  shape.bezierCurveTo(0.25, 0.31, 0.27, -0.08, 0, -0.34);
  const geometry = new THREE.ShapeGeometry(shape, 18);
  const positions = geometry.getAttribute("position");
  const colours: number[] = [];
  const mint = new THREE.Color("#A8E7D1");
  const violet = new THREE.Color("#A88BEE");
  for (let i = 0; i < positions.count; i++) {
    const mix = THREE.MathUtils.smoothstep(positions.getY(i), -0.15, 0.43);
    const colour = mint.clone().lerp(violet, mix);
    colours.push(colour.r, colour.g, colour.b);
  }
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colours, 3));
  return geometry;
}

function createRig(colour: string, eyeColour: string) {
  const root = new THREE.Group();
  const bodyMat = material(colour, 0.31);
  const lightMat = material("#E7FFF5", 0.24);
  const violetMat = material(VIOLET, 0.22, 0.08);
  const darkViolet = material("#342653", 0.2);
  const eyeWhite = material("#FFFFFF", 0.12);
  const eyeMat = material(eyeColour, 0.13, 0.04);
  const pawMat = material(colour, 0.36);
  const innerLeafGeo = makeInnerLeaf();
  const outerLeafGeo = makeLeafGeometry();
  const unitSphere = new THREE.SphereGeometry(1, 28, 22);

  const body = sphere(unitSphere, bodyMat, [0, -0.13, 0], [0.86, 1.02, 0.63]);
  root.add(body);

  // Smooth oval head and subtle muzzle create a soft, organic silhouette.
  const head = sphere(unitSphere, bodyMat, [0, 0.77, 0.12], [0.80, 0.75, 0.64]);
  root.add(head);
  root.add(sphere(unitSphere, lightMat, [0, 0.38, 0.57], [0.34, 0.23, 0.19]));

  // Leaf-shaped ears have a mint-to-violet inner gradient and flexible tips.
  const ears: THREE.Group[] = [];
  for (const side of [-1, 1]) {
    const ear = new THREE.Group();
    ear.position.set(side * 0.61, 1.21, 0.03);
    ear.rotation.z = side * -0.28;
    const outer = new THREE.Mesh(outerLeafGeo, bodyMat);
    outer.scale.set(0.84, 1.08, 0.76);
    outer.rotation.z = side * -0.12;
    const inner = new THREE.Mesh(innerLeafGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, side: THREE.DoubleSide }));
    inner.position.set(0, 0.01, 0.085);
    inner.scale.set(0.70, 0.90, 0.76);
    inner.rotation.z = side * -0.12;
    ear.add(outer, inner);
    root.add(ear);
    ears.push(ear);
  }

  // Glossy violet eyes with bright catchlights.
  const eyes: THREE.Group[] = [];
  const eyeLids: THREE.Mesh[] = [];
  for (const side of [-1, 1]) {
    const eye = new THREE.Group();
    eye.position.set(side * 0.33, 0.80, 0.68);
    eye.add(sphere(unitSphere, darkViolet, [0, 0, 0], [0.232, 0.275, 0.115]));
    eye.add(sphere(unitSphere, eyeMat, [0, 0, 0.075], [0.188, 0.228, 0.082]));
    eye.add(sphere(unitSphere, darkViolet, [0, -0.01, 0.135], [0.096, 0.145, 0.038]));
    eye.add(sphere(unitSphere, eyeWhite, [-0.060, 0.095, 0.185], [0.052, 0.061, 0.024]));
    eye.add(sphere(unitSphere, eyeWhite, [0.066, -0.085, 0.18], [0.024, 0.028, 0.015]));
    root.add(eye);
    eyes.push(eye);
    const lid = sphere(unitSphere, bodyMat, [side * 0.33, 1.08, 0.72], [0.235, 0.006, 0.095]);
    root.add(lid);
    eyeLids.push(lid);
  }

  // Small organic mouth and soft cheek details.
  const mouthCurve = new THREE.QuadraticBezierCurve3(
    new THREE.Vector3(-0.115, 0.31, 0.748),
    new THREE.Vector3(0, 0.245, 0.79),
    new THREE.Vector3(0.115, 0.31, 0.748)
  );
  const mouth = new THREE.Mesh(new THREE.TubeGeometry(mouthCurve, 12, 0.018, 6, false), darkViolet);
  root.add(mouth);
  const cheekMat = new THREE.MeshBasicMaterial({ color: "#F3A7C9", transparent: true, opacity: 0.36 });
  root.add(sphere(unitSphere, cheekMat, [-0.49, 0.39, 0.59], [0.12, 0.065, 0.025]));
  root.add(sphere(unitSphere, cheekMat, [0.49, 0.39, 0.59], [0.12, 0.065, 0.025]));

  // The embedded chest core is surrounded by a fine violet ring.
  const core = sphere(unitSphere, new THREE.MeshPhysicalMaterial({ color: "#BCA7FF", emissive: "#7E5BDB", emissiveIntensity: 1.05, roughness: 0.18, metalness: 0.08, clearcoat: 1 }), [0, -0.2, 0.61], [0.19, 0.19, 0.075]);
  root.add(core);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.018, 8, 40), material("#B9A3FF", 0.2, 0.12));
  ring.position.set(0, -0.2, 0.65);
  root.add(ring);
  const coreLight = new THREE.PointLight("#A78BFA", 0.48, 1.8);
  coreLight.position.set(0, -0.2, 0.86);
  root.add(coreLight);

  // Short rounded arms, three soft fingers each, and subtle reconnecting energy tethers.
  const arms: THREE.Group[] = [];
  const armTethers: THREE.Mesh[] = [];
  for (const side of [-1, 1]) {
    const arm = new THREE.Group();
    arm.position.set(side * 0.78, 0.02, 0.08);
    arm.add(sphere(unitSphere, pawMat, [side * 0.05, -0.02, 0], [0.19, 0.27, 0.2]));
    for (let finger = -1; finger <= 1; finger++) {
      arm.add(sphere(unitSphere, pawMat, [side * 0.05 + finger * 0.105, -0.22, 0.08], [0.065, 0.105, 0.075]));
    }
    root.add(arm);
    arms.push(arm);
    const tether = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.25, 8), new THREE.MeshBasicMaterial({ color: "#B7A0FF", transparent: true, opacity: 0.5 }));
    tether.position.set(side * 0.72, 0.02, 0.02);
    root.add(tether);
    armTethers.push(tether);
  }

  // Short legs, rounded feet and three toes on each foot.
  const legs: THREE.Group[] = [];
  const feet: THREE.Group[] = [];
  const hoverPads: THREE.Group[] = [];
  for (const side of [-1, 1]) {
    const leg = new THREE.Group();
    leg.position.set(side * 0.37, -0.91, 0.02);
    leg.add(sphere(unitSphere, bodyMat, [0, -0.13, 0], [0.18, 0.25, 0.18]));
    root.add(leg);
    legs.push(leg);
    const foot = new THREE.Group();
    foot.position.set(side * 0.38, -1.16, 0.18);
    foot.add(sphere(unitSphere, pawMat, [0, 0, 0], [0.25, 0.16, 0.3]));
    for (let toe = -1; toe <= 1; toe++) {
      foot.add(sphere(unitSphere, pawMat, [toe * 0.12, -0.015, 0.22], [0.075, 0.085, 0.13]));
    }
    root.add(foot);
    feet.push(foot);
    const pad = new THREE.Group();
    pad.position.set(side * 0.38, -1.38, 0.18);
    const padMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.23, 0.045, 24), new THREE.MeshBasicMaterial({ color: "#9A7BFA", transparent: true, opacity: 0.0 }));
    padMesh.rotation.x = Math.PI / 2;
    pad.add(padMesh);
    root.add(pad);
    hoverPads.push(pad);
  }

  // A flexible tail with a violet luminous tip.
  const tail = new THREE.Group();
  tail.position.set(0, -0.83, -0.34);
  const tailCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0.08, -0.2, -0.12),
    new THREE.Vector3(0.22, -0.31, -0.17),
    new THREE.Vector3(0.28, -0.48, -0.13)
  ]);
  const tailMesh = new THREE.Mesh(new THREE.TubeGeometry(tailCurve, 24, 0.075, 9, false), bodyMat);
  tail.add(tailMesh);
  tail.add(sphere(unitSphere, violetMat, [0.28, -0.48, -0.13], [0.095, 0.095, 0.095]));
  root.add(tail);

  // Subtle integrated back technology follows the body contour.
  const backCore = sphere(unitSphere, material("#9D8BE6", 0.24, 0.15), [0, 0.04, -0.625], [0.17, 0.25, 0.035]);
  root.add(backCore);
  const backGlow = new THREE.PointLight("#A88CF2", 0.18, 0.9);
  backGlow.position.set(0, 0.06, -0.77);
  root.add(backGlow);

  const accessory = new THREE.Group();
  root.add(accessory);

  return { root, body, head, ears, arms, armTethers, legs, feet, eyes, eyeLids, tail, core, coreLight, hoverPads, mouth, accessory } satisfies CreatureRig;
}

function addAccessory(rig: CreatureRig, kind: string, outfit: string) {
  rig.accessory.traverse(object => {
    if (object instanceof THREE.Mesh) {
      object.geometry.dispose();
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      materials.forEach(item => item.dispose());
    }
  });
  rig.accessory.clear();
  const gold = material("#E9D18E", 0.24, 0.18);
  const pearl = material("#E7F4EF", 0.28, 0.08);

  // Preserve the existing saved outfit choices without covering ASNO's organic silhouette.
  if (outfit === "royal") {
    const crown = new THREE.Group();
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.035, 8, 36), gold);
    band.position.y = 1.42;
    crown.add(band);
    for (let i = -1; i <= 1; i++) {
      const point = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.22, 8), gold);
      point.position.set(i * 0.2, 1.56 - Math.abs(i) * 0.035, 0.03);
      crown.add(point);
    }
    rig.accessory.add(crown);
  } else if (outfit === "space-explorer") {
    const badge = new THREE.Mesh(new THREE.OctahedronGeometry(0.12, 1), material("#8EDCF0", 0.2, 0.12));
    badge.position.set(0.55, -0.42, 0.57);
    rig.accessory.add(badge);
  } else if (outfit === "casual") {
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.025, 7, 40, Math.PI), material("#E9A8C7"));
    band.position.set(0, 1.22, 0.06);
    band.rotation.x = 0.08;
    rig.accessory.add(band);
  } else if (outfit === "futuristic") {
    const detail = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.018, 6, 32), pearl);
    detail.position.set(0, -0.2, 0.69);
    rig.accessory.add(detail);
  }

  if (kind === "halo") {
    const halo = new THREE.Mesh(new THREE.TorusGeometry(0.38, 0.025, 8, 40), gold);
    halo.position.set(0, 1.66, 0.02);
    rig.accessory.add(halo);
  } else if (kind === "star") {
    const star = new THREE.Mesh(new THREE.OctahedronGeometry(0.15, 0), gold);
    star.position.set(0, 1.62, 0.08);
    rig.accessory.add(star);
  } else if (kind === "bow") {
    for (const side of [-1, 1]) {
      const loop = sphere(new THREE.SphereGeometry(1, 16, 12), material("#E9A8C7"), [side * 0.16, 1.49, 0.12], [0.19, 0.12, 0.06]);
      rig.accessory.add(loop);
    }
    rig.accessory.add(sphere(new THREE.SphereGeometry(1, 16, 12), material("#F5C2D8"), [0, 1.49, 0.17], [0.075, 0.075, 0.06]));
  } else if (kind === "leaf") {
    const leaf = new THREE.Mesh(makeLeafGeometry(), material("#86C99E"));
    leaf.position.set(0.05, 1.48, 0.02);
    leaf.scale.set(0.32, 0.42, 0.35);
    rig.accessory.add(leaf);
  } else if (kind === "scarf") {
    const scarf = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.07, 8, 36), material("#B8A5E9"));
    scarf.position.set(0, -0.35, 0.04);
    scarf.rotation.x = Math.PI / 2;
    rig.accessory.add(scarf);
  }
}

export function AsnoCreature3D({
  colour,
  outfit,
  sleepy = false,
  small = false,
  stage = "young",
  action = "idle",
  need = null,
  eyeColour = "#B9A4FF",
  accessory = "none"
}: CreatureProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [webglUnavailable, setWebglUnavailable] = useState(false);
  const propsRef = useRef({ colour, outfit, sleepy, stage, action, need, eyeColour, accessory });
  propsRef.current = { colour, outfit, sleepy, stage, action, need, eyeColour, accessory };

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ alpha: true, antialias: false, powerPreference: "low-power", stencil: false, depth: true });
    } catch {
      host.dataset.renderFallback = "true";
      setWebglUnavailable(true);
      return;
    }

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(31, 1, 0.1, 40);
    camera.position.set(0, 0.05, 6.15);
    camera.lookAt(0, 0.02, 0);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.4));
    renderer.setSize(Math.max(1, host.clientWidth), Math.max(1, host.clientHeight), false);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.setClearColor(0x000000, 0);
    renderer.domElement.className = "asno-creature-canvas";
    renderer.domElement.style.display = "block";
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";
    renderer.domElement.setAttribute("aria-hidden", "true");
    host.appendChild(renderer.domElement);

    scene.add(new THREE.HemisphereLight("#F0FFF9", "#44345E", 2.05));
    const key = new THREE.DirectionalLight("#FFF8EC", 2.25);
    key.position.set(-3.5, 5, 5);
    scene.add(key);
    const fill = new THREE.DirectionalLight("#A99AFF", 1.1);
    fill.position.set(4, 1.5, 3);
    scene.add(fill);
    const rim = new THREE.DirectionalLight("#9DEBD5", 1.2);
    rim.position.set(0, 3, -4);
    scene.add(rim);

    const rig = createRig(safeColour(propsRef.current.colour), safeColour(propsRef.current.eyeColour, "#B9A4FF"));
    rig.root.position.y = -0.02;
    scene.add(rig.root);
    addAccessory(rig, propsRef.current.accessory, propsRef.current.outfit);
    host.dataset.appearance = propsRef.current.accessory + "|" + propsRef.current.outfit;

    const floorGlow = new THREE.Mesh(
      new THREE.CircleGeometry(1.12, 40),
      new THREE.MeshBasicMaterial({ color: "#9BCDBB", transparent: true, opacity: 0.11, depthWrite: false })
    );
    floorGlow.rotation.x = -Math.PI / 2;
    floorGlow.position.set(0, -1.47, 0);
    floorGlow.scale.set(1.25, 0.5, 1);
    scene.add(floorGlow);

    let frame = 0;
    let alive = true;
    let visible = true;
    let lastRender = 0;
    const clock = new THREE.Clock();
    const resize = () => {
      if (!host.clientWidth || !host.clientHeight) return;
      camera.aspect = host.clientWidth / host.clientHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(host.clientWidth, host.clientHeight, false);
    };
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(resize) : null;
    observer?.observe(host);
    window.addEventListener("resize", resize);
    const intersection = typeof IntersectionObserver !== "undefined"
      ? new IntersectionObserver(entries => { visible = Boolean(entries[0]?.isIntersecting); })
      : null;
    intersection?.observe(host);

    const render = (now: number) => {
      if (!alive) return;
      frame = requestAnimationFrame(render);
      if (!visible || document.hidden || now - lastRender < 32) return;
      lastRender = now;
      const p = propsRef.current;
      const t = clock.getElapsedTime();
      const flying = ["fly", "glide", "plane", "web", "cruise", "playful-flight", "expressive-flight"].includes(p.action);
      const resting = p.sleepy || p.action === "sleep";
      const excited = ["celebrate", "wave", "bounce", "juggle", "playful-flight"].includes(p.action);
      const bob = resting ? Math.sin(t * 1.2) * 0.018 : Math.sin(t * (flying ? 2.8 : 2.05)) * (flying ? 0.11 : 0.045);
      rig.root.position.y = bob + (flying ? 0.17 : 0);
      rig.root.rotation.y = p.action === "spin" ? Math.sin(t * 2.2) * 0.6 : Math.sin(t * 0.42) * 0.045;
      rig.root.rotation.z = p.action === "nod" ? Math.sin(t * 7) * 0.08 : flying ? Math.sin(t * 2.1) * 0.045 : 0;
      rig.head.rotation.z = p.action === "curious" ? Math.sin(t * 1.8) * 0.12 : p.action === "thinking" ? -0.09 : p.action === "playful" ? Math.sin(t * 3) * 0.08 : Math.sin(t * 0.8) * 0.018;
      rig.ears.forEach((ear, index) => {
        const side = index === 0 ? -1 : 1;
        ear.rotation.z = side * (-0.28 + Math.sin(t * 1.65 + index) * 0.06 + (excited ? Math.sin(t * 7.5) * 0.13 : 0));
        ear.rotation.x = Math.sin(t * 1.25 + index) * 0.045;
      });
      const surprised = p.action === "surprised";
      const blink = resting ? 0.06 : (Math.sin(t * 1.7) > 0.985 || (t % 4.1) < 0.12 ? 0.08 : surprised ? 1.16 : 1);
      rig.eyes.forEach((eye, index) => {
        eye.scale.y = blink;
        rig.eyeLids[index].position.y = blink < 0.2 ? 0.79 : 1.03;
        rig.eyeLids[index].scale.y = blink < 0.2 ? 0.07 : 0.006;
      });
      rig.arms.forEach((arm, index) => {
        const side = index === 0 ? -1 : 1;
        const detach = flying ? 0.13 + Math.sin(t * 2.6 + index) * 0.035 : 0;
        arm.position.x = side * (0.78 + detach);
        arm.position.y = (p.action === "wave" && index === 1 ? 0.25 + Math.sin(t * 8) * 0.12 : Math.sin(t * 1.8 + index) * 0.018) + (flying ? 0.08 : 0);
        arm.rotation.z = p.action === "wave" && index === 1 ? -0.7 + Math.sin(t * 8) * 0.18 : flying ? -side * 0.45 : Math.sin(t * 2 + index) * 0.035;
        rig.armTethers[index].visible = flying;
        rig.armTethers[index].scale.y = flying ? 0.55 : 1;
        rig.armTethers[index].position.x = side * (0.72 + detach * 0.4);
      });
      rig.legs.forEach((leg, index) => {
        const side = index === 0 ? -1 : 1;
        leg.rotation.x = flying ? Math.sin(t * 3 + index) * 0.2 : p.action === "walk" ? Math.sin(t * 7 + index * Math.PI) * 0.42 : 0;
        leg.rotation.z = side * (p.action === "sit" ? 0.3 : 0);
        rig.feet[index].rotation.x = flying ? -0.25 : p.action === "walk" ? Math.sin(t * 7 + index * Math.PI) * 0.34 : 0;
        rig.hoverPads[index].children[0].visible = flying;
        (rig.hoverPads[index].children[0] as THREE.Mesh).material && (((rig.hoverPads[index].children[0] as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = flying ? 0.72 : 0);
      });
      rig.tail.rotation.x = Math.sin(t * 2.1) * 0.12;
      rig.tail.rotation.y = Math.sin(t * 2.7) * 0.2;
      rig.tail.rotation.z = Math.sin(t * 3.5) * (excited ? 0.5 : 0.24);
      const corePulse = 1 + (excited ? 0.12 : 0.035) * (0.5 + Math.sin(t * 3.2) * 0.5);
      rig.core.scale.set(0.19 * corePulse, 0.19 * corePulse, 0.075 * corePulse);
      rig.coreLight.intensity = excited ? 1.1 : resting ? 0.16 : 0.48;
      rig.coreLight.distance = excited ? 2.2 : 1.6;
      rig.mouth.scale.set(1, surprised ? 1.75 : resting ? 0.72 : 1, 1);
      rig.accessory.rotation.y = Math.sin(t * 1.2) * 0.06;

      const desiredBody = safeColour(p.colour);
      const desiredEye = safeColour(p.eyeColour, "#B9A4FF");
      (rig.body.material as THREE.MeshPhysicalMaterial).color.set(desiredBody);
      (rig.head.material as THREE.MeshPhysicalMaterial).color.set(desiredBody);
      rig.arms.forEach(arm => arm.children.forEach(child => {
        if (child instanceof THREE.Mesh && child.material instanceof THREE.MeshPhysicalMaterial) child.material.color.set(desiredBody);
      }));
      rig.legs.forEach(leg => leg.children.forEach(child => {
        if (child instanceof THREE.Mesh && child.material instanceof THREE.MeshPhysicalMaterial) child.material.color.set(desiredBody);
      }));
      rig.feet.forEach(foot => foot.children.forEach(child => {
        if (child instanceof THREE.Mesh && child.material instanceof THREE.MeshPhysicalMaterial) child.material.color.set(desiredBody);
      }));
      rig.eyes.forEach(eye => {
        const iris = eye.children[1] as THREE.Mesh;
        (iris.material as THREE.MeshPhysicalMaterial).color.set(desiredEye);
      });
      const appearanceKey = p.accessory + "|" + p.outfit;
      if (appearanceKey !== (host.dataset.appearance || "")) {
        addAccessory(rig, p.accessory, p.outfit);
        host.dataset.appearance = appearanceKey;
      }
      renderer.render(scene, camera);
    };
    frame = requestAnimationFrame(render);

    return () => {
      alive = false;
      cancelAnimationFrame(frame);
      observer?.disconnect();
      intersection?.disconnect();
      window.removeEventListener("resize", resize);
      scene.traverse(object => {
        if (object instanceof THREE.Mesh) {
          object.geometry.dispose();
          const mats = Array.isArray(object.material) ? object.material : [object.material];
          mats.forEach(mat => mat.dispose());
        }
      });
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, []);

  const classes = [
    "asno-creature-3d",
    small ? "is-small" : "",
    "asno-stage-" + stage,
    "asno-action-" + action,
    sleepy ? "is-sleepy" : "",
    outfit !== "none" ? "has-outfit" : "",
    "outfit-" + outfit
  ].filter(Boolean).join(" ");

  return (
    <div
      ref={hostRef}
      className={classes}
      role="img"
      aria-label={`ASNO, a fully 3D organic creature with expressive violet eyes`}
      data-render-fallback="false"
      style={{ "--asno-render-colour": colour } as CSSProperties}
    >
      {webglUnavailable && (
        <svg className="asno-creature-fallback" viewBox="0 0 240 240" role="presentation" style={{ width: "100%", height: "100%", display: "block" }}>
          <defs>
            <radialGradient id="asnoFallbackPearl" cx="35%" cy="25%"><stop offset="0%" stopColor="#F1FFF9" /><stop offset="58%" stopColor="var(--asno-render-colour)" /><stop offset="100%" stopColor="#6BAF9B" /></radialGradient>
            <linearGradient id="asnoFallbackEar" x1="0" y1="1" x2="0" y2="0"><stop offset="0%" stopColor="#A7E7D0" /><stop offset="100%" stopColor="#9A7CEB" /></linearGradient>
          </defs>
          <ellipse cx="120" cy="218" rx="53" ry="8" fill="#080D20" opacity=".2" />
          <path d="M75 77 C43 45 55 13 91 37 L112 78 Z" fill="var(--asno-render-colour)" />
          <path d="M165 77 C197 45 185 13 149 37 L128 78 Z" fill="var(--asno-render-colour)" />
          <path d="M77 68 C57 43 67 29 92 46 L108 76 Z M163 68 C183 43 173 29 148 46 L132 76 Z" fill="url(#asnoFallbackEar)" />
          <path d="M56 121 C55 83 78 68 120 70 C162 68 185 83 184 121 C186 171 161 201 120 203 C79 201 54 171 56 121Z" fill="url(#asnoFallbackPearl)" />
          <ellipse cx="91" cy="117" rx="17" ry="21" fill="#8D70E7" /><ellipse cx="149" cy="117" rx="17" ry="21" fill="#8D70E7" />
          <circle cx="85" cy="109" r="6" fill="#FFF" /><circle cx="143" cy="109" r="6" fill="#FFF" />
          <path d="M111 150 Q120 158 129 150" fill="none" stroke="#513A67" strokeWidth="3" strokeLinecap="round" />
          <circle cx="120" cy="177" r="12" fill="#A98AF3" stroke="#D9CBFF" strokeWidth="3" />
          <path d="M60 140 Q40 157 52 175 M180 140 Q200 157 188 175" fill="none" stroke="var(--asno-render-colour)" strokeWidth="13" strokeLinecap="round" />
          <path d="M95 196 Q89 215 102 215 M145 196 Q151 215 138 215" fill="none" stroke="var(--asno-render-colour)" strokeWidth="14" strokeLinecap="round" />
          <path d="M171 177 Q202 184 196 204" fill="none" stroke="var(--asno-render-colour)" strokeWidth="8" strokeLinecap="round" />
          <circle cx="196" cy="204" r="5" fill="#A98AF3" />
        </svg>
      )}
    </div>
  );
}
