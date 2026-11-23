import * as THREE from "/three/three.module.js";

const width = globalThis.directorRender?.width ?? 1920;
const height = globalThis.directorRender?.height ?? 1080;
const ribbonSettings = globalThis.directorRender?.ribbon ?? { amplitude: 1, speed: 1, twist: 1 };
const tau = Math.PI * 2;
const canvas = document.querySelector("canvas");
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, preserveDrawingBuffer: true });
renderer.setSize(width, height, false);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.14;

const camera = new THREE.PerspectiveCamera(31, width / height, 0.1, 100);
camera.position.set(0, 3.3, 10.8);
camera.lookAt(0, 1.65, 0);

function studioBackground(stops) {
  const surface = document.createElement("canvas");
  surface.width = width;
  surface.height = height;
  const context = surface.getContext("2d");
  const glow = context.createRadialGradient(1300, 620, 40, 1300, 620, 1410);
  stops.forEach(([at, color]) => glow.addColorStop(at, color));
  context.fillStyle = glow;
  context.fillRect(0, 0, width, height);
  const texture = new THREE.CanvasTexture(surface);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function studio(colors, rim) {
  const scene = new THREE.Scene();
  scene.background = studioBackground(colors);
  scene.add(new THREE.HemisphereLight(0xd7ebff, rim, 1.42));
  const lights = [
    [0xffeddb, 3.6, -3, 7, 5],
    [rim, 5.4, 4, 4, -4],
    [0xaacbff, 1.9, 7, 2, 6],
  ];
  for (const [color, intensity, x, y, z] of lights) {
    const light = new THREE.DirectionalLight(color, intensity);
    light.position.set(x, y, z);
    scene.add(light);
  }
  return scene;
}

function contactShadow(scene, x, z, rx, rz, opacity) {
  const surface = document.createElement("canvas");
  surface.width = surface.height = 256;
  const context = surface.getContext("2d");
  const fade = context.createRadialGradient(128, 128, 0, 128, 128, 126);
  fade.addColorStop(0, "rgba(0, 0, 0, .97)");
  fade.addColorStop(.35, "rgba(0, 0, 0, .70)");
  fade.addColorStop(.68, "rgba(0, 0, 0, .23)");
  fade.addColorStop(1, "rgba(0, 0, 0, 0)");
  context.fillStyle = fade;
  context.fillRect(0, 0, 256, 256);
  const material = new THREE.MeshBasicMaterial({
    map: new THREE.CanvasTexture(surface), transparent: true, opacity, depthWrite: false,
  });
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.set(x, 0.004, z);
  shadow.scale.set(rx, rz, 1);
  scene.add(shadow);
  return shadow;
}

const jelly = studio([[0, "#4a2915"], [.48, "#251614"], [1, "#0e1016"]], 0xff8b38);
const jellyX = 2.06;
const jellyShadow = contactShadow(jelly, jellyX, 0, 2.14, 1.65, .9);
const jellyProfile = new THREE.SplineCurve([
  [0, 0], [.65, 0], [.92, .025], [1.08, .16], [1.17, .54],
  [1.15, .89], [1.03, 1.23], [.82, 1.45], [.47, 1.54], [0, 1.56],
].map(([x, y]) => new THREE.Vector2(x, y))).getPoints(72);
const jellyGeometry = new THREE.LatheGeometry(jellyProfile, 100);
const jellyRest = jellyGeometry.attributes.position.array.slice();
const jellyColors = [];
const honey = new THREE.Color(0xffb249);
const caramel = new THREE.Color(0xbc380c);
const color = new THREE.Color();
for (let i = 0; i < jellyRest.length; i += 3) {
  color.copy(caramel).lerp(honey, Math.pow(THREE.MathUtils.clamp(jellyRest[i + 1] / 1.56, 0, 1), .68));
  jellyColors.push(color.r, color.g, color.b);
}
jellyGeometry.setAttribute("color", new THREE.Float32BufferAttribute(jellyColors, 3));
const gel = new THREE.Mesh(jellyGeometry, new THREE.MeshPhysicalMaterial({
  roughness: .24, clearcoat: 1, clearcoatRoughness: .18, transmission: .18,
  thickness: 1.15, ior: 1.39, attenuationColor: new THREE.Color(0xff7c20), attenuationDistance: 1.65,
  vertexColors: true,
}));
gel.frustumCulled = false;
jelly.add(gel);

// Frame, height above the floor, and vertical stretch. Impacts have closer keys than flight.
const bounce = [
  [0, 2.16, 1], [7, 2.16, 1], [15, 1.73, 1.05], [22, .69, 1.13], [25, 0, 1.12],
  [29, 0, .45], [33, 0, .61], [37, .10, 1.21], [44, .59, 1.08], [50, .66, .94],
  [56, .40, 1.07], [61, 0, 1.09], [65, 0, .72], [70, 0, 1.12], [75, 0, .93],
  [81, 0, 1.04], [89, 0, 1],
];

function moveJelly(frame) {
  const key = bounce.findIndex(([at]) => at >= frame);
  const [from, lift, stretch] = bounce[Math.max(0, key - 1)];
  const [to, nextLift, nextStretch] = bounce[key];
  const t = to === from ? 0 : (frame - from) / (to - from);
  const ease = t * t * (3 - 2 * t);
  const y = THREE.MathUtils.lerp(lift, nextLift, t);
  const scale = THREE.MathUtils.lerp(stretch, nextStretch, ease);
  const wobble = frame < 25 ? 0 : .21 * Math.exp(-(frame - 25) / 29) * Math.sin((frame - 25) * .46);
  const positions = jellyGeometry.attributes.position;
  for (let i = 0; i < positions.count; i++) {
    const [x, restY, z] = jellyRest.subarray(i * 3, i * 3 + 3);
    const bend = wobble * restY * restY;
    positions.setXYZ(i, x / Math.sqrt(scale) + bend, restY * scale, z / Math.sqrt(scale));
  }
  positions.needsUpdate = true;
  jellyGeometry.computeVertexNormals();
  gel.position.set(jellyX, y + .028, 0);
  jellyShadow.scale.set(1.84 + .28 * (y + 1 / scale), 1.32 + .27 * y, 1);
  jellyShadow.material.opacity = .93 / (1 + .75 * y);
}

const tentacle = studio([[0, "#154240"], [.48, "#132322"], [1, "#0b1015"]], 0x62ffe4);
const root = new THREE.Vector3(.91, .23, .20);
contactShadow(tentacle, root.x, root.z, 1.63, 1.25, .79);
const base = new THREE.Mesh(new THREE.CylinderGeometry(.56, .7, .21, 64), new THREE.MeshPhysicalMaterial({
  color: 0x123139, metalness: .44, roughness: .3,
}));
base.position.copy(root).y = .105;
tentacle.add(base);
const segments = 84;
const sides = 24;
const centerline = Array.from({ length: segments + 1 }, () => new THREE.Vector3());
const flow = new THREE.Vector3();
const across = new THREE.Vector3();
const forward = new THREE.Vector3();
const yAxis = new THREE.Vector3(0, 1, 0);
const zAxis = new THREE.Vector3(0, 0, 1);
const point = new THREE.Vector3();

function meshGrid(rows, columns, tintAt, wrap = false) {
  const geometry = new THREE.BufferGeometry();
  const vertices = new Float32Array((rows + 1) * (columns + 1) * 3);
  const colors = new Float32Array(vertices.length);
  const indices = [];
  for (let row = 0; row <= rows; row++) {
    for (let column = 0; column <= columns; column++) {
      const index = row * (columns + 1) + column;
      tintAt(row / rows, column / columns).toArray(colors, index * 3);
      if (row === rows || column === columns) continue;
      const right = index + 1;
      const next = index + columns + 1;
      if (wrap) indices.push(index, right, next, right, next + 1, next);
      else indices.push(index, next, right, right, next, next + 1);
    }
  }
  geometry.setIndex(indices);
  geometry.setAttribute("position", new THREE.BufferAttribute(vertices, 3).setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  return geometry;
}

const tentacleDark = new THREE.Color(0x0b6b65);
const tentacleLight = new THREE.Color(0x3fd9be);
const tube = meshGrid(segments, sides, (s, around) =>
  color.copy(tentacleDark).lerp(tentacleLight, .20 + .34 * s + .31 * Math.sin(Math.PI * around) ** 2), true);
const tentacleMesh = new THREE.Mesh(tube, new THREE.MeshPhysicalMaterial({
  vertexColors: true, roughness: .3, clearcoat: .82, clearcoatRoughness: .23,
  side: THREE.DoubleSide,
}));
tentacleMesh.frustumCulled = false;
tentacle.add(tentacleMesh);

const ringGeometry = new THREE.TorusGeometry(1, .23, 9, 20);
const padGeometry = new THREE.CircleGeometry(.83, 24);
const ringMaterial = new THREE.MeshPhysicalMaterial({ color: 0xa2edd3, roughness: .32, clearcoat: .65 });
const padMaterial = new THREE.MeshStandardMaterial({ color: 0x1f8f7c, roughness: .49 });
const cups = Array.from({ length: 16 }, (_, index) => {
  const cup = new THREE.Group();
  cup.add(new THREE.Mesh(ringGeometry, ringMaterial), new THREE.Mesh(padGeometry, padMaterial));
  tentacle.add(cup);
  return { cup, ring: 8 + 4 * index, angle: index % 2 ? .97 : 2.11 };
});
const tubeRadius = s => .37 * (1 - s) ** .79 + .011;

function orientRing(index) {
  flow.subVectors(centerline[Math.min(segments, index + 1)], centerline[Math.max(0, index - 1)]).normalize();
  across.crossVectors(flow, zAxis).normalize();
  forward.crossVectors(across, flow).normalize();
}

function moveTentacle(frame) {
  centerline[0].copy(root);
  for (let ring = 1; ring <= segments; ring++) {
    const s = (ring - .5) / segments;
    const pulse = Math.sin(tau * (frame / 89 - .49 * s) - .7);
    const angle = .20 + 1.82 * s ** 1.85 + 1.12 * s ** .95 * pulse;
    flow.set(Math.sin(angle), Math.cos(angle), .28 * s * Math.sin(tau * (frame / 89 - .67 * s))).normalize();
    centerline[ring].copy(centerline[ring - 1]).addScaledVector(flow, 4.15 / segments);
  }
  const positions = tube.attributes.position;
  for (let ring = 0; ring <= segments; ring++) {
    const radius = tubeRadius(ring / segments);
    orientRing(ring);
    for (let side = 0; side <= sides; side++) {
      const angle = tau * (side % sides) / sides;
      point.copy(centerline[ring]).addScaledVector(across, radius * Math.cos(angle))
        .addScaledVector(forward, radius * Math.sin(angle));
      positions.setXYZ(ring * (sides + 1) + side, point.x, point.y, point.z);
    }
  }
  positions.needsUpdate = true;
  tube.computeVertexNormals();
  const normal = tube.attributes.normal;
  for (let ring = 0; ring <= segments; ring++) {
    const start = ring * (sides + 1);
    const end = start + sides;
    point.fromBufferAttribute(normal, start).add(flow.fromBufferAttribute(normal, end)).normalize();
    normal.setXYZ(start, point.x, point.y, point.z);
    normal.setXYZ(end, point.x, point.y, point.z);
  }
  for (const { cup, ring, angle } of cups) {
    const radius = tubeRadius(ring / segments);
    orientRing(ring);
    point.copy(across).multiplyScalar(Math.cos(angle)).addScaledVector(forward, Math.sin(angle));
    cup.position.copy(centerline[ring]).addScaledVector(point, radius * 1.003);
    cup.quaternion.setFromUnitVectors(zAxis, point);
    cup.scale.setScalar(radius * .41);
  }
}

const ribbon = studio([[0, "#542746"], [.49, "#2a1830"], [1, "#10101c"]], 0xff77b0);
contactShadow(ribbon, 2.24, 0, 3.1, 1.6, .48);
const ribbonPink = new THREE.Color(0xbe2665);
const ribbonEdge = new THREE.Color(0xffb796);
const strip = meshGrid(140, 24, (s, w) => {
  const edge = Math.abs(2 * w - 1) ** 12;
  return color.copy(ribbonPink).lerp(ribbonEdge, .08 + .40 * w * w + .46 * edge + .025 * Math.sin(s * tau));
});
const silk = new THREE.Mesh(strip, new THREE.MeshPhysicalMaterial({
  vertexColors: true, side: THREE.DoubleSide, roughness: .31, metalness: .14,
  sheen: .84, sheenColor: new THREE.Color(0xffebb9), sheenRoughness: .5,
  clearcoat: .21,
}));
silk.frustumCulled = false;
ribbon.add(silk);
const prior = new THREE.Vector3();
const next = new THREE.Vector3();

function ribbonCenter(target, s, phase) {
  const wave = tau * (1.22 * s - phase);
  return target.set(
    -.27 + 4.82 * s,
    1.53 + .49 * s + (.38 + .52 * s) * ribbonSettings.amplitude * Math.sin(wave),
    (.24 + .52 * s) * Math.cos(wave + .5),
  );
}

function moveRibbon(frame) {
  const phase = frame / 70 * ribbonSettings.speed;
  const positions = strip.attributes.position;
  for (let row = 0; row <= 140; row++) {
    const s = row / 140;
    ribbonCenter(point, s, phase);
    flow.subVectors(ribbonCenter(next, s + .001, phase), ribbonCenter(prior, s - .001, phase)).normalize();
    const twist = (.86 * Math.sin(tau * (1.08 * s - phase) + .91) + .69 * s) * ribbonSettings.twist;
    across.copy(yAxis).addScaledVector(flow, -flow.dot(yAxis)).normalize().applyAxisAngle(flow, twist);
    forward.crossVectors(flow, across);
    for (let column = 0; column <= 24; column++) {
      const w = column / 24 * 2 - 1;
      const widthAt = .34 + .22 * Math.sin(Math.PI * s) + .035 * s;
      const curl = .085 * w * w * Math.sin(tau * (1.22 * s - phase));
      next.copy(point).addScaledVector(across, w * widthAt).addScaledVector(forward, curl);
      positions.setXYZ(row * 25 + column, next.x, next.y, next.z);
    }
  }
  positions.needsUpdate = true;
  strip.computeVertexNormals();
}

const shots = [[jelly, moveJelly], [tentacle, moveTentacle], [ribbon, moveRibbon]];
globalThis.drawFlexibleFrame = frame => {
  const [scene, pose] = shots[Math.floor(frame / 90)];
  pose(frame % 90);
  renderer.render(scene, camera);
  return canvas.toDataURL("image/png").split(",")[1];
};
