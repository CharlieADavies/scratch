import { describe, expect, it } from 'vitest';
import type { PlaneId, WoodPart, WorldPoint2D } from '../../../types/project';
import {
  createCirclePolygon2D,
  createRectPolygon2D,
  cutPartWithPolygon2D,
  getPartBounds2D,
  getPartSvgPath2D,
  getPartWorldHoles2D,
  getPartWorldOutline2D,
  splitPartByLine2D,
} from '../../../engine';
import {
  computeMoveAlignment,
  computeResizedBounds,
  computeRulerConfig,
  computeSawEndPoint,
  constrainSquareDrawPoint,
  polygonsOverlap2D,
  prepareNormalizedPolygon,
  preserveHolesOnVertexEdit,
  resolveCutTargets,
  resolveSawTargets,
  ringsToSvgPath,
  screenToWorld,
  segmentIntersectsBox2D,
  segmentTouchesPart2D,
  sortPartsByDepth,
  worldToScreen,
} from '../canvasHelpers';

function makePart(
  id: string,
  coords: {
    x: number;
    y: number;
    z: number;
    width: number;
    height: number;
    depth: number;
  },
  extra?: Partial<WoodPart>
): WoodPart {
  return {
    id,
    name: id,
    ...coords,
    texture: 'medium-wood',
    shape: 'box',
    extrudePlane: 'front',
    visible: true,
    locked: false,
    ...extra,
  };
}

function getWorldHolesLocal(part: WoodPart, plane: PlaneId): WorldPoint2D[][] {
  if (
    part.shape !== 'polygon' ||
    part.extrudePlane !== plane ||
    !part.holes?.length
  ) {
    return [];
  }
  const b = getPartBounds2D(part, plane);
  return part.holes.map((ring) =>
    ring.map((p) => ({
      u: b.u + p.u * b.uSpan,
      v: b.v + p.v * b.vSpan,
    }))
  );
}

describe('canvasHelpers', () => {
  it('round-trips worldToScreen and screenToWorld accurately with v pointing up', () => {
    const panX = 180;
    const panY = 420;
    const zoom = 0.75;
    const s = worldToScreen(120, 80, panX, panY, zoom);
    expect(s.x).toBeCloseTo(270);
    expect(s.y).toBeCloseTo(360);

    const w = screenToWorld(s.x, s.y, panX, panY, zoom);
    expect(w.u).toBeCloseTo(120);
    expect(w.v).toBeCloseTo(80);
  });

  it('sorts parts by depth per plane so camera-closest renders last (on top)', () => {
    const frontBoard = makePart('front-board', {
      x: 0,
      y: 0,
      z: 10,
      width: 100,
      height: 100,
      depth: 18,
    });
    const backBoard = makePart('back-board', {
      x: 0,
      y: 0,
      z: 200,
      width: 100,
      height: 100,
      depth: 18,
    });
    const frontOrder = sortPartsByDepth([frontBoard, backBoard], 'front');
    expect(frontOrder.map((p) => p.id)).toEqual(['back-board', 'front-board']);

    const leftWall = makePart('left-wall', {
      x: 0,
      y: 0,
      z: 0,
      width: 18,
      height: 300,
      depth: 200,
    });
    const rightWall = makePart('right-wall', {
      x: 400,
      y: 0,
      z: 0,
      width: 18,
      height: 300,
      depth: 200,
    });
    const sideOrder = sortPartsByDepth([rightWall, leftWall], 'side');
    expect(sideOrder.map((p) => p.id)).toEqual(['left-wall', 'right-wall']);

    const floorBase = makePart('floor-base', {
      x: 0,
      y: 0,
      z: 0,
      width: 400,
      height: 18,
      depth: 200,
    });
    const topLid = makePart('top-lid', {
      x: 0,
      y: 300,
      z: 0,
      width: 400,
      height: 18,
      depth: 200,
    });
    const topOrder = sortPartsByDepth([topLid, floorBase], 'top');
    expect(topOrder.map((p) => p.id)).toEqual(['floor-base', 'top-lid']);
  });

  it('snaps moving selection to Workbench Floor (v=0) and neighbor edges with smart guides', () => {
    const origBox = { minU: 50, maxU: 150, minV: 20, maxV: 100 };
    const neighbor = { minU: 200, maxU: 300, minV: 0, maxV: 100 };

    const res = computeMoveAlignment(origBox, 48, -18, [neighbor], 10, 5);
    expect(res.du).toBeCloseTo(50);
    expect(res.dv).toBeCloseTo(-20);
    expect(
      res.guides.some((g) => g.axis === 'u' && Math.abs(g.pos - 200) < 0.01)
    ).toBe(true);
    expect(
      res.guides.some((g) => g.axis === 'v' && Math.abs(g.pos - 0) < 0.01)
    ).toBe(true);
  });

  it('resizes north (vMax) and west (uMin) handles cleanly with clamping and snapping', () => {
    const origBox = { minU: 100, maxU: 300, minV: 0, maxV: 200 };
    const nwRes = computeResizedBounds(
      origBox,
      'nw',
      { u: 62, v: 248 },
      [],
      10,
      4
    );
    expect(nwRes.u).toBe(60);
    expect(nwRes.uSpan).toBe(240);
    expect(nwRes.v).toBe(0);
    expect(nwRes.vSpan).toBe(250);
  });

  it('snaps saw cut lines to 0/45/90 degrees and allows free angles with Alt', () => {
    const start = { u: 100, v: 0 };
    const vertical = computeSawEndPoint(start, { u: 106, v: 203 }, false, 5);
    expect(vertical).toEqual({ u: 100, v: 205 });

    const miter45 = computeSawEndPoint(start, { u: 202, v: 98 }, false, 10);
    expect(miter45).toEqual({ u: 200, v: 100 });

    const free = computeSawEndPoint(start, { u: 137.4, v: 211.2 }, true, 10);
    expect(free).toEqual({ u: 137.4, v: 211.2 });
  });

  it('detects segment-box intersection and normalizes custom polygons to CCW [0..1]', () => {
    const box = { minU: 0, maxU: 200, minV: 0, maxV: 100 };
    expect(
      segmentIntersectsBox2D({ u: 100, v: -20 }, { u: 100, v: 120 }, box)
    ).toBe(true);
    expect(
      segmentIntersectsBox2D({ u: -50, v: 120 }, { u: 250, v: 120 }, box)
    ).toBe(false);

    const norm = prepareNormalizedPolygon([
      { u: 10, v: 20 },
      { u: 10, v: 100 },
      { u: 110, v: 20 },
    ]);
    expect(norm).not.toBeNull();
    expect(norm!.u).toBe(10);
    expect(norm!.v).toBe(20);
    expect(norm!.uSpan).toBe(100);
    expect(norm!.vSpan).toBe(80);
    expect(norm!.points).toHaveLength(3);
  });

  it('computes adaptive ruler steps across mm, cm, and in', () => {
    for (const unit of ['mm', 'cm', 'in'] as const) {
      const cfg = computeRulerConfig(unit, 1);
      expect(cfg.majorStepMm * 1).toBeGreaterThanOrEqual(64);
      expect(cfg.formatTick(0)).toBe(`0 ${unit}`);
    }
  });

  it('builds compound SVG paths with outer + hole subpaths and preserves holes on vertex edit', () => {
    const outer: WorldPoint2D[] = [
      { u: 0, v: 0 },
      { u: 100, v: 0 },
      { u: 100, v: 100 },
      { u: 0, v: 100 },
    ];
    const hole: WorldPoint2D[] = [
      { u: 30, v: 30 },
      { u: 30, v: 70 },
      { u: 70, v: 70 },
      { u: 70, v: 30 },
    ];
    const d = ringsToSvgPath([outer, hole], 0, 200, 1);
    expect(d.match(/Z/g)).toHaveLength(2);
    expect(d).toContain('M 0.00 200.00');

    // Expand outer height from 100 to 200 while keeping hole at world [30..70] x [30..70]
    const expandedOuter = makePart(
      'front-wall',
      { x: 0, y: 0, z: 0, width: 100, height: 200, depth: 18 },
      {
        shape: 'polygon',
        extrudePlane: 'front',
        points: [
          { u: 0, v: 0 },
          { u: 1, v: 0 },
          { u: 0.5, v: 1 },
          { u: 0, v: 0.5 },
        ],
      }
    );
    const preserved = preserveHolesOnVertexEdit(expandedOuter, 'front', [hole]);
    expect(preserved.holes).toHaveLength(1);
    expect(preserved.holes![0][0].u).toBeCloseTo(0.3);
    expect(preserved.holes![0][0].v).toBeCloseTo(0.15); // 30 / 200
  });

  it('detects polygon overlap accurately against sloped shapes and interior holes', () => {
    const outer: WorldPoint2D[] = [
      { u: 0, v: 0 },
      { u: 200, v: 0 },
      { u: 200, v: 200 },
      { u: 0, v: 200 },
    ];
    const hole: WorldPoint2D[] = [
      { u: 60, v: 60 },
      { u: 60, v: 140 },
      { u: 140, v: 140 },
      { u: 140, v: 60 },
    ];

    // Cutter strictly inside the existing hole does NOT overlap wood material
    const insideHoleCutter: WorldPoint2D[] = [
      { u: 80, v: 80 },
      { u: 120, v: 80 },
      { u: 120, v: 120 },
      { u: 80, v: 120 },
    ];
    expect(polygonsOverlap2D(outer, [hole], insideHoleCutter)).toBe(false);
    expect(
      segmentTouchesPart2D({ u: 80, v: 100 }, { u: 120, v: 100 }, outer, [hole])
    ).toBe(false);

    // Cutter crossing hole boundary into wood DOES overlap material
    const wideningHoleCutter: WorldPoint2D[] = [
      { u: 50, v: 80 },
      { u: 150, v: 80 },
      { u: 150, v: 120 },
      { u: 50, v: 120 },
    ];
    expect(polygonsOverlap2D(outer, [hole], wideningHoleCutter)).toBe(true);
  });

  it('applies smart target rules for cut-rect / cut-hole (topmost unlocked vs selected)', () => {
    const backWall = makePart('back-wall', {
      x: 0,
      y: 0,
      z: 140,
      width: 180,
      height: 200,
      depth: 18,
    });
    const frontWall = makePart('front-wall', {
      x: 0,
      y: 0,
      z: 0,
      width: 180,
      height: 200,
      depth: 18,
    });
    // High sloped roof strip in front of frontWall (z = -10) whose AABB covers y=[120..220]
    // but whose thin diagonal polygon sits high up and does NOT touch (90, 130)!
    const roofSlope = makePart(
      'roof-slope',
      { x: 0, y: 120, z: -10, width: 100, height: 100, depth: 200 },
      {
        shape: 'polygon',
        extrudePlane: 'front',
        points: [
          { u: 0, v: 0.75 },
          { u: 0.1, v: 0.7 },
          { u: 1, v: 0.95 },
          { u: 0.9, v: 1 },
        ],
      }
    );

    const sorted = sortPartsByDepth([frontWall, backWall, roofSlope], 'front');
    expect(sorted.map((p) => p.id)).toEqual([
      'back-wall',
      'front-wall',
      'roof-slope',
    ]);

    const drillBox: WorldPoint2D[] = [
      { u: 75, v: 115 },
      { u: 105, v: 115 },
      { u: 105, v: 145 },
      { u: 75, v: 145 },
    ];

    const mockCutFn = (part: WoodPart): WoodPart[] => [
      {
        ...part,
        shape: 'polygon',
        extrudePlane: 'front',
        points: [
          { u: 0, v: 0 },
          { u: 1, v: 0 },
          { u: 1, v: 1 },
          { u: 0, v: 1 },
        ],
        holes: [
          [
            { u: 0.4, v: 0.5 },
            { u: 0.4, v: 0.6 },
            { u: 0.6, v: 0.6 },
          ],
        ],
      },
    ];

    // 1) Nothing selected -> skips non-touching roof-slope AABB, cuts ONLY front-wall (NOT back-wall!)
    const hitsUnselected = resolveCutTargets({
      sortedVisibleParts: sorted,
      selectedSet: new Set(),
      plane: 'front',
      cutterWorld: drillBox,
      getOutline: (p, pl) => getPartWorldOutline2D(p, pl, 36),
      getHoles: getWorldHolesLocal,
      cutFn: mockCutFn,
    });
    expect(hitsUnselected.map((h) => h.part.id)).toEqual(['front-wall']);

    // 2) Both front-wall and back-wall selected -> cuts BOTH selected walls
    const hitsBothSelected = resolveCutTargets({
      sortedVisibleParts: sorted,
      selectedSet: new Set(['front-wall', 'back-wall']),
      plane: 'front',
      cutterWorld: drillBox,
      getOutline: (p, pl) => getPartWorldOutline2D(p, pl, 36),
      getHoles: getWorldHolesLocal,
      cutFn: mockCutFn,
    });
    expect(hitsBothSelected.map((h) => h.part.id)).toEqual([
      'back-wall',
      'front-wall',
    ]);

    // 3) Only back-wall selected -> drills ONLY back-wall through the front view!
    const hitsBackOnly = resolveCutTargets({
      sortedVisibleParts: sorted,
      selectedSet: new Set(['back-wall']),
      plane: 'front',
      cutterWorld: drillBox,
      getOutline: (p, pl) => getPartWorldOutline2D(p, pl, 36),
      getHoles: getWorldHolesLocal,
      cutFn: mockCutFn,
    });
    expect(hitsBackOnly.map((h) => h.part.id)).toEqual(['back-wall']);
  });

  it('applies smart target rules for split-saw (selected crossed parts vs all crossed parts)', () => {
    const leftBoard = makePart('left-board', {
      x: 0,
      y: 0,
      z: 0,
      width: 100,
      height: 200,
      depth: 18,
    });
    const rightBoard = makePart('right-board', {
      x: 120,
      y: 0,
      z: 0,
      width: 100,
      height: 200,
      depth: 18,
    });
    const sorted = sortPartsByDepth([leftBoard, rightBoard], 'front');

    // Horizontal saw line across both boards at v = 100
    const allHits = resolveSawTargets({
      sortedVisibleParts: sorted,
      selectedSet: new Set(),
      plane: 'front',
      startWorld: { u: -20, v: 100 },
      endWorld: { u: 250, v: 100 },
      sawKerfMm: 0,
      getOutline: (p, pl) => getPartWorldOutline2D(p, pl, 36),
      getHoles: getWorldHolesLocal,
      splitFn: splitPartByLine2D,
    });
    expect(allHits).toHaveLength(2);

    // With only right-board selected, saw slices ONLY right-board
    const selectedOnlyHits = resolveSawTargets({
      sortedVisibleParts: sorted,
      selectedSet: new Set(['right-board']),
      plane: 'front',
      startWorld: { u: -20, v: 100 },
      endWorld: { u: 250, v: 100 },
      sawKerfMm: 0,
      getOutline: (p, pl) => getPartWorldOutline2D(p, pl, 36),
      getHoles: getWorldHolesLocal,
      splitFn: splitPartByLine2D,
    });
    expect(selectedOnlyHits.map((h) => h.part.id)).toEqual(['right-board']);
  });

  it('integrates end-to-end with engine cutPartWithPolygon2D and getPartSvgPath2D for drill holes and corner notches', () => {
    const frontWall = makePart('front-wall', {
      x: 0,
      y: 0,
      z: 0,
      width: 180,
      height: 200,
      depth: 18,
    });
    const backWall = makePart('back-wall', {
      x: 0,
      y: 0,
      z: 140,
      width: 180,
      height: 200,
      depth: 18,
    });
    const sorted = sortPartsByDepth([frontWall, backWall], 'front');

    // Drill Ø 36 mm circle at center (90, 120) -> drills ONLY front-wall
    const drillCircle = createCirclePolygon2D(90, 120, 18, 32);
    const drillHits = resolveCutTargets({
      sortedVisibleParts: sorted,
      selectedSet: new Set(),
      plane: 'front',
      cutterWorld: drillCircle,
      getOutline: (p, pl) => getPartWorldOutline2D(p, pl, 36),
      getHoles: getPartWorldHoles2D,
      cutFn: cutPartWithPolygon2D,
    });
    expect(drillHits).toHaveLength(1);
    expect(drillHits[0].part.id).toBe('front-wall');
    expect(drillHits[0].replacements).toHaveLength(1);

    const drilledFront = drillHits[0].replacements[0];
    expect(getPartWorldHoles2D(drilledFront, 'front')).toHaveLength(1);
    const svgPath = getPartSvgPath2D(drilledFront, 'front', (u, v) =>
      worldToScreen(u, v, 100, 400, 1)
    );
    expect(svgPath.match(/Z/g)).toHaveLength(2);

    // Rectangular corner notch on the already-drilled front wall preserves the circular hole!
    const cornerNotch = createRectPolygon2D(-5, 170, 35, 35);
    const notchHits = resolveCutTargets({
      sortedVisibleParts: [backWall, drilledFront],
      selectedSet: new Set(),
      plane: 'front',
      cutterWorld: cornerNotch,
      getOutline: (p, pl) => getPartWorldOutline2D(p, pl, 36),
      getHoles: getPartWorldHoles2D,
      cutFn: cutPartWithPolygon2D,
    });
    expect(notchHits).toHaveLength(1);
    expect(notchHits[0].part.id).toBe(drilledFront.id);
    const notchedAndDrilled = notchHits[0].replacements[0];
    expect(getPartWorldHoles2D(notchedAndDrilled, 'front')).toHaveLength(1);
    expect(notchedAndDrilled.points!.length).toBe(6);
  });

  it('supports Shift axis-locked move, Cmd/Ctrl free-snap bypass, proportional corner resize, and 1:1 square draw', () => {
    const orig = { minU: 0, maxU: 100, minV: 0, maxV: 50 };
    const neighbor = { minU: 120, maxU: 220, minV: 0, maxV: 50 };

    // 1) Shift axis-lock slides horizontally without vertical drift
    const lockedHoriz = computeMoveAlignment(orig, 32, 9, [neighbor], 5, 8, {
      lockAxis: true,
    });
    expect(lockedHoriz.lockedAxis).toBe('u');
    expect(lockedHoriz.dv).toBe(0);
    expect(lockedHoriz.du).toBe(30);

    // 2) Free-snap bypass skips grid and magnetic neighbor snap
    const freeMove = computeMoveAlignment(orig, 19.3, 4.7, [neighbor], 10, 8, {
      bypassSnap: true,
    });
    expect(freeMove.du).toBe(19.3);
    expect(freeMove.dv).toBe(4.7);
    expect(freeMove.guides).toHaveLength(0);

    // 3) Shift proportional corner resize preserves 2:1 aspect ratio
    const propResize = computeResizedBounds(
      orig,
      'ne',
      { u: 200, v: 60 },
      [],
      5,
      8,
      { preserveAspect: true }
    );
    expect(propResize.uSpan).toBe(200);
    expect(propResize.vSpan).toBe(100);

    // 4) 1:1 square draw constraint
    const sq = constrainSquareDrawPoint({ u: 10, v: 20 }, { u: 90, v: 55 });
    expect(sq).toEqual({ u: 90, v: 100 });
  });
});
