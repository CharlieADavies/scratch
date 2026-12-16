import { describe, expect, it } from 'vitest';
import {
  STARTER_TEMPLATES,
  computeAssemblyBounds,
  createDefaultProject,
  createId,
  createPresetShapePart,
  dropPartsToFloor,
  duplicateParts,
  formatLength,
  getPartBounds2D,
  getPartWorldOutline2D,
  hitTestPart2D,
  hollowLumpIntoPanels,
  mirrorCopyPartsInPlane,
  mmToUnit,
  normalizeWorldPolygonToPart,
  parseLengthInput,
  polygonSignedArea2D,
  reflectPartsInPlane,
  rotateParts90InPlane,
  setPartBounds2D,
  snapValue,
  splitPartByLine2D,
  splitPartEqualSlices,
  unitToMm,
} from '../index';
import type { WoodPart } from '../../types/project';

function boxesOverlap3D(a: WoodPart, b: WoodPart, eps = 1e-4): boolean {
  const overlapX = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const overlapY = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  const overlapZ = Math.min(a.z + a.depth, b.z + b.depth) - Math.max(a.z, b.z);
  return overlapX > eps && overlapY > eps && overlapZ > eps;
}

describe('units', () => {
  it('converts between mm, cm, and inches accurately', () => {
    expect(mmToUnit(254, 'mm')).toBe(254);
    expect(mmToUnit(254, 'cm')).toBeCloseTo(25.4, 6);
    expect(mmToUnit(254, 'in')).toBeCloseTo(10, 6);

    expect(unitToMm(18, 'mm')).toBe(18);
    expect(unitToMm(1.8, 'cm')).toBeCloseTo(18, 6);
    expect(unitToMm(2, 'in')).toBeCloseTo(50.8, 6);
  });

  it('formats lengths cleanly and strips trailing zeros', () => {
    expect(formatLength(18, 'mm')).toBe('18 mm');
    expect(formatLength(18.54, 'mm')).toBe('18.5 mm');
    expect(formatLength(18, 'mm', false)).toBe('18');
    expect(formatLength(250, 'cm')).toBe('25 cm');
    expect(formatLength(254, 'in')).toBe('10 in');
    expect(formatLength(19.05, 'in')).toBe('0.75 in');
    expect(formatLength(-0.0001, 'mm')).toBe('0 mm');
  });

  it('parses plain numbers and explicit unit suffixes into mm', () => {
    expect(parseLengthInput('18', 'mm')).toBe(18);
    expect(parseLengthInput('25', 'cm')).toBe(250);
    expect(parseLengthInput('25cm', 'mm')).toBe(250);
    expect(parseLengthInput('18 mm', 'in')).toBe(18);
    expect(parseLengthInput('2in', 'mm')).toBeCloseTo(50.8, 6);
    expect(parseLengthInput('1.5"', 'mm')).toBeCloseTo(38.1, 6);

    expect(parseLengthInput('', 'mm')).toBeNull();
    expect(parseLengthInput('   ', 'mm')).toBeNull();
    expect(parseLengthInput('abc', 'mm')).toBeNull();
    expect(parseLengthInput('12px', 'mm')).toBeNull();
  });

  it('snaps values to grid or rounds to 0.1mm when snapMm <= 0', () => {
    expect(snapValue(23, 5)).toBe(25);
    expect(snapValue(22.4, 5)).toBe(20);
    expect(snapValue(18.36, 0)).toBe(18.4);
    expect(snapValue(18.34, -5)).toBe(18.3);
  });
});

describe('geometry & 2D/3D plane mapping', () => {
  it('generates unique prefixed IDs', () => {
    const a = createId('board');
    const b = createId('board');
    expect(a.startsWith('board-')).toBe(true);
    expect(a).not.toBe(b);
  });

  it('projects and updates bounds accurately across front, side, and top planes', () => {
    const part = createPresetShapePart({
      shapeKind: 'box',
      plane: 'front',
      u: 10,
      v: 20,
      uSpan: 100,
      vSpan: 200,
      w: 30,
      wSpan: 300,
      texture: 'medium-wood',
      name: 'Test Block',
    });

    expect(part.x).toBe(10);
    expect(part.y).toBe(20);
    expect(part.z).toBe(30);
    expect(part.width).toBe(100);
    expect(part.height).toBe(200);
    expect(part.depth).toBe(300);

    expect(getPartBounds2D(part, 'front')).toEqual({
      u: 10,
      v: 20,
      uSpan: 100,
      vSpan: 200,
      w: 30,
      wSpan: 300,
    });
    expect(getPartBounds2D(part, 'side')).toEqual({
      u: 30,
      v: 20,
      uSpan: 300,
      vSpan: 200,
      w: 10,
      wSpan: 100,
    });
    expect(getPartBounds2D(part, 'top')).toEqual({
      u: 10,
      v: 30,
      uSpan: 100,
      vSpan: 300,
      w: 20,
      wSpan: 200,
    });

    // Update from side plane & verify span clamping >= 1
    const updatedSide = setPartBounds2D(part, 'side', {
      u: 50,
      uSpan: 0,
      vSpan: -10,
      wSpan: 0.2,
    });
    expect(updatedSide.z).toBe(50);
    expect(updatedSide.depth).toBe(1);
    expect(updatedSide.height).toBe(1);
    expect(updatedSide.width).toBe(1);

    // Update from top plane
    const updatedTop = setPartBounds2D(part, 'top', {
      u: 15,
      v: 45,
      uSpan: 120,
      vSpan: 80,
      w: 5,
      wSpan: 60,
    });
    expect(updatedTop).toMatchObject({
      x: 15,
      y: 5,
      z: 45,
      width: 120,
      height: 60,
      depth: 80,
    });
  });

  it('builds CCW outlines for box, wedge, trapezoid, cylinder, and custom polygons', () => {
    const wedge = createPresetShapePart({
      shapeKind: 'wedge',
      plane: 'front',
      u: 10,
      v: 20,
      uSpan: 80,
      vSpan: 60,
      w: 0,
      wSpan: 18,
      texture: 'light-wood',
    });
    const frontOutline = getPartWorldOutline2D(wedge, 'front');
    expect(frontOutline).toHaveLength(3);
    expect(polygonSignedArea2D(frontOutline)).toBeCloseTo(0.5 * 80 * 60, 4);

    // Orthogonal view of a front-extruded wedge is its 4-corner bounding rectangle
    const sideOutline = getPartWorldOutline2D(wedge, 'side');
    expect(sideOutline).toHaveLength(4);
    expect(polygonSignedArea2D(sideOutline)).toBeCloseTo(18 * 60, 4);

    const cyl = createPresetShapePart({
      shapeKind: 'cylinder',
      plane: 'top',
      u: 0,
      v: 0,
      uSpan: 40,
      vSpan: 40,
      w: 0,
      wSpan: 100,
      texture: 'dark-wood',
    });
    const topCyl = getPartWorldOutline2D(cyl, 'top', 24);
    expect(topCyl).toHaveLength(24);
    expect(polygonSignedArea2D(topCyl)).toBeGreaterThan(0);
    expect(getPartWorldOutline2D(cyl, 'front')).toHaveLength(4);

    // Custom polygon given in clockwise world coordinates normalizes to tight [0..1] CCW
    const poly = createPresetShapePart({
      shapeKind: 'polygon',
      plane: 'front',
      u: 0,
      v: 0,
      uSpan: 1,
      vSpan: 1,
      wSpan: 15,
      texture: 'streaky-grey',
      points: [
        { u: 50, v: 10 },
        { u: 50, v: 90 },
        { u: 150, v: 10 },
      ],
    });
    expect(poly.x).toBe(50);
    expect(poly.y).toBe(10);
    expect(poly.width).toBe(100);
    expect(poly.height).toBe(80);
    expect(polygonSignedArea2D(getPartWorldOutline2D(poly, 'front'))).toBeCloseTo(
      0.5 * 100 * 80,
      4
    );
  });

  it('hit-tests 2D points accurately and computes assembly bounds', () => {
    const wedge = createPresetShapePart({
      shapeKind: 'wedge',
      plane: 'front',
      u: 0,
      v: 0,
      uSpan: 100,
      vSpan: 100,
      w: 10,
      wSpan: 20,
      texture: 'medium-wood',
    });

    // Lower-left triangle: u + v <= 100
    expect(hitTestPart2D(wedge, 'front', { u: 25, v: 25 })).toBe(true);
    expect(hitTestPart2D(wedge, 'front', { u: 80, v: 80 })).toBe(false);
    expect(hitTestPart2D(wedge, 'side', { u: 20, v: 80 })).toBe(true);

    expect(computeAssemblyBounds([])).toBeNull();
    expect(computeAssemblyBounds([{ ...wedge, visible: false }])).toBeNull();

    const bounds = computeAssemblyBounds([wedge]);
    expect(bounds).toEqual({
      minX: 0,
      minY: 0,
      minZ: 10,
      maxX: 100,
      maxY: 100,
      maxZ: 30,
      width: 100,
      height: 100,
      depth: 20,
    });
  });

  it('normalizes world polygons, rejects degenerates, and simplifies AABB rectangles to box', () => {
    const base = createPresetShapePart({
      shapeKind: 'trapezoid',
      plane: 'front',
      u: 0,
      v: 0,
      uSpan: 100,
      vSpan: 50,
      wSpan: 20,
      texture: 'medium-wood',
    });

    expect(
      normalizeWorldPolygonToPart(base, 'front', [
        { u: 0, v: 0 },
        { u: 0.5, v: 0 },
        { u: 0, v: 10 },
      ])
    ).toBeNull();

    const simplifiedBox = normalizeWorldPolygonToPart(base, 'front', [
      { u: 10, v: 20 },
      { u: 10, v: 60 },
      { u: 90, v: 60 },
      { u: 90, v: 20 },
    ]);
    expect(simplifiedBox?.shape).toBe('box');
    expect(simplifiedBox?.points).toBeUndefined();
    expect(simplifiedBox).toMatchObject({
      x: 10,
      y: 20,
      width: 80,
      height: 40,
    });
  });
});

describe('craft & geometry operations', () => {
  it('duplicates parts with fresh IDs and offsets and drops elevated parts to floor', () => {
    const part = createPresetShapePart({
      shapeKind: 'box',
      plane: 'front',
      u: 10,
      v: 45,
      uSpan: 60,
      vSpan: 30,
      w: 5,
      wSpan: 18,
      texture: 'medium-wood',
      name: 'Shelf',
    });

    const [copy] = duplicateParts([part]);
    expect(copy.id).not.toBe(part.id);
    expect(copy.name).toBe('Shelf Copy');
    expect(copy.x).toBe(34);
    expect(copy.y).toBe(45);
    expect(copy.z).toBe(29);

    const dropped = dropPartsToFloor([
      part,
      { ...copy, y: 85 },
    ]);
    expect(dropped[0].y).toBe(0);
    expect(dropped[1].y).toBe(40);
  });

  it('splits boxes and polygons horizontally, vertically, and diagonally with kerf', () => {
    const board = createPresetShapePart({
      shapeKind: 'box',
      plane: 'front',
      u: 0,
      v: 0,
      uSpan: 200,
      vSpan: 100,
      w: 0,
      wSpan: 18,
      texture: 'medium-wood',
      name: 'Panel',
    });

    // Vertical split with 4mm kerf -> two clean boxes of width 98mm
    const vSplit = splitPartByLine2D(
      board,
      'front',
      { u: 100, v: -10 },
      { u: 100, v: 120 },
      4
    );
    expect(vSplit).toHaveLength(2);
    expect(vSplit[0].name).toBe('Panel A');
    expect(vSplit[1].name).toBe('Panel B');
    expect(vSplit[0].shape).toBe('box');
    expect(vSplit[1].shape).toBe('box');
    expect(vSplit[0].x).toBeCloseTo(0, 4);
    expect(vSplit[0].width).toBeCloseTo(98, 4);
    expect(vSplit[1].x).toBeCloseTo(102, 4);
    expect(vSplit[1].width).toBeCloseTo(98, 4);

    // Horizontal split
    const hSplit = splitPartByLine2D(
      board,
      'front',
      { u: -10, v: 40 },
      { u: 210, v: 40 },
      0
    );
    expect(hSplit).toHaveLength(2);
    expect(hSplit[0].height).toBeCloseTo(40, 4);
    expect(hSplit[1].y).toBeCloseTo(40, 4);
    expect(hSplit[1].height).toBeCloseTo(60, 4);

    // Diagonal miter cut across box -> two right-triangle polygons summing to box area
    const diagSplit = splitPartByLine2D(
      board,
      'front',
      { u: 0, v: 0 },
      { u: 200, v: 100 },
      0
    );
    expect(diagSplit).toHaveLength(2);
    expect(diagSplit[0].shape).toBe('polygon');
    expect(diagSplit[1].shape).toBe('polygon');
    const areaA = polygonSignedArea2D(getPartWorldOutline2D(diagSplit[0], 'front'));
    const areaB = polygonSignedArea2D(getPartWorldOutline2D(diagSplit[1], 'front'));
    expect(areaA).toBeGreaterThan(0);
    expect(areaB).toBeGreaterThan(0);
    expect(areaA + areaB).toBeCloseTo(200 * 100, 3);

    // Orthogonal split of a front-extruded cylinder viewed from side:
    // vertical cut splits depth cleanly while preserving cylinder shape; diagonal cut is rejected.
    const dowel = createPresetShapePart({
      shapeKind: 'cylinder',
      plane: 'front',
      u: 0,
      v: 0,
      uSpan: 30,
      vSpan: 30,
      w: 0,
      wSpan: 120,
      texture: 'dark-wood',
      name: 'Dowel',
    });
    const rejectedAngled = splitPartByLine2D(
      dowel,
      'side',
      { u: 0, v: 0 },
      { u: 120, v: 30 }
    );
    expect(rejectedAngled).toHaveLength(1);

    const orthoSplit = splitPartByLine2D(
      dowel,
      'side',
      { u: 50, v: -10 },
      { u: 50, v: 40 }
    );
    expect(orthoSplit).toHaveLength(2);
    expect(orthoSplit[0].shape).toBe('cylinder');
    expect(orthoSplit[1].shape).toBe('cylinder');
    expect(orthoSplit[0].depth).toBeCloseTo(50, 4);
    expect(orthoSplit[1].depth).toBeCloseTo(70, 4);
  });

  it('slices a part into equal horizontal or vertical slices with gapMm', () => {
    const block = createPresetShapePart({
      shapeKind: 'box',
      plane: 'front',
      u: 10,
      v: 0,
      uSpan: 126,
      vSpan: 90,
      w: 0,
      wSpan: 20,
      texture: 'light-wood',
      name: 'Slat',
    });

    // 4 vertical columns across 126mm with 2mm gaps -> (126 - 6) / 4 = 30mm each
    const cols = splitPartEqualSlices(block, 'front', 'vertical', 4, 2);
    expect(cols).toHaveLength(4);
    cols.forEach((col, i) => {
      expect(col.name).toBe(`Slat ${i + 1}`);
      expect(col.width).toBeCloseTo(30, 4);
      expect(col.x).toBeCloseTo(10 + i * 32, 4);
    });

    // 3 horizontal stacked rows across 90mm with 0 gap -> 30mm each
    const rows = splitPartEqualSlices(block, 'front', 'horizontal', 3, 0);
    expect(rows).toHaveLength(3);
    rows.forEach((row, i) => {
      expect(row.height).toBeCloseTo(30, 4);
      expect(row.y).toBeCloseTo(i * 30, 4);
    });
  });

  it('hollows a solid massing lump into exact non-overlapping carcass panels', () => {
    const lump = createPresetShapePart({
      shapeKind: 'box',
      plane: 'front',
      u: 10,
      v: 0,
      uSpan: 400,
      vSpan: 600,
      w: 20,
      wSpan: 300,
      texture: 'medium-wood',
      name: 'Cabinet Lump',
    });

    const T = 18;
    const panels = hollowLumpIntoPanels(lump, {
      boardThicknessMm: T,
      includeTop: true,
      includeBottom: true,
      includeLeft: true,
      includeRight: true,
      includeBack: true,
    });

    expect(panels).toHaveLength(5);
    const names = panels.map((p) => p.name);
    expect(names).toEqual([
      'Bottom Board',
      'Top Board',
      'Left Side',
      'Right Side',
      'Back Panel',
    ]);

    // Pairwise 3D overlap must be strictly zero
    for (let i = 0; i < panels.length; i++) {
      for (let j = i + 1; j < panels.length; j++) {
        expect(boxesOverlap3D(panels[i], panels[j])).toBe(false);
      }
    }

    // Outer bounds match original lump exactly
    expect(computeAssemblyBounds(panels)).toEqual({
      minX: 10,
      minY: 0,
      minZ: 20,
      maxX: 410,
      maxY: 600,
      maxZ: 320,
      width: 400,
      height: 600,
      depth: 300,
    });

    // Sum of panel volumes + interior open cavity volume === original solid lump volume!
    const panelVolume = panels.reduce(
      (acc, p) => acc + p.width * p.height * p.depth,
      0
    );
    const cavityVolume = (400 - 2 * T) * (600 - 2 * T) * (300 - T);
    expect(panelVolume + cavityVolume).toBe(400 * 600 * 300);

    // Thin block clamps safely without overlapping
    const thinLump = createPresetShapePart({
      shapeKind: 'box',
      plane: 'front',
      u: 0,
      v: 0,
      uSpan: 10,
      vSpan: 10,
      w: 0,
      wSpan: 10,
      texture: 'medium-wood',
    });
    const thinPanels = hollowLumpIntoPanels(thinLump, {
      boardThicknessMm: 25,
      includeBack: true,
    });
    for (let i = 0; i < thinPanels.length; i++) {
      for (let j = i + 1; j < thinPanels.length; j++) {
        expect(boxesOverlap3D(thinPanels[i], thinPanels[j])).toBe(false);
      }
    }
  });

  it('reflects and mirror-copies parts across planes while preserving CCW winding', () => {
    const leftSlope = createPresetShapePart({
      shapeKind: 'wedge',
      plane: 'front',
      u: 20,
      v: 100,
      uSpan: 80,
      vSpan: 50,
      w: 0,
      wSpan: 150,
      texture: 'streaky-white',
      name: 'Left Roof Wing',
    });

    // Reflect horizontally in 'top' plane (flips world X, which is ALSO 'u' in 'front'!)
    const [reflectedInTop] = reflectPartsInPlane([leftSlope], 'top', 'horizontal');
    const outline = getPartWorldOutline2D(reflectedInTop, 'front');
    expect(polygonSignedArea2D(outline)).toBeCloseTo(0.5 * 80 * 50, 4);
    // Original wedge had vertical leg at u=20; reflected has vertical leg at u=100
    expect(hitTestPart2D(reflectedInTop, 'front', { u: 95, v: 140 })).toBe(true);
    expect(hitTestPart2D(reflectedInTop, 'front', { u: 25, v: 140 })).toBe(false);

    // Mirror copy right with 10mm gap
    const [mirroredRight] = mirrorCopyPartsInPlane(
      [leftSlope],
      'front',
      'right',
      10
    );
    expect(mirroredRight.id).not.toBe(leftSlope.id);
    expect(mirroredRight.name).toBe('Right Roof Wing');
    expect(mirroredRight.x).toBe(110);
    expect(mirroredRight.width).toBe(80);
    expect(
      polygonSignedArea2D(getPartWorldOutline2D(mirroredRight, 'front'))
    ).toBeCloseTo(0.5 * 80 * 50, 4);
  });

  it('rotates parts 90 degrees clockwise and counter-clockwise in plane', () => {
    const wedge = createPresetShapePart({
      shapeKind: 'wedge',
      plane: 'front',
      u: 10,
      v: 20,
      uSpan: 100,
      vSpan: 40,
      w: 0,
      wSpan: 18,
      texture: 'medium-wood',
    });

    const [cw] = rotateParts90InPlane([wedge], 'front', true);
    expect(cw.width).toBe(40);
    expect(cw.height).toBe(100);
    // Center (60, 40) stays invariant!
    expect(cw.x + cw.width * 0.5).toBeCloseTo(60, 5);
    expect(cw.y + cw.height * 0.5).toBeCloseTo(40, 5);
    expect(polygonSignedArea2D(getPartWorldOutline2D(cw, 'front'))).toBeCloseTo(
      0.5 * 100 * 40,
      4
    );

    // Rotating CCW back restores exact world vertices
    const [back] = rotateParts90InPlane([cw], 'front', false);
    expect(back.x).toBeCloseTo(10, 5);
    expect(back.y).toBeCloseTo(20, 5);
    expect(back.width).toBeCloseTo(100, 5);
    expect(back.height).toBeCloseTo(40, 5);
    const origPts = getPartWorldOutline2D(wedge, 'front');
    const backPts = getPartWorldOutline2D(back, 'front');
    origPts.forEach((pt, idx) => {
      expect(backPts[idx].u).toBeCloseTo(pt.u, 5);
      expect(backPts[idx].v).toBeCloseTo(pt.v, 5);
    });
  });
});

describe('starter templates', () => {
  it('provides all 5 starter templates with valid stages, CCW polygons, and clean joinery', () => {
    expect(STARTER_TEMPLATES.map((t) => t.id)).toEqual([
      'birdhouse-stages',
      'bookshelf-stages',
      'step-stool',
      'monochrome-table',
      'blank-workbench',
    ]);

    const defaultProj = createDefaultProject();
    expect(defaultProj.stages).toHaveLength(2);
    expect(defaultProj.activeStageId).toBe(defaultProj.stages[1].id);

    for (const tpl of STARTER_TEMPLATES) {
      const project = tpl.createProject();
      expect(project.version).toBe(1);
      expect(project.stages.length).toBeGreaterThanOrEqual(1);
      const activeStage = project.stages.find(
        (s) => s.id === project.activeStageId
      );
      expect(activeStage).toBeDefined();

      if (tpl.id === 'blank-workbench') {
        expect(activeStage!.parts).toHaveLength(0);
      } else {
        expect(activeStage!.parts.length).toBeGreaterThan(0);
      }

      for (const stage of project.stages) {
        for (const part of stage.parts) {
          expect(part.width).toBeGreaterThanOrEqual(1);
          expect(part.height).toBeGreaterThanOrEqual(1);
          expect(part.depth).toBeGreaterThanOrEqual(1);
          if (part.shape === 'polygon') {
            expect(part.points && part.points.length >= 3).toBe(true);
            const area = polygonSignedArea2D(
              getPartWorldOutline2D(part, part.extrudePlane)
            );
            expect(area).toBeGreaterThan(0);
          }
        }

        // Verify box parts in every stage never sloppily overlap each other in 3D
        const boxParts = stage.parts.filter((p) => p.shape === 'box');
        for (let i = 0; i < boxParts.length; i++) {
          for (let j = i + 1; j < boxParts.length; j++) {
            expect(boxesOverlap3D(boxParts[i], boxParts[j])).toBe(false);
          }
        }
      }
    }
  });
});
