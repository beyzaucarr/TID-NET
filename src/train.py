"""TID-NET egitimi ve deneyleri.

  python src\\train.py --synthetic --epochs 3
  python src\\train.py --epochs 60                        -> checkpoints\\transformer.pt
  python src\\train.py --epochs 60 --no-augment           -> transformer_noaug.pt
  python src\\train.py --epochs 60 --arch gru             -> gru.pt
  python src\\train.py --epochs 60 --velocity             -> transformer_vel.pt

Her deney kendi dosyasina kaydolur (best.pt'ye dokunulmaz, web arayuzu onu kullanir).
Sonuclar checkpoints\\results.csv dosyasina eklenir.
"""
import argparse
import csv
import math
import time
from pathlib import Path

import torch
import torch.nn as nn
from torch.utils.data import DataLoader, Dataset

from model import TidNet

ROOT = Path(__file__).resolve().parent.parent
CKPT_DIR = ROOT / "checkpoints"


class SyntheticDataset(Dataset):
    def __init__(self, n=512, n_classes=226):
        self.x = torch.randn(n, 48, 98)
        self.y = torch.randint(0, n_classes, (n,))

    def __len__(self):
        return len(self.y)

    def __getitem__(self, i):
        return self.x[i], self.y[i]


class GruNet(nn.Module):
    """Karsilastirma tabani: 2 katmanli cift yonlu GRU + ortalama havuzlama."""

    def __init__(self, in_dim=98, hidden=128, n_classes=226, dropout=0.2):
        super().__init__()
        self.gru = nn.GRU(in_dim, hidden, num_layers=2, batch_first=True,
                          bidirectional=True, dropout=dropout)
        self.drop = nn.Dropout(dropout)
        self.fc = nn.Linear(hidden * 2, n_classes)

    def forward(self, x):
        out, _ = self.gru(x)
        return self.fc(self.drop(out.mean(dim=1)))


def add_velocity(x):
    """(B, T, D) -> (B, T, 2D): koordinatlar + kareler arasi fark."""
    v = torch.zeros_like(x)
    v[:, 1:] = x[:, 1:] - x[:, :-1]
    return torch.cat([x, v], dim=-1)


def run_epoch(model, loader, criterion, device, optimizer=None, scheduler=None,
              feat_fn=None, amp=True):
    train = optimizer is not None
    model.train(train)
    total_loss, correct, n = 0.0, 0, 0
    with torch.set_grad_enabled(train):
        for x, y in loader:
            x, y = x.to(device, non_blocking=True), y.to(device, non_blocking=True)
            if feat_fn is not None:
                x = feat_fn(x)
            with torch.autocast(device_type=device.type, dtype=torch.bfloat16,
                                enabled=amp and device.type == "cuda"):
                logits = model(x)
                loss = criterion(logits.float(), y)
            if train:
                optimizer.zero_grad(set_to_none=True)
                loss.backward()
                nn.utils.clip_grad_norm_(model.parameters(), 1.0)
                optimizer.step()
                if scheduler is not None:
                    scheduler.step()
            total_loss += loss.item() * len(y)
            correct += (logits.argmax(1) == y).sum().item()
            n += len(y)
    return total_loss / n, correct / n


def cosine_with_warmup(optimizer, warmup_steps, total_steps):
    def f(step):
        if step < warmup_steps:
            return (step + 1) / warmup_steps
        p = (step - warmup_steps) / max(1, total_steps - warmup_steps)
        return 0.5 * (1 + math.cos(math.pi * p))
    return torch.optim.lr_scheduler.LambdaLR(optimizer, f)


def log_result(row):
    path = CKPT_DIR / "results.csv"
    new = not path.exists()
    with open(path, "a", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        if new:
            w.writerow(["name", "arch", "augment", "velocity", "epochs", "params_M",
                        "best_val_acc", "test_acc"])
        w.writerow(row)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--synthetic", action="store_true")
    ap.add_argument("--epochs", type=int, default=60)
    ap.add_argument("--batch", type=int, default=128)
    ap.add_argument("--lr", type=float, default=1e-3)
    ap.add_argument("--classes", type=int, default=226)
    ap.add_argument("--arch", choices=["transformer", "gru"], default="transformer")
    ap.add_argument("--no-augment", action="store_true")
    ap.add_argument("--velocity", action="store_true")
    ap.add_argument("--seed", type=int, default=42)
    ap.add_argument("--name", type=str, default="")
    args = ap.parse_args()

    torch.manual_seed(args.seed)
    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    name = args.name or ("synthetic" if args.synthetic else
                         args.arch + ("_noaug" if args.no_augment else "")
                         + ("_vel" if args.velocity else ""))
    ckpt = CKPT_DIR / f"{name}.pt"

    if args.synthetic:
        train_ds = SyntheticDataset(512, args.classes)
        val_ds = SyntheticDataset(128, args.classes)
        test_ds = None
    else:
        from dataset import AutslLandmarks
        train_ds = AutslLandmarks("train", augment=not args.no_augment)
        val_ds = AutslLandmarks("val")
        test_ds = AutslLandmarks("test")
        if len(train_ds) == 0 or len(val_ds) == 0:
            raise SystemExit("Egitim/dogrulama verisi bos: landmark cikarma bitti mi?")

    train_dl = DataLoader(train_ds, batch_size=args.batch, shuffle=True, drop_last=True)
    val_dl = DataLoader(val_ds, batch_size=args.batch)

    in_dim = 196 if args.velocity else 98
    feat_fn = add_velocity if args.velocity else None
    if args.arch == "gru":
        model = GruNet(in_dim=in_dim, n_classes=args.classes)
    else:
        model = TidNet(in_dim=in_dim, n_classes=args.classes)
    model = model.to(device)
    amp = args.arch != "gru"  # GRU'yu tam hassasiyetle calistir
    n_params = sum(p.numel() for p in model.parameters()) / 1e6
    print(f"{name} | {device} | {n_params:.2f} M parametre | "
          f"egitim {len(train_ds)}, dogrulama {len(val_ds)}")

    criterion = nn.CrossEntropyLoss(label_smoothing=0.1)
    optimizer = torch.optim.AdamW(model.parameters(), lr=args.lr, weight_decay=0.01)
    total_steps = args.epochs * len(train_dl)
    scheduler = cosine_with_warmup(optimizer, min(500, total_steps // 10), total_steps)

    CKPT_DIR.mkdir(exist_ok=True)
    best = 0.0
    for epoch in range(1, args.epochs + 1):
        t0 = time.time()
        tr_loss, tr_acc = run_epoch(model, train_dl, criterion, device, optimizer,
                                    scheduler, feat_fn, amp)
        va_loss, va_acc = run_epoch(model, val_dl, criterion, device,
                                    feat_fn=feat_fn, amp=amp)
        mark = ""
        if va_acc > best:
            best = va_acc
            torch.save(model.state_dict(), ckpt)
            mark = "  <- en iyi"
        print(f"epoch {epoch:3d}/{args.epochs} | egitim {tr_loss:.3f} / %{tr_acc*100:.1f} | "
              f"dogrulama {va_loss:.3f} / %{va_acc*100:.1f} | {time.time()-t0:.0f} sn{mark}")

    print(f"En iyi dogrulama dogrulugu: %{best*100:.2f}")
    te_acc = float("nan")
    if test_ds is not None and len(test_ds):
        model.load_state_dict(torch.load(ckpt, map_location=device))
        _, te_acc = run_epoch(model, DataLoader(test_ds, batch_size=args.batch),
                              criterion, device, feat_fn=feat_fn, amp=amp)
        print(f"TEST dogrulugu ({len(test_ds)} ornek): %{te_acc*100:.2f}")
    if not args.synthetic:
        log_result([name, args.arch, not args.no_augment, args.velocity, args.epochs,
                    f"{n_params:.3f}", f"{best*100:.2f}", f"{te_acc*100:.2f}"])
        print(f"Kaydedildi: checkpoints\\{name}.pt  |  tablo: checkpoints\\results.csv")


if __name__ == "__main__":
    main()