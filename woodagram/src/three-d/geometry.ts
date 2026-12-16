import { Mesh, Scene, VertexData } from '@babylonjs/core';
import earcut from 'earcut';
import type { PlaneId, Point2D, WoodPart } from '../types/project';

/** Millimeters per full 512x512 stylized cartoon woodgrain texture repeat */
const GRAIN_TILE_MM = 280;
/** Segments for smooth dowel / cylinder ellipse profiles (divisible by 4 so cardinal bounds are exact) */
const CYLINDER_SEGMENTS = 48;
/** Cosine of 25°: adjacent wall facets turning < 25° shade smoothly without vertical ink stripes */
export const SMOOTH_CURVE_COS_THRESHOLD = Math.cos((25 * Math.PI) / 180);

interface Vec3 {
  x: number;
  y: number;
  z: number;
}

interface PlaneBasis {
  uExt: number;
  vExt: number;
  wExt: number;
  eU: Vec3;
  eV: Vec3;
  eW: Vec3;
}

const BOX_PROFILE: Point2D[] = [
  { u: 0, v: 0 },
  { u: 1, v: 0 },
  { u: 1, v: 1 },
  { u: 0, v: 1 },
];

function getPlaneBasis(
  plane: PlaneId,
  width: number,
  height: number,
  depth: number
): PlaneBasis {
  switch (plane) {
    case 'front':
      return {
        uExt: width,
        vExt: height,
        wExt: depth,
        eU: { x: 1, y: 0, z: 0 },
        eV: { x: 0, y: 1, z: 0 },
        eW: { x: 0, y: 0, z: 1 },
      };
    case 'side':
      return {
        uExt: depth,
        vExt: height,
        wExt: width,
        eU: { x: 0, y: 0, z: 1 },
        eV: { x: 0, y: 1, z: 0 },
        eW: { x: 1, y: 0, z: 0 },
      };
    case 'top':
      return {
        uExt: width,
        vExt: depth,
        wExt: height,
        eU: { x: 1, y: 0, z: 0 },
        eV: { x: 0, y: 0, z: 1 },
        eW: { x: 0, y: 1, z: 0 },
      };
  }
}

function hashPartUvOffset(id: string): { uOff: number; vOff: number } {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  const uOff = (h % 997) / 997;
  const vOff = ((h >>> 10) % 991) / 991;
  return { uOff, vOff };
}

function normalizeVec3(x: number, y: number, z: number): Vec3 {
  const len = Math.hypot(x, y, z);
  if (len < 1e-9) {
    return { x: 0, y: 1, z: 0 };
  }
  return { x: x / len, y: y / len, z: z / len };
}

function dot3(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function cross3(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

/**
 * Computes a tangent pair (grainAxis, crossAxis) on a face with outward normal `normal`,
 * aligning texture U (`grainAxis`) along the longest physical dimension of the wood part.
 */
function getFaceUvAxes(
  normal: Vec3,
  width: number,
  height: number,
  depth: number
): { tU: Vec3; tV: Vec3 } {
  const axes: { dir: Vec3; len: number }[] = [
    { dir: { x: 1, y: 0, z: 0 }, len: width },
    { dir: { x: 0, y: 1, z: 0 }, len: height },
    { dir: { x: 0, y: 0, z: 1 }, len: depth },
  ];
  axes.sort((a, b) => b.len - a.len);

  for (const candidate of axes) {
    const nDot = dot3(candidate.dir, normal);
    const px = candidate.dir.x - normal.x * nDot;
    const py = candidate.dir.y - normal.y * nDot;
    const pz = candidate.dir.z - normal.z * nDot;
    const pLen = Math.hypot(px, py, pz);
    if (pLen > 0.25) {
      const tU = { x: px / pLen, y: py / pLen, z: pz / pLen };
      const rawV = cross3(normal, tU);
      const tV = normalizeVec3(rawV.x, rawV.y, rawV.z);
      return { tU, tV };
    }
  }

  return { tU: { x: 1, y: 0, z: 0 }, tV: { x: 0, y: 1, z: 0 } };
}

/**
 * Cleans duplicate consecutive vertices and enforces target winding in (u, v) physical mm space:
 * - `'ccw'` (`signedArea > 0`) for outer solid rings
 * - `'cw'`  (`signedArea < 0`) for interior cutout hole rings
 * Returns `null` if the ring is degenerate (< 3 distinct points or near-zero area).
 */
function cleanRing(
  rawPoints: Point2D[],
  uExt: number,
  vExt: number,
  targetWinding: 'ccw' | 'cw'
): Point2D[] | null {
  const deduped: Point2D[] = [];
  for (const pt of rawPoints) {
    if (!Number.isFinite(pt.u) || !Number.isFinite(pt.v)) continue;
    const prev = deduped[deduped.length - 1];
    if (
      prev &&
      Math.hypot((pt.u - prev.u) * uExt, (pt.v - prev.v) * vExt) < 1e-4
    ) {
      continue;
    }
    deduped.push({ u: pt.u, v: pt.v });
  }

  while (deduped.length >= 2) {
    const first = deduped[0];
    const last = deduped[deduped.length - 1];
    if (Math.hypot((first.u - last.u) * uExt, (first.v - last.v) * vExt) < 1e-4) {
      deduped.pop();
    } else {
      break;
    }
  }

  if (deduped.length < 3) {
    return null;
  }

  // Signed 2x area in physical mm coordinates
  let area2 = 0;
  for (let i = 0; i < deduped.length; i++) {
    const curr = deduped[i];
    const next = deduped[(i + 1) % deduped.length];
    area2 += curr.u * uExt * (next.v * vExt) - next.u * uExt * (curr.v * vExt);
  }

  if (Math.abs(area2) < 1e-6) {
    return null;
  }

  if (targetWinding === 'ccw' && area2 < 0) {
    deduped.reverse();
  } else if (targetWinding === 'cw' && area2 > 0) {
    deduped.reverse();
  }

  return deduped;
}

function getNormalizedProfileAndHoles(
  part: WoodPart,
  uExt: number,
  vExt: number
): { outerRing: Point2D[]; holeRings: Point2D[][] } {
  if (part.shape === 'cylinder') {
    const ring: Point2D[] = [];
    for (let i = 0; i < CYLINDER_SEGMENTS; i++) {
      const theta = (i / CYLINDER_SEGMENTS) * Math.PI * 2;
      ring.push({
        u: 0.5 + 0.5 * Math.cos(theta),
        v: 0.5 + 0.5 * Math.sin(theta),
      });
    }
    return { outerRing: ring, holeRings: [] };
  }

  const outerRing =
    part.shape === 'polygon' &&
    Array.isArray(part.points) &&
    part.points.length >= 3
      ? cleanRing(part.points, uExt, vExt, 'ccw') ?? BOX_PROFILE
      : BOX_PROFILE;

  const holeRings: Point2D[][] = [];
  if (Array.isArray(part.holes) && part.holes.length > 0) {
    for (const rawHole of part.holes) {
      if (!Array.isArray(rawHole) || rawHole.length < 3) continue;
      const cleanedHole = cleanRing(rawHole, uExt, vExt, 'cw');
      if (cleanedHole) {
        holeRings.push(cleanedHole);
      }
    }
  }

  return { outerRing, holeRings };
}

function ringHasSmoothCurvedTurns(
  ring: Point2D[],
  uExt: number,
  vExt: number
): boolean {
  if (ring.length < 8) return false;
  const dirs: { x: number; y: number }[] = [];
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    const dx = (b.u - a.u) * uExt;
    const dy = (b.v - a.v) * vExt;
    const len = Math.hypot(dx, dy);
    if (len > 1e-5) {
      dirs.push({ x: dx / len, y: dy / len });
    }
  }
  if (dirs.length < 8) return false;
  for (let i = 0; i < dirs.length; i++) {
    const d0 = dirs[i];
    const d1 = dirs[(i + 1) % dirs.length];
    const cosTurn = d0.x * d1.x + d0.y * d1.y;
    if (cosTurn > SMOOTH_CURVE_COS_THRESHOLD && cosTurn < 0.9999) {
      return true;
    }
  }
  return false;
}

/**
 * Detects whether a `WoodPart` has smooth multi-segment curved walls (such as a drilled circular hole,
 * rounded slot, arch, or cylinder) so edge rendering outlines crisp 90° rims without vertical facet stripes.
 */
export function partHasSmoothCurvedWalls(part: WoodPart): boolean {
  if (part.shape === 'cylinder') return true;
  const width = Math.max(0.5, Number.isFinite(part.width) ? part.width : 1);
  const height = Math.max(0.5, Number.isFinite(part.height) ? part.height : 1);
  const depth = Math.max(0.5, Number.isFinite(part.depth) ? part.depth : 1);
  const basis = getPlaneBasis(part.extrudePlane || 'front', width, height, depth);

  if (
    part.shape === 'polygon' &&
    Array.isArray(part.points) &&
    ringHasSmoothCurvedTurns(part.points, basis.uExt, basis.vExt)
  ) {
    return true;
  }

  if (Array.isArray(part.holes)) {
    for (const hole of part.holes) {
      if (
        Array.isArray(hole) &&
        ringHasSmoothCurvedTurns(hole, basis.uExt, basis.vExt)
      ) {
        return true;
      }
    }
  }

  return false;
}

/**
 * Builds exact world-space watertight `VertexData` for a `WoodPart` (including interior extruded holes)
 * such that its 3D bounding box is `[part.x, part.x + part.width] x [part.y, part.y + part.height] x [part.z, part.z + part.depth]`,
 * with outward-facing Babylon left-handed triangle winding (inward-facing inside hole tunnels) and grain-aligned UVs.
 */
export function buildWoodPartVertexData(part: WoodPart): VertexData {
  const x0 = Number.isFinite(part.x) ? part.x : 0;
  const y0 = Number.isFinite(part.y) ? part.y : 0;
  const z0 = Number.isFinite(part.z) ? part.z : 0;
  const width = Math.max(0.5, Number.isFinite(part.width) ? part.width : 1);
  const height = Math.max(0.5, Number.isFinite(part.height) ? part.height : 1);
  const depth = Math.max(0.5, Number.isFinite(part.depth) ? part.depth : 1);
  const plane: PlaneId = part.extrudePlane || 'front';

  const basis = getPlaneBasis(plane, width, height, depth);
  const { outerRing, holeRings } = getNormalizedProfileAndHoles(
    part,
    basis.uExt,
    basis.vExt
  );
  const { uOff, vOff } = hashPartUvOffset(part.id || 'part');

  const toWorld = (uNorm: number, vNorm: number, wNorm: number): Vec3 => {
    const uMm = uNorm * basis.uExt;
    const vMm = vNorm * basis.vExt;
    const wMm = wNorm * basis.wExt;
    return {
      x: x0 + basis.eU.x * uMm + basis.eV.x * vMm + basis.eW.x * wMm,
      y: y0 + basis.eU.y * uMm + basis.eV.y * vMm + basis.eW.y * wMm,
      z: z0 + basis.eU.z * uMm + basis.eV.z * vMm + basis.eW.z * wMm,
    };
  };

  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const pushVertex = (pos: Vec3, norm: Vec3, uvU: number, uvV: number): number => {
    const idx = positions.length / 3;
    positions.push(pos.x, pos.y, pos.z);
    normals.push(norm.x, norm.y, norm.z);
    uvs.push(uvU, uvV);
    return idx;
  };

  /**
   * Emits a non-degenerate triangle whose Babylon left-handed front-face normal `(p2 - p0) x (p1 - p0)`
   * is guaranteed to align with `expectedOutwardNormal`.
   */
  const pushOrientedTriangle = (
    i0: number,
    i1: number,
    i2: number,
    expectedOutwardNormal: Vec3
  ): void => {
    const p0x = positions[i0 * 3];
    const p0y = positions[i0 * 3 + 1];
    const p0z = positions[i0 * 3 + 2];
    const p1x = positions[i1 * 3];
    const p1y = positions[i1 * 3 + 1];
    const p1z = positions[i1 * 3 + 2];
    const p2x = positions[i2 * 3];
    const p2y = positions[i2 * 3 + 1];
    const p2z = positions[i2 * 3 + 2];

    const ax = p2x - p0x;
    const ay = p2y - p0y;
    const az = p2z - p0z;
    const bx = p1x - p0x;
    const by = p1y - p0y;
    const bz = p1z - p0z;

    const cx = ay * bz - az * by;
    const cy = az * bx - ax * bz;
    const cz = ax * by - ay * bx;

    if (cx * cx + cy * cy + cz * cz < 1e-14) {
      return;
    }

    const alignment =
      cx * expectedOutwardNormal.x +
      cy * expectedOutwardNormal.y +
      cz * expectedOutwardNormal.z;

    if (alignment < 0) {
      indices.push(i0, i2, i1);
    } else {
      indices.push(i0, i1, i2);
    }
  };

  // Assemble outer ring + optional hole rings for 2D earcut triangulation in physical mm space
  const allCapPoints: Point2D[] = [];
  const flat2D: number[] = [];
  const holeIndices: number[] = [];

  for (const pt of outerRing) {
    allCapPoints.push(pt);
    flat2D.push(pt.u * basis.uExt, pt.v * basis.vExt);
  }

  for (const hole of holeRings) {
    holeIndices.push(allCapPoints.length);
    for (const pt of hole) {
      allCapPoints.push(pt);
      flat2D.push(pt.u * basis.uExt, pt.v * basis.vExt);
    }
  }

  const capTriangles = earcut(
    flat2D,
    holeIndices.length > 0 ? holeIndices : undefined,
    2
  );
  const totalCapPts = allCapPoints.length;

  // 1. Start Cap (w = 0, outward normal = -eW)
  const negW: Vec3 = { x: -basis.eW.x, y: -basis.eW.y, z: -basis.eW.z };
  const negWUv = getFaceUvAxes(negW, width, height, depth);
  const startCapBase = positions.length / 3;
  for (let i = 0; i < totalCapPts; i++) {
    const wp = toWorld(allCapPoints[i].u, allCapPoints[i].v, 0);
    pushVertex(
      wp,
      negW,
      dot3(wp, negWUv.tU) / GRAIN_TILE_MM + uOff,
      dot3(wp, negWUv.tV) / GRAIN_TILE_MM + vOff
    );
  }
  for (let t = 0; t < capTriangles.length; t += 3) {
    pushOrientedTriangle(
      startCapBase + capTriangles[t],
      startCapBase + capTriangles[t + 1],
      startCapBase + capTriangles[t + 2],
      negW
    );
  }

  // 2. End Cap (w = 1, outward normal = +eW)
  const posW: Vec3 = { x: basis.eW.x, y: basis.eW.y, z: basis.eW.z };
  const posWUv = getFaceUvAxes(posW, width, height, depth);
  const endCapBase = positions.length / 3;
  for (let i = 0; i < totalCapPts; i++) {
    const wp = toWorld(allCapPoints[i].u, allCapPoints[i].v, 1);
    pushVertex(
      wp,
      posW,
      dot3(wp, posWUv.tU) / GRAIN_TILE_MM + uOff,
      dot3(wp, posWUv.tV) / GRAIN_TILE_MM + vOff
    );
  }
  for (let t = 0; t < capTriangles.length; t += 3) {
    pushOrientedTriangle(
      endCapBase + capTriangles[t],
      endCapBase + capTriangles[t + 1],
      endCapBase + capTriangles[t + 2],
      posW
    );
  }

  // 3. Extruded Side Walls (outer perimeter + every interior hole tunnel)
  if (part.shape === 'cylinder') {
    const nPts = outerRing.length;
    const wAlignsWithBarrel =
      basis.wExt >= basis.uExt && basis.wExt >= basis.vExt;
    let arcMm = 0;
    const arcCoords: number[] = [0];
    for (let i = 0; i < nPts; i++) {
      const a = outerRing[i];
      const b = outerRing[(i + 1) % nPts];
      arcMm += Math.hypot(
        (b.u - a.u) * basis.uExt,
        (b.v - a.v) * basis.vExt
      );
      arcCoords.push(arcMm);
    }

    const radialNormals: Vec3[] = [];
    for (let i = 0; i < nPts; i++) {
      const theta = (i / nPts) * Math.PI * 2;
      const nu = Math.cos(theta) / basis.uExt;
      const nv = Math.sin(theta) / basis.vExt;
      radialNormals.push(
        normalizeVec3(
          basis.eU.x * nu + basis.eV.x * nv,
          basis.eU.y * nu + basis.eV.y * nv,
          basis.eU.z * nu + basis.eV.z * nv
        )
      );
    }

    for (let i = 0; i < nPts; i++) {
      const next = (i + 1) % nPts;
      const pA0 = toWorld(outerRing[i].u, outerRing[i].v, 0);
      const pB0 = toWorld(outerRing[next].u, outerRing[next].v, 0);
      const pB1 = toWorld(outerRing[next].u, outerRing[next].v, 1);
      const pA1 = toWorld(outerRing[i].u, outerRing[i].v, 1);

      const nA = radialNormals[i];
      const nB = radialNormals[next];
      const faceOutward = normalizeVec3(
        nA.x + nB.x,
        nA.y + nB.y,
        nA.z + nB.z
      );

      const s0 = arcCoords[i] / GRAIN_TILE_MM;
      const s1 = arcCoords[i + 1] / GRAIN_TILE_MM;
      const t0 = 0;
      const t1 = basis.wExt / GRAIN_TILE_MM;

      const v0 = pushVertex(
        pA0,
        nA,
        (wAlignsWithBarrel ? t0 : s0) + uOff,
        (wAlignsWithBarrel ? s0 : t0) + vOff
      );
      const v1 = pushVertex(
        pB0,
        nB,
        (wAlignsWithBarrel ? t0 : s1) + uOff,
        (wAlignsWithBarrel ? s1 : t0) + vOff
      );
      const v2 = pushVertex(
        pB1,
        nB,
        (wAlignsWithBarrel ? t1 : s1) + uOff,
        (wAlignsWithBarrel ? s1 : t1) + vOff
      );
      const v3 = pushVertex(
        pA1,
        nA,
        (wAlignsWithBarrel ? t1 : s0) + uOff,
        (wAlignsWithBarrel ? s0 : t1) + vOff
      );

      pushOrientedTriangle(v0, v1, v2, faceOutward);
      pushOrientedTriangle(v0, v2, v3, faceOutward);
    }
  } else {
    /**
     * Emits side-wall quads around a closed ring.
     * - For a CCW outer ring, right-hand normal `(+dv, -du)` points outward from the part perimeter.
     * - For a CW hole ring, right-hand normal `(+dv, -du)` points inward into the hole tunnel cavity!
     * Smoothly blends normals across gentle curved facets (< 25°, e.g. drilled circular holes) while
     * keeping crisp flat normals on sharp corners (>= 25°, e.g. boxes, wedges, mortise slots).
     */
    const emitRingSideWalls = (ring: Point2D[]): void => {
      interface RingSegment {
        a: Point2D;
        b: Point2D;
        normal: Vec3;
      }
      const segments: RingSegment[] = [];
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i];
        const b = ring[(i + 1) % ring.length];
        const duMm = (b.u - a.u) * basis.uExt;
        const dvMm = (b.v - a.v) * basis.vExt;
        const edgeLen = Math.hypot(duMm, dvMm);
        if (edgeLen < 1e-6) continue;

        const nu = dvMm / edgeLen;
        const nv = -duMm / edgeLen;
        const normal = normalizeVec3(
          basis.eU.x * nu + basis.eV.x * nv,
          basis.eU.y * nu + basis.eV.y * nv,
          basis.eU.z * nu + basis.eV.z * nv
        );
        segments.push({ a, b, normal });
      }

      const segCount = segments.length;
      if (segCount === 0) return;

      for (let i = 0; i < segCount; i++) {
        const prevSeg = segments[(i - 1 + segCount) % segCount];
        const seg = segments[i];
        const nextSeg = segments[(i + 1) % segCount];

        const faceNormal = seg.normal;
        const normA =
          dot3(prevSeg.normal, faceNormal) > SMOOTH_CURVE_COS_THRESHOLD
            ? normalizeVec3(
                prevSeg.normal.x + faceNormal.x,
                prevSeg.normal.y + faceNormal.y,
                prevSeg.normal.z + faceNormal.z
              )
            : faceNormal;
        const normB =
          dot3(faceNormal, nextSeg.normal) > SMOOTH_CURVE_COS_THRESHOLD
            ? normalizeVec3(
                faceNormal.x + nextSeg.normal.x,
                faceNormal.y + nextSeg.normal.y,
                faceNormal.z + nextSeg.normal.z
              )
            : faceNormal;

        const sideUv = getFaceUvAxes(faceNormal, width, height, depth);

        const pA0 = toWorld(seg.a.u, seg.a.v, 0);
        const pB0 = toWorld(seg.b.u, seg.b.v, 0);
        const pB1 = toWorld(seg.b.u, seg.b.v, 1);
        const pA1 = toWorld(seg.a.u, seg.a.v, 1);

        const v0 = pushVertex(
          pA0,
          normA,
          dot3(pA0, sideUv.tU) / GRAIN_TILE_MM + uOff,
          dot3(pA0, sideUv.tV) / GRAIN_TILE_MM + vOff
        );
        const v1 = pushVertex(
          pB0,
          normB,
          dot3(pB0, sideUv.tU) / GRAIN_TILE_MM + uOff,
          dot3(pB0, sideUv.tV) / GRAIN_TILE_MM + vOff
        );
        const v2 = pushVertex(
          pB1,
          normB,
          dot3(pB1, sideUv.tU) / GRAIN_TILE_MM + uOff,
          dot3(pB1, sideUv.tV) / GRAIN_TILE_MM + vOff
        );
        const v3 = pushVertex(
          pA1,
          normA,
          dot3(pA1, sideUv.tU) / GRAIN_TILE_MM + uOff,
          dot3(pA1, sideUv.tV) / GRAIN_TILE_MM + vOff
        );

        pushOrientedTriangle(v0, v1, v2, faceNormal);
        pushOrientedTriangle(v0, v2, v3, faceNormal);
      }
    };

    emitRingSideWalls(outerRing);
    for (const hole of holeRings) {
      emitRingSideWalls(hole);
    }
  }

  const vertexData = new VertexData();
  vertexData.positions = positions;
  vertexData.normals = normals;
  vertexData.uvs = uvs;
  vertexData.indices = indices;
  return vertexData;
}

/**
 * Creates a Babylon `Mesh` in exact world coordinates for a `WoodPart`.
 */
export function createWoodPartMesh(
  scene: Scene,
  part: WoodPart,
  meshName: string
): Mesh {
  const mesh = new Mesh(meshName, scene);
  const vertexData = buildWoodPartVertexData(part);
  vertexData.applyToMesh(mesh, false);
  mesh.refreshBoundingInfo();
  return mesh;
}

/**
 * Computes a deterministic geometry signature (including `part.points` and `part.holes`)
 * so punching a hole or carving a notch rebuilds the 3D mesh immediately.
 */
export function getPartGeometrySignature(part: WoodPart): string {
  const ptsKey =
    part.shape === 'polygon' && Array.isArray(part.points)
      ? part.points
          .map((p) => `${p.u.toFixed(5)},${p.v.toFixed(5)}`)
          .join(';')
      : '';
  const holesKey =
    Array.isArray(part.holes) && part.holes.length > 0
      ? part.holes
          .map((ring) =>
            Array.isArray(ring)
              ? ring.map((p) => `${p.u.toFixed(5)},${p.v.toFixed(5)}`).join(';')
              : ''
          )
          .join('||')
      : '';
  return `${part.shape}|${part.extrudePlane}|${part.x}|${part.y}|${part.z}|${part.width}|${part.height}|${part.depth}|${ptsKey}|${holesKey}`;
}
