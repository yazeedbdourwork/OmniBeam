import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { PLYLoader } from 'three/examples/jsm/loaders/PLYLoader.js';
import { ThreeMFLoader } from 'three/examples/jsm/loaders/3MFLoader.js';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';

const EXT = /\.(stl|obj|glb|gltf|ply|3mf|fbx)$/i;
const isModel = (name) => EXT.test(String(name || ''));
const extOf = (name) => (EXT.exec(String(name || '')) || [])[1]?.toLowerCase() || '';

async function parse(blob, name) {
  const ext = extOf(name);
  const buf = await blob.arrayBuffer();
  const material = () => new THREE.MeshStandardMaterial({ color: 0x8fa8c8, metalness: 0.1, roughness: 0.6, flatShading: false, side: THREE.DoubleSide });
  if (ext === 'stl' || ext === 'ply') {
    const geo = ext === 'stl' ? new STLLoader().parse(buf) : new PLYLoader().parse(buf);
    if (!geo.attributes.normal) geo.computeVertexNormals();
    const m = material();
    if (geo.attributes.color) { m.vertexColors = true; m.color.set(0xffffff); }
    if (ext === 'ply' && !geo.index && geo.attributes.position.count && !geo.attributes.normal) return new THREE.Points(geo, new THREE.PointsMaterial({ size: 0.01, vertexColors: !!geo.attributes.color }));
    return new THREE.Mesh(geo, m);
  }
  if (ext === 'obj') {
    const obj = new OBJLoader().parse(new TextDecoder().decode(buf));
    obj.traverse((o) => { if (o.isMesh) { const had = o.material; o.material = material(); if (had && had.color && had.name) o.material.color.copy(had.color); } });
    return obj;
  }
  if (ext === 'glb' || ext === 'gltf') {
    const gltf = await new Promise((resolve, reject) => new GLTFLoader().parse(buf, '', resolve, reject));
    return gltf.scene;
  }
  if (ext === '3mf') return new ThreeMFLoader().parse(buf);
  if (ext === 'fbx') return new FBXLoader().parse(buf, '');
  throw new Error('format');
}

// Shows a 3D model in a box: turn it with a finger or the mouse, pinch or scroll to zoom. Returns
// { el, info: { triangles, size: [x, y, z] }, dispose() }. opts.t: the page's translate function.
async function render(blob, name, opts = {}) {
  const t = opts.t || ((s) => s);
  const object = await parse(blob, name);
  const el = document.createElement('div');
  el.className = 'm3d';
  el.style.cssText = 'position:relative;width:100%;height:min(70vh,560px);touch-action:none;border-radius:12px;overflow:hidden;background:radial-gradient(circle at 50% 40%,rgba(140,160,190,.25),rgba(0,0,0,.06))';
  const canvas = document.createElement('canvas');
  canvas.style.cssText = 'width:100%;height:100%;display:block';
  el.appendChild(canvas);
  let renderer;
  try { renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: !!opts.keep }); } catch { throw new Error('webgl'); }
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xffffff, 0x445566, 1.6));
  const sun = new THREE.DirectionalLight(0xffffff, 1.8);
  sun.position.set(1, 2, 1.5);
  scene.add(sun);
  const back = new THREE.DirectionalLight(0xffffff, 0.6);
  back.position.set(-1.5, -0.5, -1);
  scene.add(back);
  // STL and 3MF are usually Z-up (3D printing): stand them up
  if (/\.(stl|3mf)$/i.test(name)) object.rotation.x = -Math.PI / 2;
  scene.add(object);
  object.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(object);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  object.position.sub(center);
  const radius = Math.max(size.length() / 2, 1e-6);
  const camera = new THREE.PerspectiveCamera(40, 1, radius / 100, radius * 100);
  const home = () => { camera.position.set(radius * 1.3, radius * 0.9, radius * 2.1); camera.lookAt(0, 0, 0); controls.target.set(0, 0, 0); controls.update(); };
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.autoRotate = true;
  controls.autoRotateSpeed = 1.6;
  controls.addEventListener('start', () => { controls.autoRotate = false; });
  home();
  let triangles = 0;
  object.traverse((o) => { if (o.isMesh && o.geometry) { const g = o.geometry; triangles += g.index ? g.index.count / 3 : (g.attributes.position?.count || 0) / 3; } });
  const bar = document.createElement('div');
  bar.style.cssText = 'position:absolute;left:8px;right:8px;bottom:8px;display:flex;gap:6px;align-items:center;flex-wrap:wrap;font:12px/1.3 system-ui,sans-serif';
  const btn = (label, fn) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.style.cssText = 'border:0;border-radius:999px;padding:6px 12px;background:rgba(0,0,0,.55);color:#fff;cursor:pointer;font:inherit';
    b.onclick = fn;
    bar.appendChild(b);
    return b;
  };
  btn(t('Reset view'), () => { controls.autoRotate = false; home(); });
  const spin = btn(t('Turn by itself'), () => { controls.autoRotate = !controls.autoRotate; });
  spin.setAttribute('aria-pressed', 'true');
  const facts = document.createElement('span');
  facts.style.cssText = 'margin-inline-start:auto;padding:4px 8px;border-radius:8px;background:rgba(0,0,0,.45);color:#fff';
  const r = (v) => (v >= 100 ? Math.round(v) : Math.round(v * 10) / 10);
  facts.textContent = `${r(size.x)} × ${r(size.y)} × ${r(size.z)} · ${t('{n} triangles', { n: Math.round(triangles).toLocaleString() })}`;
  bar.appendChild(facts);
  el.appendChild(bar);
  let stopped = false;
  const fit = () => {
    const w = el.clientWidth || 600, h = el.clientHeight || 400;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(fit) : null;
  ro?.observe(el);
  const loop = () => {
    if (stopped) return;
    spin.setAttribute('aria-pressed', String(controls.autoRotate));
    controls.update();
    renderer.render(scene, camera);
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(() => { fit(); loop(); });
  const dispose = () => {
    stopped = true;
    ro?.disconnect();
    controls.dispose();
    scene.traverse((o) => { o.geometry?.dispose?.(); const m = o.material; (Array.isArray(m) ? m : m ? [m] : []).forEach((x) => { for (const v of Object.values(x)) if (v && v.isTexture) v.dispose(); x.dispose?.(); }); });
    renderer.dispose();
    renderer.forceContextLoss?.();
  };
  el.dispose = dispose;
  return { el, info: { triangles: Math.round(triangles), size: [size.x, size.y, size.z] }, dispose };
}
window.Model3D = { isModel, render, parse };
