// Kesintisiz akisi kelimelere bolme: Python'daki segmenter.py'nin birebir karsiligi.
// Ayarlar seg_tune.py ile 102 canli test kaydinda secildi.
export const ACT_Y = 1.0, START_N = 2, END_N = 4, PRE = 4, MIN_UP = 6, MAX_LEN = 75;
const WRISTS_Y = [11, 13];

const handUp = (f) => {
  const ys = WRISTS_Y.filter((i) => f[i] !== 0 || f[i - 1] !== 0).map((i) => f[i]);
  return ys.length > 0 && Math.min(...ys) < ACT_Y;
};

export class Segmenter {
  constructor() { this.reset(); }
  reset() { this.pre = []; this.buf = []; this.active = false; this.onRun = this.offRun = this.upFrames = 0; }
  // -> [dizi | null, olay: "start" | "end" | "drop" | null]
  push(feat) {
    const up = handUp(feat);
    if (!this.active) {
      this.onRun = up ? this.onRun + 1 : 0;
      this.pre.push(feat);
      if (this.pre.length > PRE) this.pre.shift();
      if (this.onRun >= START_N) {
        this.active = true; this.buf = [...this.pre]; this.upFrames = this.onRun; this.offRun = 0; this.pre = [];
        return [null, "start"];
      }
      return [null, null];
    }
    this.buf.push(feat);
    if (up) { this.upFrames++; this.offRun = 0; } else this.offRun++;
    if (this.offRun >= END_N || this.buf.length >= MAX_LEN) {
      const seg = this.buf, ok = this.upFrames >= MIN_UP;
      this.active = false; this.buf = []; this.onRun = this.upFrames = this.offRun = 0;
      return ok ? [seg, "end"] : [null, "drop"];
    }
    return [null, null];
  }
}
