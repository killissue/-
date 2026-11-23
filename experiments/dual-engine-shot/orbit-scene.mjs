import * as THREE from "/three/three.module.js";

const width = 1920;
const height = 1080;
const canvas = document.querySelector("canvas");
const renderer = new THREE.WebGLRenderer({ canvas, alpha: false, antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(1);
renderer.setSize(width, height, false);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
const scene = new THREE.Scene();
scene.background = new THREE.Color("#0b1525");
const camera = new THREE.PerspectiveCamera(35, width / height, 0.1, 80);
camera.position.set(0, 0.12, 8.8);
camera.lookAt(0, 0.12, 0);

const rig = new THREE.Group();
rig.position.set(1.8, 0.45, 0);
scene.add(rig);
const planet = new THREE.Group();
rig.add(planet);
planet.add(new THREE.Mesh(new THREE.SphereGeometry(1.34, 64, 48),
  new THREE.MeshStandardMaterial({ color: "#347787", roughness: 0.52, metalness: 0.27 })));

const lineMaterial = new THREE.LineBasicMaterial({ color: "#7cdce5", transparent: true, opacity: 0.49 });
function circle(points, material, parent = planet) {
  parent.add(new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(points), material));
}
const angles = Array.from({ length: 96 }, (_, i) => i * Math.PI / 48);
for (const latitude of [-60, -30, 0, 30, 60]) {
  const angle = latitude * Math.PI / 180;
  const radius = 1.349 * Math.cos(angle);
  circle(angles.map(a => new THREE.Vector3(radius * Math.cos(a), 1.349 * Math.sin(angle), radius * Math.sin(a))), lineMaterial);
}
for (let i = 0; i < 8; i++) {
  const longitude = i * Math.PI / 8;
  circle(angles.map(a => new THREE.Vector3(
    1.349 * Math.cos(a) * Math.cos(longitude), 1.349 * Math.sin(a), 1.349 * Math.cos(a) * Math.sin(longitude),
  )), lineMaterial);
}
const marker = new THREE.Mesh(new THREE.SphereGeometry(0.064, 24, 16), new THREE.MeshBasicMaterial({ color: "#ffc594" }));
marker.position.set(0.73, 0.54, 1.013);
planet.add(marker);

const ring = new THREE.Group();
ring.rotation.set(1.14, 0.08, -0.36);
rig.add(ring);
circle(angles.map(a => new THREE.Vector3(Math.cos(a) * 1.93, Math.sin(a) * 1.93, 0)),
  new THREE.LineBasicMaterial({ color: "#589cba", transparent: true, opacity: 0.7 }), ring);
const satellite = new THREE.Mesh(new THREE.SphereGeometry(0.045, 20, 12), new THREE.MeshBasicMaterial({ color: "#f0b687" }));
ring.add(satellite);

const stars = [];
for (let i = 1; i <= 142; i++) {
  stars.push(new THREE.Vector3(Math.sin(i * 129.3) * 8.5, Math.cos(i * 7.261) * 5, -3 - (i % 6) / 8));
}
scene.add(new THREE.Points(new THREE.BufferGeometry().setFromPoints(stars),
  new THREE.PointsMaterial({ color: "#5f91a9", size: 0.014, transparent: true, opacity: 0.6 })));
scene.add(new THREE.HemisphereLight("#b9e4ff", "#24446a", 1.4));
const key = new THREE.DirectionalLight("#b5f1ff", 3.1);
key.position.set(-2.8, 4, 4.6);
scene.add(key);
const rim = new THREE.DirectionalLight("#5387f4", 2.5);
rim.position.set(5, -1, -3);
scene.add(rim);

globalThis.drawOrbitFrame = (frame) => {
  if (!Number.isInteger(frame) || frame < 0 || frame >= 150) throw new Error("Frame out of range");
  const t = frame / 149;
  planet.rotation.set(0.18, -0.43 + 1.95 * t, -0.23);
  ring.rotation.z = -0.36 + 0.22 * t;
  const angle = 6.8 * t + 0.7;
  satellite.position.set(Math.cos(angle) * 1.93, Math.sin(angle) * 1.93, 0);
  rig.scale.setScalar(0.91 + 0.10 * t);
  renderer.render(scene, camera);
  return canvas.toDataURL("image/png").split(",")[1];
};
