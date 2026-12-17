import { describe, expect, it, vi } from 'vitest';
import { STARTER_TEMPLATES } from '../../engine/templates';
import type { Point2D, WoodPart, WoodagramProject } from '../../types/project';
import {
  SHARE_HASH_PREFIX,
  clearShareHashFromWindow,
  decodeProjectFromUrlHash,
  encodeProjectToUrlHash,
  readShareHashFromWindow,
  writeShareHashToWindow,
} from '../urlShare';

function expectPointsClose(actual: Point2D[] | undefined, expected: Point2D[] | undefined) {
  if (!expected) {
    expect(actual).toBeUndefined();
    return;
  }
  expect(actual).toBeDefined();
  expect(actual!.length).toBe(expected.length);
  for (let i = 0; i < expected.length; i += 1) {
    expect(actual![i].u).toBeCloseTo(expected[i].u, 4);
    expect(actual![i].v).toBeCloseTo(expected[i].v, 4);
  }
}

function expectPartEquivalent(actual: WoodPart, expected: WoodPart) {
  expect(actual.id).toBeTruthy();
  expect(actual.name).toBe(expected.name);
  expect(actual.x).toBeCloseTo(expected.x, 2);
  expect(actual.y).toBeCloseTo(expected.y, 2);
  expect(actual.z).toBeCloseTo(expected.z, 2);
  expect(actual.width).toBeCloseTo(expected.width, 2);
  expect(actual.height).toBeCloseTo(expected.height, 2);
  expect(actual.depth).toBeCloseTo(expected.depth, 2);
  expect(actual.texture).toBe(expected.texture);
  expect(actual.shape).toBe(expected.shape);
  expect(actual.extrudePlane).toBe(expected.extrudePlane);
  expect(actual.visible).toBe(expected.visible !== false);
  expect(actual.locked).toBe(expected.locked === true);

  expectPointsClose(actual.points, expected.points);

  if (expected.holes && expected.holes.length > 0) {
    expect(actual.holes).toBeDefined();
    expect(actual.holes!.length).toBe(expected.holes.length);
    for (let i = 0; i < expected.holes.length; i += 1) {
      expectPointsClose(actual.holes![i], expected.holes[i]);
    }
  } else {
    expect(actual.holes).toBeUndefined();
  }
}

function expectProjectEquivalent(actual: WoodagramProject, expected: WoodagramProject) {
  expect(actual.version).toBe(1);
  expect(actual.title).toBe(expected.title);
  expect(actual.unit).toBe(expected.unit);
  expect(actual.snapMm).toBeCloseTo(expected.snapMm, 2);
  expect(actual.defaultThicknessMm).toBeCloseTo(expected.defaultThicknessMm, 2);
  expect(actual.defaultTexture).toBe(expected.defaultTexture);
  expect(actual.stages.length).toBe(expected.stages.length);

  const expectedActiveIdx = Math.max(
    0,
    expected.stages.findIndex((s) => s.id === expected.activeStageId)
  );
  const actualActiveIdx = actual.stages.findIndex((s) => s.id === actual.activeStageId);
  expect(actualActiveIdx).toBe(expectedActiveIdx);

  for (let s = 0; s < expected.stages.length; s += 1) {
    const expStage = expected.stages[s];
    const actStage = actual.stages[s];
    expect(actStage.id).toBeTruthy();
    expect(actStage.name).toBe(expStage.name);
    if (expStage.description?.trim()) {
      expect(actStage.description).toBe(expStage.description.trim());
    } else {
      expect(actStage.description).toBeUndefined();
    }
    expect(actStage.parts.length).toBe(expStage.parts.length);
    for (let p = 0; p < expStage.parts.length; p += 1) {
      expectPartEquivalent(actStage.parts[p], expStage.parts[p]);
    }
  }
}

describe('urlShare', () => {
  describe('starter templates lossless round-trip', () => {
    for (const template of STARTER_TEMPLATES) {
      it(`round-trips "${template.name}" losslessly`, async () => {
        const original = template.createProject();
        const encoded = await encodeProjectToUrlHash(
          original,
          'https://woodagram.app/workbench?mode=edit#old-hash'
        );

        expect(encoded.hash.startsWith(SHARE_HASH_PREFIX)).toBe(true);
        expect(encoded.url).toBe(
          `https://woodagram.app/workbench?mode=edit${encoded.hash}`
        );
        expect(encoded.encodedLength).toBe(encoded.hash.length);
        expect(encoded.rawJsonLength).toBe(JSON.stringify(original).length);

        const decodedFromHash = await decodeProjectFromUrlHash(encoded.hash);
        expect(decodedFromHash).not.toBeNull();
        expectProjectEquivalent(decodedFromHash!, original);

        const decodedFromFullUrl = await decodeProjectFromUrlHash(encoded.url);
        expect(decodedFromFullUrl).not.toBeNull();
        expectProjectEquivalent(decodedFromFullUrl!, original);
      });
    }
  });

  it('round-trips custom polygons with multiple holes, locked/hidden flags, non-default units/snap, and multiple stages', async () => {
    const customProject: WoodagramProject = {
      version: 1,
      title: 'Workshop Jig — Ø 25mm Router Plate',
      unit: 'in',
      snapMm: 2.5,
      defaultThicknessMm: 12.75,
      defaultTexture: 'streaky-black',
      activeStageId: 'stage-custom-3',
      updatedAt: '2026-12-17T08:00:00.000Z',
      stages: [
        {
          id: 'stage-custom-1',
          name: '1. Blank Stock',
          parts: [
            {
              id: 'p1',
              name: 'Hidden Guide Rail',
              x: -12.3456,
              y: 0,
              z: 10.1234,
              width: 300.555,
              height: 18.25,
              depth: 45,
              texture: 'light-wood',
              shape: 'box',
              extrudePlane: 'front',
              visible: false,
              locked: false,
            },
            {
              id: 'p2',
              name: 'Locked Side Fence',
              x: 0,
              y: 18.25,
              z: 0,
              width: 24,
              height: 80,
              depth: 220,
              texture: 'dark-wood',
              shape: 'box',
              extrudePlane: 'side',
              visible: true,
              locked: true,
            },
          ],
        },
        {
          id: 'stage-custom-2',
          name: '2. Routed Plate',
          description: 'Polygon with two interior cutouts and a locked+hidden dowel',
          parts: [
            {
              id: 'p3',
              name: 'Perforated Faceplate',
              x: 15,
              y: 0,
              z: 20,
              width: 240,
              height: 180,
              depth: 12.7,
              texture: 'streaky-grey',
              shape: 'polygon',
              extrudePlane: 'top',
              points: [
                { u: 0.05, v: 0 },
                { u: 0.95, v: 0 },
                { u: 1, v: 0.1 },
                { u: 1, v: 0.9 },
                { u: 0.95, v: 1 },
                { u: 0.05, v: 1 },
                { u: 0, v: 0.9 },
                { u: 0, v: 0.1 },
              ],
              holes: [
                [
                  { u: 0.2, v: 0.2 },
                  { u: 0.2, v: 0.4 },
                  { u: 0.4, v: 0.4 },
                  { u: 0.4, v: 0.2 },
                ],
                [
                  { u: 0.6, v: 0.55 },
                  { u: 0.6, v: 0.8 },
                  { u: 0.85, v: 0.8 },
                  { u: 0.85, v: 0.55 },
                ],
              ],
              visible: true,
              locked: true,
            },
            {
              id: 'p4',
              name: 'Hidden Locked Pin',
              x: 110,
              y: 12.7,
              z: 90,
              width: 16,
              height: 40,
              depth: 16,
              texture: 'streaky-white',
              shape: 'cylinder',
              extrudePlane: 'top',
              visible: false,
              locked: true,
            },
          ],
        },
        {
          id: 'stage-custom-3',
          name: '3. Final Assembly',
          parts: [],
        },
      ],
    };

    const encoded = await encodeProjectToUrlHash(customProject);
    const decoded = await decodeProjectFromUrlHash(encoded.hash);

    expect(decoded).not.toBeNull();
    expectProjectEquivalent(decoded!, customProject);

    // Explicitly verify flags & active stage selection
    expect(decoded!.activeStageId).toBe(decoded!.stages[2].id);
    expect(decoded!.unit).toBe('in');
    expect(decoded!.stages[0].parts[0].visible).toBe(false);
    expect(decoded!.stages[0].parts[0].locked).toBe(false);
    expect(decoded!.stages[0].parts[1].visible).toBe(true);
    expect(decoded!.stages[0].parts[1].locked).toBe(true);
    expect(decoded!.stages[1].parts[0].holes?.length).toBe(2);
    expect(decoded!.stages[1].parts[1].visible).toBe(false);
    expect(decoded!.stages[1].parts[1].locked).toBe(true);
  });

  it('achieves strong compression efficiency compared to raw JSON', async () => {
    for (const template of STARTER_TEMPLATES) {
      if (template.id === 'blank-workbench') continue;
      const project = template.createProject();
      const encoded = await encodeProjectToUrlHash(project);

      expect(encoded.hash.startsWith('#w=1.')).toBe(true);
      expect(encoded.encodedLength).toBeLessThan(encoded.rawJsonLength * 0.45);
      expect(encoded.savingsPercent).toBeGreaterThanOrEqual(55);
    }
  });

  it('falls back cleanly to v0 uncompressed compact format when CompressionStream is unavailable', async () => {
    const project = STARTER_TEMPLATES[0].createProject();
    const originalCS = globalThis.CompressionStream;
    try {
      // @ts-expect-error simulating environment without CompressionStream
      globalThis.CompressionStream = undefined;
      const encoded = await encodeProjectToUrlHash(project);
      expect(encoded.hash.startsWith('#w=0.')).toBe(true);
      expect(encoded.encodedLength).toBeLessThan(encoded.rawJsonLength);

      const decoded = await decodeProjectFromUrlHash(encoded.hash);
      expect(decoded).not.toBeNull();
      expectProjectEquivalent(decoded!, project);
    } finally {
      globalThis.CompressionStream = originalCS;
    }
  });

  it('accepts raw payload without #w= prefix when decoding', async () => {
    const project = STARTER_TEMPLATES[1].createProject();
    const encoded = await encodeProjectToUrlHash(project);
    const rawPayload = encoded.hash.slice(SHARE_HASH_PREFIX.length);

    const decoded = await decodeProjectFromUrlHash(rawPayload);
    expect(decoded).not.toBeNull();
    expectProjectEquivalent(decoded!, project);
  });

  it('returns null safely without throwing on empty, corrupted, or unknown-version hashes', async () => {
    const encodeJsonToV0 = (value: unknown): string => {
      const bytes = new TextEncoder().encode(JSON.stringify(value));
      let binary = '';
      for (let i = 0; i < bytes.length; i += 1) {
        binary += String.fromCharCode(bytes[i]);
      }
      const b64url = btoa(binary)
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/g, '');
      return `#w=0.${b64url}`;
    };

    const invalidInputs = [
      '',
      '   ',
      '#',
      '#other=123',
      '#w=',
      '#w=1.',
      '#w=.abc',
      '#w=2.eyJhIjoxfQ',
      '#w=99.AAAA',
      '#w=1.!!!not-base64!!!',
      '#w=1.AAAA', // invalid deflate stream
      '#w=0.bm90LWpzb24', // base64url("not-json")
      '#w=0.e30', // base64url("{}")
      '#w=0.W10', // base64url("[]")
      // Valid JSON tuple but empty stages array:
      encodeJsonToV0(['T', 0, 5, 18, 1, 0, []]),
      // Valid JSON tuple but invalid unit code (9):
      encodeJsonToV0(['T', 9, 5, 18, 1, 0, [['S', []]]]),
      // Valid JSON tuple but negative part width:
      encodeJsonToV0(['T', 0, 5, 18, 1, 0, [['S', [['P', 0, 0, 0, -10, 10, 10, 0, 0]]]]]),
      // Polygon with fewer than 3 points:
      encodeJsonToV0([
        'T',
        0,
        5,
        18,
        1,
        0,
        [['S', [['P', 0, 0, 0, 10, 10, 10, 0, 0, [1, 0, [0, 0, 1, 1]]]]]],
      ]),
    ];

    for (const input of invalidInputs) {
      await expect(decodeProjectFromUrlHash(input)).resolves.toBeNull();
    }
  });

  it('handles window hash helpers safely in Node and with mocked window', () => {
    // In Node (no window), helpers should not throw
    expect(readShareHashFromWindow()).toBeNull();
    expect(() => writeShareHashToWindow('#w=1.abc')).not.toThrow();
    expect(() => clearShareHashFromWindow()).not.toThrow();

    // With mocked window
    const replaceState = vi.fn((_data: unknown, _unused: string, url?: string | URL | null) => {
      if (typeof url === 'string') {
        const hashIdx = url.indexOf('#');
        mockLocation.hash = hashIdx === -1 ? '' : url.slice(hashIdx);
      }
    });
    const mockLocation = {
      origin: 'https://woodagram.app',
      pathname: '/editor',
      search: '?lang=en',
      hash: '',
    };

    vi.stubGlobal('window', {
      location: mockLocation,
      history: { replaceState },
    });

    try {
      expect(readShareHashFromWindow()).toBeNull();

      writeShareHashToWindow('#w=1.abcXYZ');
      expect(replaceState).toHaveBeenCalledWith(null, '', '/editor?lang=en#w=1.abcXYZ');
      expect(readShareHashFromWindow()).toBe('#w=1.abcXYZ');

      clearShareHashFromWindow();
      expect(replaceState).toHaveBeenLastCalledWith(null, '', '/editor?lang=en');
      expect(readShareHashFromWindow()).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
