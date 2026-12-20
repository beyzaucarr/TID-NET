"""Pratik modu geri bildirimi: kullanicinin isaretini referans hareketle karsilastirir.

Girdi iki normalize dizi (omuz merkezi = 0, omuz genisligi = 1, sutunlar 49 nokta x (x, y)):
  - kullanici: (T, 98), kameradan
  - referans:  (48, 98), o kelimenin en tipik egitim videosu (reference.py)
Diziler DTW (dinamik zaman bukme) ile hizalanir, sonra her el icin uc sey olculur:
  1. konum: bilegin ortalama sapmasi (yukari/asagi, saga/sola)
  2. el sekli: parmaklarin bilege gore dizilisi
  3. hareket genisligi: bilegin kat ettigi yol
Eksik el (referansta var, kullanicida yok) once kontrol edilir.
Esik degerleri omuz genisligi birimindedir.
"""
import numpy as np

N = 48
POSE = {"nose": 0, "lsh": 1, "rsh": 2, "lel": 3, "rel": 4, "lwr": 5, "rwr": 6}
HANDS = {"sol": 7, "sağ": 28}            # el blogunun ilk satiri (bilek); MediaPipe etiketi
POS_T, SHAPE_T, MISS_T, FRAME_T = 0.32, 2.6, 0.10, 0.7   # AUTSL dogrulama setinde ayni isareti yapanlarin ~%95'i esigin altinda kaliyor


def resample(seq, n=N):
    idx = np.linspace(0, len(seq) - 1, n).round().astype(int)
    return seq[idx]


def pts(seq):
    return seq.reshape(len(seq), 49, 2)


def present(p, base):                    # kare bazinda el gorundu mu
    return np.abs(p[:, base:base + 21]).sum((1, 2)) > 0


def fill(p, base):
    """Elin gorunmedigi kareleri en yakin gorundugu kareyle doldurur."""
    ok = present(p, base)
    if not ok.any():
        return p
    idx = np.where(ok)[0]
    near = idx[np.abs(np.arange(len(p))[:, None] - idx[None]).argmin(1)]
    q = p.copy()
    q[:, base:base + 21] = p[near, base:base + 21]
    return q


def dtw_path(a, b):
    """a: (n, d), b: (m, d) -> hizalama yolu [(i, j), ...]"""
    n, m = len(a), len(b)
    cost = np.linalg.norm(a[:, None] - b[None], axis=-1)
    D = np.full((n + 1, m + 1), np.inf)
    D[0, 0] = 0
    for i in range(1, n + 1):
        for j in range(1, m + 1):
            D[i, j] = cost[i - 1, j - 1] + min(D[i - 1, j], D[i, j - 1], D[i - 1, j - 1])
    i, j, path = n, m, []
    while i > 0 and j > 0:
        path.append((i - 1, j - 1))
        k = np.argmin([D[i - 1, j - 1], D[i - 1, j], D[i, j - 1]])
        i, j = (i - 1, j - 1) if k == 0 else (i - 1, j) if k == 1 else (i, j - 1)
    return path[::-1]


def hand_shape(p, base):
    """Parmak noktalari bilege gore, el boyuna bolunmus: (T, 20, 2)"""
    h = p[:, base:base + 21]
    rel = h[:, 1:] - h[:, :1]
    size = np.linalg.norm(h[:, 9] - h[:, 0], axis=-1)[:, None, None] + 1e-6
    return rel / size


FINGER_NAMES = ["Başparmağını", "İşaret parmağını", "Orta parmağını", "Yüzük parmağını", "Serçe parmağını"]
FINGER_IDX = [[1, 2, 3, 4], [5, 6, 7, 8], [9, 10, 11, 12], [13, 14, 15, 16], [17, 18, 19, 20]]
FINGER_T = 0.22   # duzluk farki esigi (0 = tam bukuk, 1 = dumduz)


def straightness(p, base):
    """Her parmak icin (T, 5): uc-kok mesafesi / bogum uzunluklari toplami. 1 = acik, ~0.5 = bukuk."""
    h = p[:, base:base + 21]
    out = []
    for f in FINGER_IDX:
        seg = sum(np.linalg.norm(h[:, f[k + 1]] - h[:, f[k]], axis=-1) for k in range(3))
        out.append(np.linalg.norm(h[:, f[3]] - h[:, f[0]], axis=-1) / (seg + 1e-6))
    return np.stack(out, 1)


def dominant_hand(p):
    """Isareti yapan el: 'sol', 'sağ' ya da 'iki'.
    Once hangi elin goruntude oldugu, belirsizse govde bileklerinin (5 = sol, 6 = sag) kat ettigi yol kullanilir."""
    pl, pr = present(p, HANDS["sol"]).mean(), present(p, HANDS["sağ"]).mean()
    if pl > 0.08 and pr < 0.25 * pl:
        return "sol"
    if pr > 0.08 and pl < 0.25 * pr:
        return "sağ"
    path = lambda k: np.linalg.norm(np.diff(p[:, k], axis=0), axis=-1)[
        (np.abs(p[1:, k]).sum(-1) > 0) & (np.abs(p[:-1, k]).sum(-1) > 0)].sum()
    lw, rw = path(5), path(6)
    if max(lw, rw) < 0.5:
        return None
    if lw > 2 * rw:
        return "sol"
    if rw > 2 * lw:
        return "sağ"
    return "iki"


def compare(user, ref):
    """Kullanici ve referans dizisini karsilastirir; mesajlar ve hatali noktalar dondurur."""
    u, r = pts(resample(np.asarray(user, np.float32))), pts(np.asarray(ref, np.float32))
    issues = []

    # dogru el mi? (referans tek elle yapiliyorsa ve kullanici acikca diger eli kullandiysa)
    rd, ud = dominant_hand(r), dominant_hand(u)
    if rd in ("sol", "sağ") and ud in ("sol", "sağ") and rd != ud:
        issues.append({"kind": "hand", "hand": ud, "joints": [HANDS[ud]],
                       "text": f"Bu işaret {rd} elle yapılıyor, sen {ud} elini kullandın. "
                               f"{rd.capitalize()} elinle tekrar dene.",
                       "severity": 5})

    active = {}
    for name, base in HANDS.items():
        if issues and issues[0]["kind"] == "hand" and name == rd:
            continue                # yanlis el zaten soylendi; bu elin diger kontrolleri anlamsiz
        r_on, u_on = present(r, base).mean(), present(u, base).mean()
        # referansta kullanilan ve hareket eden el
        rw = fill(r, base)[:, base]
        moving = np.linalg.norm(np.diff(rw, axis=0), axis=-1).sum() > 0.8
        if r_on > 0.5 and moving:
            if u_on < MISS_T:
                issues.append({"kind": "missing", "hand": name, "joints": [base],
                               "text": f"{name.capitalize()} elin kamerada görünmedi; kameradan biraz uzaklaş, "
                                       f"ellerin ve belin görüntüye girsin.",
                               "severity": 4})
            else:
                if u_on < FRAME_T:
                    # el cogu zaman gorunmuyorsa konum/sekil olcumleri guvenilmez: sadece kadraj uyarisi
                    issues.append({"kind": "framing", "hand": name, "joints": [base],
                                   "text": f"{name.capitalize()} elin bazı anlarda kadrajdan çıkıyor "
                                           f"(görünme oranı %{u_on * 100:.0f}); kameradan biraz uzaklaş.",
                                   "severity": 3})
                else:
                    active[name] = base

    # hizalama: kollar + aktif bilekler
    keys = [POSE["lel"], POSE["rel"], POSE["lwr"], POSE["rwr"]]
    uf, rf = u.copy(), r.copy()
    for base in active.values():
        uf, rf = fill(uf, base), fill(rf, base)
        keys.append(base)
    path = dtw_path(uf[:, keys].reshape(N, -1), rf[:, keys].reshape(N, -1))
    ui, ri = np.array(path).T

    for name, base in active.items():
        uw, rw = uf[ui, base], rf[ri, base]
        dx, dy = (uw - rw).mean(0)
        if abs(dy) > POS_T and abs(dy) >= abs(dx):
            issues.append({"kind": "position", "hand": name, "joints": [base],
                           "text": f"{name.capitalize()} elin olması gerekenden "
                                   f"{'aşağıda' if dy > 0 else 'yukarıda'}; elini biraz "
                                   f"{'yukarı kaldır' if dy > 0 else 'aşağı indir'}.",
                           "severity": 2, "amount": round(float(abs(dy)), 2)})
        elif abs(dx) > POS_T:
            # normalize x+ kisinin kendi soluna dogru (ayna olmayan goruntu)
            side = "soluna" if dx > 0 else "sağına"
            issues.append({"kind": "position", "hand": name, "joints": [base],
                           "text": f"{name.capitalize()} elin fazla {side} kayıyor; "
                                   f"vücudunun ortasına biraz daha yaklaştır.",
                           "severity": 2, "amount": round(float(abs(dx)), 2)})
        # parmak parmak: acik mi bukuk mu
        su, sr = straightness(uf, base)[ui].mean(0), straightness(rf, base)[ri].mean(0)
        finger_msgs = 0
        for k in np.argsort(-np.abs(su - sr)):
            d = su[k] - sr[k]
            if abs(d) < FINGER_T or finger_msgs >= 2:
                break
            issues.append({"kind": "finger", "hand": name,
                           "joints": [base + j for j in FINGER_IDX[k]],
                           "text": f"{name.capitalize()} elinde: {FINGER_NAMES[k].lower()} "
                                   f"{'biraz daha bük' if d > 0 else 'daha düz aç'}.",
                           "severity": 2, "amount": round(float(abs(d)), 2)})
            finger_msgs += 1
        se = np.linalg.norm(hand_shape(uf, base)[ui] - hand_shape(rf, base)[ri], axis=-1).mean()
        if se > SHAPE_T and finger_msgs == 0:
            fingers = np.linalg.norm(hand_shape(uf, base)[ui] - hand_shape(rf, base)[ri], axis=-1).mean(0)
            worst = [base + 1 + int(k) for k in np.argsort(fingers)[-4:]]
            issues.append({"kind": "shape", "hand": name, "joints": worst,
                           "text": f"{name.capitalize()} elinin şekli farklı; parmaklarının duruşunu avatara göre kontrol et.",
                           "severity": 1, "amount": round(float(se), 2)})
        ul = np.linalg.norm(np.diff(uf[:, base], axis=0), axis=-1).sum()
        rl = np.linalg.norm(np.diff(rf[:, base], axis=0), axis=-1).sum()
        if rl > 0.8 and ul < 0.4 * rl:
            issues.append({"kind": "motion", "hand": name, "joints": [base],
                           "text": f"{name.capitalize()} elinin hareketi çok küçük; hareketi daha geniş yap.",
                           "severity": 1})
        elif ul > 3.5 * rl:
            issues.append({"kind": "motion", "hand": name, "joints": [base],
                           "text": f"{name.capitalize()} elin fazla hareket ediyor; daha sakin ve kısa yap.",
                           "severity": 1})

    issues.sort(key=lambda d: -d["severity"])
    # en cok sapan kare: kullanicinin o karesini arayuz iskelet olarak cizer
    err = np.linalg.norm(uf[ui][:, keys] - rf[ri][:, keys], axis=-1).mean(1)
    worst_user_frame = int(ui[int(err.argmax())])
    return {"issues": issues[:3], "worst_frame": worst_user_frame,
            "hands": list(active.keys()), "ref_hand": rd, "user_hand": ud}


if __name__ == "__main__":                 # kucuk oz-test
    rng = np.random.default_rng(0)
    ref = rng.normal(0, 0.3, (48, 98)).cumsum(0) * 0.05
    print("ayni:", [i["kind"] for i in compare(ref, ref)["issues"]])
    low = pts(ref.copy()); low[:, 28:49, 1] += 0.5
    print("sag el asagi:", [i["text"] for i in compare(low.reshape(48, 98), ref)["issues"]])
