"""TID-NET: landmark dizisi (B, T, 98) -> 226 sinif (Transformer encoder)"""
import math

import torch
import torch.nn as nn


class PositionalEncoding(nn.Module):
    def __init__(self, d_model, max_len=256):
        super().__init__()
        pe = torch.zeros(max_len, d_model)
        pos = torch.arange(max_len).unsqueeze(1)
        div = torch.exp(torch.arange(0, d_model, 2) * (-math.log(10000.0) / d_model))
        pe[:, 0::2] = torch.sin(pos * div)
        pe[:, 1::2] = torch.cos(pos * div)
        self.register_buffer("pe", pe.unsqueeze(0))

    def forward(self, x):
        return x + self.pe[:, : x.size(1)]


class TidNet(nn.Module):
    def __init__(self, in_dim=98, d_model=128, n_heads=4, n_layers=3,
                 ff=256, n_classes=226, dropout=0.2):
        super().__init__()
        self.proj = nn.Sequential(
            nn.Linear(in_dim, d_model), nn.LayerNorm(d_model), nn.Dropout(dropout)
        )
        self.cls = nn.Parameter(torch.zeros(1, 1, d_model))  # sinif token'i
        self.pos = PositionalEncoding(d_model)
        layer = nn.TransformerEncoderLayer(
            d_model, n_heads, ff, dropout, batch_first=True, norm_first=True
        )
        self.encoder = nn.TransformerEncoder(layer, n_layers, enable_nested_tensor=False)
        self.norm = nn.LayerNorm(d_model)
        self.head = nn.Linear(d_model, n_classes)

    def forward(self, x):  # x: (B, T, 98)
        x = self.proj(x)
        cls = self.cls.expand(x.size(0), -1, -1)
        x = torch.cat([cls, x], dim=1)
        x = self.pos(x)
        x = self.encoder(x)
        return self.head(self.norm(x[:, 0]))


if __name__ == "__main__":
    device = "cuda" if torch.cuda.is_available() else "cpu"
    model = TidNet().to(device)
    x = torch.randn(8, 48, 98, device=device)
    y = model(x)
    n_params = sum(p.numel() for p in model.parameters()) / 1e6
    print(device, tuple(y.shape), f"{n_params:.2f} M parametre")