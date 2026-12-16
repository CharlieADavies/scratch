import {
  TEXTURE_PRESETS,
  type DisplayUnit,
  type PartShape,
  type PlaneId,
  type Point2D,
  type ProjectStage,
  type TextureId,
  type WoodPart,
  type WoodagramProject,
} from '../types/project';

export const STORAGE_KEY = 'woodagram.project.v1';

const VALID_UNITS = new Set<DisplayUnit>(['mm', 'cm', 'in']);
const VALID_SHAPES = new Set<PartShape>(['box', 'polygon', 'cylinder']);
const VALID_PLANES = new Set<PlaneId>(['front', 'side', 'top']);
const VALID_TEXTURES = new Set<TextureId>(TEXTURE_PRESETS.map((t) => t.id));

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function sanitizePoints(rawPoints: unknown): Point2D[] | undefined {
  if (!Array.isArray(rawPoints)) {
    return undefined;
  }
  const clean: Point2D[] = [];
  for (const item of rawPoints) {
    if (isRecord(item) && isFiniteNumber(item.u) && isFiniteNumber(item.v)) {
      clean.push({ u: item.u, v: item.v });
    }
  }
  return clean.length >= 3 ? clean : undefined;
}

function sanitizeHoles(rawHoles: unknown): Point2D[][] | undefined {
  if (!Array.isArray(rawHoles)) {
    return undefined;
  }
  const cleanRings: Point2D[][] = [];
  for (const rawRing of rawHoles) {
    const ring = sanitizePoints(rawRing);
    if (ring && ring.length >= 3) {
      cleanRings.push(ring);
    }
  }
  return cleanRings.length > 0 ? cleanRings : undefined;
}

function normalizePart(
  rawPart: unknown,
  stageIndex: number,
  partIndex: number,
  stageName: string,
  fallbackTexture: TextureId
): WoodPart {
  if (!isRecord(rawPart)) {
    throw new Error(
      `Piece #${partIndex + 1} in view "${stageName}" is corrupted or unreadable.`
    );
  }

  const name =
    typeof rawPart.name === 'string' && rawPart.name.trim().length > 0
      ? rawPart.name.trim()
      : `Piece ${partIndex + 1}`;

  const id =
    typeof rawPart.id === 'string' && rawPart.id.trim().length > 0
      ? rawPart.id.trim()
      : `part-${stageIndex + 1}-${partIndex + 1}`;

  if (
    !isFiniteNumber(rawPart.x) ||
    !isFiniteNumber(rawPart.y) ||
    !isFiniteNumber(rawPart.z)
  ) {
    throw new Error(
      `Piece "${name}" in view "${stageName}" is missing valid 3D position coordinates (x, y, z).`
    );
  }

  if (
    !isFiniteNumber(rawPart.width) ||
    !isFiniteNumber(rawPart.height) ||
    !isFiniteNumber(rawPart.depth) ||
    rawPart.width <= 0 ||
    rawPart.height <= 0 ||
    rawPart.depth <= 0
  ) {
    throw new Error(
      `Piece "${name}" in view "${stageName}" must have positive width, height, and depth measurements.`
    );
  }

  const texture: TextureId =
    typeof rawPart.texture === 'string' &&
    VALID_TEXTURES.has(rawPart.texture as TextureId)
      ? (rawPart.texture as TextureId)
      : fallbackTexture;

  let shape: PartShape =
    typeof rawPart.shape === 'string' && VALID_SHAPES.has(rawPart.shape as PartShape)
      ? (rawPart.shape as PartShape)
      : 'box';

  const extrudePlane: PlaneId =
    typeof rawPart.extrudePlane === 'string' &&
    VALID_PLANES.has(rawPart.extrudePlane as PlaneId)
      ? (rawPart.extrudePlane as PlaneId)
      : 'front';

  let points = sanitizePoints(rawPart.points);
  let holes = sanitizeHoles(rawPart.holes);
  if (shape === 'polygon' && !points) {
    shape = 'box';
  }
  if (shape !== 'polygon') {
    points = undefined;
    holes = undefined;
  }

  const part: WoodPart = {
    id,
    name,
    x: rawPart.x,
    y: rawPart.y,
    z: rawPart.z,
    width: rawPart.width,
    height: rawPart.height,
    depth: rawPart.depth,
    texture,
    shape,
    extrudePlane,
    visible: typeof rawPart.visible === 'boolean' ? rawPart.visible : true,
    locked: typeof rawPart.locked === 'boolean' ? rawPart.locked : false,
  };

  if (points) {
    part.points = points;
  }
  if (holes) {
    part.holes = holes;
  }

  return part;
}

function normalizeAndValidateProject(raw: unknown): WoodagramProject {
  if (!isRecord(raw)) {
    throw new Error(
      'Invalid project file format. Please choose a valid Woodagram (.woodagram.json) file.'
    );
  }

  if (raw.version !== 1) {
    throw new Error(
      'Unsupported project version. This version of Woodagram opens v1 (.woodagram.json) project files.'
    );
  }

  if (!Array.isArray(raw.stages) || raw.stages.length === 0) {
    throw new Error(
      'This project file has no design views (stages) to open. Please choose a complete Woodagram project file.'
    );
  }

  const defaultTexture: TextureId =
    typeof raw.defaultTexture === 'string' &&
    VALID_TEXTURES.has(raw.defaultTexture as TextureId)
      ? (raw.defaultTexture as TextureId)
      : 'medium-wood';

  const stages: ProjectStage[] = raw.stages.map((rawStage, stageIndex) => {
    if (!isRecord(rawStage)) {
      throw new Error(`Design view #${stageIndex + 1} in this project file is invalid.`);
    }
    const stageName =
      typeof rawStage.name === 'string' && rawStage.name.trim().length > 0
        ? rawStage.name.trim()
        : `${stageIndex + 1}. View ${stageIndex + 1}`;

    if (!Array.isArray(rawStage.parts)) {
      throw new Error(
        `Design view "${stageName}" is missing its list of wooden pieces.`
      );
    }

    const stageId =
      typeof rawStage.id === 'string' && rawStage.id.trim().length > 0
        ? rawStage.id.trim()
        : `stage-${stageIndex + 1}`;

    const parts = rawStage.parts.map((rawPart, partIndex) =>
      normalizePart(rawPart, stageIndex, partIndex, stageName, defaultTexture)
    );

    const stage: ProjectStage = {
      id: stageId,
      name: stageName,
      parts,
    };

    if (typeof rawStage.description === 'string' && rawStage.description.trim()) {
      stage.description = rawStage.description.trim();
    }

    return stage;
  });

  const title =
    typeof raw.title === 'string' && raw.title.trim().length > 0
      ? raw.title.trim()
      : 'Untitled Woodagram Project';

  const unit: DisplayUnit =
    typeof raw.unit === 'string' && VALID_UNITS.has(raw.unit as DisplayUnit)
      ? (raw.unit as DisplayUnit)
      : 'mm';

  const snapMm =
    isFiniteNumber(raw.snapMm) && raw.snapMm >= 0 ? raw.snapMm : 10;

  const defaultThicknessMm =
    isFiniteNumber(raw.defaultThicknessMm) && raw.defaultThicknessMm > 0
      ? raw.defaultThicknessMm
      : 18;

  const requestedActiveStageId =
    typeof raw.activeStageId === 'string' ? raw.activeStageId.trim() : '';
  const activeStageId = stages.some((s) => s.id === requestedActiveStageId)
    ? requestedActiveStageId
    : stages[0].id;

  const updatedAt =
    typeof raw.updatedAt === 'string' && raw.updatedAt.trim().length > 0
      ? raw.updatedAt.trim()
      : new Date().toISOString();

  return {
    version: 1,
    title,
    unit,
    snapMm,
    defaultThicknessMm,
    defaultTexture,
    activeStageId,
    stages,
    updatedAt,
  };
}

export function saveProjectToLocalStorage(project: WoodagramProject): void {
  try {
    if (typeof globalThis !== 'undefined' && globalThis.localStorage) {
      globalThis.localStorage.setItem(STORAGE_KEY, JSON.stringify(project));
    }
  } catch {
    // Safely ignore storage quota or private-browsing restrictions
  }
}

export function loadProjectFromLocalStorage(): WoodagramProject | null {
  try {
    if (typeof globalThis === 'undefined' || !globalThis.localStorage) {
      return null;
    }
    const rawJson = globalThis.localStorage.getItem(STORAGE_KEY);
    if (!rawJson) {
      return null;
    }
    const parsed: unknown = JSON.parse(rawJson);
    return normalizeAndValidateProject(parsed);
  } catch {
    return null;
  }
}

export function slugifyFilename(title: string): string {
  const slug = (title ?? '')
    .toLowerCase()
    .trim()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug.length > 0 ? slug : 'woodagram-project';
}

export function downloadBlob(blob: Blob, filename: string): void {
  if (typeof document === 'undefined') {
    return;
  }
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = 'noopener';
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1500);
}

export function exportProjectJson(project: WoodagramProject): void {
  const payload: WoodagramProject = {
    ...project,
    updatedAt: project.updatedAt || new Date().toISOString(),
  };
  const json = JSON.stringify(payload, null, 2);
  const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
  const filename = `${slugifyFilename(project.title)}.woodagram.json`;
  downloadBlob(blob, filename);
}

async function readFileText(file: File): Promise<string> {
  if (typeof file.text === 'function') {
    return file.text();
  }
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      resolve(typeof reader.result === 'string' ? reader.result : '');
    };
    reader.onerror = () => {
      reject(new Error('Could not read the selected file from your computer.'));
    };
    reader.readAsText(file);
  });
}

export async function importProjectJsonFile(file: File): Promise<WoodagramProject> {
  if (!file) {
    throw new Error('No file was selected. Please choose a .woodagram.json project file.');
  }

  const rawText = await readFileText(file);
  if (!rawText || rawText.trim().length === 0) {
    throw new Error(
      'The selected file is empty. Please choose a valid .woodagram.json project file.'
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error(
      'Could not open this file because it is not valid JSON. Please choose a saved .woodagram.json project file.'
    );
  }

  return normalizeAndValidateProject(parsed);
}
