#!/usr/bin/env python3
"""Reduce the desktop Moon rock GLB to a fast game-ready rock asset.

Uses vertex clustering to cut ~2M triangles to ~20k, averages UVs, recomputes
area-weighted normals, re-centres the mesh around its vertical middle, and
downsamples the three embedded PBR textures to 512px. Writes a standard GLB.
"""
import io
import json
import struct
import sys
from pathlib import Path

import numpy as np
from PIL import Image

SRC = Path(sys.argv[1]) if len(sys.argv) > 1 else Path('/Users/bruceyan/Desktop/Moon rock.glb')
DST = Path(sys.argv[2]) if len(sys.argv) > 2 else Path('models/moon_rock.glb')
GRID = int(sys.argv[3]) if len(sys.argv) > 3 else 48
TEX = int(sys.argv[4]) if len(sys.argv) > 4 else 512

with SRC.open('rb') as f:
    data = f.read()

magic, version, total_len = struct.unpack_from('<4sII', data, 0)
assert magic == b'glTF'
offset = 12
json_chunk = bin_chunk = None
while offset + 8 <= len(data):
    clen, ctype = struct.unpack_from('<II', data, offset)
    chunk = data[offset + 8:offset + 8 + clen]
    if ctype == 0x4E4F534A:
        json_chunk = json.loads(chunk.decode('utf-8'))
    elif ctype == 0x004E4942:
        bin_chunk = chunk
    offset += 8 + clen
assert json_chunk is not None and bin_chunk is not None

comp_dtype = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
ncomp = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}


def accessor(idx):
    acc = json_chunk['accessors'][idx]
    bv = json_chunk['bufferViews'][acc['bufferView']]
    dtype = comp_dtype[acc['componentType']]
    count = acc['count'] * ncomp[acc['type']]
    stride = bv.get('byteStride')
    start = bv.get('byteOffset', 0) + acc.get('byteOffset', 0)
    if stride and stride != np.dtype(dtype).itemsize * ncomp[acc['type']]:
        raw = np.frombuffer(bin_chunk, dtype=np.uint8, count=bv['byteLength'], offset=bv.get('byteOffset', 0))
        rows = raw[stride:stride * acc['count']].reshape(acc['count'], stride)[:, :np.dtype(dtype).itemsize * ncomp[acc['type']]]
        return np.frombuffer(rows.tobytes(), dtype=dtype).reshape(-1, ncomp[acc['type']])
    arr = np.frombuffer(bin_chunk, dtype=dtype, count=count, offset=start)
    return arr.reshape(-1, ncomp[acc['type']])


prim = json_chunk['meshes'][0]['primitives'][0]
pos_all = accessor(prim['attributes']['POSITION']).astype(np.float64)
uv_all = accessor(prim['attributes']['TEXCOORD_0']).astype(np.float64)
idx_all = accessor(prim['indices']).reshape(-1, 3).astype(np.int64)
print('original', pos_all.shape, idx_all.shape)

# Vertex clustering.
mn = pos_all.min(axis=0)
mx = pos_all.max(axis=0)
cells = np.floor((pos_all - mn) / np.maximum(mx - mn, 1e-9) * (GRID - 1) + 0.5).astype(np.int64)
cell_id = (cells[:, 0] * GRID + cells[:, 1]) * GRID + cells[:, 2]
uniq, inv = np.unique(cell_id, return_inverse=True)
new_count = len(uniq)
sum_pos = np.zeros((new_count, 3))
sum_uv = np.zeros((new_count, 2))
counts = np.zeros(new_count)
np.add.at(sum_pos, inv, pos_all)
np.add.at(sum_uv, inv, uv_all)
np.add.at(counts, inv, 1)
new_pos = sum_pos / counts[:, None]
new_uv = sum_uv / counts[:, None]

tri = np.unique(np.sort(inv[idx_all], axis=1), axis=0)
tri = tri[(tri[:, 0] != tri[:, 1]) & (tri[:, 1] != tri[:, 2]) & (tri[:, 0] != tri[:, 2])]
print('clustered', new_count, 'vertices', len(tri), 'triangles')

# Area-weighted smooth normals.
p0, p1, p2 = new_pos[tri[:, 0]], new_pos[tri[:, 1]], new_pos[tri[:, 2]]
face_n = np.cross(p1 - p0, p2 - p0)
new_n = np.zeros_like(new_pos)
for k in range(3):
    np.add.at(new_n, tri[:, k], face_n)
new_n /= np.maximum(np.linalg.norm(new_n, axis=1, keepdims=True), 1e-12)

# Normalize for easy game scaling: x,z within +-1, y centred within +-1.
new_pos[:, 0] /= 0.94
new_pos[:, 2] /= 0.94
new_pos[:, 1] = (new_pos[:, 1] - 0.75) / 0.75

# Downsample embedded textures.
def image_bytes(image_index):
    img = json_chunk['images'][image_index]
    bv = json_chunk['bufferViews'][img['bufferView']]
    raw = bin_chunk[bv.get('byteOffset', 0):bv.get('byteOffset', 0) + bv['byteLength']]
    return raw, img.get('mimeType', 'image/png')


def encode_texture(image_index, fmt='JPEG', quality=86):
    raw, mime = image_bytes(image_index)
    im = Image.open(io.BytesIO(raw)).convert('RGB')
    im.thumbnail((TEX, TEX), Image.Resampling.LANCZOS)
    out = io.BytesIO()
    if fmt == 'JPEG':
        im.save(out, format='JPEG', quality=quality, optimize=True)
        return out.getvalue(), 'image/jpeg'
    im.save(out, format='PNG', optimize=True)
    return out.getvalue(), 'image/png'


# Emit BIN with aligned chunks.
bin_parts = []
buffer_views = []
accessors = []
byte_offset = 0


def add_view(payload, target=None):
    global byte_offset
    while byte_offset % 4:
        bin_parts.append(b'\x00')
        byte_offset += 1
    start = byte_offset
    bin_parts.append(payload)
    byte_offset += len(payload)
    bv = {'buffer': 0, 'byteOffset': start, 'byteLength': len(payload)}
    if target:
        bv['target'] = target
    buffer_views.append(bv)
    return len(buffer_views) - 1


def add_accessor(arr, typ, target, minmax=False):
    view = add_view(arr.tobytes(), target)
    acc = {'bufferView': view, 'componentType': 5126, 'count': int(arr.shape[0]), 'type': typ}
    if minmax:
        acc['min'] = arr.min(axis=0).tolist()
        acc['max'] = arr.max(axis=0).tolist()
    accessors.append(acc)
    return len(accessors) - 1


pos32 = new_pos.astype('<f4')
nrm32 = new_n.astype('<f4')
uv32 = new_uv.astype('<f4')
tri32 = tri.astype('<u4').reshape(-1)
a_pos = add_accessor(pos32, 'VEC3', 34962, True)
a_nrm = add_accessor(nrm32, 'VEC3', 34962)
a_uv = add_accessor(uv32, 'VEC2', 34962)
view_idx = add_view(tri32.tobytes(), 34963)
accessors.append({'bufferView': view_idx, 'componentType': 5125, 'count': int(tri32.size), 'type': 'SCALAR'})
a_idx = len(accessors) - 1

mat = json_chunk['materials'][0]
pbr = mat.get('pbrMetallicRoughness', {})
tex_indices = {}
images = []
textures = []
tex_specs = [
    ('base', pbr.get('baseColorTexture'), 'JPEG', 86),
    ('mr', pbr.get('metallicRoughnessTexture'), 'JPEG', 86),
    ('normal', mat.get('normalTexture'), 'JPEG', 90),
]
for name, ref, fmt, quality in tex_specs:
    if not ref:
        continue
    source_index = json_chunk['textures'][ref['index']]['source']
    payload, mime = encode_texture(source_index, fmt, quality)
    image_view = add_view(payload)
    images.append({'bufferView': image_view, 'mimeType': mime})
    textures.append({'source': len(images) - 1, 'sampler': 0})
    tex_indices[name] = len(textures) - 1

material = {
    'name': 'MoonRockOptimized',
    'pbrMetallicRoughness': {
        'baseColorFactor': [1, 1, 1, 1],
        'metallicFactor': pbr.get('metallicFactor', 1),
        'roughnessFactor': pbr.get('roughnessFactor', 1),
    },
    'doubleSided': True,
}
if 'base' in tex_indices:
    material['pbrMetallicRoughness']['baseColorTexture'] = {'index': tex_indices['base']}
if 'mr' in tex_indices:
    material['pbrMetallicRoughness']['metallicRoughnessTexture'] = {'index': tex_indices['mr']}
if 'normal' in tex_indices:
    material['normalTexture'] = {'index': tex_indices['normal']}

out_json = {
    'asset': {'version': '2.0', 'generator': 'lunar rover rock optimizer'},
    'scene': 0,
    'scenes': [{'nodes': [0]}],
    'nodes': [{'mesh': 0}],
    'meshes': [{'primitives': [{
        'attributes': {'POSITION': a_pos, 'NORMAL': a_nrm, 'TEXCOORD_0': a_uv},
        'indices': a_idx, 'mode': 4, 'material': 0,
    }]}],
    'materials': [material],
    'textures': textures,
    'images': images,
    'samplers': [{'magFilter': 9729, 'minFilter': 9987, 'wrapS': 10497, 'wrapT': 10497}],
    'accessors': accessors,
    'bufferViews': buffer_views,
    'buffers': [{'byteLength': byte_offset}],
}
# pad JSON to 4 bytes
json_bytes = json.dumps(out_json, separators=(',', ':')).encode('utf-8')
while len(json_bytes) % 4:
    json_bytes += b' '
while byte_offset % 4:
    bin_parts.append(b'\x00')
    byte_offset += 1
bin_bytes = b''.join(bin_parts)
out_json['buffers'][0]['byteLength'] = len(bin_bytes)
json_bytes = json.dumps(out_json, separators=(',', ':')).encode('utf-8')
while len(json_bytes) % 4:
    json_bytes += b' '
total = 12 + 8 + len(json_bytes) + 8 + len(bin_bytes)
with DST.open('wb') as f:
    f.write(struct.pack('<4sII', b'glTF', 2, total))
    f.write(struct.pack('<II', len(json_bytes), 0x4E4F534A))
    f.write(json_bytes)
    f.write(struct.pack('<II', len(bin_bytes), 0x004E4942))
    f.write(bin_bytes)
print('wrote', DST, DST.stat().st_size, 'bytes; triangles', len(tri), 'textures', [len(encode_texture(json_chunk['textures'][r['index']]['source'], f, q)[0]) for _, r, f, q in tex_specs if r])
