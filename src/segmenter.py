"""Kesintisiz kamera akisini kelimelere boler (isaret -> yazi modu).

Kural: bileklerden biri dinlenme seviyesinin (kalca hizasi) yukarisina kalkinca kelime baslar,
ikisi de asagi indikten kisa bir sure (END_N kare) sonra biter. Bilek yuksekligi govde
modelinden gelir; el kadrajin disindayken bile tahmin edildigi icin el gorunmese de calisir.
AUTSL kliplerinde oldugu gibi kelimenin oncesindeki dinlenme / el kaldirma kareleri de eklenir.

Normalize koordinatlar: omuz merkezi orijin, omuz genisligi birim, y asagi dogru.
Dinlenmedeki bilek y ~ 1.2-1.6, isaret yaparken genelde 0.5'in altinda.

Ayarlar seg_tune.py ile 102 canli test kaydinda secildi: bolunen parcalarin top-1 dogrulugu
kaydin tamamiyla ayni (%71.6), top-5 %84.3.
"""
from collections import deque

import numpy as np

ACT_Y = 1.0    # bilek bunun yukarisindaysa (y kucukse) el "kalkmis" sayilir
START_N = 2    # kelimenin baslamasi icin art arda el kalkik kare
END_N = 4      # kelimenin bitmesi icin art arda iki el de asagida kare (15 fps'te ~0.27 sn)
PRE = 4        # el kalkmadan onceki kac kare eklensin (dinlenme + kaldirma hareketi)
MIN_UP = 6     # bundan az "el kalkik" karesi olan parcalar gurultu sayilir
MAX_LEN = 75   # el hic inmezse bu kadar karede (5 sn) kelime zorla kesilir

WRISTS_Y = (11, 13)   # 98'lik ozellikte govde sol/sag bilegin y koordinati


def hand_up(feat):
    ys = [feat[i] for i in WRISTS_Y if feat[i] != 0 or feat[i - 1] != 0]
    return bool(ys) and min(ys) < ACT_Y


class Segmenter:
    def __init__(self):
        self.reset()

    def reset(self):
        self.pre = deque(maxlen=PRE)
        self.buf, self.active = [], False
        self.on_run = self.off_run = self.up_frames = 0

    def push(self, feat):
        """Bir kare ekler. (dizi ya da None, olay) dondurur.
        Olay: 'start', 'end' (dizi dolu), 'drop' (cok kisa, atildi) ya da None."""
        up = hand_up(feat)
        if not self.active:
            self.on_run = self.on_run + 1 if up else 0
            self.pre.append(feat)
            if self.on_run >= START_N:
                self.active, self.buf = True, list(self.pre)
                self.up_frames, self.off_run = self.on_run, 0
                self.pre.clear()
                return None, "start"
            return None, None

        self.buf.append(feat)
        if up:
            self.up_frames += 1
            self.off_run = 0
        else:
            self.off_run += 1
        if self.off_run >= END_N or len(self.buf) >= MAX_LEN:
            seg, ok = np.stack(self.buf), self.up_frames >= MIN_UP
            self.active, self.buf, self.on_run, self.up_frames, self.off_run = False, [], 0, 0, 0
            return (seg, "end") if ok else (None, "drop")
        return None, None
