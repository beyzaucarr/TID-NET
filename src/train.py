"""Egitim dongusu. Simdilik sahte veriyle (--synthetic) test edilir.

Kullanim (proje klasorunden):
  python src\\train.py --synthetic
"""
import argparse
import time
from pathlib import Path

import torch
import torch.nn as nn
from torch.utils.data import DataLoader, Dataset

from model import TidNet

ROOT = Path(__file__).resolve().parent.parent
CKPT_DIR = ROOT / "checkpoints"


class SyntheticDataset(Dataset):
    """Her sinifin sabit bir 'prototip' dizisi var, uzerine gurultu eklenir.
    Amac: egitim dongusunun ve GPU'nun calistigini dogrulamak."""

    def __init__(self, n, n_classes, T=48, dim=98, seed=0, noise=0.5):
        g = torch.Generator().manual_seed(1234)  # train ve val ayni prototipleri kullanir
        self.protos = torch.randn(n_classes, T, dim, generator=g)
        g2 = torch.Generator().manual_seed(seed)
        self.y = torch.randint(0, n_classes, (n,), generator=g2)
        self.noise = torch.randn(n, T, dim, generator=g2) * noise

    def __len__(self):
        return len(self.y)

    def __getitem__(self, i):
        return self.protos[self.y[i]] + self.noise[i], self.y[i]


def run_epoch(model, loader, criterion, device, optimizer=None):
    train = optimizer is not None
    model.train(train)
    total_loss, correct, n = 0.0, 0, 0
    with torch.set_grad_enabled(train):
        for x, y in loader:
            x, y = x.to(device), y.to(device)
            with torch.autocast(device_type="cuda", dtype=torch.bfloat16,
                                enabled=(device == "cuda")):
                logits = model(x)
            loss = criterion(logits.float(), y)
            if train:
                optimizer.zero_grad(set_to_none=True)
                loss.backward()
                nn.utils.clip_grad_norm_(model.parameters(), 1.0)
                optimizer.step()
            total_loss += loss.item() * len(y)
            correct += (logits.argmax(1) == y).sum().item()
            n += len(y)
    return total_loss / n, correct / n


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--synthetic", action="store_true")
    ap.add_argument("--epochs", type=int, default=15)
    ap.add_argument("--batch", type=int, default=64)
    ap.add_argument("--lr", type=float, default=1e-3)
    ap.add_argument("--classes", type=int, default=20)
    args = ap.parse_args()

    if not args.synthetic:
        raise SystemExit("Gercek veri modu henuz yok: AUTSL gelince dataset.py baglanacak. "
                         "Simdilik --synthetic kullan.")

    device = "cuda" if torch.cuda.is_available() else "cpu"
    print("Cihaz:", device, torch.cuda.get_device_name(0) if device == "cuda" else "")
    torch.manual_seed(0)

    train_ds = SyntheticDataset(2000, args.classes, seed=1)
    val_ds = SyntheticDataset(400, args.classes, seed=2)
    train_dl = DataLoader(train_ds, batch_size=args.batch, shuffle=True, num_workers=0)
    val_dl = DataLoader(val_ds, batch_size=args.batch, shuffle=False, num_workers=0)

    model = TidNet(n_classes=args.classes).to(device)
    criterion = nn.CrossEntropyLoss(label_smoothing=0.1)
    optimizer = torch.optim.AdamW(model.parameters(), lr=args.lr, weight_decay=1e-2)
    scheduler = torch.optim.lr_scheduler.CosineAnnealingLR(optimizer, T_max=args.epochs)

    CKPT_DIR.mkdir(exist_ok=True)
    best = 0.0
    for epoch in range(1, args.epochs + 1):
        t0 = time.time()
        tr_loss, tr_acc = run_epoch(model, train_dl, criterion, device, optimizer)
        va_loss, va_acc = run_epoch(model, val_dl, criterion, device)
        scheduler.step()
        flag = ""
        if va_acc > best:
            best = va_acc
            torch.save(model.state_dict(), CKPT_DIR / "best.pt")
            flag = " *kaydedildi"
        print(f"Epoch {epoch:02d} | train loss {tr_loss:.3f} acc {tr_acc:.3f} | "
              f"val loss {va_loss:.3f} acc {va_acc:.3f} | {time.time()-t0:.1f}s{flag}")


if __name__ == "__main__":
    main()