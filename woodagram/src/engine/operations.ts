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

/**
 * Rotates parts by 90 degrees around their collective 2D bounding-box center in `plane`,
 * swapping `uSpan` and `vSpan` and rotating normalized `points` & `holes` when `part.extrudePlane === plane`.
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

    let nextPoints = clonePartPoints(part);
    let nextHoles = clonePartHoles(part);
    if (
      part.shape === 'polygon' &&
      part.extrudePlane === plane &&
      nextPoints &&
      nextPoints.length >= 3
    ) {
      const rotateNormPt = (pt: Point2D): Point2D =>
        clockwise ? { u: pt.v, v: 1 - pt.u } : { u: 1 - pt.v, v: pt.u };
      nextPoints = nextPoints.map(rotateNormPt);
      if (nextHoles) {
        nextHoles = nextHoles.map((ring) => ring.map(rotateNormPt));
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
  }
): WoodPart[] {
  const includeTop = options.includeTop ?? true;
  const includeBottom = options.includeBottom ?? true;
  const includeLeft = options.includeLeft ?? true;
  const includeRight = options.includeRight ?? true;
  const includeBack = options.includeBack ?? false;

  const rawT = Math.max(1, options.boardThicknessMm);

  const yBoardCount = (includeTop ? 1 : 0) + (includeBottom ? 1 : 0);
  const needsInnerHeight = includeLeft || includeRight || includeBack;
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
  let xBoardT = 0;
  if (xBoardCount === 2) {
    xBoardT =
      includeBack && part.width >= 3
        ? Math.min(rawT, (part.width - 1) * 0.5)
        : Math.min(rawT, part.width * 0.5);
  } else if (xBoardCount === 1) {
    xBoardT =
      includeBack && part.width >= 2
        ? Math.min(rawT, part.width - 1)
        : Math.min(rawT, part.width);
  }

  const leftT = includeLeft ? xBoardT : 0;
  const rightT = includeRight ? xBoardT : 0;
  const innerX = part.x + leftT;
  const innerWidth = Math.max(0, part.width - leftT - rightT);

  const backT = includeBack ? Math.min(rawT, part.depth) : 0;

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

  return panels.length > 0 ? panels : [part];
}
