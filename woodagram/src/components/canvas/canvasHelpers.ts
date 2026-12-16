import type {
  DisplayUnit,
  PlaneId,
  Point2D,
  WoodPart,
  WorldPoint2D,
} from '../../types/project';
import { getPartBounds2D, snapValue } from '../../engine';

export const RULER_LEFT = 34;
export const RULER_TOP = 26;
export const MIN_ZOOM = 0.08;
export const MAX_ZOOM = 12;

export type ResizeHandleId =
  | 'nw'
  | 'n'
  | 'ne'
  | 'e'
  | 'se'
  | 's'
  | 'sw'
  | 'w';

export interface Box2D {
  minU: number;
  maxU: number;
  minV: number;
  maxV: number;
}

export interface AlignmentGuide {
  axis: 'u' | 'v';
  pos: number;
  from: number;
  to: number;
}

export function worldToScreen(
  u: number,
  v: number,
  panX: number,
  panY: number,
  zoom: number
): { x: number; y: number } {
  return {
    x: panX + u * zoom,
    y: panY - v * zoom,
  };
}

export function screenToWorld(
  x: number,
  y: number,
  panX: number,
  panY: number,
  zoom: number
): WorldPoint2D {
  return {
    u: (x - panX) / zoom,
    v: (panY - y) / zoom,
  };
}

export function computeDotStepMm(snapMm: number, zoom: number): number {
  let step = snapMm > 0 ? snapMm : 10;
  const multipliers = [1, 2, 5, 10, 20, 50, 100, 200, 500];
  for (const mult of multipliers) {
    const candidate = step * mult;
    if (candidate * zoom >= 14) {
      return candidate;
    }
  }
  return step * 1000;
}

export interface RulerTickConfig {
  majorStepMm: number;
  minorStepMm: number;
  unitScaleMm: number;
  formatTick: (mm: number) => string;
}

export function computeRulerConfig(
  unit: DisplayUnit,
  zoom: number
): RulerTickConfig {
  const unitScaleMm = unit === 'mm' ? 1 : unit === 'cm' ? 10 : 25.4;
  const candidatesInUnit =
    unit === 'in'
      ? [0.125, 0.25, 0.5, 1, 2, 4, 6, 12, 24, 36, 48, 96, 120, 240]
      : unit === 'cm'
        ? [0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 25, 50, 100, 200, 500, 1000]
        : [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 5000];

  let chosenUnitStep = candidatesInUnit[candidatesInUnit.length - 1];
  for (const step of candidatesInUnit) {
    if (step * unitScaleMm * zoom >= 64) {
      chosenUnitStep = step;
      break;
    }
  }

  const majorStepMm = chosenUnitStep * unitScaleMm;
  const majorPx = majorStepMm * zoom;

  let subdivs = 5;
  if (unit === 'in') {
    if (chosenUnitStep <= 2) {
      subdivs = majorPx >= 110 ? 8 : 4;
    } else if (chosenUnitStep === 6 || chosenUnitStep === 12) {
      subdivs = 6;
    } else {
      subdivs = 4;
    }
  } else {
    const normalized = Number(
      chosenUnitStep.toExponential(1).split('e')[0]
    );
    if (Math.abs(normalized - 2) < 0.01) {
      subdivs = 4;
    } else if (Math.abs(normalized - 2.5) < 0.01) {
      subdivs = 5;
    } else {
      subdivs = majorPx >= 110 ? 10 : 5;
    }
  }

  const minorStepMm = majorStepMm / subdivs;

  const formatTick = (mm: number): string => {
    const val = mm / unitScaleMm;
    if (Math.abs(val) < 1e-6) {
      return `0 ${unit}`;
    }
    const decimals =
      chosenUnitStep < 0.2 ? 3 : chosenUnitStep < 1 ? 2 : 0;
    const rounded = Number(val.toFixed(decimals));
    return `${rounded}`;
  };

  return {
    majorStepMm,
    minorStepMm,
    unitScaleMm,
    formatTick,
  };
}

/**
 * Sort active visible parts along the 3rd axis w so parts closer to the camera
 * render LAST (on top in SVG):
 * - front: smaller z is closer -> sort descending z
 * - side: looking from +X, larger x + width is closer -> sort ascending x + width, then x
 * - top: looking from +Y, larger y + height is closer -> sort ascending y + height, then y
 */
export function sortPartsByDepth(parts: WoodPart[], plane: PlaneId): WoodPart[] {
  const visible = parts.filter((p) => p.visible !== false);
  return [...visible].sort((a, b) => {
    if (plane === 'front') {
      return b.z - a.z || b.z + b.depth - (a.z + a.depth);
    }
    if (plane === 'side') {
      return a.x + a.width - (b.x + b.width) || a.x - b.x;
    }
    return a.y + a.height - (b.y + b.height) || a.y - b.y;
  });
}

export function getPartBox2D(part: WoodPart, plane: PlaneId): Box2D {
  const b = getPartBounds2D(part, plane);
  return {
    minU: b.u,
    maxU: b.u + b.uSpan,
    minV: b.v,
    maxV: b.v + b.vSpan,
  };
}

export function mergeBoxes2D(boxes: Box2D[]): Box2D | null {
  if (boxes.length === 0) return null;
  let minU = Infinity;
  let maxU = -Infinity;
  let minV = Infinity;
  let maxV = -Infinity;
  for (const b of boxes) {
    if (b.minU < minU) minU = b.minU;
    if (b.maxU > maxU) maxU = b.maxU;
    if (b.minV < minV) minV = b.minV;
    if (b.maxV > maxV) maxV = b.maxV;
  }
  return { minU, maxU, minV, maxV };
}

export function boxesIntersect(a: Box2D, b: Box2D): boolean {
  return (
    a.minU <= b.maxU &&
    a.maxU >= b.minU &&
    a.minV <= b.maxV &&
    a.maxV >= b.minV
  );
}

interface SnapTargetLine {
  pos: number;
  spanMin: number;
  spanMax: number;
}

function buildSnapTargets(
  otherBoxes: Box2D[],
  movingSpanU: [number, number],
  movingSpanV: [number, number]
): { uTargets: SnapTargetLine[]; vTargets: SnapTargetLine[] } {
  const uTargets: SnapTargetLine[] = [
    {
      pos: 0,
      spanMin: Math.min(0, movingSpanV[0]) - 30,
      spanMax: Math.max(100, movingSpanV[1]) + 30,
    },
  ];
  const vTargets: SnapTargetLine[] = [
    {
      pos: 0,
      spanMin: Math.min(0, movingSpanU[0]) - 30,
      spanMax: Math.max(100, movingSpanU[1]) + 30,
    },
  ];

  for (const b of otherBoxes) {
    const midU = (b.minU + b.maxU) / 2;
    const midV = (b.minV + b.maxV) / 2;
    uTargets.push(
      { pos: b.minU, spanMin: b.minV, spanMax: b.maxV },
      { pos: midU, spanMin: b.minV, spanMax: b.maxV },
      { pos: b.maxU, spanMin: b.minV, spanMax: b.maxV }
    );
    vTargets.push(
      { pos: b.minV, spanMin: b.minU, spanMax: b.maxU },
      { pos: midV, spanMin: b.minU, spanMax: b.maxU },
      { pos: b.maxV, spanMin: b.minU, spanMax: b.maxU }
    );
  }
  return { uTargets, vTargets };
}

/**
 * Smart Draw.io Alignment Guides for dragging a selection of 1 or more parts.
 */
export function computeMoveAlignment(
  origBox: Box2D,
  rawDu: number,
  rawDv: number,
  otherBoxes: Box2D[],
  snapMm: number,
  thresholdMm: number
): { du: number; dv: number; guides: AlignmentGuide[] } {
  const rawBox: Box2D = {
    minU: origBox.minU + rawDu,
    maxU: origBox.maxU + rawDu,
    minV: origBox.minV + rawDv,
    maxV: origBox.maxV + rawDv,
  };
  const rawMidU = (rawBox.minU + rawBox.maxU) / 2;
  const rawMidV = (rawBox.minV + rawBox.maxV) / 2;

  const { uTargets, vTargets } = buildSnapTargets(
    otherBoxes,
    [rawBox.minU, rawBox.maxU],
    [rawBox.minV, rawBox.maxV]
  );

  const guides: AlignmentGuide[] = [];

  // Check U alignment (left edge, center, right edge)
  let bestUDiff: number | null = null;
  let bestUAbs = thresholdMm;
  const uFeatures = [rawBox.minU, rawMidU, rawBox.maxU];

  for (const feat of uFeatures) {
    for (const target of uTargets) {
      const diff = target.pos - feat;
      const abs = Math.abs(diff);
      if (abs <= bestUAbs) {
        bestUAbs = abs;
        bestUDiff = diff;
      }
    }
  }

  let du: number;
  if (bestUDiff !== null) {
    du = rawDu + bestUDiff;
  } else {
    du = snapValue(origBox.minU + rawDu, snapMm) - origBox.minU;
  }

  // Check V alignment (bottom edge, center, top edge)
  let bestVDiff: number | null = null;
  let bestVAbs = thresholdMm;
  const vFeatures = [rawBox.minV, rawMidV, rawBox.maxV];

  for (const feat of vFeatures) {
    for (const target of vTargets) {
      const diff = target.pos - feat;
      const abs = Math.abs(diff);
      if (abs <= bestVAbs) {
        bestVAbs = abs;
        bestVDiff = diff;
      }
    }
  }

  let dv: number;
  if (bestVDiff !== null) {
    dv = rawDv + bestVDiff;
  } else {
    dv = snapValue(origBox.minV + rawDv, snapMm) - origBox.minV;
  }

  const finalBox: Box2D = {
    minU: origBox.minU + du,
    maxU: origBox.maxU + du,
    minV: origBox.minV + dv,
    maxV: origBox.maxV + dv,
  };
  const finalMidU = (finalBox.minU + finalBox.maxU) / 2;
  const finalMidV = (finalBox.minV + finalBox.maxV) / 2;

  if (bestUDiff !== null) {
    const finalUFeatures = [finalBox.minU, finalMidU, finalBox.maxU];
    const emittedU = new Set<string>();
    for (const feat of finalUFeatures) {
      for (const target of uTargets) {
        if (Math.abs(target.pos - feat) < 0.05) {
          const key = target.pos.toFixed(2);
          const from = Math.min(finalBox.minV, target.spanMin) - 16;
          const to = Math.max(finalBox.maxV, target.spanMax) + 16;
          const existing = guides.find(
            (g) => g.axis === 'u' && Math.abs(g.pos - target.pos) < 0.05
          );
          if (existing) {
            existing.from = Math.min(existing.from, from);
            existing.to = Math.max(existing.to, to);
          } else if (!emittedU.has(key)) {
            emittedU.add(key);
            guides.push({ axis: 'u', pos: target.pos, from, to });
          }
        }
      }
    }
  }

  if (bestVDiff !== null) {
    const finalVFeatures = [finalBox.minV, finalMidV, finalBox.maxV];
    const emittedV = new Set<string>();
    for (const feat of finalVFeatures) {
      for (const target of vTargets) {
        if (Math.abs(target.pos - feat) < 0.05) {
          const key = target.pos.toFixed(2);
          const from = Math.min(finalBox.minU, target.spanMin) - 16;
          const to = Math.max(finalBox.maxU, target.spanMax) + 16;
          const existing = guides.find(
            (g) => g.axis === 'v' && Math.abs(g.pos - target.pos) < 0.05
          );
          if (existing) {
            existing.from = Math.min(existing.from, from);
            existing.to = Math.max(existing.to, to);
          } else if (!emittedV.has(key)) {
            emittedV.add(key);
            guides.push({ axis: 'v', pos: target.pos, from, to });
          }
        }
      }
    }
  }

  return { du, dv, guides };
}

/**
 * Snaps a single 2D world point against neighbor edges/centers, origin datums (0),
 * and the grid snapMm, returning smart alignment guides when aligned.
 */
export function computePointAlignment(
  rawPt: WorldPoint2D,
  otherBoxes: Box2D[],
  snapMm: number,
  thresholdMm: number
): { u: number; v: number; guides: AlignmentGuide[] } {
  const { uTargets, vTargets } = buildSnapTargets(
    otherBoxes,
    [rawPt.u - 20, rawPt.u + 20],
    [rawPt.v - 20, rawPt.v + 20]
  );

  let bestUTarget: SnapTargetLine | null = null;
  let bestUAbs = thresholdMm;
  for (const t of uTargets) {
    const abs = Math.abs(t.pos - rawPt.u);
    if (abs <= bestUAbs) {
      bestUAbs = abs;
      bestUTarget = t;
    }
  }

  let bestVTarget: SnapTargetLine | null = null;
  let bestVAbs = thresholdMm;
  for (const t of vTargets) {
    const abs = Math.abs(t.pos - rawPt.v);
    if (abs <= bestVAbs) {
      bestVAbs = abs;
      bestVTarget = t;
    }
  }

  const u = bestUTarget ? bestUTarget.pos : snapValue(rawPt.u, snapMm);
  const v = bestVTarget ? bestVTarget.pos : snapValue(rawPt.v, snapMm);

  const guides: AlignmentGuide[] = [];
  if (bestUTarget) {
    guides.push({
      axis: 'u',
      pos: u,
      from: Math.min(v, bestUTarget.spanMin) - 16,
      to: Math.max(v, bestUTarget.spanMax) + 16,
    });
  }
  if (bestVTarget) {
    guides.push({
      axis: 'v',
      pos: v,
      from: Math.min(u, bestVTarget.spanMin) - 16,
      to: Math.max(u, bestVTarget.spanMax) + 16,
    });
  }

  return { u, v, guides };
}

export interface HandlePlacement {
  id: ResizeHandleId;
  u: number;
  v: number;
  cursorClass: string;
}

export function getResizeHandlePlacements(box: Box2D): HandlePlacement[] {
  const midU = (box.minU + box.maxU) / 2;
  const midV = (box.minV + box.maxV) / 2;
  return [
    { id: 'nw', u: box.minU, v: box.maxV, cursorClass: 'cursor-nwse' },
    { id: 'n', u: midU, v: box.maxV, cursorClass: 'cursor-ns' },
    { id: 'ne', u: box.maxU, v: box.maxV, cursorClass: 'cursor-nesw' },
    { id: 'e', u: box.maxU, v: midV, cursorClass: 'cursor-ew' },
    { id: 'se', u: box.maxU, v: box.minV, cursorClass: 'cursor-nwse' },
    { id: 's', u: midU, v: box.minV, cursorClass: 'cursor-ns' },
    { id: 'sw', u: box.minU, v: box.minV, cursorClass: 'cursor-nesw' },
    { id: 'w', u: box.minU, v: midV, cursorClass: 'cursor-ew' },
  ];
}

export function getCursorClassForHandle(handle: ResizeHandleId): string {
  switch (handle) {
    case 'nw':
    case 'se':
      return 'cursor-nwse';
    case 'ne':
    case 'sw':
      return 'cursor-nesw';
    case 'n':
    case 's':
      return 'cursor-ns';
    case 'e':
    case 'w':
      return 'cursor-ew';
  }
}

export function computeResizedBounds(
  origBox: Box2D,
  handle: ResizeHandleId,
  rawWorldPt: WorldPoint2D,
  otherBoxes: Box2D[],
  snapMm: number,
  thresholdMm: number
): {
  u: number;
  v: number;
  uSpan: number;
  vSpan: number;
  guides: AlignmentGuide[];
} {
  const aligned = computePointAlignment(
    rawWorldPt,
    otherBoxes,
    snapMm,
    thresholdMm
  );

  let minU = origBox.minU;
  let maxU = origBox.maxU;
  let minV = origBox.minV;
  let maxV = origBox.maxV;

  const movesW = handle === 'nw' || handle === 'w' || handle === 'sw';
  const movesE = handle === 'ne' || handle === 'e' || handle === 'se';
  const movesN = handle === 'nw' || handle === 'n' || handle === 'ne';
  const movesS = handle === 'sw' || handle === 's' || handle === 'se';

  const minSpan = 1;
  if (movesW) {
    minU = Math.min(aligned.u, maxU - minSpan);
  } else if (movesE) {
    maxU = Math.max(aligned.u, minU + minSpan);
  }

  if (movesS) {
    minV = Math.min(aligned.v, maxV - minSpan);
  } else if (movesN) {
    maxV = Math.max(aligned.v, minV + minSpan);
  }

  const activeGuides = aligned.guides.filter(
    (g) =>
      ((movesW || movesE) && g.axis === 'u') ||
      ((movesN || movesS) && g.axis === 'v')
  );

  return {
    u: minU,
    v: minV,
    uSpan: Math.max(minSpan, maxU - minU),
    vSpan: Math.max(minSpan, maxV - minV),
    guides: activeGuides,
  };
}

/**
 * Snaps saw end point to 0° / 45° / 90° rays unless altKey is pressed.
 */
export function computeSawEndPoint(
  start: WorldPoint2D,
  rawEnd: WorldPoint2D,
  altKey: boolean,
  snapMm: number
): WorldPoint2D {
  if (altKey) {
    return {
      u: Math.round(rawEnd.u * 10) / 10,
      v: Math.round(rawEnd.v * 10) / 10,
    };
  }
  const du = rawEnd.u - start.u;
  const dv = rawEnd.v - start.v;
  const dist = Math.hypot(du, dv);
  if (dist < 0.5) {
    return rawEnd;
  }

  const angle = Math.atan2(dv, du);
  const stepRad = Math.PI / 4;
  const octant = Math.round(angle / stepRad);
  const snappedAngle = octant * stepRad;
  const cosA = Math.cos(snappedAngle);
  const sinA = Math.sin(snappedAngle);

  // Axis-aligned horizontal
  if (Math.abs(sinA) < 0.01) {
    return {
      u: snapValue(rawEnd.u, snapMm),
      v: start.v,
    };
  }
  // Axis-aligned vertical
  if (Math.abs(cosA) < 0.01) {
    return {
      u: start.u,
      v: snapValue(rawEnd.v, snapMm),
    };
  }

  // 45-degree diagonal miter cut
  const signU = cosA > 0 ? 1 : -1;
  const signV = sinA > 0 ? 1 : -1;
  const rawProj = (Math.abs(du) + Math.abs(dv)) / 2;
  const proj = Math.max(1, snapValue(rawProj, snapMm));
  return {
    u: start.u + signU * proj,
    v: start.v + signV * proj,
  };
}

/**
 * Liang-Barsky segment vs 2D AABB intersection check.
 */
export function segmentIntersectsBox2D(
  p1: WorldPoint2D,
  p2: WorldPoint2D,
  box: Box2D
): boolean {
  const du = p2.u - p1.u;
  const dv = p2.v - p1.v;
  let t0 = 0;
  let t1 = 1;

  const clip = (p: number, q: number): boolean => {
    if (Math.abs(p) < 1e-9) {
      return q >= -1e-6;
    }
    const r = q / p;
    if (p < 0) {
      if (r > t1) return false;
      if (r > t0) t0 = r;
    } else {
      if (r < t0) return false;
      if (r < t1) t1 = r;
    }
    return true;
  };

  if (!clip(-du, p1.u - box.minU)) return false;
  if (!clip(du, box.maxU - p1.u)) return false;
  if (!clip(-dv, p1.v - box.minV)) return false;
  if (!clip(dv, box.maxV - p1.v)) return false;

  return t0 <= t1;
}

/**
 * Ensure polygon vertices are CCW in (u, v) and compute normalized [0..1] coordinates.
 */
export function prepareNormalizedPolygon(worldPts: WorldPoint2D[]): {
  u: number;
  v: number;
  uSpan: number;
  vSpan: number;
  points: Point2D[];
} | null {
  // Remove consecutive near-duplicate vertices
  const cleaned: WorldPoint2D[] = [];
  for (const pt of worldPts) {
    const prev = cleaned[cleaned.length - 1];
    if (!prev || Math.hypot(pt.u - prev.u, pt.v - prev.v) > 0.5) {
      cleaned.push(pt);
    }
  }
  if (
    cleaned.length >= 2 &&
    Math.hypot(
      cleaned[0].u - cleaned[cleaned.length - 1].u,
      cleaned[0].v - cleaned[cleaned.length - 1].v
    ) <= 0.5
  ) {
    cleaned.pop();
  }
  if (cleaned.length < 3) return null;

  let minU = Infinity;
  let maxU = -Infinity;
  let minV = Infinity;
  let maxV = -Infinity;
  for (const p of cleaned) {
    if (p.u < minU) minU = p.u;
    if (p.u > maxU) maxU = p.u;
    if (p.v < minV) minV = p.v;
    if (p.v > maxV) maxV = p.v;
  }

  const uSpan = maxU - minU;
  const vSpan = maxV - minV;
  if (uSpan < 1 || vSpan < 1) return null;

  // Shoelace signed area (positive = CCW when u right, v up)
  let signedArea2 = 0;
  for (let i = 0; i < cleaned.length; i++) {
    const a = cleaned[i];
    const b = cleaned[(i + 1) % cleaned.length];
    signedArea2 += a.u * b.v - b.u * a.v;
  }
  if (Math.abs(signedArea2) < 2) return null;

  const ordered = signedArea2 < 0 ? [...cleaned].reverse() : cleaned;
  const points: Point2D[] = ordered.map((p) => ({
    u: Math.max(0, Math.min(1, (p.u - minU) / uSpan)),
    v: Math.max(0, Math.min(1, (p.v - minV) / vSpan)),
  }));

  return {
    u: minU,
    v: minV,
    uSpan,
    vSpan,
    points,
  };
}

export function computePolygonCentroid(pts: WorldPoint2D[]): WorldPoint2D {
  if (pts.length === 0) return { u: 0, v: 0 };
  if (pts.length < 3) {
    const u = pts.reduce((acc, p) => acc + p.u, 0) / pts.length;
    const v = pts.reduce((acc, p) => acc + p.v, 0) / pts.length;
    return { u, v };
  }
  let areaAcc = 0;
  let cu = 0;
  let cv = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const cross = a.u * b.v - b.u * a.v;
    areaAcc += cross;
    cu += (a.u + b.u) * cross;
    cv += (a.v + b.v) * cross;
  }
  if (Math.abs(areaAcc) < 1e-5) {
    const u = pts.reduce((acc, p) => acc + p.u, 0) / pts.length;
    const v = pts.reduce((acc, p) => acc + p.v, 0) / pts.length;
    return { u, v };
  }
  return {
    u: cu / (3 * areaAcc),
    v: cv / (3 * areaAcc),
  };
}
