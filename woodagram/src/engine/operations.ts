import * as polygonClippingNs from 'polygon-clipping';
import type { MultiPolygon, Polygon, Ring } from 'polygon-clipping';
import {
  PLANE_META,
  type PlaneId,
  type Point2D,
  type WoodPart,
  type WorldPoint2D,
} from '../types/project';
import {
  buildWorldPolygonPartWithHoles,
  createId,
  getPartBounds2D,
  getPartWorldHoles2D,
  getPartWorldOutline2D,
  polygonSignedArea2D,
  setPartBounds2D,
} from './geometry';

const polygonClipping: typeof polygonClippingNs =
  (polygonClippingNs as unknown as { default?: typeof polygonClippingNs })
    .default ?? polygonClippingNs;

function clonePartPoints(part: WoodPart): Point2D[] | undefined {
  return part.points ? part.points.map((p) => ({ u: p.u, v: p.v })) : undefined;
}

function clonePartHoles(part: WoodPart): Point2D[][] | undefined {
  return part.holes && part.holes.length > 0
    ? part.holes.map((ring) => ring.map((p) => ({ u: p.u, v: p.v })))
    : undefined;
}

function partPieceSuffix(index: number): string {
  return index < 26 ? String.fromCharCode(65 + index) : String(index + 1);
}

function sortPartsInPlane(parts: WoodPart[], plane: PlaneId): WoodPart[] {
  return [...parts].sort((a, b) => {
    const ba = getPartBounds2D(a, plane);
    const bb = getPartBounds2D(b, plane);
    if (Math.abs(ba.u - bb.u) > 0.5) {
      return ba.u - bb.u;
    }
    return ba.v - bb.v;
  });
}

function toClosedRing(pts: readonly WorldPoint2D[]): Ring {
  if (pts.length === 0) return [];
  const ring: Ring = pts.map((p) => [p.u, p.v]);
  const first = ring[0];
  const last = ring[ring.length - 1];
  if (first[0] !== last[0] || first[1] !== last[1]) {
    ring.push([first[0], first[1]]);
  }
  return ring;
}

function fromClosedRing(ring: Ring): WorldPoint2D[] {
  if (ring.length === 0) return [];
  const limit =
    ring.length > 1 &&
    ring[0][0] === ring[ring.length - 1][0] &&
    ring[0][1] === ring[ring.length - 1][1]
      ? ring.length - 1
      : ring.length;
  const pts: WorldPoint2D[] = [];
  for (let i = 0; i < limit; i++) {
    pts.push({ u: ring[i][0], v: ring[i][1] });
  }
  return pts;
}

function multiPolygonNetArea(multi: MultiPolygon): number {
  let total = 0;
  for (const poly of multi) {
    if (poly.length === 0) continue;
    total += Math.abs(polygonSignedArea2D(fromClosedRing(poly[0])));
    for (let i = 1; i < poly.length; i++) {
      total -= Math.abs(polygonSignedArea2D(fromClosedRing(poly[i])));
    }
  }
  return total;
}

/**
 * Builds a counter-clockwise 2D circle polygon in world coordinates `(u, v)`.
 */
export function createCirclePolygon2D(
  centerU: number,
  centerV: number,
  radiusMm: number,
  segments = 32
): WorldPoint2D[] {
  if (
    !Number.isFinite(centerU) ||
    !Number.isFinite(centerV) ||
    !Number.isFinite(radiusMm) ||
    radiusMm <= 0
  ) {
    return [];
  }
  const segs = Math.max(8, Math.round(segments));
  const pts: WorldPoint2D[] = [];
  for (let i = 0; i < segs; i++) {
    const theta = (2 * Math.PI * i) / segs;
    pts.push({
      u: centerU + radiusMm * Math.cos(theta),
      v: centerV + radiusMm * Math.sin(theta),
    });
  }
  return pts;
}

/**
 * Builds a counter-clockwise 2D axis-aligned rectangle polygon in world coordinates `(u, v)`.
 */
export function createRectPolygon2D(
  u: number,
  v: number,
  uSpan: number,
  vSpan: number
): WorldPoint2D[] {
  if (
    !Number.isFinite(u) ||
    !Number.isFinite(v) ||
    !Number.isFinite(uSpan) ||
    !Number.isFinite(vSpan)
  ) {
    return [];
  }
  const minU = uSpan >= 0 ? u : u + uSpan;
  const minV = vSpan >= 0 ? v : v + vSpan;
  const w = Math.abs(uSpan);
  const h = Math.abs(vSpan);
  if (w <= 0 || h <= 0) {
    return [];
  }
  return [
    { u: minU, v: minV },
    { u: minU + w, v: minV },
    { u: minU + w, v: minV + h },
    { u: minU, v: minV + h },
  ];
}

/**
 * Subtracts a 2D cutter polygon `cutterWorld` from `part` in `plane` using boolean polygon difference.
 * - Punches interior holes (drilled circles, mortises, windows)
 * - Carves edge/corner notches and rabbits
 * - Splits a board into 2+ independent pieces (`A`, `B`, ...) if the cut severs it completely
 * - Returns `[]` if the cutter completely removes the part
 * - Returns `[part]` untouched if the cutter misses the part
 */
export function cutPartWithPolygon2D(
  part: WoodPart,
  plane: PlaneId,
  cutterWorld: WorldPoint2D[]
): WoodPart[] {
  const cutterPts = cutterWorld.filter(
    (p) => Number.isFinite(p.u) && Number.isFinite(p.v)
  );
  if (cutterPts.length < 3) {
    return [part];
  }

  const cutterSignedArea = polygonSignedArea2D(cutterPts);
  const cutterArea = Math.abs(cutterSignedArea);
  if (cutterArea <= 1e-3) {
    return [part];
  }

  let cMinU = Infinity;
  let cMaxU = -Infinity;
  let cMinV = Infinity;
  let cMaxV = -Infinity;
  for (const p of cutterPts) {
    if (p.u < cMinU) cMinU = p.u;
    if (p.u > cMaxU) cMaxU = p.u;
    if (p.v < cMinV) cMinV = p.v;
    if (p.v > cMaxV) cMaxV = p.v;
  }

  const b = getPartBounds2D(part, plane);
  const eps = 1e-4;

  // Quick AABB overlap pre-check
  if (
    cMaxU <= b.u + eps ||
    cMinU >= b.u + b.uSpan - eps ||
    cMaxV <= b.v + eps ||
    cMinV >= b.v + b.vSpan - eps
  ) {
    return [part];
  }

  const isOrthogonalNonBox =
    part.shape !== 'box' && part.extrudePlane !== plane;

  if (isOrthogonalNonBox) {
    const planeMeta = PLANE_META[plane];
    const extrudeMeta = PLANE_META[part.extrudePlane];
    const cutterBoxArea = (cMaxU - cMinU) * (cMaxV - cMinV);
    const isAxisAlignedRectCutter =
      cutterBoxArea > 0 &&
      Math.abs(cutterArea - cutterBoxArea) <= cutterBoxArea * 0.02;

    if (!isAxisAlignedRectCutter) {
      return [part];
    }

    const trimAlongU =
      planeMeta.uAxis === extrudeMeta.wAxis &&
      cMinV <= b.v + eps &&
      cMaxV >= b.v + b.vSpan - eps;
    const trimAlongV =
      planeMeta.vAxis === extrudeMeta.wAxis &&
      cMinU <= b.u + eps &&
      cMaxU >= b.u + b.uSpan - eps;

    if (!trimAlongU && !trimAlongV) {
      return [part];
    }

    const segStart = trimAlongU ? b.u : b.v;
    const segEnd = segStart + (trimAlongU ? b.uSpan : b.vSpan);
    const cutStart = trimAlongU ? cMinU : cMinV;
    const cutEnd = trimAlongU ? cMaxU : cMaxV;

    const intervals: Array<[number, number]> = [];
    const lowEnd = Math.min(segEnd, cutStart);
    if (lowEnd - segStart >= 1) {
      intervals.push([segStart, lowEnd]);
    }
    const highStart = Math.max(segStart, cutEnd);
    if (segEnd - highStart >= 1) {
      intervals.push([highStart, segEnd]);
    }

    if (intervals.length === 0) {
      return [];
    }

    return intervals.map(([start, end], idx) => {
      const span = end - start;
      const updated = setPartBounds2D(
        part,
        plane,
        trimAlongU ? { u: start, uSpan: span } : { v: start, vSpan: span }
      );
      return {
        ...updated,
        id: intervals.length === 1 ? part.id : createId('part'),
        name:
          intervals.length === 1
            ? part.name
            : `${part.name} ${partPieceSuffix(idx)}`,
        points: clonePartPoints(part),
        holes: clonePartHoles(part),
      };
    });
  }

  const outerOutline = getPartWorldOutline2D(part, plane, 36);
  if (outerOutline.length < 3) {
    return [part];
  }
  const holeOutlines = getPartWorldHoles2D(part, plane);

  const ccwCutter =
    cutterSignedArea < 0 ? [...cutterPts].reverse() : cutterPts;
  const subjectPoly: Polygon = [
    toClosedRing(outerOutline),
    ...holeOutlines.map(toClosedRing),
  ];
  const cutterPoly: Polygon = [toClosedRing(ccwCutter)];

  let intersectionMulti: MultiPolygon;
  let diffMulti: MultiPolygon;
  try {
    intersectionMulti = polygonClipping.intersection(subjectPoly, cutterPoly);
    if (
      intersectionMulti.length === 0 ||
      multiPolygonNetArea(intersectionMulti) <= 1e-3
    ) {
      return [part];
    }
    diffMulti = polygonClipping.difference(subjectPoly, cutterPoly);
  } catch {
    return [part];
  }

  if (diffMulti.length === 0) {
    return [];
  }

  const pieces: WoodPart[] = [];
  for (const poly of diffMulti) {
    if (poly.length === 0) continue;
    const outerWorld = fromClosedRing(poly[0]);
    const holesWorld = poly.slice(1).map(fromClosedRing);
    const built = buildWorldPolygonPartWithHoles(
      part,
      plane,
      outerWorld,
      holesWorld
    );
    if (built) {
      pieces.push(built);
    }
  }

  if (pieces.length === 0) {
    return [];
  }

  if (pieces.length === 1) {
    return [
      {
        ...pieces[0],
        id: part.id,
        name: part.name,
      },
    ];
  }

  const sorted = sortPartsInPlane(pieces, plane);
  return sorted.map((piece, idx) => ({
    ...piece,
    id: createId('part'),
    name: `${part.name} ${partPieceSuffix(idx)}`,
  }));
}

/**
 * Duplicates parts with fresh IDs, ` Copy` name suffixes, and a 3D translation offset.
 */
export function duplicateParts(
  parts: WoodPart[],
  offsetMm?: { x?: number; y?: number; z?: number }
): WoodPart[] {
  const dx = offsetMm?.x ?? 24;
  const dy = offsetMm?.y ?? 0;
  const dz = offsetMm?.z ?? 24;

  return parts.map((part) => ({
    ...part,
    id: createId('part'),
    name: `${part.name} Copy`,
    x: part.x + dx,
    y: part.y + dy,
    z: part.z + dz,
    points: clonePartPoints(part),
    holes: clonePartHoles(part),
  }));
}

/**
 * Reflects all given parts across their collective 2D bounding box center in `plane`.
 * - `horizontal` flips `u`
 * - `vertical` flips `v`
 * Also flips `part.points` (preserving CCW winding) and `part.holes` (preserving CW winding)
 * when `part.shape === 'polygon'` and `part.extrudePlane` shares the reflected 3D world axis.
 */
export function reflectPartsInPlane(
  parts: WoodPart[],
  plane: PlaneId,
  axis: 'horizontal' | 'vertical'
): WoodPart[] {
  if (parts.length === 0) return [];

  let minU = Infinity;
  let maxU = -Infinity;
  let minV = Infinity;
  let maxV = -Infinity;

  for (const p of parts) {
    const b = getPartBounds2D(p, plane);
    if (b.u < minU) minU = b.u;
    if (b.u + b.uSpan > maxU) maxU = b.u + b.uSpan;
    if (b.v < minV) minV = b.v;
    if (b.v + b.vSpan > maxV) maxV = b.v + b.vSpan;
  }

  const planeMeta = PLANE_META[plane];
  const worldAxisFlipped: 'x' | 'y' | 'z' =
    axis === 'horizontal' ? planeMeta.uAxis : planeMeta.vAxis;

  return parts.map((part) => {
    const b = getPartBounds2D(part, plane);
    const nextU = axis === 'horizontal' ? minU + maxU - (b.u + b.uSpan) : b.u;
    const nextV = axis === 'vertical' ? minV + maxV - (b.v + b.vSpan) : b.v;

    let nextPoints = clonePartPoints(part);
    let nextHoles = clonePartHoles(part);
    if (part.shape === 'polygon' && nextPoints && nextPoints.length >= 3) {
      const extrudeMeta = PLANE_META[part.extrudePlane];
      if (extrudeMeta.uAxis === worldAxisFlipped) {
        nextPoints = nextPoints
          .map((pt) => ({ u: 1 - pt.u, v: pt.v }))
          .reverse();
        if (nextHoles) {
          nextHoles = nextHoles.map((ring) =>
            ring.map((pt) => ({ u: 1 - pt.u, v: pt.v })).reverse()
          );
        }
      } else if (extrudeMeta.vAxis === worldAxisFlipped) {
        nextPoints = nextPoints
          .map((pt) => ({ u: pt.u, v: 1 - pt.v }))
          .reverse();
        if (nextHoles) {
          nextHoles = nextHoles.map((ring) =>
            ring.map((pt) => ({ u: pt.u, v: 1 - pt.v })).reverse()
          );
        }
      }
    }

    const updated = setPartBounds2D(part, plane, { u: nextU, v: nextV });
    return {
      ...updated,
      points: nextPoints,
      holes: nextHoles,
    };
  });
}

function buildMirrorName(
  name: string,
  worldAxisFlipped: 'x' | 'y' | 'z'
): string {
  let swapped = false;
  let result = name;

  if (worldAxisFlipped === 'x' && /\b(left|right)\b/i.test(result)) {
    result = result.replace(/\b(left|right)\b/gi, (match) => {
      swapped = true;
      const isLower = match === match.toLowerCase();
      const isUpper = match === match.toUpperCase();
      const target = match.toLowerCase() === 'left' ? 'Right' : 'Left';
      if (isUpper) return target.toUpperCase();
      if (isLower) return target.toLowerCase();
      return target;
    });
  } else if (
    worldAxisFlipped === 'y' &&
    /\b(top|bottom|upper|lower)\b/i.test(result)
  ) {
    result = result.replace(/\b(top|bottom|upper|lower)\b/gi, (match) => {
      swapped = true;
      const lower = match.toLowerCase();
      let target = 'Bottom';
      if (lower === 'bottom') target = 'Top';
      else if (lower === 'upper') target = 'Lower';
      else if (lower === 'lower') target = 'Upper';
      if (match === match.toUpperCase()) return target.toUpperCase();
      if (match === lower) return target.toLowerCase();
      return target;
    });
  } else if (worldAxisFlipped === 'z' && /\b(front|back)\b/i.test(result)) {
    result = result.replace(/\b(front|back)\b/gi, (match) => {
      swapped = true;
      const lower = match.toLowerCase();
      const target = lower === 'front' ? 'Back' : 'Front';
      if (match === match.toUpperCase()) return target.toUpperCase();
      if (match === lower) return target.toLowerCase();
      return target;
    });
  }

  return swapped ? result : `${name} Mirror`;
}

/**
 * Creates mirrored duplicate copies of `parts` in `plane`, positioned adjacent to the
 * original group's edge in `direction`, separated by `gapMm ?? 0`.
 */
export function mirrorCopyPartsInPlane(
  parts: WoodPart[],
  plane: PlaneId,
  direction: 'left' | 'right' | 'up' | 'down',
  gapMm = 0
): WoodPart[] {
  if (parts.length === 0) return [];

  const axis: 'horizontal' | 'vertical' =
    direction === 'left' || direction === 'right' ? 'horizontal' : 'vertical';

  let minU = Infinity;
  let maxU = -Infinity;
  let minV = Infinity;
  let maxV = -Infinity;
  for (const p of parts) {
    const b = getPartBounds2D(p, plane);
    if (b.u < minU) minU = b.u;
    if (b.u + b.uSpan > maxU) maxU = b.u + b.uSpan;
    if (b.v < minV) minV = b.v;
    if (b.v + b.vSpan > maxV) maxV = b.v + b.vSpan;
  }

  const groupUSpan = maxU - minU;
  const groupVSpan = maxV - minV;

  let du = 0;
  let dv = 0;
  if (direction === 'right') du = groupUSpan + gapMm;
  else if (direction === 'left') du = -(groupUSpan + gapMm);
  else if (direction === 'up') dv = groupVSpan + gapMm;
  else if (direction === 'down') dv = -(groupVSpan + gapMm);

  const planeMeta = PLANE_META[plane];
  const worldAxisFlipped: 'x' | 'y' | 'z' =
    axis === 'horizontal' ? planeMeta.uAxis : planeMeta.vAxis;

  const reflected = reflectPartsInPlane(parts, plane, axis);
  return reflected.map((part) => {
    const b = getPartBounds2D(part, plane);
    const moved = setPartBounds2D(part, plane, {
      u: b.u + du,
      v: b.v + dv,
    });
    return {
      ...moved,
      id: createId('part'),
      name: buildMirrorName(part.name, worldAxisFlipped),
      points: clonePartPoints(part),
      holes: clonePartHoles(part),
    };
  });
}

const ALL_PLANES: readonly PlaneId[] = ['front', 'side', 'top'];

function getRotatedExtrudePlane(
  extrudePlane: PlaneId,
  rotationPlane: PlaneId
): PlaneId {
  if (extrudePlane === rotationPlane) {
    return extrudePlane;
  }
  const rotMeta = PLANE_META[rotationPlane];
  const extMeta = PLANE_META[extrudePlane];
  const nextWAxis =
    extMeta.wAxis === rotMeta.uAxis ? rotMeta.vAxis : rotMeta.uAxis;
  return (
    ALL_PLANES.find((p) => PLANE_META[p].wAxis === nextWAxis) ?? extrudePlane
  );
}

function rotateNormalizedProfilePoint(
  pt: Point2D,
  fromExtrudePlane: PlaneId,
  toExtrudePlane: PlaneId,
  rotationPlane: PlaneId,
  clockwise: boolean
): Point2D {
  const fromMeta = PLANE_META[fromExtrudePlane];
  const rotMeta = PLANE_META[rotationPlane];
  const toMeta = PLANE_META[toExtrudePlane];

  // Embed normalized 2D point from `fromExtrudePlane` into the part's unit 3D cube [0, 1]^3
  const p3: Record<'x' | 'y' | 'z', number> = { x: 0.5, y: 0.5, z: 0.5 };
  p3[fromMeta.uAxis] = pt.u;
  p3[fromMeta.vAxis] = pt.v;

  // Apply exact 90° rigid rotation in `rotationPlane` around `rotMeta.wAxis`
  const pu = p3[rotMeta.uAxis];
  const pv = p3[rotMeta.vAxis];
  const pw = p3[rotMeta.wAxis];

  const r3: Record<'x' | 'y' | 'z', number> = { x: 0.5, y: 0.5, z: 0.5 };
  r3[rotMeta.uAxis] = clockwise ? pv : 1 - pv;
  r3[rotMeta.vAxis] = clockwise ? 1 - pu : pu;
  r3[rotMeta.wAxis] = pw;

  return {
    u: Math.round(r3[toMeta.uAxis] * 1e6) / 1e6,
    v: Math.round(r3[toMeta.vAxis] * 1e6) / 1e6,
  };
}

/**
 * Rigidly rotates parts by 90 degrees around their collective 2D bounding-box center in `plane`.
 * Updates `extrudePlane`, `points` (CCW), and `holes` (CW) via exact 3D orthogonal rotation so
 * notches, drilled holes, polygons, and cylinders preserve their exact 3D geometry in every view.
 */
export function rotateParts90InPlane(
  parts: WoodPart[],
  plane: PlaneId,
  clockwise = true
): WoodPart[] {
  if (parts.length === 0) return [];

  let minU = Infinity;
  let maxU = -Infinity;
  let minV = Infinity;
  let maxV = -Infinity;
  for (const p of parts) {
    const b = getPartBounds2D(p, plane);
    if (b.u < minU) minU = b.u;
    if (b.u + b.uSpan > maxU) maxU = b.u + b.uSpan;
    if (b.v < minV) minV = b.v;
    if (b.v + b.vSpan > maxV) maxV = b.v + b.vSpan;
  }

  const centerU = (minU + maxU) * 0.5;
  const centerV = (minV + maxV) * 0.5;

  return parts.map((part) => {
    const b = getPartBounds2D(part, plane);
    const partCenterU = b.u + b.uSpan * 0.5;
    const partCenterV = b.v + b.vSpan * 0.5;
    const relU = partCenterU - centerU;
    const relV = partCenterV - centerV;

    const rotCenterU = clockwise ? centerU + relV : centerU - relV;
    const rotCenterV = clockwise ? centerV - relU : centerV + relU;

    const nextUSpan = b.vSpan;
    const nextVSpan = b.uSpan;
    const nextU = rotCenterU - nextUSpan * 0.5;
    const nextV = rotCenterV - nextVSpan * 0.5;

    const nextExtrudePlane = getRotatedExtrudePlane(part.extrudePlane, plane);

    let nextPoints = clonePartPoints(part);
    let nextHoles = clonePartHoles(part);
    if (part.shape === 'polygon' && nextPoints && nextPoints.length >= 3) {
      nextPoints = nextPoints.map((pt) =>
        rotateNormalizedProfilePoint(
          pt,
          part.extrudePlane,
          nextExtrudePlane,
          plane,
          clockwise
        )
      );
      if (polygonSignedArea2D(nextPoints) < 0) {
        nextPoints.reverse();
      }
      if (nextHoles) {
        nextHoles = nextHoles.map((ring) => {
          const rotRing = ring.map((pt) =>
            rotateNormalizedProfilePoint(
              pt,
              part.extrudePlane,
              nextExtrudePlane,
              plane,
              clockwise
            )
          );
          if (polygonSignedArea2D(rotRing) > 0) {
            rotRing.reverse();
          }
          return rotRing;
        });
      }
    }

    const rotated = setPartBounds2D(part, plane, {
      u: nextU,
      v: nextV,
      uSpan: nextUSpan,
      vSpan: nextVSpan,
    });

    return {
      ...rotated,
      extrudePlane: nextExtrudePlane,
      points: nextPoints,
      holes: nextHoles,
    };
  });
}

/**
 * Shifts all given parts together vertically so `min(y) === 0` (workbench floor).
 */
export function dropPartsToFloor(parts: WoodPart[]): WoodPart[] {
  if (parts.length === 0) return [];
  const minY = Math.min(...parts.map((p) => p.y));
  if (Math.abs(minY) < 1e-9) {
    return parts.map((p) => ({
      ...p,
      y: p.y === 0 ? 0 : p.y,
      points: clonePartPoints(p),
      holes: clonePartHoles(p),
    }));
  }
  return parts.map((p) => ({
    ...p,
    y: p.y - minY,
    points: clonePartPoints(p),
    holes: clonePartHoles(p),
  }));
}

function buildHalfPlaneQuad(
  originU: number,
  originV: number,
  tu: number,
  tv: number,
  nu: number,
  nv: number,
  extent: number
): WorldPoint2D[] {
  return [
    { u: originU - tu * extent, v: originV - tv * extent },
    { u: originU + tu * extent, v: originV + tv * extent },
    {
      u: originU + tu * extent + nu * extent,
      v: originV + tv * extent + nv * extent,
    },
    {
      u: originU - tu * extent + nu * extent,
      v: originV - tv * extent + nv * extent,
    },
  ];
}

/**
 * Splits a `WoodPart` along a 2D saw line `lineStart -> lineEnd` in `plane` with optional saw kerf.
 * Preserves interior cutout holes and handles concave/multi-piece saw splits cleanly.
 * Returns `[partA, partB, ...]` with fresh IDs and `"${part.name} A"` / `"${part.name} B"` names when
 * the line divides the part across both sides of the saw blade, or `[part]` otherwise.
 */
export function splitPartByLine2D(
  part: WoodPart,
  plane: PlaneId,
  lineStart: WorldPoint2D,
  lineEnd: WorldPoint2D,
  kerfMm = 0
): WoodPart[] {
  const du = lineEnd.u - lineStart.u;
  const dv = lineEnd.v - lineStart.v;
  const len = Math.hypot(du, dv);
  if (len < 1e-3) return [part];

  let tu = du / len;
  let tv = dv / len;

  const isOrthogonalNonBox =
    part.shape !== 'box' && part.extrudePlane !== plane;

  if (isOrthogonalNonBox) {
    const nearlyVertical = Math.abs(tu) <= 0.02;
    const nearlyHorizontal = Math.abs(tv) <= 0.02;
    if (!nearlyVertical && !nearlyHorizontal) {
      return [part];
    }
    // Snap orthogonal splits to exact axis alignment so AABB profile preservation stays exact.
    if (nearlyVertical) {
      tu = 0;
      tv = tv >= 0 ? 1 : -1;
    } else {
      tv = 0;
      tu = tu >= 0 ? 1 : -1;
    }
  }

  const midU = (lineStart.u + lineEnd.u) * 0.5;
  const midV = (lineStart.v + lineEnd.v) * 0.5;
  const nu = -tv;
  const nv = tu;
  const halfKerf = Math.max(0, kerfMm) * 0.5;

  const b = getPartBounds2D(part, plane);
  const distToCenter = Math.hypot(
    b.u + b.uSpan * 0.5 - midU,
    b.v + b.vSpan * 0.5 - midV
  );
  const extent = Math.max(b.uSpan, b.vSpan, len, distToCenter) * 4 + 1000;

  const posQuad = buildHalfPlaneQuad(
    midU + nu * halfKerf,
    midV + nv * halfKerf,
    tu,
    tv,
    nu,
    nv,
    extent
  );
  const negQuad = buildHalfPlaneQuad(
    midU - nu * halfKerf,
    midV - nv * halfKerf,
    -tu,
    -tv,
    -nu,
    -nv,
    extent
  );

  const outline = getPartWorldOutline2D(part, plane, 36);
  if (outline.length < 3) return [part];
  const holes = getPartWorldHoles2D(part, plane);

  const subjectPoly: Polygon = [
    toClosedRing(outline),
    ...holes.map(toClosedRing),
  ];

  let posMulti: MultiPolygon;
  let negMulti: MultiPolygon;
  try {
    posMulti = polygonClipping.intersection(subjectPoly, [
      toClosedRing(posQuad),
    ]);
    negMulti = polygonClipping.intersection(subjectPoly, [
      toClosedRing(negQuad),
    ]);
  } catch {
    return [part];
  }

  const posPieces: WoodPart[] = [];
  for (const poly of posMulti) {
    if (poly.length === 0) continue;
    const built = buildWorldPolygonPartWithHoles(
      part,
      plane,
      fromClosedRing(poly[0]),
      poly.slice(1).map(fromClosedRing)
    );
    if (built) posPieces.push(built);
  }

  const negPieces: WoodPart[] = [];
  for (const poly of negMulti) {
    if (poly.length === 0) continue;
    const built = buildWorldPolygonPartWithHoles(
      part,
      plane,
      fromClosedRing(poly[0]),
      poly.slice(1).map(fromClosedRing)
    );
    if (built) negPieces.push(built);
  }

  if (posPieces.length === 0 || negPieces.length === 0) {
    return [part];
  }

  const allPieces = sortPartsInPlane([...posPieces, ...negPieces], plane);
  return allPieces.map((piece, idx) => ({
    ...piece,
    id: createId('part'),
    name: `${part.name} ${partPieceSuffix(idx)}`,
  }));
}

/**
 * Slices `part` into `count` (2..12) equal slices in `plane` using `splitPartByLine2D` iteratively:
 * - `axis === 'vertical'`: vertical cut lines -> side-by-side columns along `u`
 * - `axis === 'horizontal'`: horizontal cut lines -> stacked rows along `v`
 */
export function splitPartEqualSlices(
  part: WoodPart,
  plane: PlaneId,
  axis: 'horizontal' | 'vertical',
  count: number,
  gapMm = 0
): WoodPart[] {
  const roundedCount = Math.round(count);
  if (!Number.isFinite(roundedCount) || roundedCount < 2) {
    return [part];
  }
  const n = Math.min(12, roundedCount);
  const gap = Math.max(0, gapMm);
  const b = getPartBounds2D(part, plane);

  const totalSpan = axis === 'vertical' ? b.uSpan : b.vSpan;
  const startCoord = axis === 'vertical' ? b.u : b.v;
  const sliceSpan = (totalSpan - (n - 1) * gap) / n;
  if (sliceSpan < 1) {
    return [part];
  }

  const slices: WoodPart[] = [];
  let remainders: WoodPart[] = [part];

  for (let i = 1; i < n; i++) {
    const cutCoord = startCoord + i * sliceSpan + (i - 0.5) * gap;
    const lineStart: WorldPoint2D =
      axis === 'vertical'
        ? { u: cutCoord, v: b.v - 20 }
        : { u: b.u - 20, v: cutCoord };
    const lineEnd: WorldPoint2D =
      axis === 'vertical'
        ? { u: cutCoord, v: b.v + b.vSpan + 20 }
        : { u: b.u + b.uSpan + 20, v: cutCoord };

    const nextRemainders: WoodPart[] = [];
    for (const rem of remainders) {
      const splitResult = splitPartByLine2D(
        rem,
        plane,
        lineStart,
        lineEnd,
        gap
      );
      if (splitResult.length < 2) {
        const rb = getPartBounds2D(rem, plane);
        const center =
          axis === 'vertical' ? rb.u + rb.uSpan * 0.5 : rb.v + rb.vSpan * 0.5;
        if (center <= cutCoord) {
          slices.push(rem);
        } else {
          nextRemainders.push(rem);
        }
      } else {
        for (const piece of splitResult) {
          const pb = getPartBounds2D(piece, plane);
          const center =
            axis === 'vertical' ? pb.u + pb.uSpan * 0.5 : pb.v + pb.vSpan * 0.5;
          if (center <= cutCoord) {
            slices.push(piece);
          } else {
            nextRemainders.push(piece);
          }
        }
      }
    }
    remainders = nextRemainders;
    if (remainders.length === 0) {
      break;
    }
  }

  slices.push(...remainders);
  if (slices.length < 2) {
    return [part];
  }

  const ordered = sortPartsInPlane(slices, plane);
  return ordered.map((slice, idx) => ({
    ...slice,
    id: createId('part'),
    name: `${part.name} ${idx + 1}`,
  }));
}

/**
 * Converts a solid massing block into clean non-overlapping woodworking carcass panels:
 * - `Top Board` & `Bottom Board` span full width `[x, x + width]`
 * - `Left Side` & `Right Side` fit cleanly between Top & Bottom `[y + bottomT, y + height - topT]`
 * - Optional `Back Panel` fits `[x + leftT, x + width - rightT] x [y + bottomT, y + height - topT]`
 *   inset cleanly at the back face `[z + depth - backT, z + depth]`.
 */
export function hollowLumpIntoPanels(
  part: WoodPart,
  options: {
    boardThicknessMm: number;
    includeTop?: boolean;
    includeBottom?: boolean;
    includeLeft?: boolean;
    includeRight?: boolean;
    includeBack?: boolean;
    includeFront?: boolean;
  }
): WoodPart[] {
  const includeTop = options.includeTop ?? true;
  const includeBottom = options.includeBottom ?? true;
  const includeLeft = options.includeLeft ?? true;
  const includeRight = options.includeRight ?? true;
  const includeBack = options.includeBack ?? false;
  const includeFront = options.includeFront ?? false;

  const rawT = Math.max(1, options.boardThicknessMm);

  const yBoardCount = (includeTop ? 1 : 0) + (includeBottom ? 1 : 0);
  const needsInnerHeight =
    includeLeft || includeRight || includeBack || includeFront;
  let yBoardT = 0;
  if (yBoardCount === 2) {
    yBoardT =
      needsInnerHeight && part.height >= 3
        ? Math.min(rawT, (part.height - 1) * 0.5)
        : Math.min(rawT, part.height * 0.5);
  } else if (yBoardCount === 1) {
    yBoardT =
      needsInnerHeight && part.height >= 2
        ? Math.min(rawT, part.height - 1)
        : Math.min(rawT, part.height);
  }

  const topT = includeTop ? yBoardT : 0;
  const bottomT = includeBottom ? yBoardT : 0;
  const innerY = part.y + bottomT;
  const innerHeight = Math.max(0, part.height - topT - bottomT);

  const xBoardCount = (includeLeft ? 1 : 0) + (includeRight ? 1 : 0);
  const needsInnerWidth = includeBack || includeFront;
  let xBoardT = 0;
  if (xBoardCount === 2) {
    xBoardT =
      needsInnerWidth && part.width >= 3
        ? Math.min(rawT, (part.width - 1) * 0.5)
        : Math.min(rawT, part.width * 0.5);
  } else if (xBoardCount === 1) {
    xBoardT =
      needsInnerWidth && part.width >= 2
        ? Math.min(rawT, part.width - 1)
        : Math.min(rawT, part.width);
  }

  const leftT = includeLeft ? xBoardT : 0;
  const rightT = includeRight ? xBoardT : 0;
  const innerX = part.x + leftT;
  const innerWidth = Math.max(0, part.width - leftT - rightT);

  const zCapCount = (includeBack ? 1 : 0) + (includeFront ? 1 : 0);
  const zCapT =
    zCapCount === 2
      ? Math.min(rawT, part.depth * 0.5)
      : zCapCount === 1
      ? Math.min(rawT, part.depth)
      : 0;
  const backT = includeBack ? zCapT : 0;
  const frontT = includeFront ? zCapT : 0;

  const makeBoxPanel = (
    name: string,
    x: number,
    y: number,
    z: number,
    width: number,
    height: number,
    depth: number
  ): WoodPart | null => {
    if (width < 1 || height < 1 || depth < 1) return null;
    return {
      id: createId('part'),
      name,
      x,
      y,
      z,
      width,
      height,
      depth,
      texture: part.texture,
      shape: 'box',
      extrudePlane: 'front',
      visible: true,
      locked: false,
    };
  };

  const panels: WoodPart[] = [];
  const pushIfValid = (candidate: WoodPart | null) => {
    if (candidate) panels.push(candidate);
  };

  if (includeBottom) {
    pushIfValid(
      makeBoxPanel(
        'Bottom Board',
        part.x,
        part.y,
        part.z,
        part.width,
        bottomT,
        part.depth
      )
    );
  }

  if (includeTop) {
    pushIfValid(
      makeBoxPanel(
        'Top Board',
        part.x,
        part.y + part.height - topT,
        part.z,
        part.width,
        topT,
        part.depth
      )
    );
  }

  if (includeLeft) {
    pushIfValid(
      makeBoxPanel(
        'Left Side',
        part.x,
        innerY,
        part.z,
        leftT,
        innerHeight,
        part.depth
      )
    );
  }

  if (includeRight) {
    pushIfValid(
      makeBoxPanel(
        'Right Side',
        part.x + part.width - rightT,
        innerY,
        part.z,
        rightT,
        innerHeight,
        part.depth
      )
    );
  }

  if (includeBack) {
    pushIfValid(
      makeBoxPanel(
        'Back Panel',
        innerX,
        innerY,
        part.z + part.depth - backT,
        innerWidth,
        innerHeight,
        backT
      )
    );
  }

  if (includeFront) {
    pushIfValid(
      makeBoxPanel(
        'Front Panel',
        innerX,
        innerY,
        part.z,
        innerWidth,
        innerHeight,
        frontT
      )
    );
  }

  return panels.length > 0 ? panels : [part];
}

/**
 * Builds a counter-clockwise 2D stadium / capsule / router-slot polygon
 * around segment `p1 -> p2` with semicircular endcaps of `radiusMm`.
 */
export function createCapsulePolygon2D(
  p1: WorldPoint2D,
  p2: WorldPoint2D,
  radiusMm: number,
  arcSegments = 14
): WorldPoint2D[] {
  const r = Math.max(0.5, radiusMm);
  const segs = Math.max(6, Math.round(arcSegments));
  const du = p2.u - p1.u;
  const dv = p2.v - p1.v;
  const dist = Math.hypot(du, dv);
  if (dist < 0.5) {
    return createCirclePolygon2D(p1.u, p1.v, r, segs * 2);
  }

  const baseAngle = Math.atan2(dv, du);
  const pts: WorldPoint2D[] = [];

  // Semicircle around p2 from (baseAngle - PI/2) to (baseAngle + PI/2)
  for (let i = 0; i <= segs; i++) {
    const theta = baseAngle - Math.PI * 0.5 + (Math.PI * i) / segs;
    pts.push({
      u: p2.u + r * Math.cos(theta),
      v: p2.v + r * Math.sin(theta),
    });
  }

  // Semicircle around p1 from (baseAngle + PI/2) to (baseAngle + 3*PI/2)
  for (let i = 0; i <= segs; i++) {
    const theta = baseAngle + Math.PI * 0.5 + (Math.PI * i) / segs;
    pts.push({
      u: p1.u + r * Math.cos(theta),
      v: p1.v + r * Math.sin(theta),
    });
  }

  return pts;
}

function buildRoundedOrChamferedCorners(
  pts: WorldPoint2D[],
  selectedIndices: Set<number>,
  options: {
    mode: 'fillet' | 'chamfer';
    radiusMm: number;
    arcSegments?: number;
  }
): WorldPoint2D[] {
  const n = pts.length;
  if (n < 3 || options.radiusMm <= 0.1 || selectedIndices.size === 0) {
    return pts;
  }

  const arcSegs = Math.max(4, Math.round(options.arcSegments ?? 10));
  const out: WorldPoint2D[] = [];

  for (let i = 0; i < n; i++) {
    const curr = pts[i];
    if (!selectedIndices.has(i)) {
      out.push(curr);
      continue;
    }

    const prev = pts[(i - 1 + n) % n];
    const next = pts[(i + 1) % n];

    const vPrevU = prev.u - curr.u;
    const vPrevV = prev.v - curr.v;
    const vNextU = next.u - curr.u;
    const vNextV = next.v - curr.v;

    const lenPrev = Math.hypot(vPrevU, vPrevV);
    const lenNext = Math.hypot(vNextU, vNextV);

    if (lenPrev < 1 || lenNext < 1) {
      out.push(curr);
      continue;
    }

    const dPrevU = vPrevU / lenPrev;
    const dPrevV = vPrevV / lenPrev;
    const dNextU = vNextU / lenNext;
    const dNextV = vNextV / lenNext;

    const dot = Math.max(-1, Math.min(1, dPrevU * dNextU + dPrevV * dNextV));
    const theta = Math.acos(dot);

    // Skip nearly straight or degenerate needle vertices
    if (theta > (172 * Math.PI) / 180 || theta < (8 * Math.PI) / 180) {
      out.push(curr);
      continue;
    }

    const maxTrimPrev = lenPrev * (selectedIndices.has((i - 1 + n) % n) ? 0.45 : 0.85);
    const maxTrimNext = lenNext * (selectedIndices.has((i + 1) % n) ? 0.45 : 0.85);
    const maxTrim = Math.min(maxTrimPrev, maxTrimNext);

    if (options.mode === 'chamfer') {
      const trim = Math.min(options.radiusMm, maxTrim);
      if (trim < 0.25) {
        out.push(curr);
        continue;
      }
      out.push({
        u: curr.u + dPrevU * trim,
        v: curr.v + dPrevV * trim,
      });
      out.push({
        u: curr.u + dNextU * trim,
        v: curr.v + dNextV * trim,
      });
      continue;
    }

    // Fillet tangent arc
    const halfTheta = theta * 0.5;
    const tanHalf = Math.tan(halfTheta);
    if (tanHalf < 1e-4) {
      out.push(curr);
      continue;
    }

    const desiredTrim = options.radiusMm / tanHalf;
    const trim = Math.min(desiredTrim, maxTrim);
    if (trim < 0.25) {
      out.push(curr);
      continue;
    }

    const rEff = trim * tanHalf;
    const pStart = {
      u: curr.u + dPrevU * trim,
      v: curr.v + dPrevV * trim,
    };
    const pEnd = {
      u: curr.u + dNextU * trim,
      v: curr.v + dNextV * trim,
    };

    const bisU = dPrevU + dNextU;
    const bisV = dPrevV + dNextV;
    const bisLen = Math.hypot(bisU, bisV);
    if (bisLen < 1e-6) {
      out.push(pStart, pEnd);
      continue;
    }

    const centerDist = rEff / Math.sin(halfTheta);
    const center = {
      u: curr.u + (bisU / bisLen) * centerDist,
      v: curr.v + (bisV / bisLen) * centerDist,
    };

    const aStart = Math.atan2(pStart.v - center.v, pStart.u - center.u);
    let delta = Math.atan2(pEnd.v - center.v, pEnd.u - center.u) - aStart;
    while (delta <= -Math.PI) delta += Math.PI * 2;
    while (delta > Math.PI) delta -= Math.PI * 2;

    for (let s = 0; s <= arcSegs; s++) {
      const a = aStart + (delta * s) / arcSegs;
      out.push({
        u: center.u + rEff * Math.cos(a),
        v: center.v + rEff * Math.sin(a),
      });
    }
  }

  return out;
}

/**
 * Rounds (`'fillet'`) or bevels (`'chamfer'`) the outer corner of `part` nearest `targetWorld` in `plane`.
 */
export function modifyPartCorner2D(
  part: WoodPart,
  plane: PlaneId,
  targetWorld: WorldPoint2D,
  options: {
    mode: 'fillet' | 'chamfer';
    radiusMm: number;
    arcSegments?: number;
  }
): WoodPart {
  if (
    part.shape !== 'box' &&
    !(part.shape === 'polygon' && part.extrudePlane === plane)
  ) {
    return part;
  }

  const pts = getPartWorldOutline2D(part, plane);
  if (pts.length < 3) return part;

  let bestIdx = 0;
  let bestDist = Infinity;
  for (let i = 0; i < pts.length; i++) {
    const d = Math.hypot(pts[i].u - targetWorld.u, pts[i].v - targetWorld.v);
    if (d < bestDist) {
      bestDist = d;
      bestIdx = i;
    }
  }

  const nextOuter = buildRoundedOrChamferedCorners(
    pts,
    new Set([bestIdx]),
    options
  );
  const holesWorld = getPartWorldHoles2D(part, plane);
  const rebuilt = buildWorldPolygonPartWithHoles(
    part,
    plane,
    nextOuter,
    holesWorld,
    part.name
  );
  if (!rebuilt) return part;
  return { ...rebuilt, id: part.id, name: part.name };
}

/**
 * Rounds (`'fillet'`) or bevels (`'chamfer'`) all sharp outer corners of `part` in `plane`.
 */
export function modifyAllPartCorners2D(
  part: WoodPart,
  plane: PlaneId,
  options: {
    mode: 'fillet' | 'chamfer';
    radiusMm: number;
    arcSegments?: number;
  }
): WoodPart {
  if (
    part.shape !== 'box' &&
    !(part.shape === 'polygon' && part.extrudePlane === plane)
  ) {
    return part;
  }

  const pts = getPartWorldOutline2D(part, plane);
  if (pts.length < 3) return part;

  const sharpIndices = new Set<number>();
  for (let i = 0; i < pts.length; i++) {
    sharpIndices.add(i);
  }

  const nextOuter = buildRoundedOrChamferedCorners(pts, sharpIndices, options);
  const holesWorld = getPartWorldHoles2D(part, plane);
  const rebuilt = buildWorldPolygonPartWithHoles(
    part,
    plane,
    nextOuter,
    holesWorld,
    part.name
  );
  if (!rebuilt) return part;
  return { ...rebuilt, id: part.id, name: part.name };
}

/**
 * Aligns 2 or more parts along their collective 2D bounding box in `plane`.
 */
export function alignPartsInPlane(
  parts: WoodPart[],
  plane: PlaneId,
  alignment: 'left' | 'center' | 'right' | 'bottom' | 'middle' | 'top'
): WoodPart[] {
  if (parts.length < 2) return parts;
  const boundsList = parts.map((p) => getPartBounds2D(p, plane));
  const minU = Math.min(...boundsList.map((b) => b.u));
  const maxU = Math.max(...boundsList.map((b) => b.u + b.uSpan));
  const minV = Math.min(...boundsList.map((b) => b.v));
  const maxV = Math.max(...boundsList.map((b) => b.v + b.vSpan));
  const midU = (minU + maxU) * 0.5;
  const midV = (minV + maxV) * 0.5;

  return parts.map((part, idx) => {
    if (part.locked) return part;
    const b = boundsList[idx];
    switch (alignment) {
      case 'left':
        return setPartBounds2D(part, plane, { u: minU });
      case 'center':
        return setPartBounds2D(part, plane, { u: midU - b.uSpan * 0.5 });
      case 'right':
        return setPartBounds2D(part, plane, { u: maxU - b.uSpan });
      case 'bottom':
        return setPartBounds2D(part, plane, { v: minV });
      case 'middle':
        return setPartBounds2D(part, plane, { v: midV - b.vSpan * 0.5 });
      case 'top':
        return setPartBounds2D(part, plane, { v: maxV - b.vSpan });
    }
  });
}

/**
 * Distributes 3 or more parts with equal clear gaps along `horizontal` (`u`) or `vertical` (`v`) in `plane`.
 */
export function distributePartsInPlane(
  parts: WoodPart[],
  plane: PlaneId,
  axis: 'horizontal' | 'vertical'
): WoodPart[] {
  if (parts.length < 3) return parts;

  const entries = parts.map((part) => ({
    part,
    b: getPartBounds2D(part, plane),
  }));

  const sorted = [...entries].sort((a, b) =>
    axis === 'horizontal'
      ? a.b.u + a.b.uSpan * 0.5 - (b.b.u + b.b.uSpan * 0.5)
      : a.b.v + a.b.vSpan * 0.5 - (b.b.v + b.b.vSpan * 0.5)
  );

  const minEdge =
    axis === 'horizontal'
      ? Math.min(...sorted.map((e) => e.b.u))
      : Math.min(...sorted.map((e) => e.b.v));
  const maxEdge =
    axis === 'horizontal'
      ? Math.max(...sorted.map((e) => e.b.u + e.b.uSpan))
      : Math.max(...sorted.map((e) => e.b.v + e.b.vSpan));

  const totalPartSpan = sorted.reduce(
    (sum, e) => sum + (axis === 'horizontal' ? e.b.uSpan : e.b.vSpan),
    0
  );
  const gap = (maxEdge - minEdge - totalPartSpan) / (sorted.length - 1);

  const updatedById = new Map<string, WoodPart>();
  let cursor = minEdge;
  for (const entry of sorted) {
    const span = axis === 'horizontal' ? entry.b.uSpan : entry.b.vSpan;
    if (!entry.part.locked) {
      const nextCoord = Math.round(cursor * 100) / 100;
      updatedById.set(
        entry.part.id,
        axis === 'horizontal'
          ? setPartBounds2D(entry.part, plane, { u: nextCoord })
          : setPartBounds2D(entry.part, plane, { v: nextCoord })
      );
    }
    cursor += span + gap;
  }

  return parts.map((p) => updatedById.get(p.id) ?? p);
}

/**
 * Repeats `parts` into a linear array of `count` total copies along `u`, `v`, or `w` of `plane`.
 */
export function linearArrayParts(
  parts: WoodPart[],
  plane: PlaneId,
  options: {
    axis: 'u' | 'v' | 'w';
    count: number;
    spacingMode: 'gap' | 'step';
    amountMm: number;
  }
): WoodPart[] {
  const count = Math.max(2, Math.min(24, Math.round(options.count)));
  if (parts.length === 0) return [];

  const boundsList = parts.map((p) => getPartBounds2D(p, plane));
  let groupSpan = 0;
  if (options.axis === 'u') {
    const minU = Math.min(...boundsList.map((b) => b.u));
    const maxU = Math.max(...boundsList.map((b) => b.u + b.uSpan));
    groupSpan = maxU - minU;
  } else if (options.axis === 'v') {
    const minV = Math.min(...boundsList.map((b) => b.v));
    const maxV = Math.max(...boundsList.map((b) => b.v + b.vSpan));
    groupSpan = maxV - minV;
  } else {
    const minW = Math.min(...boundsList.map((b) => b.w));
    const maxW = Math.max(...boundsList.map((b) => b.w + b.wSpan));
    groupSpan = maxW - minW;
  }

  const stepMm =
    options.spacingMode === 'gap'
      ? groupSpan + options.amountMm
      : options.amountMm;

  const out: WoodPart[] = [...parts];
  for (let k = 1; k < count; k++) {
    const offset = Math.round(stepMm * k * 100) / 100;
    for (let i = 0; i < parts.length; i++) {
      const src = parts[i];
      const b = boundsList[i];
      const baseName = src.name.replace(/\s+\d+$/, '');
      const shifted = setPartBounds2D(src, plane, {
        u: options.axis === 'u' ? b.u + offset : b.u,
        v: options.axis === 'v' ? b.v + offset : b.v,
        w: options.axis === 'w' ? b.w + offset : b.w,
      });
      out.push({
        ...shifted,
        id: createId('part'),
        name: `${baseName} ${k + 1}`,
        points: clonePartPoints(src),
        holes: clonePartHoles(src),
      });
    }
  }
  return out;
}

/**
 * Snaps `parts` as a rigid group along the hidden 3rd axis (`w`) of `plane`
 * relative to the rest of the stage's visible envelope (`near`, `center`, or `far`).
 */
export function snapPartsInThirdAxis(
  parts: WoodPart[],
  allStageParts: WoodPart[],
  plane: PlaneId,
  target: 'near' | 'center' | 'far'
): WoodPart[] {
  if (parts.length === 0) return [];

  const selectedIdSet = new Set(parts.map((p) => p.id));
  const otherVisible = allStageParts.filter(
    (p) => p.visible !== false && !selectedIdSet.has(p.id)
  );

  const selBounds = parts.map((p) => getPartBounds2D(p, plane));
  const groupMinW = Math.min(...selBounds.map((b) => b.w));
  const groupMaxW = Math.max(...selBounds.map((b) => b.w + b.wSpan));
  const groupSpanW = groupMaxW - groupMinW;

  let refMinW = 0;
  let refMaxW = groupSpanW;

  if (otherVisible.length > 0) {
    const otherBounds = otherVisible.map((p) => getPartBounds2D(p, plane));
    refMinW = Math.min(...otherBounds.map((b) => b.w));
    refMaxW = Math.max(...otherBounds.map((b) => b.w + b.wSpan));
    if (plane === 'top' && target === 'near') {
      refMinW = 0;
    }
  }

  let targetGroupMinW = groupMinW;
  if (target === 'near') {
    targetGroupMinW = refMinW;
  } else if (target === 'center') {
    targetGroupMinW = (refMinW + refMaxW) * 0.5 - groupSpanW * 0.5;
  } else {
    targetGroupMinW = refMaxW - groupSpanW;
  }

  const deltaW = Math.round((targetGroupMinW - groupMinW) * 100) / 100;
  return parts.map((part, idx) => {
    if (part.locked) return part;
    const b = selBounds[idx];
    return setPartBounds2D(part, plane, {
      w: Math.round((b.w + deltaW) * 100) / 100,
    });
  });
}

export interface NeighborGapMeasurement {
  direction: 'left' | 'right' | 'down' | 'up';
  gapMm: number;
  fromU: number;
  fromV: number;
  toU: number;
  toV: number;
  refLabel: string;
}

/**
 * Computes clear perpendicular gap distances from `targetBox` to the nearest non-overlapping
 * neighbor boards (and `Floor 0` in `front`/`side` views) along `left`, `right`, `down`, `up`.
 */
export function computeNearestNeighborGaps2D(
  targetBox: { minU: number; maxU: number; minV: number; maxV: number },
  otherParts: WoodPart[],
  plane: PlaneId
): NeighborGapMeasurement[] {
  const visibleOthers = otherParts.filter((p) => p.visible !== false);

  let bestLeft: NeighborGapMeasurement | null = null;
  let bestRight: NeighborGapMeasurement | null = null;
  let bestDown: NeighborGapMeasurement | null = null;
  let bestUp: NeighborGapMeasurement | null = null;

  for (const other of visibleOthers) {
    const ob = getPartBounds2D(other, plane);
    const oMinU = ob.u;
    const oMaxU = ob.u + ob.uSpan;
    const oMinV = ob.v;
    const oMaxV = ob.v + ob.vSpan;

    // Horizontal neighbors (require vertical interval overlap)
    const overlapVMin = Math.max(targetBox.minV, oMinV);
    const overlapVMax = Math.min(targetBox.maxV, oMaxV);
    if (overlapVMax - overlapVMin >= 1) {
      const midV = (overlapVMin + overlapVMax) * 0.5;
      if (oMaxU <= targetBox.minU - 0.5) {
        const gap = targetBox.minU - oMaxU;
        if (gap <= 5000 && (!bestLeft || gap < bestLeft.gapMm)) {
          bestLeft = {
            direction: 'left',
            gapMm: gap,
            fromU: targetBox.minU,
            fromV: midV,
            toU: oMaxU,
            toV: midV,
            refLabel: other.name,
          };
        }
      } else if (oMinU >= targetBox.maxU + 0.5) {
        const gap = oMinU - targetBox.maxU;
        if (gap <= 5000 && (!bestRight || gap < bestRight.gapMm)) {
          bestRight = {
            direction: 'right',
            gapMm: gap,
            fromU: targetBox.maxU,
            fromV: midV,
            toU: oMinU,
            toV: midV,
            refLabel: other.name,
          };
        }
      }
    }

    // Vertical neighbors (require horizontal interval overlap)
    const overlapUMin = Math.max(targetBox.minU, oMinU);
    const overlapUMax = Math.min(targetBox.maxU, oMaxU);
    if (overlapUMax - overlapUMin >= 1) {
      const midU = (overlapUMin + overlapUMax) * 0.5;
      if (oMaxV <= targetBox.minV - 0.5) {
        const gap = targetBox.minV - oMaxV;
        if (gap <= 5000 && (!bestDown || gap < bestDown.gapMm)) {
          bestDown = {
            direction: 'down',
            gapMm: gap,
            fromU: midU,
            fromV: targetBox.minV,
            toU: midU,
            toV: oMaxV,
            refLabel: other.name,
          };
        }
      } else if (oMinV >= targetBox.maxV + 0.5) {
        const gap = oMinV - targetBox.maxV;
        if (gap <= 5000 && (!bestUp || gap < bestUp.gapMm)) {
          bestUp = {
            direction: 'up',
            gapMm: gap,
            fromU: midU,
            fromV: targetBox.maxV,
            toU: midU,
            toV: oMinV,
            refLabel: other.name,
          };
        }
      }
    }
  }

  // Floor (v = 0) clearance in front and side views when floating above floor
  if (
    (plane === 'front' || plane === 'side') &&
    targetBox.minV >= 0.5 &&
    (!bestDown || targetBox.minV < bestDown.gapMm)
  ) {
    const midU = (targetBox.minU + targetBox.maxU) * 0.5;
    bestDown = {
      direction: 'down',
      gapMm: targetBox.minV,
      fromU: midU,
      fromV: targetBox.minV,
      toU: midU,
      toV: 0,
      refLabel: 'Floor',
    };
  }

  const out: NeighborGapMeasurement[] = [];
  if (bestLeft) out.push(bestLeft);
  if (bestRight) out.push(bestRight);
  if (bestDown) out.push(bestDown);
  if (bestUp) out.push(bestUp);
  return out;
}

