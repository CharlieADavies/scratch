import { beforeEach, describe, expect, it } from 'vitest';
import { createDefaultProject } from '../../engine';
import type { WoodagramProject } from '../../types/project';
import {
  STORAGE_KEY,
  generateCutListCsv,
  generateSinglePlaneSvg,
  generateThreeViewBlueprintSvg,
  importProjectJsonFile,
  loadProjectFromLocalStorage,
  saveProjectToLocalStorage,
  slugifyFilename,
} from '../index';

function createMemoryLocalStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

describe('woodagram io suite', () => {
  beforeEach(() => {
    Object.defineProperty(globalThis, 'localStorage', {
      value: createMemoryLocalStorage(),
      configurable: true,
      writable: true,
    });
  });

  describe('slugifyFilename', () => {
    it('creates clean lowercase kebab-case filenames and handles empty titles', () => {
      expect(slugifyFilename('Birdhouse: Lump -> Parts!')).toBe(
        'birdhouse-lump-parts'
      );
      expect(slugifyFilename("Maker's Oak Bench (v2)")).toBe(
        'makers-oak-bench-v2'
      );
      expect(slugifyFilename('   ')).toBe('woodagram-project');
      expect(slugifyFilename('***')).toBe('woodagram-project');
    });
  });

  describe('localStorage save & load', () => {
    it('round-trips a valid WoodagramProject cleanly', () => {
      const project = createDefaultProject();
      saveProjectToLocalStorage(project);

      const raw = globalThis.localStorage.getItem(STORAGE_KEY);
      expect(raw).toBeTruthy();

      const loaded = loadProjectFromLocalStorage();
      expect(loaded).not.toBeNull();
      expect(loaded?.version).toBe(1);
      expect(loaded?.title).toBe(project.title);
      expect(loaded?.stages.length).toBe(project.stages.length);
    });

    it('returns null on invalid version, empty stages, or malformed JSON', () => {
      globalThis.localStorage.setItem(STORAGE_KEY, '{not-json');
      expect(loadProjectFromLocalStorage()).toBeNull();

      globalThis.localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ version: 2, stages: [{ id: 's1', name: 'S1', parts: [] }] })
      );
      expect(loadProjectFromLocalStorage()).toBeNull();

      globalThis.localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ version: 1, stages: [] })
      );
      expect(loadProjectFromLocalStorage()).toBeNull();
    });
  });

  describe('importProjectJsonFile', () => {
    it('validates and defaults missing optional fields cleanly', async () => {
      const minimal = {
        version: 1,
        title: 'Minimal Shelf',
        stages: [
          {
            id: 's1',
            name: '1. Main',
            parts: [
              {
                name: 'Top Plank',
                x: 0,
                y: 400,
                z: 0,
                width: 600,
                height: 18,
                depth: 250,
              },
            ],
          },
        ],
      };

      const file = new File([JSON.stringify(minimal)], 'shelf.woodagram.json', {
        type: 'application/json',
      });

      const imported = await importProjectJsonFile(file);
      expect(imported.version).toBe(1);
      expect(imported.unit).toBe('mm');
      expect(imported.snapMm).toBe(10);
      expect(imported.defaultThicknessMm).toBe(18);
      expect(imported.defaultTexture).toBe('medium-wood');
      expect(imported.activeStageId).toBe('s1');
      expect(imported.stages[0].parts[0].texture).toBe('medium-wood');
      expect(imported.stages[0].parts[0].shape).toBe('box');
      expect(imported.stages[0].parts[0].visible).toBe(true);
      expect(imported.stages[0].parts[0].locked).toBe(false);
    });

    it('throws friendly human-readable errors for invalid files', async () => {
      const badJson = new File(['<<<bad>>>'], 'bad.json', {
        type: 'application/json',
      });
      await expect(importProjectJsonFile(badJson)).rejects.toThrow(/valid JSON/i);

      const badVersion = new File(
        [JSON.stringify({ version: 99, stages: [] })],
        'v99.json',
        { type: 'application/json' }
      );
      await expect(importProjectJsonFile(badVersion)).rejects.toThrow(
        /Unsupported project version/i
      );

      const negativeWidth = new File(
        [
          JSON.stringify({
            version: 1,
            stages: [
              {
                id: 's1',
                name: 'Main',
                parts: [
                  {
                    name: 'Broken Board',
                    x: 0,
                    y: 0,
                    z: 0,
                    width: -20,
                    height: 18,
                    depth: 100,
                  },
                ],
              },
            ],
          }),
        ],
        'neg.json',
        { type: 'application/json' }
      );
      await expect(importProjectJsonFile(negativeWidth)).rejects.toThrow(
        /Broken Board.*positive width, height, and depth/i
      );
    });
  });

  describe('generateSinglePlaneSvg & generateThreeViewBlueprintSvg', () => {
    it('generates crisp single-plane 1200x850 SVG with all 6 texture patterns, floor datum, and escaped XML', () => {
      const project = createDefaultProject();
      const stage =
        project.stages.find((s) => s.id === project.activeStageId) ??
        project.stages[0];

      const svg = generateSinglePlaneSvg(
        stage.parts,
        'front',
        'mm',
        'Birdhouse & Garden <Test>'
      );

      expect(svg).toContain('width="1200" height="850" viewBox="0 0 1200 850"');
      expect(svg).toContain('#FAF7F0');
      expect(svg).toContain('bp-tex-light-wood');
      expect(svg).toContain('bp-tex-medium-wood');
      expect(svg).toContain('bp-tex-dark-wood');
      expect(svg).toContain('bp-tex-streaky-white');
      expect(svg).toContain('bp-tex-streaky-grey');
      expect(svg).toContain('bp-tex-streaky-black');
      expect(svg).toContain('FLOOR DATUM (0)');
      expect(svg).toContain('Overall Width:');
      expect(svg).toContain('Overall Height:');
      expect(svg).toContain('Birdhouse &amp; Garden &lt;Test&gt;');
      expect(svg).toContain('Front View');
    });

    it('sorts parts in back-to-front depth order in front view so closer parts render last', () => {
      const parts = [
        {
          id: 'front-piece',
          name: 'Front Piece',
          x: 0,
          y: 0,
          z: 0,
          width: 100,
          height: 100,
          depth: 18,
          texture: 'light-wood' as const,
          shape: 'box' as const,
          extrudePlane: 'front' as const,
        },
        {
          id: 'back-piece',
          name: 'Back Piece',
          x: 0,
          y: 0,
          z: 200,
          width: 100,
          height: 100,
          depth: 18,
          texture: 'dark-wood' as const,
          shape: 'box' as const,
          extrudePlane: 'front' as const,
        },
      ];

      const svg = generateSinglePlaneSvg(parts, 'front', 'mm', 'Depth Test');
      const backIdx = svg.indexOf('data-part-id="back-piece"');
      const frontIdx = svg.indexOf('data-part-id="front-piece"');
      expect(backIdx).toBeGreaterThan(0);
      expect(frontIdx).toBeGreaterThan(backIdx);
    });

    it('generates landscape 1600x1100 3-view blueprint with Top, Front, Side views and Cut List table', () => {
      const project = createDefaultProject();
      const stage =
        project.stages.find((s) => s.id === project.activeStageId) ??
        project.stages[0];

      const svg = generateThreeViewBlueprintSvg(project, stage);
      expect(svg).toContain('width="1600" height="1100" viewBox="0 0 1600 1100"');
      expect(svg).toContain('TOP VIEW');
      expect(svg).toContain('FRONT VIEW');
      expect(svg).toContain('SIDE VIEW');
      expect(svg).toContain('PART NAME');
      expect(svg).toContain('FINISH');
      expect(svg).toContain('fill-rule="evenodd"');
      for (const part of stage.parts.slice(0, 4)) {
        expect(svg).toContain(part.name);
      }
    });

    it('renders drilled holes as compound evenodd SVG paths and omits noisy labels on small parts', () => {
      const project = createDefaultProject();
      const stage =
        project.stages.find((s) => s.id === project.activeStageId) ??
        project.stages[0];
      const frontWall = stage.parts.find((p) => p.name === 'Front Wall');
      expect(frontWall).toBeDefined();
      expect(frontWall?.holes?.length).toBe(1);

      const smallTrim = {
        id: 'tiny-trim',
        name: 'Tiny Trim Strip',
        x: 0,
        y: 0,
        z: 0,
        width: 12,
        height: 45,
        depth: 12,
        texture: 'dark-wood' as const,
        shape: 'box' as const,
        extrudePlane: 'front' as const,
      };

      const svg = generateSinglePlaneSvg(
        [frontWall!, smallTrim],
        'front',
        'mm',
        'Hole Blueprint'
      );

      // Front Wall compound path must contain 2 closed subpaths (outer pentagon + circular hole)
      const frontMatch = svg.match(
        new RegExp(
          `data-part-id="${frontWall!.id}"[\\s\\S]*?<path d="([^"]+)" fill-rule="evenodd"`
        )
      );
      expect(frontMatch).not.toBeNull();
      const closeCount = (frontMatch![1].match(/Z/g) ?? []).length;
      expect(closeCount).toBe(2);

      // Small thin strip should not render a noisy interior text label
      expect(svg).not.toContain('Tiny Trim Strip');
    });

    it('preserves and validates polygon holes across localStorage and JSON file import', async () => {
      const project = createDefaultProject();
      saveProjectToLocalStorage(project);
      const loaded = loadProjectFromLocalStorage();
      const loadedStage = loaded?.stages.find(
        (s) => s.id === loaded.activeStageId
      );
      const loadedFront = loadedStage?.parts.find(
        (p) => p.name === 'Front Wall'
      );
      expect(loadedFront?.holes).toBeDefined();
      expect(loadedFront?.holes?.[0]).toHaveLength(32);

      const filePayload = {
        version: 1,
        title: 'Hole Import Test',
        stages: [
          {
            id: 's1',
            name: 'Main',
            parts: [
              {
                id: 'holed-panel',
                name: 'Holed Panel',
                x: 0,
                y: 0,
                z: 0,
                width: 200,
                height: 200,
                depth: 18,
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
                    { u: 0.3, v: 0.3 },
                    { u: 0.3, v: 0.7 },
                    { u: 0.7, v: 0.7 },
                    { u: 0.7, v: 0.3 },
                  ],
                  // Degenerate 2-point ring should be filtered out safely
                  [
                    { u: 0.1, v: 0.1 },
                    { u: 0.2, v: 0.2 },
                  ],
                ],
              },
            ],
          },
        ],
      };

      const file = new File(
        [JSON.stringify(filePayload)],
        'holed.woodagram.json',
        { type: 'application/json' }
      );
      const imported = await importProjectJsonFile(file);
      expect(imported.stages[0].parts[0].holes).toHaveLength(1);
      expect(imported.stages[0].parts[0].holes?.[0]).toHaveLength(4);
    });
  });

  describe('generateCutListCsv', () => {
    it('produces properly escaped CSV with unit and millimeter columns', () => {
      const project: WoodagramProject = {
        version: 1,
        title: 'CSV Test',
        unit: 'cm',
        snapMm: 10,
        defaultThicknessMm: 18,
        defaultTexture: 'medium-wood',
        activeStageId: 's1',
        updatedAt: '2026-12-16T00:00:00.000Z',
        stages: [
          {
            id: 's1',
            name: 'Stage 1',
            parts: [
              {
                id: 'p1',
                name: 'Shelf, "Top" Board',
                x: 18,
                y: 300,
                z: 0,
                width: 564,
                height: 18,
                depth: 250,
                texture: 'medium-wood',
                shape: 'box',
                extrudePlane: 'front',
                visible: true,
              },
              {
                id: 'p2',
                name: 'Hidden Jig',
                x: 0,
                y: 0,
                z: 0,
                width: 100,
                height: 100,
                depth: 100,
                texture: 'streaky-grey',
                shape: 'box',
                extrudePlane: 'front',
                visible: false,
              },
            ],
          },
        ],
      };

      const csv = generateCutListCsv(project, project.stages[0]);
      const lines = csv.split('\n');
      expect(lines.length).toBe(2);
      expect(lines[0]).toBe(
        'Part Name,Shape,Finish,Width (cm),Height (cm),Depth (cm),Width (mm),Height (mm),Depth (mm),X (mm),Y (mm),Z (mm)'
      );
      expect(lines[1]).toBe(
        '"Shelf, ""Top"" Board",box,Warm Oak,56.4,1.8,25,564,18,250,18,300,0'
      );
    });
  });
});
