// TID-NET 3D avatar oynatici: referans videonun MediaPipe noktalarini VRM karakterine aktarir.
//
// Yontem: her kemigin dinlenme (T-poz) yonu ve yonelimi modelden okunur. Her karede
// videodaki kemik yonune donduren en kucuk donus hesaplanir ve dinlenme yonelimine
// eklenir. Kollar govde noktalarindan (dunya koordinati), el ve parmaklar el
// noktalarindan surulur. Avatar videodaki kisi gibi davranir (sol kol -> sol kol).
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { VRMLoaderPlugin, VRMUtils } from "@pixiv/three-vrm";

const V3 = THREE.Vector3, Q = THREE.Quaternion;
const ARM = { left: [11, 13, 15], right: [12, 14, 16] };
const FINGER_CHAINS = {
  ThumbMetacarpal: [1, 2], ThumbProximal: [2, 3], ThumbDistal: [3, 4],
  IndexProximal: [5, 6], IndexIntermediate: [6, 7], IndexDistal: [7, 8],
  MiddleProximal: [9, 10], MiddleIntermediate: [10, 11], MiddleDistal: [11, 12],
  RingProximal: [13, 14], RingIntermediate: [14, 15], RingDistal: [15, 16],
  LittleProximal: [17, 18], LittleIntermediate: [18, 19], LittleDistal: [19, 20],
};
const PAIRS = [[1,4],[2,5],[3,6],[7,8],[9,10],[11,12],[13,14],[15,16],[17,18],[19,20],[21,22],[23,24],[25,26],[27,28],[29,30],[31,32]];

function basis(fwd, across) {
  const x = fwd.clone().normalize();
  const z = across.clone().sub(x.clone().multiplyScalar(across.dot(x))).normalize();
  const y = new V3().crossVectors(z, x);
  return new THREE.Matrix4().makeBasis(x, y, z);
}
const swing = (from, to) => new Q().setFromUnitVectors(from.clone().normalize(), to.clone().normalize());

function smoothSeries(series, a) {            // iki yonlu ustel yumusatma (faz kaymasi yok)
  const n = series.length; if (!n) return series;
  const fwd = series.map(f => f && f.map(p => p.slice()));
  for (let i = 1; i < n; i++) if (fwd[i] && fwd[i-1]) fwd[i].forEach((p, j) => p.forEach((v, k) => { p[k] = fwd[i-1][j][k] + a * (v - fwd[i-1][j][k]); }));
  const bwd = fwd.map(f => f && f.map(p => p.slice()));
  for (let i = n - 2; i >= 0; i--) if (bwd[i] && bwd[i+1]) bwd[i].forEach((p, j) => p.forEach((v, k) => { p[k] = bwd[i+1][j][k] + a * (v - bwd[i+1][j][k]); }));
  return bwd;
}
function fillGaps(series) {
  const out = series.slice(); let last = null;
  for (let i = 0; i < out.length; i++) { if (out[i]) last = out[i]; else out[i] = last; }
  last = null; for (let i = out.length - 1; i >= 0; i--) { if (out[i]) last = out[i]; else out[i] = last; }
  return out;
}
function swapPose(f) { const o = f.slice(); for (const [a, b] of PAIRS) { o[a] = f[b]; o[b] = f[a]; } return o; }

export function buildTracks(data, mirror = false, smooth = true) {
  const n = data.frames.length, aspect = data.w / data.h;
  const flip = p => [mirror ? 1 - p[0] : p[0], p[1], p[2], p[3]];
  const flipW = p => [mirror ? -p[0] : p[0], p[1], p[2]];
  let pose = data.frames.map(f => (f.pw ? f.pw.map(flipW) : null));
  const img = data.frames.map(f => (f.p ? f.p.map(flip) : null));
  const hands = { left: new Array(n).fill(null), right: new Array(n).fill(null) };
  // Elleri kollara ata. Eller ust uste bindiginde MediaPipe elleri karistirabilir ya da
  // ayni eli iki kez bulabilir; bu yuzden: ayni ele ait cift tespiti ele, iki el varsa
  // toplam uzakligi en kucuk eslesmeyi sec, bilekten cok uzak eli kullanma.
  const MAX_D = 0.12;
  data.frames.forEach((f, i) => {
    const P = img[i];
    let hs = f.hands.map((h) => h.lm.map(flip));
    if (hs.length === 2 && Math.hypot(hs[0][0][0] - hs[1][0][0], hs[0][0][1] - hs[1][0][1]) < 0.03) hs = [hs[0]];
    if (!P) {
      hs.forEach((lm) => { hands[lm[0][0] > 0.5 ? "left" : "right"][i] = lm; });
    } else {
      const d = (lm, s) => Math.hypot(lm[0][0] - P[s][0], lm[0][1] - P[s][1]);
      if (hs.length === 2) {
        const keep = d(hs[0], 15) + d(hs[1], 16) <= d(hs[0], 16) + d(hs[1], 15);
        const [L, R] = keep ? hs : [hs[1], hs[0]];
        if (d(L, 15) < MAX_D) hands.left[i] = L;
        if (d(R, 16) < MAX_D) hands.right[i] = R;
      } else if (hs.length === 1) {
        const side = d(hs[0], 15) < d(hs[0], 16) ? "left" : "right";
        if (d(hs[0], side === "left" ? 15 : 16) < MAX_D) hands[side][i] = hs[0];
      }
    }
    if (mirror) { const t = hands.left[i]; hands.left[i] = hands.right[i]; hands.right[i] = t; }
  });
  if (mirror) pose = pose.map(f => f && swapPose(f));
  pose = fillGaps(pose); hands.left = fillGaps(hands.left); hands.right = fillGaps(hands.right);
  if (smooth) { pose = smoothSeries(pose, 0.5); hands.left = smoothSeries(hands.left, 0.55); hands.right = smoothSeries(hands.right, 0.55); }
  return { n, pose, hands, aspect, fps: data.fps };
}

export class AvatarPlayer {
  constructor(container, { models = ["/avatar.vrm", "/sample.vrm"] } = {}) {
    this.container = container;
    this.models = models;
    this.speed = 1; this.gap = 0.7; this.playing = true; this.t = 0; this.tracks = null; this.onLoop = null;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(window.devicePixelRatio);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(this.renderer.domElement);
    this.camera = new THREE.PerspectiveCamera(26, 1, 0.1, 20);
    this.camera.position.set(0, 1.22, 2.7);
    this.camera.lookAt(0, 1.17, 0);
    this.scene = new THREE.Scene();
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x8a90c0, 1.5));
    const key = new THREE.DirectionalLight(0xffffff, 1.9); key.position.set(0.8, 1.8, 2.2); this.scene.add(key);
    const rim = new THREE.DirectionalLight(0x9fb4ff, 0.8); rim.position.set(-1.5, 2, -1.5); this.scene.add(rim);
    this.clock = new THREE.Clock();
    this._resize = () => this.resize();
    this._ro = new ResizeObserver(this._resize); this._ro.observe(container);
    this.resize();
    this._raf = requestAnimationFrame(() => this._loop());
  }

  resize() {
    const w = this.container.clientWidth || 1, h = this.container.clientHeight || 1;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
  }

  async load() {
    const loader = new GLTFLoader();
    loader.register(p => new VRMLoaderPlugin(p));
    for (const url of this.models) {
      try {
        const gltf = await loader.loadAsync(url);
        this.vrm = gltf.userData.vrm;
        VRMUtils.rotateVRM0(this.vrm);
        this.scene.add(this.vrm.scene);
        this._captureRest();
        this.modelUrl = url;
        return url;
      } catch { /* sonraki modeli dene */ }
    }
    throw new Error("VRM modeli bulunamadı (web/public/avatar.vrm)");
  }

  setData(data, { mirror = false, smooth = true } = {}) {
    this.data = data;
    this.tracks = buildTracks(data, mirror, smooth);
    this.t = 0;
  }

  dispose() {
    cancelAnimationFrame(this._raf);
    this._ro.disconnect();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  // ---- ic isler ----
  _node(n) { return this.vrm.humanoid.getNormalizedBoneNode(n); }

  _captureRest() {
    const vrm = this.vrm;
    vrm.humanoid.resetNormalizedPose(); vrm.scene.updateMatrixWorld(true);
    const wp = n => this._node(n).getWorldPosition(new V3());
    const dir = (a, b) => wp(b).sub(wp(a)).normalize();
    this.FLIP = wp("leftUpperArm").x < wp("rightUpperArm").x;
    this.REST_Q = {};
    for (const b of Object.keys(vrm.humanoid.humanBones)) { const n = this._node(b); if (n) this.REST_Q[b] = n.getWorldQuaternion(new Q()); }
    const R = this.REST = {};
    const nextFinger = (side, f) => {
      const order = { Metacarpal: "Proximal", Proximal: "Intermediate", Intermediate: "Distal" };
      const m = f.match(/^(Thumb|Index|Middle|Ring|Little)(\w+)$/);
      let n = order[m[2]]; if (m[1] === "Thumb" && n === "Intermediate") n = "Distal";
      return n && this._node(side + m[1] + n) ? side + m[1] + n : null;
    };
    const prevFinger = f => f.replace("Distal", f.startsWith("Thumb") ? "Proximal" : "Intermediate");
    for (const side of ["left", "right"]) {
      R[side + "UpperArm"] = dir(side + "UpperArm", side + "LowerArm");
      R[side + "LowerArm"] = dir(side + "LowerArm", side + "Hand");
      R[side + "HandBasis"] = basis(dir(side + "Hand", side + "MiddleProximal"), dir(side + "LittleProximal", side + "IndexProximal"));
      for (const f of Object.keys(FINGER_CHAINS)) {
        if (!this._node(side + f)) continue;
        const nxt = nextFinger(side, f);
        R[side + f] = nxt ? dir(side + f, nxt) : R[side + prevFinger(f)];
      }
    }
  }

  _toWorld(p, aspect = 1) {
    return this.FLIP ? new V3(-p[0] * aspect, -p[1], p[2]) : new V3(p[0] * aspect, -p[1], -p[2]);
  }

  _setWorld(bone, deltaQ) {
    const b = this._node(bone); if (!b) return;
    const worldQ = deltaQ.clone().multiply(this.REST_Q[bone] ?? new Q());
    const parentQ = new Q();
    b.parent.updateWorldMatrix(true, false);
    b.parent.getWorldQuaternion(parentQ);
    b.quaternion.copy(parentQ.invert().multiply(worldQ));
    b.updateWorldMatrix(false, false);
  }

  _applyFrame(i) {
    const tr = this.tracks, R = this.REST;
    this.vrm.humanoid.resetNormalizedPose();
    const P = tr.pose[i];
    for (const side of ["left", "right"]) {
      if (P) {
        const [s, e, w] = ARM[side].map(k => this._toWorld(P[k]));
        const upperQ = swing(R[side + "UpperArm"], e.clone().sub(s));
        this._setWorld(side + "UpperArm", upperQ);
        const lowerQ = swing(R[side + "LowerArm"].clone().applyQuaternion(upperQ), w.clone().sub(e)).multiply(upperQ);
        this._setWorld(side + "LowerArm", lowerQ);
      }
      const hl = tr.hands[side][i];
      if (!hl) continue;
      const pts = hl.map(p => this._toWorld(p, tr.aspect));
      const target = basis(pts[9].clone().sub(pts[0]), pts[5].clone().sub(pts[17]));
      const handQ = new Q().setFromRotationMatrix(new THREE.Matrix4().multiplyMatrices(target, R[side + "HandBasis"].clone().invert()));
      this._setWorld(side + "Hand", handQ);
      for (const [f, [a, b]] of Object.entries(FINGER_CHAINS)) {
        const name = side + f; if (!R[name]) continue;
        const q = swing(R[name].clone().applyQuaternion(handQ), pts[b].clone().sub(pts[a])).multiply(handQ);
        this._setWorld(name, q);
      }
    }
  }

  _loop() {
    this._raf = requestAnimationFrame(() => this._loop());
    const dt = this.clock.getDelta();
    if (this.vrm && this.tracks) {
      const n = this.tracks.n, fps = this.tracks.fps || 30;
      if (this.playing) this.t += dt * fps * this.speed;
      if (this.t > n - 1 + fps * this.gap) { this.t = 0; this.onLoop?.(); }
      this._applyFrame(Math.min(Math.floor(this.t), n - 1));
      this.vrm.update(dt);
    }
    this.renderer.render(this.scene, this.camera);
  }
}
