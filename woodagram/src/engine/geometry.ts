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
 * Returns the 2D world hole rings of `part` when `part.shape === 'polygon'`
 * and `part.extrudePlane === plane`. Otherwise returns `[]`.
 */
export function getPartWorldHoles2D(
  part: WoodPart,
  plane: PlaneId
): WorldPoint2D[][] {
  if (
    part.shape === 'polygon' &&
    part.extrudePlane === plane &&
    part.holes &&
    part.holes.length > 0
  ) {
    const b = getPartBounds2D(part, plane);
    const holes: WorldPoint2D[][] = [];
    for (const ring of part.holes) {
      if (ring.length >= 3) {
        holes.push(
          ring.map((p) => ({
            u: b.u + p.u * b.uSpan,
            v: b.v + p.v * b.vSpan,
          }))
        );
      }
    }
    return holes;
  }
  return [];
}

function fmtSvgCoord(n: number): number {
  return Math.round(n * 1000) / 1000;
}

function ringToSvgSubpath(
  ring: readonly WorldPoint2D[],
  mapPt: (u: number, v: number) => { x: number; y: number }
): string {
  if (ring.length < 3) return '';
  const parts: string[] = [];
  for (let i = 0; i < ring.length; i++) {
    const mapped = mapPt(ring[i].u, ring[i].v);
    parts.push(
      `${i === 0 ? 'M' : 'L'} ${fmtSvgCoord(mapped.x)} ${fmtSvgCoord(mapped.y)}`
    );
  }
  parts.push('Z');
  return parts.join(' ');
}

/**
 * Builds a compound SVG path (`M ... L ... Z`) for `part` in `plane`, including
 * both outer outline and any interior hole rings for `fill-rule="evenodd"` rendering.
 */
export function getPartSvgPath2D(
  part: WoodPart,
  plane: PlaneId,
  mapPt?: (u: number, v: number) => { x: number; y: number }
): string {
  const mapper = mapPt ?? ((u: number, v: number) => ({ x: u, y: v }));
  const outline = getPartWorldOutline2D(part, plane, 36);
  if (outline.length < 3) return '';

  const subpaths: string[] = [ringToSvgSubpath(outline, mapper)];
  const holes = getPartWorldHoles2D(part, plane);
  for (const hole of holes) {
    const sub = ringToSvgSubpath(hole, mapper);
    if (sub) {
      subpaths.push(sub);
    }
  }
  return subpaths.join(' ');
}

export type PresetShapeKind =
  | 'box'
  | 'wedge'
  | 'gable'
  | 'trapezoid'
  | 'arch'
  | 'cylinder'
  | 'polygon';

/**
 * Creates a `WoodPart` from a preset shape kind and 2D bounds in `plane`.
 */
export function createPresetShapePart(params: {
  shapeKind: PresetShapeKind;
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
  holes?: Point2D[][];
}): WoodPart {
  const defaultNames: Record<PresetShapeKind, string> = {
    box: 'Board',
    wedge: 'Wedge',
    gable: 'Gable Board',
    trapezoid: 'Tapered Board',
    arch: 'Arched Board',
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
        holes: undefined,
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
        holes: undefined,
      };
    case 'gable':
      return {
        ...positioned,
        shape: 'polygon',
        extrudePlane: params.plane,
        points: [
          { u: 0, v: 0 },
          { u: 1, v: 0 },
          { u: 1, v: 0.62 },
          { u: 0.5, v: 1 },
          { u: 0, v: 0.62 },
        ],
        holes: undefined,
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
        holes: undefined,
      };
    case 'arch': {
      const domeSegments = 18;
      const shoulderV = 0.58;
      const domeRise = 1 - shoulderV;
      const archPoints: Point2D[] = [
        { u: 0, v: 0 },
        { u: 1, v: 0 },
      ];
      for (let i = 0; i <= domeSegments; i++) {
        if (i === 0) {
          archPoints.push({ u: 1, v: shoulderV });
        } else if (i === domeSegments) {
          archPoints.push({ u: 0, v: shoulderV });
        } else {
          const theta = (Math.PI * i) / domeSegments;
          archPoints.push({
            u: Math.max(0, Math.min(1, 0.5 + 0.5 * Math.cos(theta))),
            v: Math.max(
              shoulderV,
              Math.min(1, shoulderV + domeRise * Math.sin(theta))
            ),
          });
        }
      }
      return {
        ...positioned,
        shape: 'polygon',
        extrudePlane: params.plane,
        points: archPoints,
        holes: undefined,
      };
    }
    case 'cylinder':
      return {
        ...positioned,
        shape: 'cylinder',
        extrudePlane: params.plane,
        points: undefined,
        holes: undefined,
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

      let normalizedHoles: Point2D[][] | undefined;
      if (params.holes && params.holes.length > 0) {
        const mappedHoles: Point2D[][] = [];
        for (const rawHole of params.holes) {
          if (rawHole.length < 3) continue;
          const holeWorld: WorldPoint2D[] = treatAsNormalized
            ? rawHole.map((p) => ({
                u: b.u + p.u * b.uSpan,
                v: b.v + p.v * b.vSpan,
              }))
            : rawHole.map((p) => ({ u: p.u, v: p.v }));
          let cleanHole = cleanPolygonVertices(holeWorld, 1e-5);
          if (cleanHole.length < 3) continue;
          if (polygonSignedArea2D(cleanHole) > 0) {
            cleanHole = [...cleanHole].reverse();
          }
          mappedHoles.push(
            cleanHole.map((p) => ({
              u: Math.max(0, Math.min(1, (p.u - uMin) / tightUSpan)),
              v: Math.max(0, Math.min(1, (p.v - vMin) / tightVSpan)),
            }))
          );
        }
        if (mappedHoles.length > 0) {
          normalizedHoles = mappedHoles;
        }
      }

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
        holes: normalizedHoles,
      };
    }
  }
}

/**
 * Normalizes a 2D world-space outer polygon ring plus optional interior hole rings
 * into a tight-bounded `WoodPart`.
 * - Cleans collinear/duplicate vertices
 * - Rejects slivers (`uSpan < 1`, `vSpan < 1`, or `netArea < 2`)
 * - Enforces CCW outer ring winding and CW hole ring winding in `(u, v)`
 * - Simplifies hole-free 4-corner axis-aligned rectangles to `shape: 'box'`
 *   (unless `basePart` is an orthogonal-extruded non-box profile).
 */
export function buildWorldPolygonPartWithHoles(
  basePart: WoodPart,
  plane: PlaneId,
  outerWorld: WorldPoint2D[],
  holesWorld?: WorldPoint2D[][],
  name?: string
): WoodPart | null {
  let outerPts = cleanPolygonVertices(outerWorld, 1e-4);
  if (outerPts.length < 3) return null;

  let uMin = Infinity;
  let uMax = -Infinity;
  let vMin = Infinity;
  let vMax = -Infinity;
  for (const p of outerPts) {
    if (p.u < uMin) uMin = p.u;
    if (p.u > uMax) uMax = p.u;
    if (p.v < vMin) vMin = p.v;
    if (p.v > vMax) vMax = p.v;
  }

  const uSpan = uMax - uMin;
  const vSpan = vMax - vMin;
  const outerSignedArea = polygonSignedArea2D(outerPts);
  const outerArea = Math.abs(outerSignedArea);

  if (uSpan < 1 || vSpan < 1 || outerArea < 2) {
    return null;
  }

  if (outerSignedArea < 0) {
    outerPts = [...outerPts].reverse();
  }

  const cleanedHoles: WorldPoint2D[][] = [];
  let holesArea = 0;
  if (holesWorld && holesWorld.length > 0) {
    for (const rawHole of holesWorld) {
      let holePts = cleanPolygonVertices(rawHole, 1e-4);
      if (holePts.length < 3) continue;
      const holeSigned = polygonSignedArea2D(holePts);
      const holeAbsArea = Math.abs(holeSigned);
      if (holeAbsArea < 0.25) continue;
      if (holeSigned > 0) {
        holePts = [...holePts].reverse();
      }
      cleanedHoles.push(holePts);
      holesArea += holeAbsArea;
    }
  }

  const netArea = outerArea - holesArea;
  if (netArea < 2) {
    return null;
  }

  const updatedBoundsPart = setPartBounds2D(basePart, plane, {
    u: uMin,
    v: vMin,
    uSpan,
    vSpan,
  });

  if (cleanedHoles.length === 0) {
    const corners: WorldPoint2D[] = [
      { u: uMin, v: vMin },
      { u: uMax, v: vMin },
      { u: uMax, v: vMax },
      { u: uMin, v: vMax },
    ];

    const isAxisAlignedBox =
      outerPts.length === 4 &&
      corners.every((corner) =>
        outerPts.some((p) => Math.hypot(p.u - corner.u, p.v - corner.v) <= 0.01)
      );

    if (isAxisAlignedBox) {
      const isOrthogonalNonBox =
        basePart.shape !== 'box' && basePart.extrudePlane !== plane;

      if (isOrthogonalNonBox) {
        return {
          ...updatedBoundsPart,
          name: name ?? basePart.name,
          shape: basePart.shape,
          extrudePlane: basePart.extrudePlane,
          points: basePart.points
            ? basePart.points.map((p) => ({ ...p }))
            : undefined,
          holes:
            basePart.holes && basePart.holes.length > 0
              ? basePart.holes.map((r) => r.map((p) => ({ ...p })))
              : undefined,
        };
      }
      return {
        ...updatedBoundsPart,
        name: name ?? basePart.name,
        shape: 'box',
        points: undefined,
        holes: undefined,
      };
    }
  }

  const normalizedPts: Point2D[] = outerPts.map((p) => ({
    u: Math.max(0, Math.min(1, (p.u - uMin) / uSpan)),
    v: Math.max(0, Math.min(1, (p.v - vMin) / vSpan)),
  }));

  const normalizedHoles: Point2D[][] = cleanedHoles.map((ring) =>
    ring.map((p) => ({
      u: Math.max(0, Math.min(1, (p.u - uMin) / uSpan)),
      v: Math.max(0, Math.min(1, (p.v - vMin) / vSpan)),
    }))
  );

  return {
    ...updatedBoundsPart,
    name: name ?? basePart.name,
    shape: 'polygon',
    extrudePlane: plane,
    points: normalizedPts,
    holes: normalizedHoles.length > 0 ? normalizedHoles : undefined,
  };
}

/**
 * Normalizes a 2D world-space polygon into a tight-bounded `WoodPart`.
 */
export function normalizeWorldPolygonToPart(
  basePart: WoodPart,
  plane: PlaneId,
  worldPts: WorldPoint2D[],
  name?: string
): WoodPart | null {
  return buildWorldPolygonPartWithHoles(
    basePart,
    plane,
    worldPts,
    undefined,
    name
  );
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

function classifyPointInRing(
  pt: WorldPoint2D,
  ring: readonly WorldPoint2D[],
  eps: number
): 'inside' | 'boundary' | 'outside' {
  const n = ring.length;
  if (n < 3) return 'outside';

  let inside = false;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const pi = ring[i];
    const pj = ring[j];

    if (pointToSegmentDistance(pt, pj, pi) <= eps) {
      return 'boundary';
    }

    const intersects =
      pi.v > pt.v !== pj.v > pt.v &&
      pt.u < ((pj.u - pi.u) * (pt.v - pi.v)) / (pj.v - pi.v) + pi.u;
    if (intersects) {
      inside = !inside;
    }
  }
  return inside ? 'inside' : 'outside';
}

/**
 * Tests whether a 2D world point hits `part`'s solid wood in `plane`:
 * returns `true` only if inside (or on the boundary of) the outer outline
 * AND not strictly inside any cutout hole ring.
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
  const outerStatus = classifyPointInRing(pt, outline, eps);
  if (outerStatus === 'outside') {
    return false;
  }
  if (outerStatus === 'boundary') {
    return true;
  }

  const holes = getPartWorldHoles2D(part, plane);
  for (const hole of holes) {
    if (classifyPointInRing(pt, hole, eps) === 'inside') {
      return false;
    }
  }
  return true;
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
