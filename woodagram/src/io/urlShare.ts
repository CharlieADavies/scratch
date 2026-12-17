import type {
  DisplayUnit,
  PartShape,
  PlaneId,
  Point2D,
  ProjectStage,
  TextureId,
  WoodPart,
  WoodagramProject,
} from '../types/project';

export const SHARE_HASH_PREFIX = '#w=';

/** Hard cap on inflated payload size (8 MiB) to guard against malformed streams. */
const MAX_DECOMPRESSED_BYTES = 8 * 1024 * 1024;

const UNITS: readonly DisplayUnit[] = ['mm', 'cm', 'in'];
const TEXTURES: readonly TextureId[] = [
  'light-wood',
  'medium-wood',
  'dark-wood',
  'streaky-white',
  'streaky-grey',
  'streaky-black',
];
const PLANES: readonly PlaneId[] = ['front', 'side', 'top'];
const SHAPES: readonly PartShape[] = ['box', 'polygon', 'cylinder'];

const FLAG_HIDDEN = 1;
const FLAG_LOCKED = 2;

// Compact tuple types for serialization:
// ShapeTuple:
//   [shapeCode, planeCode]
//   [shapeCode, planeCode, flatPoints]
//   [shapeCode, planeCode, flatPoints, flatHoles]
type CompactShapeTuple =
  | [number, number]
  | [number, number, number[]]
  | [number, number, number[], number[][]];

// PartTuple: [name, x, y, z, w, h, d, texCode, flags, shapeTuple?]
type CompactPartTuple =
  | [string, number, number, number, number, number, number, number, number]
  | [
      string,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      CompactShapeTuple,
    ];

// StageTuple: [stageName, partsTuple, description?]
type CompactStageTuple =
  | [string, CompactPartTuple[]]
  | [string, CompactPartTuple[], string];

// ProjectTuple: [title, unitCode, snapMm, defaultThicknessMm, defaultTextureCode, activeStageIndex, stagesTuple]
type CompactProjectTuple = [
  string,
  number,
  number,
  number,
  number,
  number,
  CompactStageTuple[],
];

export interface EncodedProjectShare {
  hash: string;
  url: string;
  encodedLength: number;
  rawJsonLength: number;
  savingsPercent: number;
}

function round2(n: number): number {
  const r = Math.round(n * 100) / 100;
  return r === 0 ? 0 : r;
}

function round4(n: number): number {
  const r = Math.round(n * 10000) / 10000;
  return r === 0 ? 0 : r;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isNonNegativeInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

function packPoints(points: Point2D[]): number[] {
  const flat: number[] = new Array(points.length * 2);
  for (let i = 0; i < points.length; i += 1) {
    flat[i * 2] = round4(points[i].u);
    flat[i * 2 + 1] = round4(points[i].v);
  }
  return flat;
}

function unpackPoints(raw: unknown): Point2D[] | null {
  if (!Array.isArray(raw) || raw.length < 6 || raw.length % 2 !== 0) {
    return null;
  }
  const points: Point2D[] = new Array(raw.length / 2);
  for (let i = 0; i < raw.length; i += 2) {
    const u = raw[i];
    const v = raw[i + 1];
    if (!isFiniteNumber(u) || !isFiniteNumber(v)) {
      return null;
    }
    points[i / 2] = { u, v };
  }
  return points;
}

function packPart(part: WoodPart): CompactPartTuple {
  const texIndex = TEXTURES.indexOf(part.texture);
  const texCode = texIndex >= 0 ? texIndex : 1; // fallback to 'medium-wood'
  const flags =
    (part.visible === false ? FLAG_HIDDEN : 0) |
    (part.locked === true ? FLAG_LOCKED : 0);

  const shapeIndex = SHAPES.indexOf(part.shape);
  const shapeCode = shapeIndex >= 0 ? shapeIndex : 0;
  const planeIndex = PLANES.indexOf(part.extrudePlane);
  const planeCode = planeIndex >= 0 ? planeIndex : 0;

  const hasPoints =
    part.shape === 'polygon' && Array.isArray(part.points) && part.points.length >= 3;
  const validHoles =
    hasPoints && Array.isArray(part.holes)
      ? part.holes.filter((ring) => Array.isArray(ring) && ring.length >= 3)
      : [];

  const isDefaultBox =
    shapeCode === 0 && planeCode === 0 && !hasPoints && validHoles.length === 0;

  if (isDefaultBox) {
    return [
      part.name,
      round2(part.x),
      round2(part.y),
      round2(part.z),
      round2(part.width),
      round2(part.height),
      round2(part.depth),
      texCode,
      flags,
    ];
  }

  let shapeTuple: CompactShapeTuple;
  if (hasPoints && part.points) {
    const flatPoints = packPoints(part.points);
    if (validHoles.length > 0) {
      const flatHoles = validHoles.map(packPoints);
      shapeTuple = [shapeCode, planeCode, flatPoints, flatHoles];
    } else {
      shapeTuple = [shapeCode, planeCode, flatPoints];
    }
  } else {
    shapeTuple = [shapeCode, planeCode];
  }

  return [
    part.name,
    round2(part.x),
    round2(part.y),
    round2(part.z),
    round2(part.width),
    round2(part.height),
    round2(part.depth),
    texCode,
    flags,
    shapeTuple,
  ];
}

function packProject(project: WoodagramProject): CompactProjectTuple {
  const unitIndex = UNITS.indexOf(project.unit);
  const unitCode = unitIndex >= 0 ? unitIndex : 0;

  const defaultTexIndex = TEXTURES.indexOf(project.defaultTexture);
  const defaultTexCode = defaultTexIndex >= 0 ? defaultTexIndex : 1;

  const activeStageIndex = Math.max(
    0,
    project.stages.findIndex((s) => s.id === project.activeStageId)
  );

  const stagesTuple: CompactStageTuple[] = project.stages.map((stage) => {
    const partsTuple = stage.parts.map(packPart);
    const desc = stage.description?.trim();
    if (desc) {
      return [stage.name, partsTuple, desc];
    }
    return [stage.name, partsTuple];
  });

  return [
    project.title,
    unitCode,
    round2(project.snapMm),
    round2(project.defaultThicknessMm),
    defaultTexCode,
    activeStageIndex,
    stagesTuple,
  ];
}

function unpackPart(
  raw: unknown,
  stageIndex: number,
  partIndex: number
): WoodPart | null {
  if (!Array.isArray(raw) || raw.length < 9 || raw.length > 10) {
    return null;
  }

  const [name, x, y, z, w, h, d, texCode, flags, shapeTuple] = raw;

  if (typeof name !== 'string') {
    return null;
  }
  if (
    !isFiniteNumber(x) ||
    !isFiniteNumber(y) ||
    !isFiniteNumber(z) ||
    !isFiniteNumber(w) ||
    !isFiniteNumber(h) ||
    !isFiniteNumber(d) ||
    w <= 0 ||
    h <= 0 ||
    d <= 0
  ) {
    return null;
  }
  if (!isNonNegativeInt(texCode) || texCode >= TEXTURES.length) {
    return null;
  }
  if (!isNonNegativeInt(flags)) {
    return null;
  }

  let shape: PartShape = 'box';
  let extrudePlane: PlaneId = 'front';
  let points: Point2D[] | undefined;
  let holes: Point2D[][] | undefined;

  if (shapeTuple !== undefined) {
    if (!Array.isArray(shapeTuple) || shapeTuple.length < 2 || shapeTuple.length > 4) {
      return null;
    }
    const [shapeCode, planeCode, rawPoints, rawHoles] = shapeTuple;
    if (!isNonNegativeInt(shapeCode) || shapeCode >= SHAPES.length) {
      return null;
    }
    if (!isNonNegativeInt(planeCode) || planeCode >= PLANES.length) {
      return null;
    }
    shape = SHAPES[shapeCode];
    extrudePlane = PLANES[planeCode];

    if (shape === 'polygon') {
      const unpacked = unpackPoints(rawPoints);
      if (!unpacked) {
        return null;
      }
      points = unpacked;

      if (rawHoles !== undefined) {
        if (!Array.isArray(rawHoles)) {
          return null;
        }
        const unpackedHoles: Point2D[][] = [];
        for (const rawRing of rawHoles) {
          const ring = unpackPoints(rawRing);
          if (!ring) {
            return null;
          }
          unpackedHoles.push(ring);
        }
        if (unpackedHoles.length > 0) {
          holes = unpackedHoles;
        }
      }
    }
  }

  const part: WoodPart = {
    id: `part-${stageIndex + 1}-${partIndex + 1}`,
    name: name.trim().length > 0 ? name : `Piece ${partIndex + 1}`,
    x,
    y,
    z,
    width: w,
    height: h,
    depth: d,
    texture: TEXTURES[texCode],
    shape,
    extrudePlane,
    visible: (flags & FLAG_HIDDEN) === 0,
    locked: (flags & FLAG_LOCKED) !== 0,
  };

  if (points) {
    part.points = points;
  }
  if (holes) {
    part.holes = holes;
  }

  return part;
}

function unpackProject(raw: unknown): WoodagramProject | null {
  if (!Array.isArray(raw) || raw.length !== 7) {
    return null;
  }

  const [
    title,
    unitCode,
    snapMm,
    defaultThicknessMm,
    defaultTexCode,
    activeStageIndex,
    rawStages,
  ] = raw;

  if (typeof title !== 'string') {
    return null;
  }
  if (!isNonNegativeInt(unitCode) || unitCode >= UNITS.length) {
    return null;
  }
  if (!isFiniteNumber(snapMm) || snapMm < 0) {
    return null;
  }
  if (!isFiniteNumber(defaultThicknessMm) || defaultThicknessMm <= 0) {
    return null;
  }
  if (!isNonNegativeInt(defaultTexCode) || defaultTexCode >= TEXTURES.length) {
    return null;
  }
  if (!Array.isArray(rawStages) || rawStages.length === 0) {
    return null;
  }
  if (!isNonNegativeInt(activeStageIndex)) {
    return null;
  }

  const stages: ProjectStage[] = [];
  for (let stageIndex = 0; stageIndex < rawStages.length; stageIndex += 1) {
    const rawStage = rawStages[stageIndex];
    if (!Array.isArray(rawStage) || rawStage.length < 2 || rawStage.length > 3) {
      return null;
    }
    const [stageName, rawParts, rawDescription] = rawStage;
    if (typeof stageName !== 'string' || !Array.isArray(rawParts)) {
      return null;
    }
    if (rawDescription !== undefined && typeof rawDescription !== 'string') {
      return null;
    }

    const parts: WoodPart[] = [];
    for (let partIndex = 0; partIndex < rawParts.length; partIndex += 1) {
      const part = unpackPart(rawParts[partIndex], stageIndex, partIndex);
      if (!part) {
        return null;
      }
      parts.push(part);
    }

    const stage: ProjectStage = {
      id: `stage-${stageIndex + 1}`,
      name:
        stageName.trim().length > 0
          ? stageName
          : `${stageIndex + 1}. View ${stageIndex + 1}`,
      parts,
    };
    if (rawDescription && rawDescription.trim().length > 0) {
      stage.description = rawDescription;
    }
    stages.push(stage);
  }

  const clampedStageIdx =
    activeStageIndex < stages.length ? activeStageIndex : 0;

  return {
    version: 1,
    title: title.trim().length > 0 ? title : 'Untitled Woodagram Project',
    unit: UNITS[unitCode],
    snapMm,
    defaultThicknessMm,
    defaultTexture: TEXTURES[defaultTexCode],
    activeStageId: stages[clampedStageIdx].id,
    stages,
    updatedAt: new Date().toISOString(),
  };
}

function bytesToBase64Url(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(input: string): Uint8Array | null {
  if (!input || !/^[A-Za-z0-9_-]+$/.test(input)) {
    return null;
  }
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (normalized.length % 4)) % 4;
  const padded = normalized + '='.repeat(padLen);
  try {
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

async function readAllChunks(
  readable: ReadableStream<Uint8Array>,
  maxBytes?: number
): Promise<Uint8Array> {
  const reader = readable.getReader();
  const chunks: Uint8Array[] = [];
  let totalLength = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        totalLength += value.byteLength;
        if (maxBytes !== undefined && totalLength > maxBytes) {
          throw new Error('Decompressed payload exceeds safety limit.');
        }
        chunks.push(value);
      }
    }
  } finally {
    reader.releaseLock();
  }

  const out = new Uint8Array(totalLength);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

async function deflateRaw(input: Uint8Array): Promise<Uint8Array | null> {
  if (typeof CompressionStream !== 'function') {
    return null;
  }
  try {
    const stream = new CompressionStream('deflate-raw');
    const writer = stream.writable.getWriter();
    const readPromise = readAllChunks(stream.readable);
    const writePromise = (async () => {
      await writer.write(input as unknown as BufferSource);
      await writer.close();
    })();
    const [compressed] = await Promise.all([readPromise, writePromise]);
    return compressed;
  } catch {
    return null;
  }
}

async function inflateRaw(input: Uint8Array): Promise<Uint8Array | null> {
  if (typeof DecompressionStream !== 'function') {
    return null;
  }
  try {
    const stream = new DecompressionStream('deflate-raw');
    const writer = stream.writable.getWriter();
    const readPromise = readAllChunks(stream.readable, MAX_DECOMPRESSED_BYTES);
    const writePromise = (async () => {
      await writer.write(input as unknown as BufferSource);
      await writer.close();
    })();
    const [decompressed] = await Promise.all([readPromise, writePromise]);
    return decompressed;
  } catch {
    return null;
  }
}

function extractSharePayload(hashOrUrl: string): string | null {
  if (typeof hashOrUrl !== 'string') {
    return null;
  }
  const trimmed = hashOrUrl.trim();
  if (!trimmed) {
    return null;
  }

  const hashIdx = trimmed.indexOf('#');
  if (hashIdx !== -1) {
    const fragment = trimmed.slice(hashIdx);
    if (!fragment.startsWith(SHARE_HASH_PREFIX)) {
      return null;
    }
    const payload = fragment.slice(SHARE_HASH_PREFIX.length);
    return payload.length > 0 ? payload : null;
  }

  if (trimmed.startsWith('w=')) {
    const payload = trimmed.slice(2);
    return payload.length > 0 ? payload : null;
  }

  return trimmed;
}

function resolveBaseUrl(baseUrl?: string): string {
  if (baseUrl !== undefined) {
    const hashIdx = baseUrl.indexOf('#');
    return hashIdx === -1 ? baseUrl : baseUrl.slice(0, hashIdx);
  }
  if (typeof window !== 'undefined' && window.location) {
    return `${window.location.origin}${window.location.pathname}${window.location.search}`;
  }
  return '';
}

export async function encodeProjectToUrlHash(
  project: WoodagramProject,
  baseUrl?: string
): Promise<EncodedProjectShare> {
  const rawJsonLength = JSON.stringify(project).length;
  const compactTuple = packProject(project);
  const compactJson = JSON.stringify(compactTuple);
  const utf8Bytes = new TextEncoder().encode(compactJson);

  const uncompressedPayload = `0.${bytesToBase64Url(utf8Bytes)}`;
  let bestPayload = uncompressedPayload;

  const compressedBytes = await deflateRaw(utf8Bytes);
  if (compressedBytes) {
    const compressedPayload = `1.${bytesToBase64Url(compressedBytes)}`;
    if (compressedPayload.length < uncompressedPayload.length) {
      bestPayload = compressedPayload;
    }
  }

  const hash = `${SHARE_HASH_PREFIX}${bestPayload}`;
  const url = `${resolveBaseUrl(baseUrl)}${hash}`;
  const encodedLength = hash.length;
  const savingsPercent =
    rawJsonLength > 0
      ? Math.max(0, Math.round((1 - encodedLength / rawJsonLength) * 100))
      : 0;

  return {
    hash,
    url,
    encodedLength,
    rawJsonLength,
    savingsPercent,
  };
}

export async function decodeProjectFromUrlHash(
  hashOrUrl: string
): Promise<WoodagramProject | null> {
  try {
    const payload = extractSharePayload(hashOrUrl);
    if (!payload) {
      return null;
    }

    const dotIdx = payload.indexOf('.');
    if (dotIdx <= 0 || dotIdx === payload.length - 1) {
      return null;
    }

    const version = payload.slice(0, dotIdx);
    const encodedData = payload.slice(dotIdx + 1);
    const rawBytes = base64UrlToBytes(encodedData);
    if (!rawBytes) {
      return null;
    }

    let utf8Bytes: Uint8Array;
    if (version === '1') {
      const inflated = await inflateRaw(rawBytes);
      if (!inflated) {
        return null;
      }
      utf8Bytes = inflated;
    } else if (version === '0') {
      utf8Bytes = rawBytes;
    } else {
      return null;
    }

    const jsonText = new TextDecoder().decode(utf8Bytes);
    const parsed: unknown = JSON.parse(jsonText);
    return unpackProject(parsed);
  } catch {
    return null;
  }
}

export function readShareHashFromWindow(): string | null {
  if (typeof window === 'undefined' || !window.location) {
    return null;
  }
  const hash = window.location.hash;
  if (typeof hash === 'string' && hash.startsWith(SHARE_HASH_PREFIX)) {
    const payload = hash.slice(SHARE_HASH_PREFIX.length);
    return payload.length > 0 ? hash : null;
  }
  return null;
}

export function writeShareHashToWindow(hash: string): void {
  if (
    typeof window === 'undefined' ||
    !window.location ||
    !window.history ||
    typeof window.history.replaceState !== 'function'
  ) {
    return;
  }
  const normalized = hash.startsWith('#')
    ? hash
    : hash.startsWith('w=')
      ? `#${hash}`
      : `${SHARE_HASH_PREFIX}${hash}`;
  const nextUrl = `${window.location.pathname}${window.location.search}${normalized}`;
  window.history.replaceState(null, '', nextUrl);
}

export function clearShareHashFromWindow(): void {
  if (
    typeof window === 'undefined' ||
    !window.location ||
    !window.history ||
    typeof window.history.replaceState !== 'function'
  ) {
    return;
  }
  if (window.location.hash.startsWith(SHARE_HASH_PREFIX)) {
    const nextUrl = `${window.location.pathname}${window.location.search}`;
    window.history.replaceState(null, '', nextUrl);
  }
}
