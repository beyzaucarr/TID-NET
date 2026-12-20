"""Kesintisiz kamera akisini kelimelere boler (isaret -> yazi modu).

Kural: elleri goruntude gorunen kareler bir kelimeyi olusturur; eller kisa bir sure (END_N kare)
kadrajdan cikinca / indirilince kelime biter. AUTSL kliplerinde oldugu gibi kelimenin oncesindeki
ve sonrasindaki hazirlik kareleri de (eller kalkarken / inerken) kelimeye eklenir.
"""
from collections import deque

import numpy as np

START_N = 2    # kelimenin baslamasi icin art arda el gorulen kare
END_N = 6      # kelimenin bitmesi icin art arda el gorulmeyen kare (15 fps'te ~0.4 sn)
PRE = 5        # el gorunmeden onceki kac kare kelimeye eklensin (el kalkarken)
MIN_HAND = 6   # bundan az el karesi olan parcalar gurultu sayilir
MAX_LEN = 75   # el hic inmezse bu kadar karede (5 sn) kelime zorla kesilir


def hands_visible(feat):
    """feat: normalize edilmis (98,) kare; 14: sonrasi iki elin koordinatlari."""
    return bool(np.abs(feat[14:]).sum() > 0)


class Segmenter:
    def __init__(self):
        self.reset()

    def reset(self):
        self.pre = deque(maxlen=PRE)
        self.buf, self.active = [], False
        self.on_run = self.off_run = self.hand_frames = 0

    def push(self, feat):
        """Bir kare ekler. Kelime tamamlandiysa (T, 98) diziyi, degilse None dondurur.
        Ikinci deger durum degisikligi: 'start', 'end', 'drop' ya da None."""
        h = hands_visible(feat)
        if not self.active:
            self.on_run = self.on_run + 1 if h else 0
            self.pre.append(feat)
            if self.on_run >= START_N:
                self.active, self.buf = True, list(self.pre)
                self.hand_frames, self.off_run = self.on_run, 0
                self.pre.clear()
                return None, "start"
            return None, None

        self.buf.append(feat)
        if h:
            self.hand_frames += 1
            self.off_run = 0
        else:
            self.off_run += 1
        if self.off_run >= END_N or len(self.buf) >= MAX_LEN:
            seg, ok = np.stack(self.buf), self.hand_frames >= MIN_HAND
            self.active, self.buf, self.on_run, self.hand_frames, self.off_run = False, [], 0, 0, 0
            return (seg, "end") if ok else (None, "drop")
        return None, None
