// Minimal GLB loader for the single-mesh lunar rock asset. It reads the binary
// glTF container directly and builds one THREE.BufferGeometry + PBR material,
// avoiding a dependency on the separate GLTFLoader examples module.
export async function loadMoonRock(THREE, url) {
  const buffer = await (await fetch(url)).arrayBuffer();
  const view = new DataView(buffer);
  const decoder = new TextDecoder();
  let offset = 12, json = null, binOffset = 0, binLength = 0;
  while (offset + 8 <= buffer.byteLength) {
    const chunkLength = view.getUint32(offset, true);
    const chunkType = decoder.decode(new Uint8Array(buffer, offset + 4, 4));
    const chunkStart = offset + 8;
    if (chunkType === 'JSON') {
      json = JSON.parse(decoder.decode(new Uint8Array(buffer, chunkStart, chunkLength)));
    } else if (chunkType === 'BIN\0' || chunkType === 'BIN ') {
      binOffset = chunkStart;
      binLength = chunkLength;
    }
    offset = chunkStart + chunkLength;
  }
  if (!json || !binOffset) throw new Error('Invalid GLB: missing JSON or BIN chunk');

  const componentSize = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
  const componentArray = {
    5120: Int8Array, 5121: Uint8Array, 5122: Int16Array,
    5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array,
  };
  const itemSize = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };

  function accessorAttribute(index) {
    const acc = json.accessors[index];
    const bv = json.bufferViews[acc.bufferView];
    const size = componentSize[acc.componentType];
    const stride = bv.byteStride || 0;
    const bytes = acc.count * size * itemSize[acc.type];
    if (!stride || stride === size * itemSize[acc.type]) {
      const start = binOffset + (bv.byteOffset || 0) + (acc.byteOffset || 0);
      const TypedArray = componentArray[acc.componentType];
      return new THREE.BufferAttribute(
        new TypedArray(buffer, start, acc.count * itemSize[acc.type]), itemSize[acc.type],
      );
    }
    // De-interleave strided accessors.
    const out = new componentArray[acc.componentType](acc.count * itemSize[acc.type]);
    const start = binOffset + (bv.byteOffset || 0) + (acc.byteOffset || 0);
    const dv = new DataView(buffer);
    for (let i = 0; i < acc.count; i++) {
      for (let c = 0; c < itemSize[acc.type]; c++) {
        const at = start + i * stride + c * size;
        const value = acc.componentType === 5126 ? dv.getFloat32(at, true)
          : acc.componentType === 5125 ? dv.getUint32(at, true)
            : acc.componentType === 5123 ? dv.getUint16(at, true)
              : acc.componentType === 5121 ? dv.getUint8(at) : dv.getInt16(at, true);
        out[i * itemSize[acc.type] + c] = value;
      }
    }
    return new THREE.BufferAttribute(out, itemSize[acc.type]);
  }

  const rootNode = json.nodes[json.scenes[json.scene ?? 0].nodes[0]] || json.nodes[0];
  const primitive = json.meshes[rootNode.mesh ?? 0].primitives[0];
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', accessorAttribute(primitive.attributes.POSITION));
  if (primitive.attributes.NORMAL !== undefined) {
    geometry.setAttribute('normal', accessorAttribute(primitive.attributes.NORMAL));
  }
  if (primitive.attributes.TEXCOORD_0 !== undefined) {
    geometry.setAttribute('uv', accessorAttribute(primitive.attributes.TEXCOORD_0));
  }
  if (primitive.indices !== undefined) {
    const indices = accessorAttribute(primitive.indices);
    geometry.setIndex(indices);
  }
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();

  async function loadTexture(imageIndex, colorSpace) {
    const image = json.images[imageIndex];
    const bv = json.bufferViews[image.bufferView];
    const start = binOffset + (bv.byteOffset || 0);
    const blob = new Blob([new Uint8Array(buffer, start, bv.byteLength)], { type: image.mimeType || 'image/png' });
    const bitmap = await createImageBitmap(blob, { imageOrientation: 'none' });
    const texture = new THREE.Texture(bitmap);
    texture.flipY = false;
    texture.colorSpace = colorSpace;
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.needsUpdate = true;
    return texture;
  }

  const materialDef = json.materials[primitive.material ?? 0] || {};
  const pbr = materialDef.pbrMetallicRoughness || {};
  const material = new THREE.MeshStandardMaterial({
    color: new THREE.Color().fromArray(pbr.baseColorFactor || [1, 1, 1, 1]),
    metalness: pbr.metallicFactor ?? 1,
    roughness: pbr.roughnessFactor ?? 1,
    side: materialDef.doubleSided ? THREE.DoubleSide : THREE.FrontSide,
  });
  if (pbr.baseColorTexture) {
    material.map = await loadTexture(json.textures[pbr.baseColorTexture.index].source, THREE.SRGBColorSpace);
  }
  if (pbr.metallicRoughnessTexture) {
    const mr = await loadTexture(json.textures[pbr.metallicRoughnessTexture.index].source, THREE.NoColorSpace);
    material.metalnessMap = mr;
    material.roughnessMap = mr;
  }
  if (materialDef.normalTexture) {
    material.normalMap = await loadTexture(json.textures[materialDef.normalTexture.index].source, THREE.NoColorSpace);
  }
  material.needsUpdate = true;
  return { geometry, material };
}
