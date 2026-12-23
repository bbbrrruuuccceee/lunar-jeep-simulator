#!/usr/bin/env python3
"""Bake a top-surface-only Moon ground texture from the terrain GLB.

Only upward-facing vertices (normal.y > 0.35) are projected top-down into a
square texture, sampling the GLB's base-colour and normal atlases through their
UVs. Vertical side faces, underside and side texture strips are excluded.
"""
import io
import struct
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

SRC = Path(sys.argv[1]) if len(sys.argv) > 1 else Path('models/moon_texture.glb')
OUT_BASE = Path(sys.argv[2]) if len(sys.argv) > 2 else Path('models/moon_ground.jpg')
OUT_NORMAL = Path(sys.argv[3]) if len(sys.argv) > 3 else Path('models/moon_ground_normal.jpg')
SIZE = 768

raw = SRC.read_bytes()
offset = 12
json_chunk = bin_chunk = None
while offset + 8 <= len(raw):
    clen, ctype = struct.unpack_from('<II', raw, offset)
    chunk = raw[offset + 8:offset + 8 + clen]
    if ctype == 0x4E4F534A:
        json_chunk = __import__('json').loads(chunk.decode('utf-8'))
    elif ctype == 0x004E4942:
        bin_chunk = chunk
    offset += 8 + clen
assert json_chunk is not None and bin_chunk is not None

def acc(idx):
    a = json_chunk['accessors'][idx]
    bv = json_chunk['bufferViews'][a['bufferView']]
    dt = {5126: np.float32, 5125: np.uint32, 5123: np.uint16}[a['componentType']]
    ncomp = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3}[a['type']]
    start = bv.get('byteOffset', 0) + a.get('byteOffset', 0)
    return np.frombuffer(bin_chunk, dtype=dt, count=a['count'] * ncomp, offset=start).reshape(-1, ncomp)

prim = json_chunk['meshes'][0]['primitives'][0]
pos = acc(prim['attributes']['POSITION'])
uv = acc(prim['attributes']['TEXCOORD_0'])
nrm = acc(prim['attributes']['NORMAL'])
mat = json_chunk['materials'][0]
pbr = mat['pbrMetallicRoughness']

def image_array(ref, size):
    source = json_chunk['textures'][ref['index']]['source']
    img = json_chunk['images'][source]
    bv = json_chunk['bufferViews'][img['bufferView']]
    raw_img = bin_chunk[bv.get('byteOffset', 0):bv.get('byteOffset', 0) + bv['byteLength']]
    im = Image.open(io.BytesIO(raw_img)).convert('RGB')
    im.thumbnail((size, size), Image.Resampling.LANCZOS)
    return np.asarray(im, dtype=np.float64) / 255.0

base = image_array(pbr['baseColorTexture'], 2048)
normal = image_array(mat['normalTexture'], 2048)
h, w, _ = base.shape


def sample(tex, u, v):
    x = np.clip((u * (w - 1)).astype(np.int32), 0, w - 1)
    y = np.clip((v * (h - 1)).astype(np.int32), 0, h - 1)
    return tex[y, x]


def bake(tex, colors):
    accum = np.zeros((SIZE, SIZE, 3), dtype=np.float64)
    counts = np.zeros((SIZE, SIZE), dtype=np.float64)
    # Splat with a small 3x3 footprint so every top-surface vertex contributes
    # to a continuous projected map.
    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1):
            yy = np.clip(iz + dy, 0, SIZE - 1)
            xx = np.clip(ix + dx, 0, SIZE - 1)
            np.add.at(accum, (yy, xx), colors)
            np.add.at(counts, (yy, xx), 1.0)
    for _ in range(24):
        missing = counts == 0
        if not missing.any():
            break
        pad_a = np.pad(accum, ((1, 1), (1, 1), (0, 0)), mode='edge')
        pad_c = np.pad(counts, ((1, 1), (1, 1)), mode='edge')
        neighbor_sum = np.zeros_like(accum)
        neighbor_count = np.zeros_like(counts)
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (1, -1), (-1, 1), (-1, -1)):
            neighbor_sum += pad_a[1 + dy:1 + dy + SIZE, 1 + dx:1 + dx + SIZE]
            neighbor_count += pad_c[1 + dy:1 + dy + SIZE, 1 + dx:1 + dx + SIZE]
        fill = missing & (neighbor_count > 0)
        accum[fill] = neighbor_sum[fill] / neighbor_count[fill, None]
        counts[fill] = neighbor_count[fill]
    # Any remaining cells take the overall mean.
    if (counts == 0).any():
        mean = colors.mean(axis=0)
        accum[counts == 0] = mean
    return np.clip(accum / np.maximum(counts, 1)[..., None], 0, 1)


# Keep only upward-facing geometry: no vertical side faces, no underside.
mask = nrm[:, 1] > 0.35
p = pos[mask]
uvs = uv[mask]
# Project the top surface only; crop a small border inside its footprint.
x0, x1 = np.percentile(p[:, 0], [2, 98])
z0, z1 = np.percentile(p[:, 2], [2, 98])
ix = np.clip(((p[:, 0] - x0) / max(x1 - x0, 1e-6) * (SIZE - 1)).astype(np.int32), 0, SIZE - 1)
iz = np.clip(((p[:, 2] - z0) / max(z1 - z0, 1e-6) * (SIZE - 1)).astype(np.int32), 0, SIZE - 1)
base_colors = sample(base, uvs[:, 0], uvs[:, 1])
normal_colors = sample(normal, uvs[:, 0], uvs[:, 1])

base_out = bake(base, base_colors)
normal_out = bake(normal, normal_colors)
base_img = Image.fromarray((base_out * 255).astype(np.uint8)).resize((1024, 1024), Image.Resampling.LANCZOS)
normal_img = Image.fromarray((normal_out * 255).astype(np.uint8)).resize((1024, 1024), Image.Resampling.LANCZOS)
base_img = base_img.filter(ImageFilter.MedianFilter(5)).filter(ImageFilter.GaussianBlur(0.6))
normal_img = normal_img.filter(ImageFilter.MedianFilter(5)).filter(ImageFilter.GaussianBlur(0.6))
base_img.save(OUT_BASE, quality=88, optimize=True)
normal_img.save(OUT_NORMAL, quality=92, optimize=True)
print('top vertices', int(mask.sum()), 'of', len(pos), 'wrote', OUT_BASE, OUT_NORMAL)
