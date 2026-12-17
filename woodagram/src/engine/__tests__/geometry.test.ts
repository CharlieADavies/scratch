import { describe, expect, it } from 'vitest';
import {
  STARTER_TEMPLATES,
  alignPartsInPlane,
  buildWorldPolygonPartWithHoles,
  computeAssemblyBounds,
  computeNearestNeighborGaps2D,
  createCapsulePolygon2D,
  createCirclePolygon2D,
  createDefaultProject,
  createId,
  createPresetShapePart,
  createRectPolygon2D,
  cutPartWithPolygon2D,
  distributePartsInPlane,
  dropPartsToFloor,
  duplicateParts,
  formatLength,
  getPartBounds2D,
  getPartSvgPath2D,
  getPartWorldHoles2D,
  getPartWorldOutline2D,
  hitTestPart2D,
  hollowLumpIntoPanels,
  linearArrayParts,
  mirrorCopyPartsInPlane,
  mmToUnit,
  modifyAllPartCorners2D,
  modifyPartCorner2D,
  normalizeWorldPolygonToPart,
  parseLengthInput,
  polygonSignedArea2D,
  reflectPartsInPlane,
  rotateParts90InPlane,
  setPartBounds2D,
  snapPartsInThirdAxis,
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
            const worldHoles = getPartWorldHoles2D(part, part.extrudePlane);
            for (const holeRing of worldHoles) {
              expect(holeRing.length).toBeGreaterThanOrEqual(3);
              // Hole rings must have clockwise winding (< 0 signed area)
              expect(polygonSignedArea2D(holeRing)).toBeLessThan(0);
            }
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

    // Verify Birdhouse Stage 2 has single Front Wall with real Ø 36mm 32-pt entrance hole
    const birdhouseStage2 = defaultProj.stages[1];
    expect(birdhouseStage2.name).toBe('2. Cut Boards');
    const frontWall = birdhouseStage2.parts.find((p) => p.name === 'Front Wall');
    const backWall = birdhouseStage2.parts.find((p) => p.name === 'Back Wall');
    expect(frontWall).toBeDefined();
    expect(backWall).toBeDefined();
    expect(frontWall!.holes).toHaveLength(1);
    expect(frontWall!.holes![0]).toHaveLength(32);
    // Clicking right through the Ø 36mm entrance hole at (100, 140) misses Front Wall and hits Back Wall!
    expect(hitTestPart2D(frontWall!, 'front', { u: 100, v: 140 })).toBe(false);
    expect(hitTestPart2D(frontWall!, 'front', { u: 60, v: 140 })).toBe(true);
    expect(hitTestPart2D(backWall!, 'front', { u: 100, v: 140 })).toBe(true);

    // Verify Step Stool side boards have real semicircular floor arch cutouts
    const stoolTpl = STARTER_TEMPLATES.find((t) => t.id === 'step-stool')!;
    const stoolProj = stoolTpl.createProject();
    const leftSide = stoolProj.stages[0].parts.find(
      (p) => p.name === 'Left Side Board'
    );
    expect(leftSide).toBeDefined();
    // Point under the bottom arch (Z=190, Y=40) is cut out; front & rear feet hit solid wood
    expect(hitTestPart2D(leftSide!, 'side', { u: 190, v: 40 })).toBe(false);
    expect(hitTestPart2D(leftSide!, 'side', { u: 50, v: 20 })).toBe(true);
    expect(hitTestPart2D(leftSide!, 'side', { u: 330, v: 20 })).toBe(true);
  });
});

describe('subtractive 2D cutting & hole operations', () => {
  it('drills circular holes, builds compound SVG paths, and allows hit-testing through holes', () => {
    const board = createPresetShapePart({
      shapeKind: 'box',
      plane: 'front',
      u: 0,
      v: 0,
      uSpan: 200,
      vSpan: 120,
      w: 0,
      wSpan: 18,
      texture: 'light-wood',
      name: 'Face Board',
    });

    const drillCircle = createCirclePolygon2D(100, 60, 20, 32);
    expect(drillCircle).toHaveLength(32);
    expect(polygonSignedArea2D(drillCircle)).toBeGreaterThan(0);

    const cutResult = cutPartWithPolygon2D(board, 'front', drillCircle);
    expect(cutResult).toHaveLength(1);
    const drilled = cutResult[0];
    // Single resulting piece preserves ID and name for smooth selection
    expect(drilled.id).toBe(board.id);
    expect(drilled.name).toBe('Face Board');
    expect(drilled.shape).toBe('polygon');
    expect(drilled.extrudePlane).toBe('front');
    expect(drilled.holes).toHaveLength(1);
    expect(drilled.holes![0]).toHaveLength(32);

    // World holes appear in extrudePlane and return [] in orthogonal planes
    const frontHoles = getPartWorldHoles2D(drilled, 'front');
    expect(frontHoles).toHaveLength(1);
    expect(polygonSignedArea2D(frontHoles[0])).toBeLessThan(0);
    expect(getPartWorldHoles2D(drilled, 'side')).toEqual([]);
    expect(getPartWorldHoles2D(drilled, 'top')).toEqual([]);

    // Compound SVG path has 2 closed subpaths (M ... Z M ... Z) in front view, 1 in side view
    const svgPathFront = getPartSvgPath2D(drilled, 'front', (u, v) => ({
      x: u,
      y: -v,
    }));
    expect((svgPathFront.match(/Z/g) ?? []).length).toBe(2);
    const svgPathSide = getPartSvgPath2D(drilled, 'side');
    expect((svgPathSide.match(/Z/g) ?? []).length).toBe(1);

    // Hit-test hits solid wood around the hole, misses strictly inside the hole
    expect(hitTestPart2D(drilled, 'front', { u: 100, v: 60 })).toBe(false);
    expect(hitTestPart2D(drilled, 'front', { u: 110, v: 65 })).toBe(false);
    expect(hitTestPart2D(drilled, 'front', { u: 30, v: 60 })).toBe(true);
    // Rim of hole is boundary of wood -> still hits
    expect(hitTestPart2D(drilled, 'front', { u: 120, v: 60 })).toBe(true);

    // Non-intersecting cut (outside bounds or inside the existing hole!) returns original part untouched
    const missedOutside = cutPartWithPolygon2D(
      drilled,
      'front',
      createRectPolygon2D(300, 300, 40, 40)
    );
    expect(missedOutside).toHaveLength(1);
    expect(missedOutside[0]).toBe(drilled);

    const missedInsideHole = cutPartWithPolygon2D(
      drilled,
      'front',
      createCirclePolygon2D(100, 60, 8, 16)
    );
    expect(missedInsideHole).toHaveLength(1);
    expect(missedInsideHole[0]).toBe(drilled);
  });

  it('carves corner notches, trims full edges back to boxes, severs boards into A/B pieces, and removes wholly cut parts', () => {
    const panel = createPresetShapePart({
      shapeKind: 'box',
      plane: 'front',
      u: 10,
      v: 20,
      uSpan: 200,
      vSpan: 100,
      w: 0,
      wSpan: 18,
      texture: 'medium-wood',
      name: 'Carcass Side',
    });

    // 1. Corner notch (50x40 cut out of top-right corner) -> 6-vertex L-polygon, 0 interior holes
    const notchedRes = cutPartWithPolygon2D(
      panel,
      'front',
      createRectPolygon2D(160, 80, 60, 50)
    );
    expect(notchedRes).toHaveLength(1);
    expect(notchedRes[0].id).toBe(panel.id);
    expect(notchedRes[0].shape).toBe('polygon');
    expect(notchedRes[0].points).toHaveLength(6);
    expect(notchedRes[0].holes).toBeUndefined();
    expect(
      polygonSignedArea2D(getPartWorldOutline2D(notchedRes[0], 'front'))
    ).toBeCloseTo(200 * 100 - 50 * 40, 3);

    // 2. Clean rectangular trim across full width -> simplifies cleanly back to shape: 'box'!
    const trimmedRes = cutPartWithPolygon2D(
      panel,
      'front',
      createRectPolygon2D(0, 90, 250, 50)
    );
    expect(trimmedRes).toHaveLength(1);
    expect(trimmedRes[0].shape).toBe('box');
    expect(trimmedRes[0].height).toBeCloseTo(70, 4);
    expect(trimmedRes[0].y).toBeCloseTo(20, 4);

    // 3. Severing cut completely across height -> splits into two boxes 'Carcass Side A' and 'Carcass Side B'
    const severed = cutPartWithPolygon2D(
      panel,
      'front',
      createRectPolygon2D(90, 0, 40, 150)
    );
    expect(severed).toHaveLength(2);
    expect(severed[0].id).not.toBe(panel.id);
    expect(severed[1].id).not.toBe(panel.id);
    expect(severed[0].name).toBe('Carcass Side A');
    expect(severed[1].name).toBe('Carcass Side B');
    expect(severed[0].shape).toBe('box');
    expect(severed[1].shape).toBe('box');
    expect(severed[0].x).toBeCloseTo(10, 4);
    expect(severed[0].width).toBeCloseTo(80, 4);
    expect(severed[1].x).toBeCloseTo(130, 4);
    expect(severed[1].width).toBeCloseTo(80, 4);

    // 4. Cutter covering entire part -> returns []
    const obliterated = cutPartWithPolygon2D(
      panel,
      'front',
      createRectPolygon2D(0, 0, 300, 200)
    );
    expect(obliterated).toEqual([]);

    // 5. Orthogonal cylinder length cut in 'side' view preserves cylinder shape
    const dowel = createPresetShapePart({
      shapeKind: 'cylinder',
      plane: 'front',
      u: 0,
      v: 0,
      uSpan: 24,
      vSpan: 24,
      w: 0,
      wSpan: 100,
      texture: 'dark-wood',
      name: 'Peg',
    });
    const shortenedPeg = cutPartWithPolygon2D(
      dowel,
      'side',
      createRectPolygon2D(70, -10, 40, 50)
    );
    expect(shortenedPeg).toHaveLength(1);
    expect(shortenedPeg[0].shape).toBe('cylinder');
    expect(shortenedPeg[0].depth).toBeCloseTo(70, 4);
  });

  it('preserves drilled holes and handles multi-piece concave splits during splitPartByLine2D', () => {
    let board = createPresetShapePart({
      shapeKind: 'box',
      plane: 'front',
      u: 0,
      v: 0,
      uSpan: 200,
      vSpan: 100,
      w: 0,
      wSpan: 18,
      texture: 'medium-wood',
      name: 'Jig',
    });

    // Drill two holes at u=50 and u=150
    [board] = cutPartWithPolygon2D(
      board,
      'front',
      createCirclePolygon2D(50, 50, 15, 24)
    );
    [board] = cutPartWithPolygon2D(
      board,
      'front',
      createCirclePolygon2D(150, 50, 15, 24)
    );
    expect(board.holes).toHaveLength(2);

    // Saw vertically between the two holes at u=100 with 2mm kerf
    const halves = splitPartByLine2D(
      board,
      'front',
      { u: 100, v: -20 },
      { u: 100, v: 120 },
      2
    );
    expect(halves).toHaveLength(2);
    expect(halves[0].name).toBe('Jig A');
    expect(halves[1].name).toBe('Jig B');
    expect(halves[0].holes).toHaveLength(1);
    expect(halves[1].holes).toHaveLength(1);
    expect(hitTestPart2D(halves[0], 'front', { u: 50, v: 50 })).toBe(false);
    expect(hitTestPart2D(halves[1], 'front', { u: 150, v: 50 })).toBe(false);
    expect(hitTestPart2D(halves[0], 'front', { u: 20, v: 50 })).toBe(true);
    expect(hitTestPart2D(halves[1], 'front', { u: 180, v: 50 })).toBe(true);

    // Sawing right through the center of Jig A's hole at u=50 opens the hole into 2 semicircular edge notches
    const splitThroughHole = splitPartByLine2D(
      halves[0],
      'front',
      { u: 50, v: -10 },
      { u: 50, v: 120 },
      0
    );
    expect(splitThroughHole).toHaveLength(2);
    expect(splitThroughHole[0].holes).toBeUndefined();
    expect(splitThroughHole[1].holes).toBeUndefined();

    // Sawing horizontally across a U-shaped arch legs yields 3 separate pieces (2 feet + 1 upper arch)
    const [archBoard] = cutPartWithPolygon2D(
      createPresetShapePart({
        shapeKind: 'box',
        plane: 'front',
        u: 0,
        v: 0,
        uSpan: 200,
        vSpan: 120,
        w: 0,
        wSpan: 18,
        texture: 'light-wood',
        name: 'Arch',
      }),
      'front',
      createRectPolygon2D(50, -10, 100, 80)
    );
    const threePieces = splitPartByLine2D(
      archBoard,
      'front',
      { u: -10, v: 35 },
      { u: 210, v: 35 },
      0
    );
    expect(threePieces).toHaveLength(3);
    expect(threePieces.map((p) => p.name)).toEqual([
      'Arch A',
      'Arch B',
      'Arch C',
    ]);
  });

  it('clones, reflects, mirror-copies, and rotates holes while preserving CW hole winding', () => {
    const base = createPresetShapePart({
      shapeKind: 'box',
      plane: 'front',
      u: 0,
      v: 0,
      uSpan: 120,
      vSpan: 80,
      w: 0,
      wSpan: 18,
      texture: 'medium-wood',
      name: 'Left Bracket',
    });
    // Drill an off-center hole at (u=30, v=25)
    const [holed] = cutPartWithPolygon2D(
      base,
      'front',
      createCirclePolygon2D(30, 25, 10, 20)
    );
    expect(holed.holes).toHaveLength(1);

    // Duplicate deep-clones holes
    const [dup] = duplicateParts([holed], { x: 10, y: 5, z: 0 });
    expect(dup.holes).toHaveLength(1);
    expect(dup.holes![0]).not.toBe(holed.holes![0]);
    expect(hitTestPart2D(dup, 'front', { u: 40, v: 30 })).toBe(false);

    // Reflect horizontally in front plane moves hole from u=30 to u=90 and preserves CW hole winding
    const [reflected] = reflectPartsInPlane([holed], 'front', 'horizontal');
    expect(hitTestPart2D(reflected, 'front', { u: 90, v: 25 })).toBe(false);
    expect(hitTestPart2D(reflected, 'front', { u: 30, v: 25 })).toBe(true);
    const reflectedHoleWorld = getPartWorldHoles2D(reflected, 'front')[0];
    expect(polygonSignedArea2D(reflectedHoleWorld)).toBeLessThan(0);

    // Mirror copy right creates Right Bracket at x=120..240 with hole at u=120+90=210
    const [mirrored] = mirrorCopyPartsInPlane([holed], 'front', 'right', 0);
    expect(mirrored.name).toBe('Right Bracket');
    expect(hitTestPart2D(mirrored, 'front', { u: 210, v: 25 })).toBe(false);
    expect(
      polygonSignedArea2D(getPartWorldHoles2D(mirrored, 'front')[0])
    ).toBeLessThan(0);

    // Rotate 90° CW and back 90° CCW preserves hole position and CW winding
    const [rotCw] = rotateParts90InPlane([holed], 'front', true);
    expect(rotCw.width).toBe(80);
    expect(rotCw.height).toBe(120);
    expect(
      polygonSignedArea2D(getPartWorldHoles2D(rotCw, 'front')[0])
    ).toBeLessThan(0);

    const [rotBack] = rotateParts90InPlane([rotCw], 'front', false);
    expect(hitTestPart2D(rotBack, 'front', { u: 30, v: 25 })).toBe(false);
    expect(hitTestPart2D(rotBack, 'front', { u: 60, v: 40 })).toBe(true);

    // buildWorldPolygonPartWithHoles rejects near-zero net-area shells (netArea < 2)
    const outer = createRectPolygon2D(0, 0, 20, 20);
    const hugeHole = createRectPolygon2D(0.02, 0.02, 19.96, 19.96);
    expect(
      buildWorldPolygonPartWithHoles(base, 'front', outer, [hugeHole])
    ).toBeNull();
  });

  it('evaluates craft arithmetic expressions and fractional inches in parseLengthInput', () => {
    expect(parseLengthInput('400 - 18*2', 'mm')).toBeCloseTo(364, 5);
    expect(parseLengthInput('(600 - 54) / 3', 'mm')).toBeCloseTo(182, 5);
    expect(parseLengthInput('24cm + 15mm', 'mm')).toBeCloseTo(255, 5);
    expect(parseLengthInput('3/4"', 'mm')).toBeCloseTo(19.05, 5);
    expect(parseLengthInput('1 1/2', 'in')).toBeCloseTo(38.1, 5);
    expect(parseLengthInput('10 / 0', 'mm')).toBeNull();
  });

  it('supports gable and arch presets, capsule slots, corner fillets/chamfers, align/distribute, array, 3rd-axis snap, and neighbor gaps', () => {
    const gable = createPresetShapePart({
      shapeKind: 'gable',
      plane: 'front',
      u: 0,
      v: 0,
      uSpan: 160,
      vSpan: 200,
      w: 0,
      wSpan: 18,
      texture: 'light-wood',
    });
    expect(gable.shape).toBe('polygon');
    expect(gable.points).toHaveLength(5);

    const arch = createPresetShapePart({
      shapeKind: 'arch',
      plane: 'front',
      u: 0,
      v: 0,
      uSpan: 140,
      vSpan: 180,
      w: 0,
      wSpan: 18,
      texture: 'medium-wood',
    });
    expect(arch.shape).toBe('polygon');
    expect(arch.points!.length).toBeGreaterThan(15);

    // Capsule carry-handle slot cutout inside arch board
    const slot = createCapsulePolygon2D({ u: 45, v: 130 }, { u: 95, v: 130 }, 10);
    const [slottedArch] = cutPartWithPolygon2D(arch, 'front', slot);
    expect(slottedArch.holes).toHaveLength(1);
    expect(hitTestPart2D(slottedArch, 'front', { u: 70, v: 130 })).toBe(false);

    // Corner fillet & chamfer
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
    });
    const chamferedOne = modifyPartCorner2D(board, 'front', { u: 198, v: 98 }, {
      mode: 'chamfer',
      radiusMm: 20,
    });
    expect(chamferedOne.shape).toBe('polygon');
    expect(chamferedOne.points).toHaveLength(5);

    const filletedAll = modifyAllPartCorners2D(board, 'front', {
      mode: 'fillet',
      radiusMm: 15,
      arcSegments: 8,
    });
    expect(filletedAll.shape).toBe('polygon');
    expect(filletedAll.points!.length).toBeGreaterThan(20);
    expect(
      polygonSignedArea2D(getPartWorldOutline2D(filletedAll, 'front'))
    ).toBeLessThan(200 * 100);

    // Align, distribute, linear array, 3rd-axis snap, and neighbor gap measurements
    const shelfA = createPresetShapePart({
      shapeKind: 'box',
      plane: 'front',
      u: 20,
      v: 0,
      uSpan: 300,
      vSpan: 18,
      w: 0,
      wSpan: 240,
      texture: 'light-wood',
      name: 'Bottom Shelf',
    });
    const shelfB = createPresetShapePart({
      shapeKind: 'box',
      plane: 'front',
      u: 45,
      v: 90,
      uSpan: 300,
      vSpan: 18,
      w: 0,
      wSpan: 200,
      texture: 'light-wood',
      name: 'Mid Shelf',
    });
    const shelfC = createPresetShapePart({
      shapeKind: 'box',
      plane: 'front',
      u: 10,
      v: 400,
      uSpan: 300,
      vSpan: 18,
      w: 0,
      wSpan: 240,
      texture: 'light-wood',
      name: 'Top Shelf',
    });

    const aligned = alignPartsInPlane([shelfA, shelfB, shelfC], 'front', 'left');
    expect(aligned.every((p) => p.x === 10)).toBe(true);

    const distributed = distributePartsInPlane(aligned, 'front', 'vertical');
    // Total height 0..418 = 418; 3 * 18 = 54; clear gap = (418 - 54) / 2 = 182 => mid shelf y = 18 + 182 = 200
    const midAfter = distributed.find((p) => p.id === shelfB.id)!;
    expect(midAfter.y).toBeCloseTo(200, 4);

    // Neighbor gaps from midAfter (y=200..218) to Bottom Shelf (y=0..18) and Top Shelf (y=400..418)
    const gaps = computeNearestNeighborGaps2D(
      { minU: 10, maxU: 310, minV: 200, maxV: 218 },
      [distributed[0], distributed[2]],
      'front'
    );
    expect(gaps.find((g) => g.direction === 'down')?.gapMm).toBeCloseTo(182, 4);
    expect(gaps.find((g) => g.direction === 'up')?.gapMm).toBeCloseTo(182, 4);

    // 3rd-axis snap: snap 15mm back panel flush to far back (z = 240 - 15 = 225)
    const backBoard = createPresetShapePart({
      shapeKind: 'box',
      plane: 'front',
      u: 10,
      v: 0,
      uSpan: 300,
      vSpan: 418,
      w: 0,
      wSpan: 15,
      texture: 'dark-wood',
      name: 'Back Panel',
    });
    const [snappedFar] = snapPartsInThirdAxis(
      [backBoard],
      [...distributed, backBoard],
      'front',
      'far'
    );
    expect(snappedFar.z).toBeCloseTo(225, 4);

    // Linear array: 4 slats with 20mm clear gap along u
    const slat = createPresetShapePart({
      shapeKind: 'box',
      plane: 'front',
      u: 0,
      v: 0,
      uSpan: 40,
      vSpan: 200,
      w: 0,
      wSpan: 15,
      texture: 'medium-wood',
      name: 'Slat',
    });
    const slats = linearArrayParts([slat], 'front', {
      axis: 'u',
      count: 4,
      spacingMode: 'gap',
      amountMm: 20,
    });
    expect(slats).toHaveLength(4);
    expect(slats.map((s) => s.x)).toEqual([0, 60, 120, 180]);
  });

  it('preserves exact 3D rigid-body geometry when rotating notched/holed polygons and cylinders in ANY plane', () => {
    const planes: Array<'front' | 'side' | 'top'> = ['front', 'side', 'top'];

    // Helper: extract sorted 3D vertices of a polygon part's outer ring (at both extrusion faces)
    const extract3DOuterVertices = (part: WoodPart): Array<[number, number, number]> => {
      const b = getPartBounds2D(part, part.extrudePlane);
      const outline = getPartWorldOutline2D(part, part.extrudePlane);
      const verts: Array<[number, number, number]> = [];
      for (const w of [b.w, b.w + b.wSpan]) {
        for (const pt of outline) {
          if (part.extrudePlane === 'front') verts.push([pt.u, pt.v, w]);
          else if (part.extrudePlane === 'side') verts.push([w, pt.v, pt.u]);
          else verts.push([pt.u, w, pt.v]);
        }
      }
      return verts;
    };

    const rotate3DPointAroundCenter = (
      v: [number, number, number],
      c: [number, number, number],
      rotPlane: 'front' | 'side' | 'top',
      clockwise: boolean
    ): [number, number, number] => {
      const dx = v[0] - c[0];
      const dy = v[1] - c[1];
      const dz = v[2] - c[2];
      if (rotPlane === 'front') {
        // (u=x, v=y): CW (dx, dy) -> (dy, -dx)
        return clockwise
          ? [c[0] + dy, c[1] - dx, v[2]]
          : [c[0] - dy, c[1] + dx, v[2]];
      }
      if (rotPlane === 'side') {
        // (u=z, v=y): CW (dz, dy) -> (dy, -dz)
        return clockwise
          ? [v[0], c[1] - dz, c[2] + dy]
          : [v[0], c[1] + dz, c[2] - dy];
      }
      // top: (u=x, v=z): CW (dx, dz) -> (dz, -dx)
      return clockwise
        ? [c[0] + dz, v[1], c[2] - dx]
        : [c[0] - dz, v[1], c[2] + dx];
    };

    const sortVerts = (vs: Array<[number, number, number]>) =>
      [...vs].sort(
        (a, b) =>
          Math.round((a[0] - b[0]) * 100) ||
          Math.round((a[1] - b[1]) * 100) ||
          Math.round((a[2] - b[2]) * 100)
      );

    for (const startPlane of planes) {
      // Build an asymmetric notched + drilled-hole board in `startPlane`
      const base = createPresetShapePart({
        shapeKind: 'box',
        plane: startPlane,
        u: 20,
        v: 30,
        uSpan: 140,
        vSpan: 90,
        w: 10,
        wSpan: 18,
        texture: 'medium-wood',
        name: 'Notched Board',
      });
      // Carve an asymmetric top-right corner notch
      const [notched] = cutPartWithPolygon2D(
        base,
        startPlane,
        createRectPolygon2D(120, 85, 50, 50)
      );
      // Drill an off-center circular hole
      const [notchedAndHoled] = cutPartWithPolygon2D(
        notched,
        startPlane,
        createCirclePolygon2D(55, 60, 12, 16)
      );
      expect(notchedAndHoled.extrudePlane).toBe(startPlane);
      expect(notchedAndHoled.holes).toHaveLength(1);

      const origCenter: [number, number, number] = [
        notchedAndHoled.x + notchedAndHoled.width * 0.5,
        notchedAndHoled.y + notchedAndHoled.height * 0.5,
        notchedAndHoled.z + notchedAndHoled.depth * 0.5,
      ];
      const origVerts = extract3DOuterVertices(notchedAndHoled);

      for (const rotPlane of planes) {
        for (const clockwise of [true, false]) {
          const [rotated] = rotateParts90InPlane(
            [notchedAndHoled],
            rotPlane,
            clockwise
          );

          // 1) Winding invariants preserved (outer CCW > 0, hole CW < 0)
          expect(polygonSignedArea2D(rotated.points!)).toBeGreaterThan(0);
          expect(rotated.holes).toHaveLength(1);
          expect(polygonSignedArea2D(rotated.holes![0])).toBeLessThan(0);

          // 2) Exact 3D rigid-body vertex set matches analytical 3D rotation
          const expectedVerts = sortVerts(
            origVerts.map((v) =>
              rotate3DPointAroundCenter(v, origCenter, rotPlane, clockwise)
            )
          );
          const actualVerts = sortVerts(extract3DOuterVertices(rotated));
          expect(actualVerts).toHaveLength(expectedVerts.length);
          for (let i = 0; i < expectedVerts.length; i++) {
            expect(actualVerts[i][0]).toBeCloseTo(expectedVerts[i][0], 3);
            expect(actualVerts[i][1]).toBeCloseTo(expectedVerts[i][1], 3);
            expect(actualVerts[i][2]).toBeCloseTo(expectedVerts[i][2], 3);
          }

          // 3) 4x 90° rotations return exact original extrudePlane & dimensions
          let curr = notchedAndHoled;
          for (let k = 0; k < 4; k++) {
            [curr] = rotateParts90InPlane([curr], rotPlane, clockwise);
          }
          expect(curr.extrudePlane).toBe(startPlane);
          expect(curr.width).toBeCloseTo(notchedAndHoled.width, 4);
          expect(curr.height).toBeCloseTo(notchedAndHoled.height, 4);
          expect(curr.depth).toBeCloseTo(notchedAndHoled.depth, 4);
        }
      }
    }

    // Cylinder dowel extruded along Z ('front') rotated 90° in Top view becomes extruded along X ('side')
    const dowel = createPresetShapePart({
      shapeKind: 'cylinder',
      plane: 'front',
      u: 0,
      v: 0,
      uSpan: 16,
      vSpan: 16,
      w: 0,
      wSpan: 120,
      texture: 'dark-wood',
      name: 'Perch Dowel',
    });
    const [dowelSide] = rotateParts90InPlane([dowel], 'top', true);
    expect(dowelSide.extrudePlane).toBe('side');
    expect(dowelSide.width).toBe(120);
    expect(dowelSide.height).toBe(16);
    expect(dowelSide.depth).toBe(16);
  });
});
