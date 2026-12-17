import { describe, expect, it } from 'vitest';
import { NullEngine, Scene, Vector3, VertexBuffer } from '@babylonjs/core';
import type {
  PartShape,
  PlaneId,
  Point2D,
  TextureId,
  WoodPart,
} from '../../types/project';
import {
  SceneController,
  createWoodPartMesh,
  getPartGeometrySignature,
  getProceduralTexture,
  paintProceduralTextureCanvas,
  partHasSmoothCurvedWalls,
} from '../index';

function makeCircleHole(
  cu: number,
  cv: number,
  ru: number,
  rv: number,
  segments: number = 24
): Point2D[] {
  const ring: Point2D[] = [];
  for (let i = 0; i < segments; i++) {
    const theta = (i / segments) * Math.PI * 2;
    ring.push({
      u: cu + ru * Math.cos(theta),
      v: cv + rv * Math.sin(theta),
    });
  }
  return ring;
}

describe('Babylon 3D Cartoon Woodworking Renderer', () => {
  it('generates, paints, and caches all 6 procedural TextureId textures per Scene', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);

    const textureIds: TextureId[] = [
      'light-wood',
      'medium-wood',
      'dark-wood',
      'streaky-white',
      'streaky-grey',
      'streaky-black',
    ];

    let strokeCalls = 0;
    let fillCalls = 0;
    const mockCtx = {
      save: () => {},
      restore: () => {},
      fillRect: () => {
        fillCalls++;
      },
      beginPath: () => {},
      moveTo: () => {},
      lineTo: () => {},
      quadraticCurveTo: () => {},
      ellipse: () => {},
      stroke: () => {
        strokeCalls++;
      },
      fill: () => {
        fillCalls++;
      },
      fillStyle: '',
      strokeStyle: '',
      lineCap: 'round',
      lineJoin: 'round',
      lineWidth: 1,
      globalAlpha: 1,
    } as unknown as CanvasRenderingContext2D;

    for (const id of textureIds) {
      const texA = getProceduralTexture(scene, id);
      const texB = getProceduralTexture(scene, id);
      expect(texA).toBe(texB);
      paintProceduralTextureCanvas(mockCtx, id, 512);
    }

    expect(fillCalls).toBeGreaterThan(12);
    expect(strokeCalls).toBeGreaterThan(200);

    scene.dispose();
    engine.dispose();
  });

  it('aligns box, polygon, and cylinder world bounding boxes and outward normals across front, side, and top planes', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);

    const shapes: PartShape[] = ['box', 'polygon', 'cylinder'];
    const planes: PlaneId[] = ['front', 'side', 'top'];

    for (const shape of shapes) {
      for (const extrudePlane of planes) {
        const part: WoodPart = {
          id: `${shape}-${extrudePlane}`,
          name: `${shape}_${extrudePlane}`,
          x: 25,
          y: 110,
          z: 60,
          width: 220,
          height: 95,
          depth: 140,
          texture: 'medium-wood',
          shape,
          extrudePlane,
          points:
            shape === 'polygon'
              ? [
                  { u: 0, v: 0 },
                  { u: 1, v: 0 },
                  { u: 0.72, v: 1 },
                  { u: 0, v: 0.85 },
                ]
              : undefined,
        };

        const mesh = createWoodPartMesh(scene, part, `mesh-${part.id}`);
        mesh.computeWorldMatrix(true);
        const bbox = mesh.getBoundingInfo().boundingBox;

        expect(bbox.minimumWorld.x).toBeCloseTo(part.x, 3);
        expect(bbox.minimumWorld.y).toBeCloseTo(part.y, 3);
        expect(bbox.minimumWorld.z).toBeCloseTo(part.z, 3);
        expect(bbox.maximumWorld.x).toBeCloseTo(part.x + part.width, 3);
        expect(bbox.maximumWorld.y).toBeCloseTo(part.y + part.height, 3);
        expect(bbox.maximumWorld.z).toBeCloseTo(part.z + part.depth, 3);

        const pos = mesh.getVerticesData(VertexBuffer.PositionKind)!;
        const norm = mesh.getVerticesData(VertexBuffer.NormalKind)!;
        const indices = mesh.getIndices()!;
        expect(indices.length).toBeGreaterThan(0);

        for (let t = 0; t < indices.length; t += 3) {
          const i0 = indices[t];
          const i1 = indices[t + 1];
          const i2 = indices[t + 2];
          const p0 = new Vector3(pos[i0 * 3], pos[i0 * 3 + 1], pos[i0 * 3 + 2]);
          const p1 = new Vector3(pos[i1 * 3], pos[i1 * 3 + 1], pos[i1 * 3 + 2]);
          const p2 = new Vector3(pos[i2 * 3], pos[i2 * 3 + 1], pos[i2 * 3 + 2]);
          const windingNormal = Vector3.Cross(p2.subtract(p0), p1.subtract(p0));
          const vertexNormal = new Vector3(
            norm[i0 * 3],
            norm[i0 * 3 + 1],
            norm[i0 * 3 + 2]
          );
          expect(Vector3.Dot(windingNormal, vertexNormal)).toBeGreaterThan(0);
        }

        mesh.dispose();
      }
    }

    scene.dispose();
    engine.dispose();
  });

  it('extrudes watertight 3D circular holes with inward-facing inner tunnel walls across all planes', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const holeSegments = 24;
    const circleHole = makeCircleHole(0.5, 0.5, 0.2, 0.2, holeSegments);

    const solidPart: WoodPart = {
      id: 'birdhouse-front',
      name: 'BirdhouseFront',
      x: 10,
      y: 20,
      z: 30,
      width: 200,
      height: 200,
      depth: 24,
      texture: 'light-wood',
      shape: 'polygon',
      extrudePlane: 'front',
      points: [
        { u: 0, v: 0 },
        { u: 1, v: 0 },
        { u: 1, v: 1 },
        { u: 0, v: 1 },
      ],
    };

    const holedPart: WoodPart = {
      ...solidPart,
      holes: [circleHole],
    };

    expect(getPartGeometrySignature(holedPart)).not.toBe(
      getPartGeometrySignature(solidPart)
    );
    expect(partHasSmoothCurvedWalls(solidPart)).toBe(false);
    expect(partHasSmoothCurvedWalls(holedPart)).toBe(true);

    const solidMesh = createWoodPartMesh(scene, solidPart, 'solid');
    const holedMesh = createWoodPartMesh(scene, holedPart, 'holed');

    const solidTris = solidMesh.getIndices()!.length / 3;
    const holedIndices = holedMesh.getIndices()!;
    const holedTris = holedIndices.length / 3;

    // 4-pt square without hole: 2 + 2 + 8 = 12 tris.
    // Adding an M-pt hole bridges each cap into (N + M) = 28 tris (+26/cap = +52) plus 2*M = 48 inner tunnel wall tris = +100 tris (112 total).
    expect(solidTris).toBe(12);
    expect(holedTris).toBe(solidTris + holeSegments * 4 + 4);

    const pos = holedMesh.getVerticesData(VertexBuffer.PositionKind)!;
    const norm = holedMesh.getVerticesData(VertexBuffer.NormalKind)!;

    // Verify watertight closed 2-manifold: every directed 3D half-edge has an exact opposite half-edge
    // and verify inner tunnel wall normals point inward toward the hole center (x=110, y=120)
    const vKey = (idx: number) =>
      `${pos[idx * 3].toFixed(3)},${pos[idx * 3 + 1].toFixed(3)},${pos[idx * 3 + 2].toFixed(3)}`;
    const directedHalfEdges = new Map<string, number>();
    let innerWallTriangleCount = 0;
    const holeCenterX = solidPart.x + 0.5 * solidPart.width;
    const holeCenterY = solidPart.y + 0.5 * solidPart.height;

    for (let t = 0; t < holedIndices.length; t += 3) {
      const i0 = holedIndices[t];
      const i1 = holedIndices[t + 1];
      const i2 = holedIndices[t + 2];

      const p0 = new Vector3(pos[i0 * 3], pos[i0 * 3 + 1], pos[i0 * 3 + 2]);
      const p1 = new Vector3(pos[i1 * 3], pos[i1 * 3 + 1], pos[i1 * 3 + 2]);
      const p2 = new Vector3(pos[i2 * 3], pos[i2 * 3 + 1], pos[i2 * 3 + 2]);
      const windingNormal = Vector3.Cross(p2.subtract(p0), p1.subtract(p0));

      for (const vi of [i0, i1, i2]) {
        const vn = new Vector3(
          norm[vi * 3],
          norm[vi * 3 + 1],
          norm[vi * 3 + 2]
        );
        expect(Vector3.Dot(windingNormal, vn)).toBeGreaterThan(0);
      }

      // Check if triangle lies on the interior circular hole tunnel wall (inside outer bounds and spanning Z)
      const cx = (p0.x + p1.x + p2.x) / 3;
      const cy = (p0.y + p1.y + p2.y) / 3;
      const cz = (p0.z + p1.z + p2.z) / 3;
      if (
        cz > solidPart.z + 0.5 &&
        cz < solidPart.z + solidPart.depth - 0.5 &&
        cx > solidPart.x + 5 &&
        cx < solidPart.x + solidPart.width - 5 &&
        cy > solidPart.y + 5 &&
        cy < solidPart.y + solidPart.height - 5
      ) {
        innerWallTriangleCount++;
        const toHoleCenter = new Vector3(
          holeCenterX - cx,
          holeCenterY - cy,
          0
        );
        expect(Vector3.Dot(windingNormal, toHoleCenter)).toBeGreaterThan(0);
      }

      const k0 = vKey(i0);
      const k1 = vKey(i1);
      const k2 = vKey(i2);
      for (const [a, b] of [
        [k0, k1],
        [k1, k2],
        [k2, k0],
      ]) {
        const fwd = `${a}->${b}`;
        directedHalfEdges.set(fwd, (directedHalfEdges.get(fwd) ?? 0) + 1);
      }
    }

    expect(innerWallTriangleCount).toBe(holeSegments * 2);

    // Every half-edge A->B must be paired with B->A for a completely watertight solid manifold
    for (const [edge, count] of directedHalfEdges.entries()) {
      const [a, b] = edge.split('->');
      expect(directedHalfEdges.get(`${b}->${a}`)).toBe(count);
    }

    // Verify EdgesRenderer with SMOOTH_CURVE_COS_THRESHOLD outlines the 12 outer box edges
    // + 24 front hole rim edges + 24 back hole rim edges (= 60 lines = 240 line vertices),
    // WITHOUT drawing the 24 vertical inner tunnel facet seams!
    holedMesh.enableEdgesRendering(Math.cos((25 * Math.PI) / 180));
    const edgeRenderer = holedMesh.edgesRenderer;
    if (edgeRenderer) {
      const renderedLineSegments = edgeRenderer.linesPositions.length / 12;
      expect(renderedLineSegments).toBe(12 + holeSegments * 2);
    }

    // Also verify multi-hole extrusion across 'front', 'side', and 'top' planes
    const planes: PlaneId[] = ['front', 'side', 'top'];
    for (const extrudePlane of planes) {
      const multiHoled: WoodPart = {
        ...solidPart,
        id: `multi-${extrudePlane}`,
        extrudePlane,
        holes: [
          makeCircleHole(0.32, 0.5, 0.12, 0.12, 20),
          [
            { u: 0.62, v: 0.35 },
            { u: 0.84, v: 0.35 },
            { u: 0.84, v: 0.65 },
            { u: 0.62, v: 0.65 },
          ],
        ],
      };
      const mhMesh = createWoodPartMesh(scene, multiHoled, `mh-${extrudePlane}`);
      const mhPos = mhMesh.getVerticesData(VertexBuffer.PositionKind)!;
      const mhNorm = mhMesh.getVerticesData(VertexBuffer.NormalKind)!;
      const mhInd = mhMesh.getIndices()!;
      expect(mhInd.length / 3).toBe(12 + (20 * 4 + 4) + (4 * 4 + 4));

      for (let t = 0; t < mhInd.length; t += 3) {
        const i0 = mhInd[t];
        const i1 = mhInd[t + 1];
        const i2 = mhInd[t + 2];
        const p0 = new Vector3(mhPos[i0 * 3], mhPos[i0 * 3 + 1], mhPos[i0 * 3 + 2]);
        const p1 = new Vector3(mhPos[i1 * 3], mhPos[i1 * 3 + 1], mhPos[i1 * 3 + 2]);
        const p2 = new Vector3(mhPos[i2 * 3], mhPos[i2 * 3 + 1], mhPos[i2 * 3 + 2]);
        const wn = Vector3.Cross(p2.subtract(p0), p1.subtract(p0));
        const vn = new Vector3(mhNorm[i0 * 3], mhNorm[i0 * 3 + 1], mhNorm[i0 * 3 + 2]);
        expect(Vector3.Dot(wn, vn)).toBeGreaterThan(0);
      }
      mhMesh.dispose();
    }

    solidMesh.dispose();
    holedMesh.dispose();
    scene.dispose();
    engine.dispose();
  });

  it('exports GLB, STL, OBJ, and PNG with extruded circular hole geometry while excluding helpers and ghost parts', async () => {
    const mockCanvas = {
      width: 300,
      height: 215,
      clientWidth: 300,
      clientHeight: 215,
    } as unknown as HTMLCanvasElement;

    const controller = new SceneController({
      canvas: mockCanvas,
      onSelectPart: () => {},
    });

    const legPart: WoodPart = {
      id: 'leg-a',
      name: 'TableLegA',
      x: 0,
      y: 0,
      z: 0,
      width: 45,
      height: 710,
      depth: 45,
      texture: 'medium-wood',
      shape: 'box',
      extrudePlane: 'front',
    };

    const panelWithoutHole: WoodPart = {
      id: 'panel-hole',
      name: 'DrilledPanel',
      x: 50,
      y: 500,
      z: 0,
      width: 240,
      height: 180,
      depth: 22,
      texture: 'light-wood',
      shape: 'polygon',
      extrudePlane: 'front',
      points: [
        { u: 0, v: 0 },
        { u: 1, v: 0 },
        { u: 1, v: 1 },
        { u: 0, v: 1 },
      ],
    };

    // First render solid panel, then punch a 24-segment circular hole and verify mesh updates immediately
    controller.setParts([legPart, panelWithoutHole], []);
    const initialPanelIndicesLen =
      controller.getExportablePartMeshes()[1].getIndices()!.length;

    const panelWithHole: WoodPart = {
      ...panelWithoutHole,
      holes: [makeCircleHole(0.5, 0.5, 0.18, 0.24, 24)],
    };
    controller.setParts([legPart, panelWithHole], ['panel-hole']);
    const updatedPanelIndicesLen =
      controller.getExportablePartMeshes()[1].getIndices()!.length;
    expect(updatedPanelIndicesLen).toBe(
      initialPanelIndicesLen + (24 * 4 + 4) * 3
    );

    controller.setGhostParts([
      {
        id: 'ghost-lump',
        name: 'GhostLump',
        x: 0,
        y: 0,
        z: 0,
        width: 300,
        height: 800,
        depth: 200,
        texture: 'streaky-grey',
        shape: 'box',
        extrudePlane: 'front',
      },
    ]);

    expect(controller.getExportablePartMeshes()).toHaveLength(2);

    controller.setCameraPreset('front');
    controller.setCameraPreset('side');
    controller.setCameraPreset('top');
    controller.setCameraPreset('iso');
    controller.zoomToFit();

    const glbBlob = await controller.exportGLB('stool');
    const stlBlob = controller.exportSTL();
    const objBlob = controller.exportOBJ();
    const pngDataUrl = await controller.captureScreenshotPng();

    expect(glbBlob.size).toBeGreaterThan(500);
    const glbBuf = await glbBlob.arrayBuffer();
    const glbView = new DataView(glbBuf);
    expect(glbView.getUint32(0, true)).toBe(0x46546c67); // 'glTF'
    expect(glbView.getUint32(4, true)).toBe(2); // version 2
    expect(glbView.getUint32(8, true)).toBe(glbBuf.byteLength);
    const jsonChunkLen = glbView.getUint32(12, true);
    expect(glbView.getUint32(16, true)).toBe(0x4e4f534a); // 'JSON'
    const gltfJsonText = new TextDecoder().decode(
      new Uint8Array(glbBuf, 20, jsonChunkLen)
    );
    const gltfDoc = JSON.parse(gltfJsonText);
    expect(gltfDoc.nodes).toHaveLength(2);
    expect(gltfDoc.nodes[0].name).toBe('TableLegA');
    expect(gltfDoc.nodes[1].name).toBe('DrilledPanel');
    const drilledIndAccessorIdx = gltfDoc.meshes[1].primitives[0].indices;
    expect(gltfDoc.accessors[drilledIndAccessorIdx].count).toBe(112 * 3);
    expect(gltfJsonText).not.toContain('GhostLump');

    const stlText = await stlBlob.text();
    const objText = await objBlob.text();
    const stlFacetMatches = stlText.match(/facet normal/g) ?? [];
    // 12 tris for TableLegA + 112 tris for DrilledPanel = 124 facets
    expect(stlFacetMatches.length).toBe(12 + 112);
    expect(objText).toContain('part-TableLegA');
    expect(objText).toContain('part-DrilledPanel');
    expect(objText).not.toContain('helper');
    expect(objText).not.toContain('GhostLump');
    expect(pngDataUrl.startsWith('data:image/png;base64,')).toBe(true);

    // Verify Exploded View offsets visual mesh positions without altering exported STL/OBJ/GLB coordinates!
    controller.setExplodeFactor(0.65);
    const meshesWhileExploded = controller.getExportablePartMeshes();
    expect(
      meshesWhileExploded.some((m) => m.position.length() > 1)
    ).toBe(true);

    const objWhileExploded = await controller.exportOBJ().text();
    expect(objWhileExploded).toBe(objText);

    controller.setHoveredPartId('leg-a');
    expect(controller.getHoveredPartId()).toBe('leg-a');

    controller.dispose();
  });
});
