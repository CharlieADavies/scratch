import { DynamicTexture, Scene, Texture } from '@babylonjs/core';
import type { TextureId } from '../types/project';

export const PROCEDURAL_TEXTURE_SIZE = 512;

const sceneTextureCache = new WeakMap<Scene, Map<TextureId, DynamicTexture>>();
const registeredSceneCleanup = new WeakSet<Scene>();

const TEXTURE_SEEDS: Record<TextureId, number> = {
  'light-wood': 0x1a73e8,
  'medium-wood': 0x8b572a,
  'dark-wood': 0x462a1a,
  'streaky-white': 0xf3f1ec,
  'streaky-grey': 0x747a82,
  'streaky-black': 0x373b40,
};

function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface WoodPalette {
  base: string;
  warmWash: string;
  bandLight: string;
  bandMid: string;
  bandDark: string;
  cathedral: string;
  pore: string;
  fleck?: string;
  cathedralCount: number;
  fiberCount: number;
  poreCount: number;
}

const WOOD_PALETTES: Record<'light-wood' | 'medium-wood' | 'dark-wood', WoodPalette> = {
  'light-wood': {
    base: '#EAD3AC',
    warmWash: '#F1DFBE',
    bandLight: '#F5E6CA',
    bandMid: '#DFC091',
    bandDark: '#CFA974',
    cathedral: '#C9A16B',
    pore: '#B88E58',
    cathedralCount: 5,
    fiberCount: 68,
    poreCount: 110,
  },
  'medium-wood': {
    base: '#C9935B',
    warmWash: '#D5A26B',
    bandLight: '#DBA973',
    bandMid: '#A76F3B',
    bandDark: '#8B572A',
    cathedral: '#8B572A',
    pore: '#73451E',
    fleck: '#DFB07C',
    cathedralCount: 6,
    fiberCount: 82,
    poreCount: 150,
  },
  'dark-wood': {
    base: '#6F4932',
    warmWash: '#7B533A',
    bandLight: '#84593E',
    bandMid: '#593723',
    bandDark: '#462A1A',
    cathedral: '#462A1A',
    pore: '#331D11',
    fleck: '#8B6044',
    cathedralCount: 6,
    fiberCount: 78,
    poreCount: 135,
  },
};

interface MonochromePalette {
  base: string;
  washA: string;
  washB: string;
  streaks: [string, string, string];
  fineTick: string;
}

const MONOCHROME_PALETTES: Record<
  'streaky-white' | 'streaky-grey' | 'streaky-black',
  MonochromePalette
> = {
  'streaky-white': {
    base: '#F3F1EC',
    washA: '#FAF9F6',
    washB: '#E7E3DA',
    streaks: ['#FFFFFF', '#DDD8CE', '#C9C3B8'],
    fineTick: '#BFB8AC',
  },
  'streaky-grey': {
    base: '#9FA4AA',
    washA: '#AEB3B9',
    washB: '#8E949B',
    streaks: ['#BEC3C8', '#898F97', '#747A82'],
    fineTick: '#686E76',
  },
  'streaky-black': {
    base: '#373B40',
    washA: '#41464C',
    washB: '#2E3236',
    streaks: ['#525860', '#454A51', '#23262A'],
    fineTick: '#5C636C',
  },
};

/**
 * Draws a horizontally periodic wavy grain ribbon along X (grain direction = U),
 * duplicated at y +/- size so vertical tiling is also seamless.
 */
function strokePeriodicWave(
  ctx: CanvasRenderingContext2D,
  size: number,
  yCenter: number,
  amp1: number,
  freq1: number,
  phase1: number,
  amp2: number,
  freq2: number,
  phase2: number
): void {
  const steps = 48;
  const offsets = [-size, 0, size];
  for (const yOff of offsets) {
    if (yCenter + yOff < -60 || yCenter + yOff > size + 60) {
      continue;
    }
    ctx.beginPath();
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const x = t * size;
      const y =
        yCenter +
        yOff +
        Math.sin(t * Math.PI * 2 * freq1 + phase1) * amp1 +
        Math.sin(t * Math.PI * 2 * freq2 + phase2) * amp2;
      if (i === 0) {
        ctx.moveTo(x, y);
      } else {
        ctx.lineTo(x, y);
      }
    }
    ctx.stroke();
  }
}

function paintWoodGrain(
  ctx: CanvasRenderingContext2D,
  palette: WoodPalette,
  rng: () => number,
  size: number
): void {
  // 1. Base wood plank fill
  ctx.fillStyle = palette.base;
  ctx.fillRect(0, 0, size, size);

  // 2. Soft periodic plank tone bands across width (Y) so grain has warm depth
  ctx.lineCap = 'round';
  for (let i = 0; i < 16; i++) {
    const y = (i / 16) * size + (rng() - 0.5) * 18;
    ctx.strokeStyle = i % 2 === 0 ? palette.warmWash : palette.bandMid;
    ctx.globalAlpha = i % 2 === 0 ? 0.34 : 0.16;
    ctx.lineWidth = 14 + rng() * 20;
    strokePeriodicWave(
      ctx,
      size,
      y,
      4 + rng() * 7,
      1,
      rng() * Math.PI * 2,
      2 + rng() * 4,
      2,
      rng() * Math.PI * 2
    );
  }

  // 3. Subtle cathedral heartwood loops (drawn with x-wrap and y-wrap for seamless tiling)
  for (let c = 0; c < palette.cathedralCount; c++) {
    const cx = rng() * size;
    const cy = rng() * size;
    const rxBase = 95 + rng() * 115;
    const ryBase = 22 + rng() * 26;
    const rings = 3 + Math.floor(rng() * 3);

    for (let r = 1; r <= rings; r++) {
      const scale = r / rings;
      const rx = rxBase * (0.35 + 0.65 * scale);
      const ry = ryBase * (0.3 + 0.7 * scale);
      ctx.strokeStyle = r % 2 === 0 ? palette.cathedral : palette.bandMid;
      ctx.globalAlpha = 0.14 + (1 - scale) * 0.1;
      ctx.lineWidth = 1.6 + (1 - scale) * 1.4;

      for (const dx of [-size, 0, size]) {
        for (const dy of [-size, 0, size]) {
          if (
            cx + dx + rx < 0 ||
            cx + dx - rx > size ||
            cy + dy + ry < 0 ||
            cy + dy - ry > size
          ) {
            continue;
          }
          ctx.beginPath();
          ctx.ellipse(cx + dx, cy + dy, rx, ry, 0, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
    }
  }

  // 4. Crisp cartoon-craft wavy wood fibers
  for (let i = 0; i < palette.fiberCount; i++) {
    const y = rng() * size;
    const pick = rng();
    ctx.strokeStyle =
      pick < 0.24 ? palette.bandLight : pick < 0.68 ? palette.bandMid : palette.bandDark;
    ctx.globalAlpha = pick < 0.24 ? 0.28 : 0.22 + rng() * 0.22;
    ctx.lineWidth = 1.1 + rng() * 2.6;
    const freq1 = 1 + Math.floor(rng() * 2);
    const freq2 = 2 + Math.floor(rng() * 3);
    strokePeriodicWave(
      ctx,
      size,
      y,
      2.5 + rng() * 6.5,
      freq1,
      rng() * Math.PI * 2,
      1.0 + rng() * 3.0,
      freq2,
      rng() * Math.PI * 2
    );
  }

  // 5. Fine wood pores along the grain (wrapped horizontally)
  for (let i = 0; i < palette.poreCount; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const len = 10 + rng() * 30;
    const drift = (rng() - 0.5) * 2.2;
    ctx.strokeStyle = palette.pore;
    ctx.globalAlpha = 0.16 + rng() * 0.22;
    ctx.lineWidth = 0.8 + rng() * 1.1;

    for (const dx of [-size, 0, size]) {
      if (x + dx + len < 0 || x + dx > size) continue;
      ctx.beginPath();
      ctx.moveTo(x + dx, y);
      ctx.quadraticCurveTo(x + dx + len * 0.5, y + drift, x + dx + len, y + drift * 0.4);
      ctx.stroke();
    }
  }

  // 6. Optional medullary ray flecks (Warm Oak & subtle Walnut caramel highlights)
  if (palette.fleck) {
    const fleckCount = 42;
    for (let i = 0; i < fleckCount; i++) {
      const x = rng() * size;
      const y = rng() * size;
      const len = 14 + rng() * 26;
      const tilt = (rng() - 0.5) * 5.5;
      ctx.strokeStyle = palette.fleck;
      ctx.globalAlpha = 0.16 + rng() * 0.16;
      ctx.lineWidth = 1.4 + rng() * 1.8;

      for (const dx of [-size, 0, size]) {
        if (x + dx + len < 0 || x + dx > size) continue;
        ctx.beginPath();
        ctx.moveTo(x + dx, y);
        ctx.lineTo(x + dx + len, y + tilt);
        ctx.stroke();
      }
    }
  }

  ctx.globalAlpha = 1;
}

function paintStreakyMonochrome(
  ctx: CanvasRenderingContext2D,
  palette: MonochromePalette,
  rng: () => number,
  size: number
): void {
  // 1. Base chalk / slate / charcoal coat
  ctx.fillStyle = palette.base;
  ctx.fillRect(0, 0, size, size);
  ctx.lineCap = 'round';

  // 2. Soft brushed mineral under-wash bands
  for (let i = 0; i < 18; i++) {
    const y = (i / 18) * size + (rng() - 0.5) * 14;
    ctx.strokeStyle = i % 2 === 0 ? palette.washA : palette.washB;
    ctx.globalAlpha = 0.32;
    ctx.lineWidth = 14 + rng() * 22;
    strokePeriodicWave(
      ctx,
      size,
      y,
      1.8 + rng() * 3.5,
      1,
      rng() * Math.PI * 2,
      0.8 + rng() * 1.8,
      2,
      rng() * Math.PI * 2
    );
  }

  // 3. Full-width organic dry-brush bristle streaks
  for (let i = 0; i < 64; i++) {
    const y = rng() * size;
    const color = palette.streaks[i % palette.streaks.length];
    ctx.strokeStyle = color;
    ctx.globalAlpha = 0.2 + rng() * 0.26;
    ctx.lineWidth = 1.2 + rng() * 4.2;
    strokePeriodicWave(
      ctx,
      size,
      y,
      1.2 + rng() * 3.0,
      1 + Math.floor(rng() * 2),
      rng() * Math.PI * 2,
      0.5 + rng() * 1.6,
      2 + Math.floor(rng() * 2),
      rng() * Math.PI * 2
    );
  }

  // 4. Feathered craft brush strokes & chalk mineral streaks (horizontally wrapped)
  for (let i = 0; i < 130; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const len = 38 + rng() * 130;
    const drift = (rng() - 0.5) * 3.2;
    const color = palette.streaks[Math.floor(rng() * palette.streaks.length)];
    ctx.strokeStyle = color;
    ctx.globalAlpha = 0.18 + rng() * 0.28;
    ctx.lineWidth = 1.0 + rng() * 3.2;

    for (const dx of [-size, 0, size]) {
      if (x + dx + len < 0 || x + dx > size) continue;
      ctx.beginPath();
      ctx.moveTo(x + dx, y);
      ctx.quadraticCurveTo(x + dx + len * 0.5, y + drift, x + dx + len, y + drift * 0.3);
      ctx.stroke();
    }
  }

  // 5. Fine tactile bristle ticks
  for (let i = 0; i < 85; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const len = 10 + rng() * 28;
    ctx.strokeStyle = palette.fineTick;
    ctx.globalAlpha = 0.15 + rng() * 0.18;
    ctx.lineWidth = 0.8 + rng() * 1.0;

    for (const dx of [-size, 0, size]) {
      if (x + dx + len < 0 || x + dx > size) continue;
      ctx.beginPath();
      ctx.moveTo(x + dx, y);
      ctx.lineTo(x + dx + len, y + (rng() - 0.5) * 1.2);
      ctx.stroke();
    }
  }

  ctx.globalAlpha = 1;
}

/**
 * Paints the procedural 512x512 wood or streaky craft texture onto any 2D canvas context.
 */
export function paintProceduralTextureCanvas(
  ctx: CanvasRenderingContext2D,
  textureId: TextureId,
  size: number = PROCEDURAL_TEXTURE_SIZE
): void {
  const rng = createRng(TEXTURE_SEEDS[textureId] ?? 0x123456);
  ctx.save();
  if (
    textureId === 'light-wood' ||
    textureId === 'medium-wood' ||
    textureId === 'dark-wood'
  ) {
    paintWoodGrain(ctx, WOOD_PALETTES[textureId], rng, size);
  } else {
    paintStreakyMonochrome(ctx, MONOCHROME_PALETTES[textureId], rng, size);
  }
  ctx.restore();
}

function createTextureBackingCanvas(size: number): HTMLCanvasElement {
  if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
    const el = document.createElement('canvas');
    el.width = size;
    el.height = size;
    return el;
  }
  if (typeof OffscreenCanvas !== 'undefined') {
    return new OffscreenCanvas(size, size) as unknown as HTMLCanvasElement;
  }
  return {
    width: size,
    height: size,
    getContext: () => null,
  } as unknown as HTMLCanvasElement;
}

/**
 * Returns a cached 512x512 Babylon `DynamicTexture` for the given `Scene` and `TextureId`.
 * Automatically disposes cached textures when the scene is disposed.
 */
export function getProceduralTexture(
  scene: Scene,
  textureId: TextureId
): DynamicTexture {
  let cache = sceneTextureCache.get(scene);
  if (!cache) {
    cache = new Map<TextureId, DynamicTexture>();
    sceneTextureCache.set(scene, cache);
  }

  if (!registeredSceneCleanup.has(scene)) {
    registeredSceneCleanup.add(scene);
    scene.onDisposeObservable.add(() => {
      clearSceneTextureCache(scene);
    });
  }

  const existing = cache.get(textureId);
  if (existing) {
    return existing;
  }

  const backingCanvas = createTextureBackingCanvas(PROCEDURAL_TEXTURE_SIZE);
  const dynamicTex = new DynamicTexture(
    `woodagram-tex-${textureId}`,
    backingCanvas,
    scene,
    true,
    Texture.TRILINEAR_SAMPLINGMODE
  );
  dynamicTex.wrapU = Texture.WRAP_ADDRESSMODE;
  dynamicTex.wrapV = Texture.WRAP_ADDRESSMODE;
  dynamicTex.anisotropicFilteringLevel = 4;

  try {
    const ctx = dynamicTex.getContext() as unknown as CanvasRenderingContext2D | null;
    if (ctx && typeof ctx.fillRect === 'function') {
      paintProceduralTextureCanvas(ctx, textureId, PROCEDURAL_TEXTURE_SIZE);
      dynamicTex.update(false);
    }
  } catch {
    // Headless / JSDOM environments without a 2D canvas implementation remain crash-free.
  }

  cache.set(textureId, dynamicTex);
  return dynamicTex;
}

/**
 * Disposes and clears all cached procedural textures for a scene.
 */
export function clearSceneTextureCache(scene: Scene): void {
  const cache = sceneTextureCache.get(scene);
  if (!cache) return;
  for (const tex of cache.values()) {
    tex.dispose();
  }
  cache.clear();
  sceneTextureCache.delete(scene);
}

/**
 * Renders a procedural texture preset directly to PNG bytes for self-contained 3D GLB export.
 * Returns null in headless environments without a 2D HTMLCanvas implementation.
 */
export async function renderProceduralTexturePngBytes(
  textureId: TextureId,
  size: number = PROCEDURAL_TEXTURE_SIZE
): Promise<Uint8Array | null> {
  try {
    if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');
      if (!ctx || typeof ctx.fillRect !== 'function') {
        return null;
      }
      paintProceduralTextureCanvas(ctx, textureId, size);

      if (typeof canvas.toDataURL === 'function') {
        const dataUrl = canvas.toDataURL('image/png');
        if (dataUrl && dataUrl.startsWith('data:image/png;base64,')) {
          const b64 = dataUrl.slice('data:image/png;base64,'.length);
          const binary = atob(b64);
          const out = new Uint8Array(binary.length);
          for (let i = 0; i < binary.length; i++) {
            out[i] = binary.charCodeAt(i);
          }
          return out;
        }
      }
    }
  } catch {
    // Fallback to PBR baseColorFactor in headless environments
  }
  return null;
}

