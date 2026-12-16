import { describe, expect, it } from 'vitest';
import type { WoodPart } from '../../../types/project';
import {
  computeMoveAlignment,
  computeResizedBounds,
  computeRulerConfig,
  computeSawEndPoint,
  prepareNormalizedPolygon,
  screenToWorld,
  segmentIntersectsBox2D,
  sortPartsByDepth,
  worldToScreen,
} from '../canvasHelpers';

function makePart(
  id: string,
  coords: { x: number; y: number; z: number; width: number; height: number; depth: number }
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
  };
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

    // Move right by ~48mm (putting maxU at 198, within 5mm threshold of neighbor.minU = 200)
    // and down by ~18mm (putting minV at 2, within 5mm threshold of floor v = 0)
    const res = computeMoveAlignment(origBox, 48, -18, [neighbor], 10, 5);
    expect(res.du).toBeCloseTo(50);
    expect(res.dv).toBeCloseTo(-20);
    expect(res.guides.some((g) => g.axis === 'u' && Math.abs(g.pos - 200) < 0.01)).toBe(true);
    expect(res.guides.some((g) => g.axis === 'v' && Math.abs(g.pos - 0) < 0.01)).toBe(true);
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
    expect(segmentIntersectsBox2D({ u: 100, v: -20 }, { u: 100, v: 120 }, box)).toBe(true);
    expect(segmentIntersectsBox2D({ u: -50, v: 120 }, { u: 250, v: 120 }, box)).toBe(false);

    // Clockwise input points -> normalized CCW [0..1]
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
});
