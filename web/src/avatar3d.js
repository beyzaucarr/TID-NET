// TID-NET 3D avatar: referans videonun MediaPipe noktalarini VRM karakterine aktarir.
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { VRMLoaderPlugin, VRMUtils } from "@pixiv/three-vrm";

const DEFAULT_WORDS = ["selam", "tesekkur", "hayir"];
const stage = document.getElementById("stage");
const video = document.getElementById("video");

// ---------- sahne ----------
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(window.devicePixelRatio);
renderer.setSize(stage.clientWidth, stage.clientHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
stage.appendChild(renderer.domElement);

const camera = new THREE.PerspectiveCamera(28, stage.clientWidth / stage.clientHeight, 0.1, 20);
camera.position.set(0, 1.25, 2.6);
camera.lookAt(0, 1.2, 0);
const scene = new THREE.Scene();
scene.add(new THREE.HemisphereLight(0xffffff, 0xd9cfe8, 1.6));
const key = new THREE.DirectionalLight(0xffffff, 1.8);
key.position.set(0.8, 1.8, 2.2);
scene.add(key);

// ---------- karakter ----------
let vrm = null;
async function loadVRM() {
  const loader = new GLTFLoader();
  loader.register(p => new VRMLoaderPlugin(p));
  for (const url of ["/avatar.vrm", "/sample.vrm"]) {
    try {
      const gltf = await loader.loadAsync(url);
      vrm = gltf.userData.vrm;
      VRMUtils.rotateVRM0(vrm);            // VRM0 modelleri kameraya baksin
      scene.add(vrm.scene);
      captureRest();
      document.getElementById("meta").dataset.model = url;
      return;
    } catch (e) { /* sonraki adayi dene */ }
  }
  throw new Error("VRM modeli bulunamadi (web/public/avatar.vrm)");
}

// ---------- veriden kemik acilarina (kendi cozucumuz) ----------
// Fikir: her kemigin dinlenme (T-poz) yonunu modelden okuyup, videodaki yone
// donduren en kucuk donusu hesaplamak. Avatar videodaki kisi gibi davranir:
// kisinin sol kolu (MediaPipe 11-13-15) avatarin sol kolunu surer.
const V3 = THREE.Vector3, Q = THREE.Quaternion;
const ARM = { left: [11, 13, 15], right: [12, 14, 16] };
const FINGER_CHAINS = {                      // bone adi -> [baslangic, bitis] el noktasi
  ThumbMetacarpal: [1, 2], ThumbProximal: [2, 3], ThumbDistal: [3, 4],
  IndexProximal: [5, 6], IndexIntermediate: [6, 7], IndexDistal: [7, 8],
  MiddleProximal: [9, 10], MiddleIntermediate: [10, 11], MiddleDistal: [11, 12],
  RingProximal: [13, 14], RingIntermediate: [14, 15], RingDistal: [15, 16],
  LittleProximal: [17, 18], LittleIntermediate: [18, 19], LittleDistal: [19, 20],
};
const node = n => vrm.humanoid.getNormalizedBoneNode(n);
let REST = null;                              // dinlenme yonleri ve el tabani (dunya)
let FLIP = false, REST_Q = {};                             // normalize iskelet -Z'ye bakiyorsa (VRM0) x ve z ters
function captureRest() {
  vrm.humanoid.resetNormalizedPose(); vrm.scene.updateMatrixWorld(true);
  const wp = n => node(n).getWorldPosition(new V3());
  const dir = (a, b) => wp(b).sub(wp(a)).normalize();
  REST = {};
  FLIP = wp("leftUpperArm").x < wp("rightUpperArm").x;
  REST_Q = {};
  for (const b of Object.keys(vrm.humanoid.humanBones)) { const n = node(b); if (n) REST_Q[b] = n.getWorldQuaternion(new Q()); }
  for (const side of ["left", "right"]) {
    REST[side + "UpperArm"] = dir(side + "UpperArm", side + "LowerArm");
    REST[side + "LowerArm"] = dir(side + "LowerArm", side + "Hand");
    const fwd = dir(side + "Hand", side + "MiddleProximal");
    const across = dir(side + "LittleProximal", side + "IndexProximal");
    REST[side + "HandBasis"] = basis(fwd, across);
    for (const [f] of Object.entries(FINGER_CHAINS)) {
      const cur = side + f, nxt = nextFinger(side, f);
      REST[cur] = nxt ? dir(cur, nxt) : REST[side + prevFinger(f)];
    }
  }
}
function nextFinger(side, f) {
  const order = { Metacarpal: "Proximal", Proximal: "Intermediate", Intermediate: "Distal" };
  const m = f.match(/^(Thumb|Index|Middle|Ring|Little)(\w+)$/);
  let n = order[m[2]]; if (m[1] === "Thumb" && n === "Intermediate") n = "Distal";
  return n && node(side + m[1] + n) ? side + m[1] + n : null;
}
function prevFinger(f) { return f.replace("Distal", f.startsWith("Thumb") ? "Proximal" : "Intermediate"); }
function basis(fwd, across) {                 // ileri + yan -> dik eksen takimi (Matrix4)
  const x = fwd.clone().normalize();
  const z = across.clone().sub(x.clone().multiplyScalar(across.dot(x))).normalize();
  const y = new V3().crossVectors(z, x);
  return new THREE.Matrix4().makeBasis(x, y, z);
}

// MediaPipe -> avatar dunyasi: x saga, y yukari, z kameraya dogru
function toWorld(p, aspect = 1) { return FLIP ? new V3(-p[0] * aspect, -p[1], p[2]) : new V3(p[0] * aspect, -p[1], -p[2]); }

function smoothSeries(series, a) {           // [kare][nokta][xyz] iki yonlu ustel yumusatma
  const n = series.length; if (!n) return series;
  const fwd = series.map(f => f && f.map(p => p.slice()));
  for (let i = 1; i < n; i++) if (fwd[i] && fwd[i-1]) fwd[i].forEach((p, j) => p.forEach((v, k) => p[k] = fwd[i-1][j][k] + a * (v - fwd[i-1][j][k])));
  const bwd = fwd.map(f => f && f.map(p => p.slice()));
  for (let i = n - 2; i >= 0; i--) if (bwd[i] && bwd[i+1]) bwd[i].forEach((p, j) => p.forEach((v, k) => p[k] = bwd[i+1][j][k] + a * (v - bwd[i+1][j][k])));
  return bwd;
}
function fillGaps(series) {
  const out = series.slice(); let last = null;
  for (let i = 0; i < out.length; i++) out[i] ? (last = out[i]) : (out[i] = last);
  last = null; for (let i = out.length - 1; i >= 0; i--) out[i] ? (last = out[i]) : (out[i] = last);
  return out;
}

function buildTracks(data, mirror, smooth) {
  const n = data.frames.length, aspect = data.w / data.h;
  const flip = p => [mirror ? 1 - p[0] : p[0], p[1], p[2], p[3]];
  const flipW = p => [mirror ? -p[0] : p[0], p[1], p[2]];
  // govde (dunya koordinati) ve eller (goruntu koordinati), kisinin sol/sagina gore
  let pose = data.frames.map(f => f.pw ? f.pw.map(flipW) : null);
  const img = data.frames.map(f => f.p ? f.p.map(flip) : null);
  let hands = { left: new Array(n).fill(null), right: new Array(n).fill(null) };
  data.frames.forEach((f, i) => {
    const P = img[i];
    for (const h of f.hands) {
      const lm = h.lm.map(flip);
      let side;
      if (P) {                               // bilegi en yakin olan kola ata
        const d = s => Math.hypot(lm[0][0] - P[s][0], lm[0][1] - P[s][1]);
        side = d(15) < d(16) ? "left" : "right";
      } else side = lm[0][0] > 0.5 ? "left" : "right";
      if (mirror) side = side === "left" ? "right" : "left";
      hands[side][i] = lm;
    }
  });
  if (mirror) pose = pose.map(f => f && swapPose(f));
  pose = fillGaps(pose); hands.left = fillGaps(hands.left); hands.right = fillGaps(hands.right);
  if (smooth) { pose = smoothSeries(pose, 0.5); hands.left = smoothSeries(hands.left, 0.55); hands.right = smoothSeries(hands.right, 0.55); }
  return { n, pose, hands, aspect };
}
const PAIRS = [[1,4],[2,5],[3,6],[7,8],[9,10],[11,12],[13,14],[15,16],[17,18],[19,20],[21,22],[23,24],[25,26],[27,28],[29,30],[31,32]];
function swapPose(f) { const o = f.slice(); for (const [a, b] of PAIRS) { o[a] = f[b]; o[b] = f[a]; } return o; }

const tmpQ = new Q(), parentQ = new Q();
function setWorld(boneName, deltaQ) {          // dunya donusunu yerel donuse cevir
  const b = node(boneName); if (!b) return;
  const worldQ = deltaQ.clone().multiply(REST_Q[boneName] ?? new Q());   // dinlenmedeki dunya yonelimine gore
  b.parent.updateWorldMatrix(true, false);
  b.parent.getWorldQuaternion(parentQ);
  b.quaternion.copy(parentQ.invert().multiply(worldQ));
  b.updateWorldMatrix(false, false);
}
const swing = (from, to) => new Q().setFromUnitVectors(from.clone().normalize(), to.clone().normalize());

function applyFrame(tr, i) {
  vrm.humanoid.resetNormalizedPose();
  const P = tr.pose[i];
  for (const side of ["left", "right"]) {
    const U = side + "UpperArm", L = side + "LowerArm", H = side + "Hand";
    let upperQ = new Q(), lowerQ = new Q();
    if (P) {
      const [s, e, w] = ARM[side].map(k => toWorld(P[k]));
      upperQ = swing(REST[U], e.clone().sub(s));
      setWorld(U, upperQ);
      const restLower = REST[L].clone().applyQuaternion(upperQ);
      lowerQ = swing(restLower, w.clone().sub(e)).multiply(upperQ);
      setWorld(L, lowerQ);
    }
    const hl = tr.hands[side][i];
    if (hl) {
      const pts = hl.map(p => toWorld(p, tr.aspect));
      const target = basis(pts[9].clone().sub(pts[0]), pts[5].clone().sub(pts[17]));
      const rot = new THREE.Matrix4().multiplyMatrices(target, REST[side + "HandBasis"].clone().invert());
      const handQ = new Q().setFromRotationMatrix(rot);
      setWorld(H, handQ);
      for (const [f, [a, b]] of Object.entries(FINGER_CHAINS)) {
        const name = side + f; if (!node(name) || !REST[name]) continue;
        const parent = node(name).parent;
        parent.getWorldQuaternion(tmpQ);
        const restNow = REST[name].clone().applyQuaternion(handQ);   // el ile tasinmis dinlenme yonu
        const q = swing(restNow, pts[b].clone().sub(pts[a])).multiply(handQ);
        setWorld(name, q);
      }
    }
  }
}

// ---------- oynatma ----------
let tracks = null, data = null, t = 0, speed = 1, playing = true, mirror = false, smooth = true;
const clock = new THREE.Clock();
function loop() {
  requestAnimationFrame(loop);
  const dt = clock.getDelta();
  if (vrm && tracks && data) {
    const n = tracks.n;
    if (playing) t += dt * data.fps * speed;
    if (t > n - 1 + data.fps * 0.6) { t = 0; if (!video.paused || playing) { video.currentTime = 0; } }
    applyFrame(tracks, Math.min(Math.floor(t), n - 1));
    vrm.update(dt);
  }
  renderer.render(scene, camera);
}

async function select(word, btn) {
  data = await (await fetch(`/refs3d/${word}.json`)).json();
  tracks = buildTracks(data, mirror, smooth);
  t = 0;
  document.querySelectorAll("#words button").forEach(b => b.classList.toggle("on", b === btn));
  document.getElementById("meta").textContent =
    `${word} (${data.en}) · ${data.frames.length} kare, ${data.fps.toFixed(0)} fps · model: ${document.getElementById("meta").dataset.model}`;
  video.src = `/refs3d/${word}.mp4`;
  video.playbackRate = speed;
  video.play().catch(() => {});
}

async function main() {
  await loadVRM();
  let words = DEFAULT_WORDS;
  try { words = (await (await fetch("/refs3d/index.json")).json()).words; } catch (e) {}
  const box = document.getElementById("words");
  for (const w of words) {
    const b = document.createElement("button");
    b.textContent = w; b.onclick = () => select(w, b);
    box.appendChild(b);
  }
  box.firstChild?.click();
  document.querySelectorAll("[data-s]").forEach(b => b.onclick = () => {
    speed = +b.dataset.s; video.playbackRate = speed;
    document.querySelectorAll("[data-s]").forEach(x => x.classList.toggle("on", x === b)); });
  document.getElementById("pp").onclick = e => { playing = !playing; e.target.textContent = playing ? "Duraklat" : "Oynat";
    playing ? video.play() : video.pause(); };
  document.getElementById("mirror").onclick = e => { mirror = !mirror; e.target.textContent = `Ayna: ${mirror ? "açık" : "kapalı"}`;
    e.target.classList.toggle("on", mirror); if (data) tracks = buildTracks(data, mirror, smooth); };
  document.getElementById("smooth").onclick = e => { smooth = !smooth; e.target.textContent = `Yumuşatma: ${smooth ? "açık" : "kapalı"}`;
    e.target.classList.toggle("on", smooth); if (data) tracks = buildTracks(data, mirror, smooth); };
  loop();
}
main().catch(e => { document.getElementById("meta").textContent = "Hata: " + e.message; console.error(e); });
window.__tid = { get t() { return t; }, set t(v) { t = v; }, pause() { playing = false; } };
