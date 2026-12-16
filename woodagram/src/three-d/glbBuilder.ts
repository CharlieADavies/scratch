import { TEXTURE_PRESETS, type TextureId, type WoodPart } from '../types/project';
import { buildWoodPartVertexData } from './geometry';
import { renderProceduralTexturePngBytes } from './textures';

function hexToRgbaLinear(hex: string): [number, number, number, number] {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  // sRGB -> linear approximation for glTF pbrMetallicRoughness baseColorFactor
  const toLinear = (c: number) =>
    c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  return [toLinear(r), toLinear(g), toLinear(b), 1.0];
}

function padTo4Bytes(byteLength: number): number {
  return (4 - (byteLength % 4)) % 4;
}

/**
 * Self-contained binary glTF 2.0 (.glb) serializer for WoodPart assemblies.
 * Converts left-handed millimeter coordinates (X right, Y up, Z front->back)
 * into standard right-handed glTF 2.0 meter coordinates (1 unit = 1 m, +Y up),
 * preserving watertight extruded holes/tunnels and embedded 512x512 cartoon textures.
 */
export async function buildPartsGlbBlob(parts: WoodPart[]): Promise<Blob> {
  const visibleParts = parts.filter((p) => p.visible !== false);

  const bufferViews: Array<{
    buffer: number;
    byteOffset: number;
    byteLength: number;
    target?: number;
  }> = [];
  const accessors: Array<Record<string, unknown>> = [];
  const images: Array<{ bufferView: number; mimeType: string; name: string }> = [];
  const textures: Array<{ sampler: number; source: number; name: string }> = [];
  const materials: Array<Record<string, unknown>> = [];
  const meshes: Array<Record<string, unknown>> = [];
  const nodes: Array<Record<string, unknown>> = [];

  const binChunks: Uint8Array[] = [];
  let binOffset = 0;

  const appendBinChunk = (bytes: Uint8Array, target?: number): number => {
    const padBefore = padTo4Bytes(binOffset);
    if (padBefore > 0) {
      binChunks.push(new Uint8Array(padBefore));
      binOffset += padBefore;
    }
    const viewIndex = bufferViews.length;
    const bv: {
      buffer: number;
      byteOffset: number;
      byteLength: number;
      target?: number;
    } = {
      buffer: 0,
      byteOffset: binOffset,
      byteLength: bytes.byteLength,
    };
    if (target !== undefined) {
      bv.target = target;
    }
    bufferViews.push(bv);
    binChunks.push(bytes);
    binOffset += bytes.byteLength;
    return viewIndex;
  };

  // Build deduplicated PBR materials (with embedded procedural PNG textures when 2D canvas is available)
  const materialIndexByTex = new Map<TextureId, number>();
  const usedTextureIds = Array.from(new Set(visibleParts.map((p) => p.texture)));

  for (const texId of usedTextureIds) {
    const preset =
      TEXTURE_PRESETS.find((t) => t.id === texId) ?? TEXTURE_PRESETS[0];
    const pngBytes = await renderProceduralTexturePngBytes(texId);

    const matIndex = materials.length;
    if (pngBytes && pngBytes.byteLength > 0) {
      const imgViewIdx = appendBinChunk(pngBytes);
      const imgIdx = images.length;
      images.push({
        bufferView: imgViewIdx,
        mimeType: 'image/png',
        name: `tex-${texId}`,
      });
      const gltfTexIdx = textures.length;
      textures.push({
        sampler: 0,
        source: imgIdx,
        name: preset.label,
      });
      materials.push({
        name: preset.label,
        pbrMetallicRoughness: {
          baseColorTexture: { index: gltfTexIdx },
          baseColorFactor: [1, 1, 1, 1],
          metallicFactor: 0.0,
          roughnessFactor: 0.78,
        },
      });
    } else {
      materials.push({
        name: preset.label,
        pbrMetallicRoughness: {
          baseColorFactor: hexToRgbaLinear(preset.baseHex),
          metallicFactor: 0.0,
          roughnessFactor: 0.78,
        },
      });
    }
    materialIndexByTex.set(texId, matIndex);
  }

  // Scale mm -> meters (0.001) per glTF 2.0 specification, flipping Z to right-handed
  const SCALE = 0.001;

  for (let pIdx = 0; pIdx < visibleParts.length; pIdx++) {
    const part = visibleParts[pIdx];
    const vd = buildWoodPartVertexData(part);
    const srcPos = vd.positions;
    const srcNorm = vd.normals;
    const srcUv = vd.uvs;
    const srcInd = vd.indices;

    if (!srcPos || !srcNorm || !srcUv || !srcInd || srcPos.length === 0) {
      continue;
    }

    const vertexCount = Math.floor(srcPos.length / 3);
    const posArr = new Float32Array(vertexCount * 3);
    const normArr = new Float32Array(vertexCount * 3);
    const uvArr = new Float32Array(vertexCount * 2);

    let minX = Infinity;
    let minY = Infinity;
    let minZ = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    let maxZ = -Infinity;

    for (let i = 0; i < vertexCount; i++) {
      const px = Number(srcPos[i * 3]) * SCALE;
      const py = Number(srcPos[i * 3 + 1]) * SCALE;
      const pz = -Number(srcPos[i * 3 + 2]) * SCALE;

      posArr[i * 3] = px;
      posArr[i * 3 + 1] = py;
      posArr[i * 3 + 2] = pz;

      if (px < minX) minX = px;
      if (py < minY) minY = py;
      if (pz < minZ) minZ = pz;
      if (px > maxX) maxX = px;
      if (py > maxY) maxY = py;
      if (pz > maxZ) maxZ = pz;

      const nx = Number(srcNorm[i * 3]);
      const ny = Number(srcNorm[i * 3 + 1]);
      const nz = -Number(srcNorm[i * 3 + 2]);
      const nLen = Math.hypot(nx, ny, nz) || 1;
      normArr[i * 3] = nx / nLen;
      normArr[i * 3 + 1] = ny / nLen;
      normArr[i * 3 + 2] = nz / nLen;

      uvArr[i * 2] = Number(srcUv[i * 2]);
      uvArr[i * 2 + 1] = 1 - Number(srcUv[i * 2 + 1]);
    }

    // Reverse triangle winding [i0, i2, i1] so outward CCW faces match right-handed -Z flip
    const indexCount = srcInd.length;
    const indArr = new Uint32Array(indexCount);
    for (let t = 0; t + 2 < indexCount; t += 3) {
      indArr[t] = Number(srcInd[t]);
      indArr[t + 1] = Number(srcInd[t + 2]);
      indArr[t + 2] = Number(srcInd[t + 1]);
    }

    const posView = appendBinChunk(
      new Uint8Array(posArr.buffer, posArr.byteOffset, posArr.byteLength),
      34962 // ARRAY_BUFFER
    );
    const normView = appendBinChunk(
      new Uint8Array(normArr.buffer, normArr.byteOffset, normArr.byteLength),
      34962
    );
    const uvView = appendBinChunk(
      new Uint8Array(uvArr.buffer, uvArr.byteOffset, uvArr.byteLength),
      34962
    );
    const indView = appendBinChunk(
      new Uint8Array(indArr.buffer, indArr.byteOffset, indArr.byteLength),
      34963 // ELEMENT_ARRAY_BUFFER
    );

    const posAcc = accessors.length;
    accessors.push({
      bufferView: posView,
      componentType: 5126, // FLOAT
      count: vertexCount,
      type: 'VEC3',
      min: [minX, minY, minZ],
      max: [maxX, maxY, maxZ],
    });

    const normAcc = accessors.length;
    accessors.push({
      bufferView: normView,
      componentType: 5126,
      count: vertexCount,
      type: 'VEC3',
    });

    const uvAcc = accessors.length;
    accessors.push({
      bufferView: uvView,
      componentType: 5126,
      count: vertexCount,
      type: 'VEC2',
    });

    const indAcc = accessors.length;
    accessors.push({
      bufferView: indView,
      componentType: 5125, // UNSIGNED_INT
      count: indexCount,
      type: 'SCALAR',
    });

    const meshIdx = meshes.length;
    meshes.push({
      name: part.name || `Part ${pIdx + 1}`,
      primitives: [
        {
          attributes: {
            POSITION: posAcc,
            NORMAL: normAcc,
            TEXCOORD_0: uvAcc,
          },
          indices: indAcc,
          material: materialIndexByTex.get(part.texture) ?? 0,
        },
      ],
    });

    nodes.push({
      name: part.name || `Part ${pIdx + 1}`,
      mesh: meshIdx,
    });
  }

  // Pad binary buffer to 4-byte boundary per GLB 2.0 spec
  const finalBinPad = padTo4Bytes(binOffset);
  if (finalBinPad > 0) {
    binChunks.push(new Uint8Array(finalBinPad));
    binOffset += finalBinPad;
  }

  const gltfJson: Record<string, unknown> = {
    asset: {
      version: '2.0',
      generator: 'Woodagram 2D-to-3D Craft Editor',
    },
    scene: 0,
    scenes: [
      {
        name: 'Woodagram Assembly',
        nodes: nodes.map((_, idx) => idx),
      },
    ],
    nodes,
    meshes,
    materials,
    accessors,
    bufferViews,
  };

  if (textures.length > 0) {
    gltfJson.samplers = [
      {
        magFilter: 9729, // LINEAR
        minFilter: 9987, // LINEAR_MIPMAP_LINEAR
        wrapS: 10497, // REPEAT
        wrapT: 10497, // REPEAT
      },
    ];
    gltfJson.textures = textures;
    gltfJson.images = images;
  }

  if (binOffset > 0) {
    gltfJson.buffers = [{ byteLength: binOffset }];
  }

  const encoder = new TextEncoder();
  const jsonRaw = encoder.encode(JSON.stringify(gltfJson));
  const jsonPad = padTo4Bytes(jsonRaw.byteLength);
  const jsonChunkLength = jsonRaw.byteLength + jsonPad;

  const hasBinChunk = binOffset > 0;
  const totalByteLength =
    12 + 8 + jsonChunkLength + (hasBinChunk ? 8 + binOffset : 0);

  const glbBytes = new Uint8Array(totalByteLength);
  const view = new DataView(glbBytes.buffer);

  // 12-byte GLB header
  view.setUint32(0, 0x46546c67, true); // 'glTF'
  view.setUint32(4, 2, true); // version 2
  view.setUint32(8, totalByteLength, true);

  // JSON chunk header + payload padded with ASCII space (0x20)
  view.setUint32(12, jsonChunkLength, true);
  view.setUint32(16, 0x4e4f534a, true); // 'JSON'
  glbBytes.set(jsonRaw, 20);
  for (let i = 0; i < jsonPad; i++) {
    glbBytes[20 + jsonRaw.byteLength + i] = 0x20;
  }

  // BIN chunk header + payload padded with 0x00
  if (hasBinChunk) {
    let offset = 20 + jsonChunkLength;
    view.setUint32(offset, binOffset, true);
    view.setUint32(offset + 4, 0x004e4942, true); // 'BIN\0'
    offset += 8;
    for (const chunk of binChunks) {
      glbBytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
  }

  return new Blob([glbBytes], { type: 'model/gltf-binary' });
}
