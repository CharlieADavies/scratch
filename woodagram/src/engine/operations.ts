import {
  PLANE_META,
  type PlaneId,
  type WoodPart,
  type WorldPoint2D,
} from '../types/project';
import {
  createId,
  getPartBounds2D,
  getPartWorldOutline2D,
  normalizeWorldPolygonToPart,
  setPartBounds2D,
} from './geometry';

function clonePartPoints(part: WoodPart) {
  return part.points ? part.points.map((p) => ({ u: p.u, v: p.v })) : undefined;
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
  }));
}

/**
 * Reflects all given parts across their collective 2D bounding box center in `plane`.
 * - `horizontal` flips `u`
 * - `vertical` flips `v`
 * Also flips `part.points` when `part.shape === 'polygon'` and `part.extrudePlane` shares
 * the reflected 3D world axis, reversing vertex order so CCW winding is preserved.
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
    if (part.shape === 'polygon' && nextPoints && nextPoints.length >= 3) {
      const extrudeMeta = PLANE_META[part.extrudePlane];
      if (extrudeMeta.uAxis === worldAxisFlipped) {
        nextPoints = nextPoints
          .map((pt) => ({ u: 1 - pt.u, v: pt.v }))
          .reverse();
      } else if (extrudeMeta.vAxis === worldAxisFlipped) {
        nextPoints = nextPoints
          .map((pt) => ({ u: pt.u, v: 1 - pt.v }))
          .reverse();
      }
    }

    const updated = setPartBounds2D(part, plane, { u: nextU, v: nextV });
    return {
      ...updated,
      points: nextPoints,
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
    };
  });
}

/**
 * Rotates parts by 90 degrees around their collective 2D bounding-box center in `plane`,
 * swapping `uSpan` and `vSpan` and rotating normalized `points` when `part.extrudePlane === plane`.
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
    if (
      part.shape === 'polygon' &&
      part.extrudePlane === plane &&
      nextPoints &&
      nextPoints.length >= 3
    ) {
      nextPoints = nextPoints.map((pt) =>
        clockwise ? { u: pt.v, v: 1 - pt.u } : { u: 1 - pt.v, v: pt.u }
      );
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
    return parts.map((p) => ({ ...p, y: p.y === 0 ? 0 : p.y, points: clonePartPoints(p) }));
  }
  return parts.map((p) => ({
    ...p,
    y: p.y - minY,
    points: clonePartPoints(p),
  }));
}

/**
 * Sutherland-Hodgman polygon half-plane clipper (`signedDist(p) >= 0`).
 */
function clipPolygonHalfPlane(
  poly: readonly WorldPoint2D[],
  signedDist: (p: WorldPoint2D) => number
): WorldPoint2D[] {
  if (poly.length < 3) return [];
  const out: WorldPoint2D[] = [];
  const eps = 1e-7;

  for (let i = 0; i < poly.length; i++) {
    const curr = poly[i];
    const prev = poly[(i + poly.length - 1) % poly.length];
    const dCurr = signedDist(curr);
    const dPrev = signedDist(prev);
    const currInside = dCurr >= -eps;
    const prevInside = dPrev >= -eps;

    if (currInside !== prevInside) {
      const denom = dPrev - dCurr;
      const t = Math.abs(denom) < 1e-12 ? 0.5 : dPrev / denom;
      const clamped = Math.max(0, Math.min(1, t));
      out.push({
        u: prev.u + (curr.u - prev.u) * clamped,
        v: prev.v + (curr.v - prev.v) * clamped,
      });
    }
    if (currInside) {
      out.push(curr);
    }
  }

  return out;
}

/**
 * Splits a `WoodPart` along a 2D saw line `lineStart -> lineEnd` in `plane` with optional saw kerf.
 * Returns `[partA, partB]` with new IDs and `"${part.name} A"` / `"${part.name} B"` names when
 * the line cleanly divides the part into two valid pieces, or `[part]` otherwise.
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

  const signedDist = (p: WorldPoint2D) =>
    (p.u - midU) * nu + (p.v - midV) * nv;

  const outline = getPartWorldOutline2D(part, plane, 36);
  const polyPositive = clipPolygonHalfPlane(
    outline,
    (p) => signedDist(p) - halfKerf
  );
  const polyNegative = clipPolygonHalfPlane(
    outline,
    (p) => -signedDist(p) - halfKerf
  );

  const rawPos = normalizeWorldPolygonToPart(part, plane, polyPositive);
  const rawNeg = normalizeWorldPolygonToPart(part, plane, polyNegative);

  if (!rawPos || !rawNeg) {
    return [part];
  }

  const bPos = getPartBounds2D(rawPos, plane);
  const bNeg = getPartBounds2D(rawNeg, plane);
  const posFirst =
    Math.abs(bPos.u - bNeg.u) > 0.5 ? bPos.u < bNeg.u : bPos.v <= bNeg.v;

  const first = posFirst ? rawPos : rawNeg;
  const second = posFirst ? rawNeg : rawPos;

  return [
    {
      ...first,
      id: createId('part'),
      name: `${part.name} A`,
    },
    {
      ...second,
      id: createId('part'),
      name: `${part.name} B`,
    },
  ];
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
  let remainder = part;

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

    const splitResult = splitPartByLine2D(
      remainder,
      plane,
      lineStart,
      lineEnd,
      gap
    );
    if (splitResult.length !== 2) {
      break;
    }

    const [pieceLow, pieceHigh] = splitResult;
    slices.push(pieceLow);
    remainder = pieceHigh;
  }

  slices.push(remainder);
  if (slices.length < 2) {
    return [part];
  }

  return slices.map((slice, idx) => ({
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
