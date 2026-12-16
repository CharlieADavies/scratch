import type {
  PlaneId,
  Point2D,
  TextureId,
  WoodPart,
  WorldPoint2D,
} from '../types/project';

let idSequence = 0;

/**
 * Generates a unique, human-friendly identifier with an optional prefix.
 */
export function createId(prefix = 'part'): string {
  idSequence += 1;
  const rand = Math.random().toString(36).slice(2, 7);
  const stamp = Date.now().toString(36).slice(-4);
  return `${prefix}-${stamp}${idSequence.toString(36)}-${rand}`;
}

export interface PlaneBounds2D {
  u: number;
  v: number;
  uSpan: number;
  vSpan: number;
  w: number;
  wSpan: number;
}

/**
 * Projects a 3D `WoodPart` onto a 2D orthographic plane `(u, v)` plus depth axis `w`.
 */
export function getPartBounds2D(part: WoodPart, plane: PlaneId): PlaneBounds2D {
  switch (plane) {
    case 'front':
      return {
        u: part.x,
        v: part.y,
        uSpan: part.width,
        vSpan: part.height,
        w: part.z,
        wSpan: part.depth,
      };
    case 'side':
      return {
        u: part.z,
        v: part.y,
        uSpan: part.depth,
        vSpan: part.height,
        w: part.x,
        wSpan: part.width,
      };
    case 'top':
      return {
        u: part.x,
        v: part.z,
        uSpan: part.width,
        vSpan: part.depth,
        w: part.y,
        wSpan: part.height,
      };
  }
}

/**
 * Returns an updated `WoodPart` applying partial 2D plane bounds, clamping all spans to `>= 1`mm.
 */
export function setPartBounds2D(
  part: WoodPart,
  plane: PlaneId,
  next: Partial<PlaneBounds2D>
): WoodPart {
  const current = getPartBounds2D(part, plane);
  const u = next.u ?? current.u;
  const v = next.v ?? current.v;
  const w = next.w ?? current.w;
  const uSpan = Math.max(1, next.uSpan ?? current.uSpan);
  const vSpan = Math.max(1, next.vSpan ?? current.vSpan);
  const wSpan = Math.max(1, next.wSpan ?? current.wSpan);

  switch (plane) {
    case 'front':
      return {
        ...part,
        x: u,
        y: v,
        z: w,
        width: uSpan,
        height: vSpan,
        depth: wSpan,
      };
    case 'side':
      return {
        ...part,
        z: u,
        y: v,
        x: w,
        depth: uSpan,
        height: vSpan,
        width: wSpan,
      };
    case 'top':
      return {
        ...part,
        x: u,
        z: v,
        y: w,
        width: uSpan,
        depth: vSpan,
        height: wSpan,
      };
  }
}

/**
 * Computes signed area of a 2D polygon (`> 0` for counter-clockwise winding in `(u right, v up)`).
 */
export function polygonSignedArea2D(pts: readonly WorldPoint2D[]): number {
  let sum = 0;
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    sum += a.u * b.v - b.u * a.v;
  }
  return sum * 0.5;
}

/**
 * Cleans consecutive duplicate vertices and strictly collinear intermediate points from a polygon ring.
 */
function cleanPolygonVertices(
  rawPts: readonly WorldPoint2D[],
  eps = 1e-4
): WorldPoint2D[] {
  if (rawPts.length === 0) return [];
  const deduped: WorldPoint2D[] = [];
  for (const pt of rawPts) {
    if (!Number.isFinite(pt.u) || !Number.isFinite(pt.v)) continue;
    const prev = deduped[deduped.length - 1];
    if (!prev || Math.hypot(pt.u - prev.u, pt.v - prev.v) > eps) {
      deduped.push({ u: pt.u, v: pt.v });
    }
  }
  while (
    deduped.length > 1 &&
    Math.hypot(
      deduped[0].u - deduped[deduped.length - 1].u,
      deduped[0].v - deduped[deduped.length - 1].v
    ) <= eps
  ) {
    deduped.pop();
  }
  if (deduped.length < 3) return deduped;

  // Prune strictly collinear intermediate points so clipped boxes simplify cleanly to 4 corners.
  let pts = deduped;
  let changed = true;
  while (changed && pts.length >= 3) {
    changed = false;
    const nextPts: WorldPoint2D[] = [];
    const n = pts.length;
    for (let i = 0; i < n; i++) {
      const prev = pts[(i + n - 1) % n];
      const curr = pts[i];
      const next = pts[(i + 1) % n];
      const ux = curr.u - prev.u;
      const uy = curr.v - prev.v;
      const vx = next.u - curr.u;
      const vy = next.v - curr.v;
      const baseLen = Math.hypot(next.u - prev.u, next.v - prev.v);
      const cross = Math.abs(ux * vy - uy * vx);
      const dot = ux * vx + uy * vy;
      const perpDeviation = baseLen > 1e-9 ? cross / baseLen : 0;
      if (baseLen > eps && dot >= 0 && perpDeviation <= eps) {
        changed = true;
        continue;
      }
      nextPts.push(curr);
    }
    pts = nextPts;
  }
  return pts;
}

/**
 * Returns the counter-clockwise 2D world outline of `part` when viewed in `plane`.
 */
export function getPartWorldOutline2D(
  part: WoodPart,
  plane: PlaneId,
  cylinderSegments = 32
): WorldPoint2D[] {
  const b = getPartBounds2D(part, plane);

  if (
    part.shape === 'polygon' &&
    part.extrudePlane === plane &&
    part.points &&
    part.points.length >= 3
  ) {
    return part.points.map((p) => ({
      u: b.u + p.u * b.uSpan,
      v: b.v + p.v * b.vSpan,
    }));
  }

  if (part.shape === 'cylinder' && part.extrudePlane === plane) {
    const segs = Math.max(8, Math.round(cylinderSegments));
    const cu = b.u + b.uSpan * 0.5;
    const cv = b.v + b.vSpan * 0.5;
    const ru = b.uSpan * 0.5;
    const rv = b.vSpan * 0.5;
    const ring: WorldPoint2D[] = [];
    for (let i = 0; i < segs; i++) {
      const theta = (2 * Math.PI * i) / segs;
      ring.push({
        u: cu + ru * Math.cos(theta),
        v: cv + rv * Math.sin(theta),
      });
    }
    return ring;
  }

  return [
    { u: b.u, v: b.v },
    { u: b.u + b.uSpan, v: b.v },
    { u: b.u + b.uSpan, v: b.v + b.vSpan },
    { u: b.u, v: b.v + b.vSpan },
  ];
}

/**
 * Creates a `WoodPart` from a preset shape kind and 2D bounds in `plane`.
 */
export function createPresetShapePart(params: {
  shapeKind: 'box' | 'wedge' | 'trapezoid' | 'cylinder' | 'polygon';
  plane: PlaneId;
  u: number;
  v: number;
  uSpan: number;
  vSpan: number;
  w?: number;
  wSpan: number;
  texture: TextureId;
  name?: string;
  points?: Point2D[];
}): WoodPart {
  const defaultNames: Record<typeof params.shapeKind, string> = {
    box: 'Board',
    wedge: 'Wedge',
    trapezoid: 'Tapered Board',
    cylinder: 'Dowel',
    polygon: 'Custom Cut',
  };

  const baseStub: WoodPart = {
    id: createId('part'),
    name: params.name?.trim() || defaultNames[params.shapeKind],
    x: 0,
    y: 0,
    z: 0,
    width: 1,
    height: 1,
    depth: 1,
    texture: params.texture,
    shape: 'box',
    extrudePlane: params.plane,
    visible: true,
    locked: false,
  };

  const positioned = setPartBounds2D(baseStub, params.plane, {
    u: params.u,
    v: params.v,
    uSpan: params.uSpan,
    vSpan: params.vSpan,
    w: params.w ?? 0,
    wSpan: params.wSpan,
  });

  switch (params.shapeKind) {
    case 'box':
      return {
        ...positioned,
        shape: 'box',
        extrudePlane: params.plane,
        points: undefined,
      };
    case 'wedge':
      return {
        ...positioned,
        shape: 'polygon',
        extrudePlane: params.plane,
        points: [
          { u: 0, v: 0 },
          { u: 1, v: 0 },
          { u: 0, v: 1 },
        ],
      };
    case 'trapezoid':
      return {
        ...positioned,
        shape: 'polygon',
        extrudePlane: params.plane,
        points: [
          { u: 0, v: 0 },
          { u: 1, v: 0 },
          { u: 0.82, v: 1 },
          { u: 0.18, v: 1 },
        ],
      };
    case 'cylinder':
      return {
        ...positioned,
        shape: 'cylinder',
        extrudePlane: params.plane,
        points: undefined,
      };
    case 'polygon': {
      const rawPoints =
        params.points && params.points.length >= 3
          ? params.points
          : [
              { u: 0, v: 0 },
              { u: 1, v: 0 },
              { u: 0.5, v: 1 },
            ];

      const b = getPartBounds2D(positioned, params.plane);
      const allUnitRange = rawPoints.every(
        (p) => p.u >= -1e-3 && p.u <= 1.001 && p.v >= -1e-3 && p.v <= 1.001
      );
      const treatAsNormalized =
        allUnitRange && (params.uSpan > 1.5 || params.vSpan > 1.5);

      const worldPts: WorldPoint2D[] = treatAsNormalized
        ? rawPoints.map((p) => ({
            u: b.u + p.u * b.uSpan,
            v: b.v + p.v * b.vSpan,
          }))
        : rawPoints.map((p) => ({ u: p.u, v: p.v }));

      let cleaned = cleanPolygonVertices(worldPts, 1e-5);
      if (cleaned.length < 3) {
        cleaned = [
          { u: b.u, v: b.v },
          { u: b.u + b.uSpan, v: b.v },
          { u: b.u + b.uSpan * 0.5, v: b.v + b.vSpan },
        ];
      }

      if (polygonSignedArea2D(cleaned) < 0) {
        cleaned = [...cleaned].reverse();
      }

      let uMin = Infinity;
      let uMax = -Infinity;
      let vMin = Infinity;
      let vMax = -Infinity;
      for (const p of cleaned) {
        if (p.u < uMin) uMin = p.u;
        if (p.u > uMax) uMax = p.u;
        if (p.v < vMin) vMin = p.v;
        if (p.v > vMax) vMax = p.v;
      }

      const tightUSpan = Math.max(1, uMax - uMin);
      const tightVSpan = Math.max(1, vMax - vMin);
      const normalizedPts: Point2D[] = cleaned.map((p) => ({
        u: Math.max(0, Math.min(1, (p.u - uMin) / tightUSpan)),
        v: Math.max(0, Math.min(1, (p.v - vMin) / tightVSpan)),
      }));

      const tightened = setPartBounds2D(positioned, params.plane, {
        u: uMin,
        v: vMin,
        uSpan: tightUSpan,
        vSpan: tightVSpan,
      });

      return {
        ...tightened,
        shape: 'polygon',
        extrudePlane: params.plane,
        points: normalizedPts,
      };
    }
  }
}

/**
 * Normalizes a 2D world-space polygon into a tight-bounded `WoodPart`.
 * Rejects degenerate polygons (`uSpan < 1`, `vSpan < 1`, or `area < 2`),
 * enforces CCW winding, and simplifies axis-aligned 4-corner rectangles to `shape: 'box'`
 * (unless `basePart` is an orthogonal-extruded non-box profile).
 */
export function normalizeWorldPolygonToPart(
  basePart: WoodPart,
  plane: PlaneId,
  worldPts: WorldPoint2D[],
  name?: string
): WoodPart | null {
  let pts = cleanPolygonVertices(worldPts, 1e-4);
  if (pts.length < 3) return null;

  let uMin = Infinity;
  let uMax = -Infinity;
  let vMin = Infinity;
  let vMax = -Infinity;
  for (const p of pts) {
    if (p.u < uMin) uMin = p.u;
    if (p.u > uMax) uMax = p.u;
    if (p.v < vMin) vMin = p.v;
    if (p.v > vMax) vMax = p.v;
  }

  const uSpan = uMax - uMin;
  const vSpan = vMax - vMin;
  const signedArea = polygonSignedArea2D(pts);
  const area = Math.abs(signedArea);

  if (uSpan < 1 || vSpan < 1 || area < 2) {
    return null;
  }

  if (signedArea < 0) {
    pts = [...pts].reverse();
  }

  const corners: WorldPoint2D[] = [
    { u: uMin, v: vMin },
    { u: uMax, v: vMin },
    { u: uMax, v: vMax },
    { u: uMin, v: vMax },
  ];

  const isAxisAlignedBox =
    pts.length === 4 &&
    corners.every((corner) =>
      pts.some((p) => Math.hypot(p.u - corner.u, p.v - corner.v) <= 0.01)
    );

  const updatedBoundsPart = setPartBounds2D(basePart, plane, {
    u: uMin,
    v: vMin,
    uSpan,
    vSpan,
  });

  const isOrthogonalNonBox =
    basePart.shape !== 'box' && basePart.extrudePlane !== plane;

  if (isAxisAlignedBox) {
    if (isOrthogonalNonBox) {
      return {
        ...updatedBoundsPart,
        name: name ?? basePart.name,
        shape: basePart.shape,
        extrudePlane: basePart.extrudePlane,
        points: basePart.points
          ? basePart.points.map((p) => ({ ...p }))
          : undefined,
      };
    }
    return {
      ...updatedBoundsPart,
      name: name ?? basePart.name,
      shape: 'box',
      points: undefined,
    };
  }

  const normalizedPts: Point2D[] = pts.map((p) => ({
    u: Math.max(0, Math.min(1, (p.u - uMin) / uSpan)),
    v: Math.max(0, Math.min(1, (p.v - vMin) / vSpan)),
  }));

  return {
    ...updatedBoundsPart,
    name: name ?? basePart.name,
    shape: 'polygon',
    extrudePlane: plane,
    points: normalizedPts,
  };
}

function pointToSegmentDistance(
  pt: WorldPoint2D,
  a: WorldPoint2D,
  b: WorldPoint2D
): number {
  const dx = b.u - a.u;
  const dy = b.v - a.v;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-12) return Math.hypot(pt.u - a.u, pt.v - a.v);
  const t = Math.max(
    0,
    Math.min(1, ((pt.u - a.u) * dx + (pt.v - a.v) * dy) / lenSq)
  );
  return Math.hypot(pt.u - (a.u + t * dx), pt.v - (a.v + t * dy));
}

/**
 * Tests whether a 2D world point lies inside (or on the boundary of) `part`'s 2D outline in `plane`.
 */
export function hitTestPart2D(
  part: WoodPart,
  plane: PlaneId,
  pt: WorldPoint2D
): boolean {
  const b = getPartBounds2D(part, plane);
  const eps = 1e-4;
  if (
    pt.u < b.u - eps ||
    pt.u > b.u + b.uSpan + eps ||
    pt.v < b.v - eps ||
    pt.v > b.v + b.vSpan + eps
  ) {
    return false;
  }

  const outline = getPartWorldOutline2D(part, plane);
  const n = outline.length;
  if (n < 3) return false;

  let inside = false;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const pi = outline[i];
    const pj = outline[j];

    if (pointToSegmentDistance(pt, pj, pi) <= eps) {
      return true;
    }

    const intersects =
      pi.v > pt.v !== pj.v > pt.v &&
      pt.u < ((pj.u - pi.u) * (pt.v - pi.v)) / (pj.v - pi.v) + pi.u;
    if (intersects) {
      inside = !inside;
    }
  }
  return inside;
}

/**
 * Computes the collective 3D axis-aligned bounding box of all visible parts in `parts`.
 * Returns `null` if there are no visible parts.
 */
export function computeAssemblyBounds(parts: WoodPart[]): {
  minX: number;
  minY: number;
  minZ: number;
  maxX: number;
  maxY: number;
  maxZ: number;
  width: number;
  height: number;
  depth: number;
} | null {
  const visible = parts.filter((p) => p.visible !== false);
  if (visible.length === 0) return null;

  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;

  for (const p of visible) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.z < minZ) minZ = p.z;
    if (p.x + p.width > maxX) maxX = p.x + p.width;
    if (p.y + p.height > maxY) maxY = p.y + p.height;
    if (p.z + p.depth > maxZ) maxZ = p.z + p.depth;
  }

  return {
    minX,
    minY,
    minZ,
    maxX,
    maxY,
    maxZ,
    width: maxX - minX,
    height: maxY - minY,
    depth: maxZ - minZ,
  };
}
