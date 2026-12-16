import { describe, expect, it } from 'vitest';
import { NullEngine, Scene, Vector3, VertexBuffer } from '@babylonjs/core';
import type { PlaneId, PartShape, TextureId, WoodPart } from '../../types/project';
import {
  SceneController,
  createWoodPartMesh,
  getProceduralTexture,
} from '../index';

describe('Babylon 3D Cartoon Woodworking Renderer', () => {
  it('generates and caches all 6 procedural TextureId textures per Scene', () => {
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

    for (const id of textureIds) {
      const texA = getProceduralTexture(scene, id);
      const texB = getProceduralTexture(scene, id);
      expect(texA).toBe(texB);
    }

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

  it('exports GLB, STL, OBJ, and PNG strictly excluding workbench helpers and ghost parts', async () => {
    const mockCanvas = {
      width: 350,
      height: 255,
      clientWidth: 350,
      clientHeight: 255,
    } as unknown as HTMLCanvasElement;

    const controller = new SceneController({
      canvas: mockCanvas,
      onSelectPart: () => {},
    });

    controller.setParts(
      [
        {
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
        },
        {
          id: 'wedge-b',
          name: 'RoofWedge',
          x: 50,
          y: 710,
          z: 0,
          width: 240,
          height: 90,
          depth: 180,
          texture: 'dark-wood',
          shape: 'polygon',
          extrudePlane: 'front',
          points: [
            { u: 0, v: 0 },
            { u: 1, v: 0 },
            { u: 0.5, v: 1 },
          ],
        },
      ],
      ['wedge-b']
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

    expect(glbBlob.size).toBeGreaterThan(200);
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
    expect(gltfDoc.nodes[1].name).toBe('RoofWedge');
    expect(gltfJsonText).not.toContain('GhostLump');

    const stlText = await stlBlob.text();
    const objText = await objBlob.text();
    expect(stlText).toContain('facet normal');
    expect(objText).toContain('part-TableLegA');
    expect(objText).toContain('part-RoofWedge');
    expect(objText).not.toContain('helper');
    expect(objText).not.toContain('GhostLump');
    expect(pngDataUrl.startsWith('data:image/png;base64,')).toBe(true);

    controller.dispose();
  });
});
