import { DynamicTexture, Scene, Texture } from '@babylonjs/core';
import type { TextureId } from '../types/project';

export const PROCEDURAL_TEXTURE_SIZE = 512;

const sceneTextureCache = new WeakMap<Scene, Map<TextureId, DynamicTexture>>();
const registeredSceneCleanup = new WeakSet<Scene>();

const TEXTURE_SEEDS: Record<TextureId, number> = {
  'light-wood': 0x2b7de9,
  'medium-wood': 0x9c5a25,
  'dark-wood': 0x4a2816,
  'streaky-white': 0xf5f2eb,
  'streaky-grey': 0x6f7885,
  'streaky-black': 0x2c3036,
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

interface WoodKnot {
  cx: number;
  cy: number;
  rx: number;
  ry: number;
}

interface WoodPalette {
  base: string;
  warmWash: string;
  bandLight: string;
  bandMid: string;
  bandDark: string;
  cathedral: string;
  pore: string;
  knotRing: string;
  knotCore: string;
  fleck?: string;
  cathedralCount: number;
  ribbonCount: number;
  poreCount: number;
  knotCount: number;
}

const WOOD_PALETTES: Record<'light-wood' | 'medium-wood' | 'dark-wood', WoodPalette> = {
  'light-wood': {
    base: '#EED6AC',
    warmWash: '#FBF0D9',
    bandLight: '#FFF6E3',
    bandMid: '#D4A56A',
    bandDark: '#AD783B',
    cathedral: '#9B682E',
    pore: '#885823',
    knotRing: '#9E6A30',
    knotCore: '#6E4519',
    fleck: '#FFF7E6',
    cathedralCount: 4,
    ribbonCount: 34,
    poreCount: 72,
    knotCount: 2,
  },
  'medium-wood': {
    base: '#CE904E',
    warmWash: '#E6B274',
    bandLight: '#F0C38B',
    bandMid: '#9E5E26',
    bandDark: '#733E12',
    cathedral: '#66350E',
    pore: '#522909',
    knotRing: '#63330D',
    knotCore: '#3F1E06',
    fleck: '#F4CC98',
    cathedralCount: 5,
    ribbonCount: 38,
    poreCount: 88,
    knotCount: 2,
  },
  'dark-wood': {
    base: '#6D432B',
    warmWash: '#8A593B',
    bandLight: '#A46E4B',
    bandMid: '#4B2B19',
    bandDark: '#2E180B',
    cathedral: '#261308',
    pore: '#1C0D05',
    knotRing: '#331A0C',
    knotCore: '#1B0C04',
    fleck: '#A97450',
    cathedralCount: 5,
    ribbonCount: 36,
    poreCount: 80,
    knotCount: 2,
  },
};

interface MonochromePalette {
  base: string;
  washA: string;
  washB: string;
  streaks: [string, string, string, string];
  fineTick: string;
}

const MONOCHROME_PALETTES: Record<
  'streaky-white' | 'streaky-grey' | 'streaky-black',
  MonochromePalette
> = {
  'streaky-white': {
    base: '#F4F1EA',
    washA: '#FFFFFF',
    washB: '#DDD6C8',
    streaks: ['#FFFFFF', '#CFC7B7', '#B3AA99', '#FAF8F4'],
    fineTick: '#968D7D',
  },
  'streaky-grey': {
    base: '#99A1AB',
    washA: '#BDC4CE',
    washB: '#7A828E',
    streaks: ['#D7DDE5', '#6A727E', '#545C67', '#C4CBD4'],
    fineTick: '#434A54',
  },
  'streaky-black': {
    base: '#2D3137',
    washA: '#454B54',
    washB: '#1D2024',
    streaks: ['#6B7482', '#525964', '#15171A', '#7A8494'],
    fineTick: '#838D9E',
  },
};

function torusDelta(a: number, b: number, size: number): number {
  const raw = (((a - b) % size) + size) % size;
  return raw > size * 0.5 ? raw - size : raw;
}

/**
 * Draws a horizontally & vertically tile-seamless wavy cartoon grain ribbon along X,
 * smoothly parting around any wood knots `(kx, ky)` on the torus.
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
  phase2: number,
  knots: WoodKnot[] = []
): void {
  const steps = 64;
  const offsets = [-size, 0, size];

  for (const yOff of offsets) {
    if (yCenter + yOff < -80 || yCenter + yOff > size + 80) {
      continue;
    }
    ctx.beginPath();
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const x = t * size;
      let yWave =
        yCenter +
        Math.sin(t * Math.PI * 2 * freq1 + phase1) * amp1 +
        Math.sin(t * Math.PI * 2 * freq2 + phase2) * amp2;

      for (const knot of knots) {
        const dx = torusDelta(x, knot.cx, size);
        const dy = torusDelta(yWave, knot.cy, size);
        const sigmaX = knot.rx * 1.65;
        const sigmaY = knot.ry * 2.35;
        const falloff = Math.exp(
          -(dx * dx) / (2 * sigmaX * sigmaX) -
            (dy * dy) / (2 * sigmaY * sigmaY)
        );
        if (falloff > 0.004) {
          const dir = dy >= 0 ? 1 : -1;
          const pushMag =
            (knot.ry * 1.15 * Math.abs(dy)) / (Math.abs(dy) + knot.ry * 0.45) +
            knot.ry * 0.45;
          yWave += dir * pushMag * falloff;
        }
      }

      const y = yWave + yOff;
      if (i === 0) {
        ctx.moveTo(x, y);
      } else {
        ctx.lineTo(x, y);
      }
    }
    ctx.stroke();
  }
}

function paintCartoonKnot(
  ctx: CanvasRenderingContext2D,
  palette: WoodPalette,
  knot: WoodKnot,
  tilt: number,
  size: number
): void {
  for (const dx of [-size, 0, size]) {
    for (const dy of [-size, 0, size]) {
      const cx = knot.cx + dx;
      const cy = knot.cy + dy;
      const boundR = Math.max(knot.rx, knot.ry) * 1.5;
      if (
        cx + boundR < 0 ||
        cx - boundR > size ||
        cy + boundR < 0 ||
        cy - boundR > size
      ) {
        continue;
      }

      // Soft warm outer wood halo
      ctx.fillStyle = palette.bandLight;
      ctx.globalAlpha = 0.42;
      ctx.beginPath();
      ctx.ellipse(cx, cy, knot.rx * 1.28, knot.ry * 1.28, tilt, 0, Math.PI * 2);
      ctx.fill();

      // Concentric stylized cartoon growth rings
      const ringScales = [1.14, 0.92, 0.7];
      for (let r = 0; r < ringScales.length; r++) {
        const sc = ringScales[r];
        ctx.strokeStyle = r % 2 === 0 ? palette.knotRing : palette.bandMid;
        ctx.globalAlpha = 0.68 + r * 0.08;
        ctx.lineWidth = 2.4 + (2 - r) * 0.6;
        ctx.beginPath();
        ctx.ellipse(cx, cy, knot.rx * sc, knot.ry * sc, tilt, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Solid dark heartwood knot core
      ctx.fillStyle = palette.knotCore;
      ctx.globalAlpha = 0.88;
      ctx.beginPath();
      ctx.ellipse(cx, cy, knot.rx * 0.48, knot.ry * 0.46, tilt, 0, Math.PI * 2);
      ctx.fill();

      // Tiny crisp cartoon highlight crescent inside knot
      ctx.strokeStyle = palette.bandLight;
      ctx.globalAlpha = 0.45;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.ellipse(
        cx - knot.rx * 0.08,
        cy - knot.ry * 0.08,
        knot.rx * 0.25,
        knot.ry * 0.22,
        tilt,
        Math.PI * 0.9,
        Math.PI * 1.85
      );
      ctx.stroke();
    }
  }
}

function paintWoodGrain(
  ctx: CanvasRenderingContext2D,
  palette: WoodPalette,
  rng: () => number,
  size: number
): void {
  // 1. Rich warm cartoon base plank fill
  ctx.fillStyle = palette.base;
  ctx.fillRect(0, 0, size, size);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Generate 1-2 well-spaced stylized cartoon wood knots per 512x512 tile
  const knots: { knot: WoodKnot; tilt: number }[] = [];
  for (let k = 0; k < palette.knotCount; k++) {
    const cx = ((k + 0.28 + rng() * 0.44) / palette.knotCount) * size;
    const cy = ((k * 0.53 + 0.22 + rng() * 0.32) % 1) * size;
    const rx = (22 + rng() * 12) * (size / 512);
    const ry = (11 + rng() * 6) * (size / 512);
    const tilt = (rng() - 0.5) * 0.24;
    knots.push({ knot: { cx, cy, rx, ry }, tilt });
  }
  const knotList = knots.map((k) => k.knot);

  // 2. Broad graphic cartoon plank tone bands across Y
  const washBands = 12;
  for (let i = 0; i < washBands; i++) {
    const y = (i / washBands) * size + (rng() - 0.5) * 16;
    ctx.strokeStyle = i % 2 === 0 ? palette.warmWash : palette.bandMid;
    ctx.globalAlpha = i % 2 === 0 ? 0.58 : 0.34;
    ctx.lineWidth = (20 + rng() * 24) * (size / 512);
    strokePeriodicWave(
      ctx,
      size,
      y,
      5 + rng() * 8,
      1,
      rng() * Math.PI * 2,
      2 + rng() * 4,
      2,
      rng() * Math.PI * 2,
      knotList
    );
  }

  // 3. Bold stylized cathedral heartwood arches (tile-wrapped in X and Y)
  for (let c = 0; c < palette.cathedralCount; c++) {
    const cx = rng() * size;
    const cy = rng() * size;
    const rxBase = (115 + rng() * 125) * (size / 512);
    const ryBase = (26 + rng() * 28) * (size / 512);
    const rings = 3 + Math.floor(rng() * 2);

    for (let r = 1; r <= rings; r++) {
      const scale = r / rings;
      const rx = rxBase * (0.35 + 0.65 * scale);
      const ry = ryBase * (0.32 + 0.68 * scale);
      ctx.strokeStyle =
        r % 3 === 0
          ? palette.bandLight
          : r % 2 === 0
            ? palette.cathedral
            : palette.bandMid;
      ctx.globalAlpha = r % 3 === 0 ? 0.38 : 0.42 + (1 - scale) * 0.22;
      ctx.lineWidth = (2.6 + (1 - scale) * 2.4) * (size / 512);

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

  // 4. Bold graphic cartoon woodgrain ribbons flowing around the wood knots
  for (let i = 0; i < palette.ribbonCount; i++) {
    const y = ((i + rng() * 0.75) / palette.ribbonCount) * size;
    const pick = rng();
    const isHighlight = pick < 0.24;
    const isDarkHero = pick > 0.64;

    ctx.strokeStyle = isHighlight
      ? palette.bandLight
      : isDarkHero
        ? palette.bandDark
        : palette.bandMid;
    ctx.globalAlpha = isHighlight
      ? 0.52 + rng() * 0.18
      : isDarkHero
        ? 0.62 + rng() * 0.22
        : 0.48 + rng() * 0.2;
    ctx.lineWidth =
      (isDarkHero ? 3.0 + rng() * 3.2 : 2.2 + rng() * 2.8) * (size / 512);

    const freq1 = 1 + Math.floor(rng() * 2);
    const freq2 = 2 + Math.floor(rng() * 2);
    strokePeriodicWave(
      ctx,
      size,
      y,
      (3.5 + rng() * 7.5) * (size / 512),
      freq1,
      rng() * Math.PI * 2,
      (1.4 + rng() * 3.4) * (size / 512),
      freq2,
      rng() * Math.PI * 2,
      knotList
    );
  }

  // 5. Paint the warm concentric cartoon wood knots inside their parted grain pockets
  for (const { knot, tilt } of knots) {
    paintCartoonKnot(ctx, palette, knot, tilt, size);
  }

  // 6. Crisp graphic wood pores along the grain (wrapped horizontally)
  for (let i = 0; i < palette.poreCount; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const len = (16 + rng() * 38) * (size / 512);
    const drift = (rng() - 0.5) * 2.8 * (size / 512);
    ctx.strokeStyle = palette.pore;
    ctx.globalAlpha = 0.36 + rng() * 0.28;
    ctx.lineWidth = (1.6 + rng() * 1.8) * (size / 512);

    for (const dx of [-size, 0, size]) {
      if (x + dx + len < 0 || x + dx > size) continue;
      ctx.beginPath();
      ctx.moveTo(x + dx, y);
      ctx.quadraticCurveTo(
        x + dx + len * 0.5,
        y + drift,
        x + dx + len,
        y + drift * 0.35
      );
      ctx.stroke();
    }
  }

  // 7. Crisp sunlit cartoon medullary ray flecks
  if (palette.fleck) {
    const fleckCount = 34;
    for (let i = 0; i < fleckCount; i++) {
      const x = rng() * size;
      const y = rng() * size;
      const len = (18 + rng() * 34) * (size / 512);
      const tilt = (rng() - 0.5) * 4.5 * (size / 512);
      ctx.strokeStyle = palette.fleck;
      ctx.globalAlpha = 0.34 + rng() * 0.24;
      ctx.lineWidth = (2.0 + rng() * 2.2) * (size / 512);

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
  // 1. Gouache / chalk base coat
  ctx.fillStyle = palette.base;
  ctx.fillRect(0, 0, size, size);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // 2. Bold flat-brush gouache under-wash bands
  const washCount = 14;
  for (let i = 0; i < washCount; i++) {
    const y = (i / washCount) * size + (rng() - 0.5) * 16;
    ctx.strokeStyle = i % 2 === 0 ? palette.washA : palette.washB;
    ctx.globalAlpha = 0.66;
    ctx.lineWidth = (20 + rng() * 26) * (size / 512);
    strokePeriodicWave(
      ctx,
      size,
      y,
      (2.2 + rng() * 4.0) * (size / 512),
      1,
      rng() * Math.PI * 2,
      (1.0 + rng() * 2.2) * (size / 512),
      2,
      rng() * Math.PI * 2
    );
  }

  // 3. Full-width expressive dry-brush gouache ribbons
  for (let i = 0; i < 44; i++) {
    const y = rng() * size;
    const color = palette.streaks[i % palette.streaks.length];
    ctx.strokeStyle = color;
    ctx.globalAlpha = 0.48 + rng() * 0.34;
    ctx.lineWidth = (2.2 + rng() * 5.2) * (size / 512);
    strokePeriodicWave(
      ctx,
      size,
      y,
      (1.6 + rng() * 3.6) * (size / 512),
      1 + Math.floor(rng() * 2),
      rng() * Math.PI * 2,
      (0.7 + rng() * 1.8) * (size / 512),
      2 + Math.floor(rng() * 2),
      rng() * Math.PI * 2
    );
  }

  // 4. Hand-brushed multi-bristle craft gouache & chalk streaks (horizontally wrapped)
  for (let i = 0; i < 96; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const len = (56 + rng() * 155) * (size / 512);
    const drift = (rng() - 0.5) * 4.2 * (size / 512);
    const color = palette.streaks[Math.floor(rng() * palette.streaks.length)];
    const mainWidth = (2.2 + rng() * 4.6) * (size / 512);
    const companionOffset = (mainWidth * 0.85 + 1.8) * (rng() < 0.5 ? 1 : -1);

    ctx.strokeStyle = color;
    ctx.globalAlpha = 0.5 + rng() * 0.34;

    for (const dx of [-size, 0, size]) {
      if (x + dx + len < 0 || x + dx > size) continue;

      ctx.lineWidth = mainWidth;
      ctx.beginPath();
      ctx.moveTo(x + dx, y);
      ctx.quadraticCurveTo(
        x + dx + len * 0.5,
        y + drift,
        x + dx + len,
        y + drift * 0.35
      );
      ctx.stroke();

      // Parallel split-bristle companion streak for authentic hand-brushed craft feel
      ctx.lineWidth = Math.max(1.1, mainWidth * 0.42);
      ctx.beginPath();
      ctx.moveTo(x + dx + len * 0.08, y + companionOffset);
      ctx.quadraticCurveTo(
        x + dx + len * 0.52,
        y + companionOffset + drift * 0.9,
        x + dx + len * 0.92,
        y + companionOffset + drift * 0.3
      );
      ctx.stroke();
    }
  }

  // 5. Crisp tactile chalk / bristle ticks
  for (let i = 0; i < 72; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const len = (14 + rng() * 34) * (size / 512);
    ctx.strokeStyle = palette.fineTick;
    ctx.globalAlpha = 0.42 + rng() * 0.3;
    ctx.lineWidth = (1.5 + rng() * 1.6) * (size / 512);

    for (const dx of [-size, 0, size]) {
      if (x + dx + len < 0 || x + dx > size) continue;
      ctx.beginPath();
      ctx.moveTo(x + dx, y);
      ctx.lineTo(x + dx + len, y + (rng() - 0.5) * 1.8);
      ctx.stroke();
    }
  }

  ctx.globalAlpha = 1;
}

/**
 * Paints the procedural 512x512 stylized cartoon wood or gouache craft texture onto any 2D canvas context.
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
