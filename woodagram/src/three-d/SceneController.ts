import {
  AbstractEngine,
  ArcRotateCamera,
  Color3,
  Color4,
  DirectionalLight,
  Engine,
  HemisphericLight,
  Mesh,
  MeshBuilder,
  NullEngine,
  PointerEventTypes,
  Scene,
  ShadowGenerator,
  StandardMaterial,
  Tools,
  Vector3,
  VertexData,
} from '@babylonjs/core';
import '@babylonjs/core/Culling/ray';
import '@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent';
import '@babylonjs/core/Rendering/edgesRenderer';
import { OBJExport, STLExport } from '@babylonjs/serializers';
import type { CameraPreset } from '../types/handles';
import {
  TEXTURE_PRESETS,
  type PlaneId,
  type TextureId,
  type WoodPart,
} from '../types/project';
import {
  SMOOTH_CURVE_COS_THRESHOLD,
  buildWoodPartVertexData,
  createWoodPartMesh,
  getPartGeometrySignature,
  partHasSmoothCurvedWalls,
} from './geometry';
import { buildPartsGlbBlob } from './glbBuilder';
import { clearSceneTextureCache, getProceduralTexture } from './textures';

/** Transparent 1x1 PNG fallback for headless NullEngine test environments */
const FALLBACK_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==';

/** Rich charcoal ink outline (#1B1714) */
const INK_OUTLINE_DEFAULT = new Color4(
  0x1b / 255,
  0x17 / 255,
  0x14 / 255,
  0.96
);
/** Warm golden-amber cross-view hover outline */
const INK_OUTLINE_HOVERED = new Color4(0.88, 0.52, 0.16, 1.0);
/** Vivid craft vermilion selection outline (#E04F16) */
const INK_OUTLINE_SELECTED = new Color4(
  0xe0 / 255,
  0x4f / 255,
  0x16 / 255,
  1.0
);
/** Subtle blueprint ghost outline */
const INK_OUTLINE_GHOST = new Color4(0.28, 0.4, 0.54, 0.34);

const EMISSIVE_HOVERED = new Color3(0.07, 0.04, 0.01);
const EMISSIVE_SELECTED = new Color3(0.12, 0.05, 0.015);

/** Exact UI axis colors (W = warm brick, H = forest sage, D = blueprint cobalt) */
const AXIS_COLOR_X_HEX = '#A63D2F';
const AXIS_COLOR_Y_HEX = '#2F6F4E';
const AXIS_COLOR_Z_HEX = '#2B5B84';
const ACTIVE_PLANE_ACCENT_HEX = '#C85A28';

type PartVisualState = 'default' | 'hovered' | 'selected';

const PRESET_BASE_HEX: Record<TextureId, string> = TEXTURE_PRESETS.reduce(
  (acc, item) => {
    acc[item.id] = item.baseHex;
    return acc;
  },
  {} as Record<TextureId, string>
);

interface WorkbenchLayoutMetrics {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  cornerR: number;
  perim2D: Array<{ x: number; z: number }>;
}

interface ManagedPartEntry {
  mesh: Mesh;
  part: WoodPart;
  geometrySig: string;
  texture: TextureId;
  visualState: PartVisualState;
}

interface ManagedGhostEntry {
  mesh: Mesh;
  geometrySig: string;
}

export interface SceneControllerOptions {
  canvas: HTMLCanvasElement;
  onSelectPart: (id: string | null, additive: boolean) => void;
  onHoverPart?: (id: string | null) => void;
}

export class SceneController {
  private readonly canvas: HTMLCanvasElement;
  private readonly engine: AbstractEngine;
  private readonly isNullEngine: boolean;
  private readonly scene: Scene;
  private readonly camera: ArcRotateCamera;
  private keyLight: DirectionalLight | null = null;
  private shadowGenerator: ShadowGenerator | null = null;
  private onSelectPartCallback: (id: string | null, additive: boolean) => void;
  private onHoverPartCallback?: (id: string | null) => void;

  private readonly partEntries = new Map<string, ManagedPartEntry>();
  private readonly ghostEntries = new Map<string, ManagedGhostEntry>();
  private readonly materialCache = new Map<string, StandardMaterial>();
  private ghostMaterial: StandardMaterial | null = null;

  private helperMeshes: Mesh[] = [];
  private triadMeshes: Mesh[] = [];
  private planeFrameMeshes: Mesh[] = [];
  private activePlane: PlaneId = 'front';
  private explodeFactor = 0;
  private hoveredPartId: string | null = null;
  private lastEmittedHoverId: string | null = null;

  private workbenchBoundsKey = '';
  private triadAnchorKey = '';
  private planeFrameKey = '';
  private lastWorkbenchMetrics: WorkbenchLayoutMetrics | null = null;
  private assemblyFrontLeft = { x: 0, z: 0 };
  private hasAutoFramedInitialParts = false;
  private disposed = false;

  private pointerDownX = 0;
  private pointerDownY = 0;
  private pointerDownButton = -1;

  private readonly handleCanvasPointerLeave = (): void => {
    this.pointerDownButton = -1;
    if (this.lastEmittedHoverId !== null) {
      this.lastEmittedHoverId = null;
      this.onHoverPartCallback?.(null);
    }
  };

  constructor(options: SceneControllerOptions) {
    this.canvas = options.canvas;
    this.onSelectPartCallback = options.onSelectPart;
    this.onHoverPartCallback = options.onHoverPart;

    const { engine, isNull } = SceneController.createEngineWithFallback(
      this.canvas
    );
    this.engine = engine;
    this.isNullEngine = isNull;

    this.scene = new Scene(this.engine);
    // Cool pale slate-mist studio backdrop (#DCE5EC) so warm woods & white/grey/black pop crisply
    this.scene.clearColor = new Color4(
      0xdc / 255,
      0xe5 / 255,
      0xec / 255,
      1.0
    );

    // 1 Babylon unit = 1 mm
    this.camera = new ArcRotateCamera(
      'woodagram-camera',
      -Math.PI * 0.35,
      Math.PI * 0.36,
      920,
      new Vector3(200, 130, 140),
      this.scene
    );
    this.camera.minZ = 1;
    this.camera.maxZ = 50000;
    this.camera.wheelPrecision = 0.6;
    this.camera.panningSensibility = 4;
    this.camera.lowerRadiusLimit = 25;
    this.camera.upperRadiusLimit = 30000;
    this.camera.lowerBetaLimit = 0.001;
    this.camera.upperBetaLimit = Math.PI - 0.02;
    this.camera.inertia = 0.72;
    this.camera.panningInertia = 0.72;
    this.camera.useNaturalPinchZoom = true;

    if (!this.isNullEngine) {
      try {
        this.camera.attachControl(this.canvas, true);
      } catch {
        // Ignore if DOM element lacks pointer event implementation in tests
      }
    }

    if (typeof this.canvas?.addEventListener === 'function') {
      this.canvas.addEventListener(
        'pointerleave',
        this.handleCanvasPointerLeave
      );
    }

    this.setupStudioLighting();
    this.rebuildWorkbenchHelpers(-140, 660, -120, 520);
    this.setupPicking();

    if (!this.isNullEngine) {
      this.engine.runRenderLoop(() => {
        if (!this.disposed && this.scene) {
          this.scene.render();
        }
      });
    }
  }

  private static createEngineWithFallback(canvas: HTMLCanvasElement): {
    engine: AbstractEngine;
    isNull: boolean;
  } {
    try {
      if (canvas && typeof canvas.getContext === 'function') {
        const gl =
          canvas.getContext('webgl2', {
            preserveDrawingBuffer: true,
            stencil: true,
            antialias: true,
          }) ||
          canvas.getContext('webgl', {
            preserveDrawingBuffer: true,
            stencil: true,
            antialias: true,
          });

        if (gl) {
          const engine = new Engine(
            canvas,
            true,
            {
              preserveDrawingBuffer: true,
              stencil: true,
              antialias: true,
            },
            true
          );
          return { engine, isNull: false };
        }
      }
    } catch {
      // Fall through to NullEngine when headless/JSDOM lacks WebGL
    }

    return { engine: new NullEngine(), isNull: true };
  }

  private setupStudioLighting(): void {
    // Cool-sky / warm-workbench hemispheric fill so shadow faces retain rich craft color
    const hemi = new HemisphericLight(
      'studio-hemi',
      new Vector3(0.0, 1.0, 0.0),
      this.scene
    );
    hemi.intensity = 0.54;
    hemi.diffuse = new Color3(0.96, 0.98, 1.0);
    hemi.groundColor = new Color3(0.56, 0.53, 0.5);
    hemi.specular = Color3.Black();

    // Bright warm key light from upper-front-right for unmistakable Top / Front / Side cel value separation
    const key = new DirectionalLight(
      'studio-key',
      new Vector3(-0.26, -0.75, 0.61).normalize(),
      this.scene
    );
    key.position = new Vector3(420, 1100, -760);
    key.intensity = 0.72;
    key.diffuse = new Color3(1.0, 0.97, 0.91);
    key.specular = new Color3(0.11, 0.1, 0.09);
    this.keyLight = key;

    // Gentle cool rear-left rim fill so back faces remain readable during 360° orbit
    const rim = new DirectionalLight(
      'studio-rim',
      new Vector3(0.68, -0.32, -0.66).normalize(),
      this.scene
    );
    rim.intensity = 0.16;
    rim.diffuse = new Color3(0.88, 0.94, 1.0);
    rim.specular = Color3.Black();

    // Soft tabletop studio shadow generator in WebGL mode
    if (!this.isNullEngine) {
      try {
        const sg = new ShadowGenerator(1024, key);
        if (this.engine instanceof Engine && this.engine.webGLVersion >= 2) {
          sg.usePercentageCloserFiltering = true;
          sg.filteringQuality = ShadowGenerator.QUALITY_MEDIUM;
        } else {
          sg.usePoissonSampling = true;
        }
        sg.darkness = 0.5;
        sg.bias = 0.001;
        sg.normalBias = 0.003;
        this.shadowGenerator = sg;
      } catch {
        this.shadowGenerator = null;
      }
    }
  }

  private markHelperMesh<T extends Mesh>(mesh: T, role: string): T {
    mesh.isPickable = false;
    mesh.metadata = { kind: 'helper', role };
    return mesh;
  }

  /**
   * Builds a clean, rounded-corner pale-stone studio workbench mat (#CFD8E0) at y = 0
   * with subtle clipped 100mm grid lines and a single subtle front edge line at z = 0.
   */
  private rebuildWorkbenchHelpers(
    rawMinX: number,
    rawMaxX: number,
    rawMinZ: number,
    rawMaxZ: number
  ): void {
    const minX = Math.floor(rawMinX / 100) * 100;
    const maxX = Math.ceil(rawMaxX / 100) * 100;
    const minZ = Math.floor(rawMinZ / 100) * 100;
    const maxZ = Math.ceil(rawMaxZ / 100) * 100;
    const boundsKey = `${minX}|${maxX}|${minZ}|${maxZ}`;
    if (boundsKey === this.workbenchBoundsKey && this.helperMeshes.length > 0) {
      this.rebuildAxisCornerTriad();
      this.rebuildActivePlaneFramingEdge();
      return;
    }
    this.workbenchBoundsKey = boundsKey;

    for (const m of this.helperMeshes) {
      m.dispose(false, true);
    }
    this.helperMeshes = [];

    const floorW = Math.max(400, maxX - minX);
    const floorD = Math.max(400, maxZ - minZ);
    const cornerR = Math.min(140, Math.floor(Math.min(floorW, floorD) * 0.22));
    const cx = (minX + maxX) * 0.5;
    const cz = (minZ + maxZ) * 0.5;
    const matY = -0.35;

    // Sample rounded-rectangle perimeter CCW in (X, Z) so triangle fan normal is +Y
    const cornerSteps = 10;
    const perim2D: Array<{ x: number; z: number }> = [];
    const corners = [
      { ox: maxX - cornerR, oz: maxZ - cornerR, a0: 0, a1: Math.PI * 0.5 },
      {
        ox: minX + cornerR,
        oz: maxZ - cornerR,
        a0: Math.PI * 0.5,
        a1: Math.PI,
      },
      {
        ox: minX + cornerR,
        oz: minZ + cornerR,
        a0: Math.PI,
        a1: Math.PI * 1.5,
      },
      {
        ox: maxX - cornerR,
        oz: minZ + cornerR,
        a0: Math.PI * 1.5,
        a1: Math.PI * 2,
      },
    ];

    for (const c of corners) {
      for (let s = 0; s <= cornerSteps; s++) {
        const theta = c.a0 + ((c.a1 - c.a0) * s) / cornerSteps;
        perim2D.push({
          x: c.ox + cornerR * Math.cos(theta),
          z: c.oz + cornerR * Math.sin(theta),
        });
      }
    }

    this.lastWorkbenchMetrics = {
      minX,
      maxX,
      minZ,
      maxZ,
      cornerR,
      perim2D,
    };

    // 1. Pale-stone rounded studio workbench mat (#CFD8E0 under studio key + hemi light)
    const floor = new Mesh('helper-workbench-floor', this.scene);
    const positions: number[] = [cx, matY, cz];
    const normals: number[] = [0, 1, 0];
    const indices: number[] = [];

    for (const p of perim2D) {
      positions.push(p.x, matY, p.z);
      normals.push(0, 1, 0);
    }
    const nPerim = perim2D.length;
    for (let i = 0; i < nPerim; i++) {
      const iCurr = 1 + i;
      const iNext = 1 + ((i + 1) % nPerim);
      indices.push(0, iCurr, iNext);
    }

    const matVd = new VertexData();
    matVd.positions = positions;
    matVd.normals = normals;
    matVd.indices = indices;
    matVd.applyToMesh(floor, false);

    const floorMat = new StandardMaterial('helper-workbench-mat', this.scene);
    // Tuned so unshadowed top surface renders at #CFD8E0 against #DCE5EC backdrop
    floorMat.diffuseColor = new Color3(0.768, 0.805, 0.846);
    floorMat.specularColor = Color3.Black();
    floorMat.emissiveColor = Color3.Black();
    floorMat.backFaceCulling = false;
    floorMat.zOffset = 2;
    floor.material = floorMat;
    floor.receiveShadows = !this.isNullEngine;
    this.helperMeshes.push(this.markHelperMesh(floor, 'workbench-floor'));

    // Subtle crisp perimeter rim around the rounded workbench mat
    const borderPts = perim2D.map((p) => new Vector3(p.x, -0.18, p.z));
    borderPts.push(borderPts[0].clone());
    const matBorder = MeshBuilder.CreateLines(
      'helper-workbench-border',
      { points: borderPts },
      this.scene
    );
    matBorder.color = new Color3(0xaf / 255, 0xbe / 255, 0xca / 255);
    matBorder.alpha = 0.65;
    this.helperMeshes.push(this.markHelperMesh(matBorder, 'workbench-border'));

    // Helper to clip interior lines cleanly to the rounded mat boundary
    const zInsetAtX = (x: number): number => {
      if (x < minX + cornerR) {
        const dx = minX + cornerR - x;
        return cornerR - Math.sqrt(Math.max(0, cornerR * cornerR - dx * dx));
      }
      if (x > maxX - cornerR) {
        const dx = x - (maxX - cornerR);
        return cornerR - Math.sqrt(Math.max(0, cornerR * cornerR - dx * dx));
      }
      return 0;
    };

    const xInsetAtZ = (z: number): number => {
      if (z < minZ + cornerR) {
        const dz = minZ + cornerR - z;
        return cornerR - Math.sqrt(Math.max(0, cornerR * cornerR - dz * dz));
      }
      if (z > maxZ - cornerR) {
        const dz = z - (maxZ - cornerR);
        return cornerR - Math.sqrt(Math.max(0, cornerR * cornerR - dz * dz));
      }
      return 0;
    };

    // 2. Crisp, subtle 100mm studio mat grid lines trimmed inside the rounded corners
    const gridLines: Vector3[][] = [];
    const gridY = -0.16;
    const gridStep = 100;

    for (let x = minX + gridStep; x <= maxX - gridStep + 0.1; x += gridStep) {
      const inset = zInsetAtX(x);
      if (minZ + inset < maxZ - inset - 1) {
        gridLines.push([
          new Vector3(x, gridY, minZ + inset),
          new Vector3(x, gridY, maxZ - inset),
        ]);
      }
    }
    for (let z = minZ + gridStep; z <= maxZ - gridStep + 0.1; z += gridStep) {
      if (Math.abs(z) < 0.1) continue; // z = 0 gets the single subtle front edge line
      const inset = xInsetAtZ(z);
      if (minX + inset < maxX - inset - 1) {
        gridLines.push([
          new Vector3(minX + inset, gridY, z),
          new Vector3(maxX - inset, gridY, z),
        ]);
      }
    }

    if (gridLines.length > 0) {
      const grid = MeshBuilder.CreateLineSystem(
        'helper-grid-major',
        { lines: gridLines },
        this.scene
      );
      grid.color = new Color3(0xb3 / 255, 0xc1 / 255, 0xcd / 255);
      grid.alpha = 0.5;
      this.helperMeshes.push(this.markHelperMesh(grid, 'workbench-grid'));
    }

    // 3. Single subtle front reference line at z = 0 (no comb clutter or floating 3D neon boxes)
    if (minZ <= 0 && maxZ >= 0) {
      const inset0 = xInsetAtZ(0);
      if (minX + inset0 < maxX - inset0 - 1) {
        const frontEdge = MeshBuilder.CreateLines(
          'helper-front-edge',
          {
            points: [
              new Vector3(minX + inset0, -0.08, 0),
              new Vector3(maxX - inset0, -0.08, 0),
            ],
          },
          this.scene
        );
        frontEdge.color = new Color3(0x7c / 255, 0x91 / 255, 0xa3 / 255);
        frontEdge.alpha = 0.62;
        this.helperMeshes.push(this.markHelperMesh(frontEdge, 'front-edge'));
      }
    }

    // 4. Delicate 65mm W/H/D 3D axis corner triad & active 2D plane framing edge
    this.rebuildAxisCornerTriad();
    this.rebuildActivePlaneFramingEdge();
  }

  private buildAxisArrowMesh(
    name: string,
    role: string,
    origin: Vector3,
    axis: 'x' | 'y' | 'z',
    colorHex: string
  ): Mesh {
    const AXIS_LEN = 65;
    const CONE_LEN = 11;
    const STEM_LEN = AXIS_LEN - CONE_LEN;

    const stem = MeshBuilder.CreateCylinder(
      `${name}-stem`,
      {
        height: STEM_LEN,
        diameter: 2.0,
        tessellation: 10,
      },
      this.scene
    );
    const cone = MeshBuilder.CreateCylinder(
      `${name}-cone`,
      {
        height: CONE_LEN,
        diameterTop: 0,
        diameterBottom: 5.8,
        tessellation: 12,
      },
      this.scene
    );

    if (axis === 'x') {
      stem.rotation.z = -Math.PI / 2;
      stem.position.set(origin.x + STEM_LEN * 0.5, origin.y, origin.z);
      cone.rotation.z = -Math.PI / 2;
      cone.position.set(
        origin.x + STEM_LEN + CONE_LEN * 0.5,
        origin.y,
        origin.z
      );
    } else if (axis === 'y') {
      stem.position.set(origin.x, origin.y + STEM_LEN * 0.5, origin.z);
      cone.position.set(
        origin.x,
        origin.y + STEM_LEN + CONE_LEN * 0.5,
        origin.z
      );
    } else {
      stem.rotation.x = Math.PI / 2;
      stem.position.set(origin.x, origin.y, origin.z + STEM_LEN * 0.5);
      cone.rotation.x = Math.PI / 2;
      cone.position.set(
        origin.x,
        origin.y,
        origin.z + STEM_LEN + CONE_LEN * 0.5
      );
    }

    const merged = Mesh.MergeMeshes([stem, cone], true, true) ?? stem;
    merged.name = name;
    merged.refreshBoundingInfo();

    const mat = new StandardMaterial(`${name}-mat`, this.scene);
    const col = Color3.FromHexString(colorHex);
    mat.disableLighting = true;
    mat.emissiveColor = col;
    mat.diffuseColor = col;
    mat.specularColor = Color3.Black();
    merged.material = mat;

    return this.markHelperMesh(merged, role);
  }

  /**
   * Draws a delicate 65mm 3D axis corner triad (+X=#A63D2F, +Y=#2F6F4E, +Z=#2B5B84)
   * at the front-left corner of the workbench mat just outside the assembly's front-left footprint.
   */
  private rebuildAxisCornerTriad(): void {
    const metrics = this.lastWorkbenchMetrics;
    if (!metrics) return;

    const { minX, maxX, minZ, maxZ, cornerR } = metrics;
    let ox = Math.min(maxX - 90, Math.max(minX + 20, this.assemblyFrontLeft.x - 82));
    let oz = Math.min(maxZ - 90, Math.max(minZ + 20, this.assemblyFrontLeft.z - 82));

    // Keep triad comfortably inside the front-left rounded corner of the workbench mat
    const cornerCx = minX + cornerR;
    const cornerCz = minZ + cornerR;
    if (ox < cornerCx && oz < cornerCz && cornerR > 24) {
      const dx = ox - cornerCx;
      const dz = oz - cornerCz;
      const dist = Math.hypot(dx, dz);
      const maxDist = cornerR - 20;
      if (dist > maxDist && dist > 1e-3) {
        const scale = maxDist / dist;
        ox = cornerCx + dx * scale;
        oz = cornerCz + dz * scale;
      }
    }

    const anchorKey = `${ox.toFixed(1)}|${oz.toFixed(1)}`;
    if (anchorKey === this.triadAnchorKey && this.triadMeshes.length > 0) {
      return;
    }
    this.triadAnchorKey = anchorKey;

    for (const m of this.triadMeshes) {
      m.dispose(false, true);
    }
    this.triadMeshes = [];

    const origin = new Vector3(ox, 0.8, oz);

    const originBead = MeshBuilder.CreateSphere(
      'helper-triad-origin',
      { diameter: 4.0, segments: 8 },
      this.scene
    );
    originBead.position.copyFrom(origin);
    const originMat = new StandardMaterial('helper-triad-origin-mat', this.scene);
    const originCol = Color3.FromHexString('#3A342E');
    originMat.disableLighting = true;
    originMat.emissiveColor = originCol;
    originMat.diffuseColor = originCol;
    originMat.specularColor = Color3.Black();
    originBead.material = originMat;
    this.triadMeshes.push(this.markHelperMesh(originBead, 'triad-origin'));

    this.triadMeshes.push(
      this.buildAxisArrowMesh(
        'helper-triad-x',
        'triad-x',
        origin,
        'x',
        AXIS_COLOR_X_HEX
      ),
      this.buildAxisArrowMesh(
        'helper-triad-y',
        'triad-y',
        origin,
        'y',
        AXIS_COLOR_Y_HEX
      ),
      this.buildAxisArrowMesh(
        'helper-triad-z',
        'triad-z',
        origin,
        'z',
        AXIS_COLOR_Z_HEX
      )
    );
  }

  /**
   * Renders a subtle, thin translucent framing edge on the workbench mat showing
   * which side `activePlane` (`front`, `side`, `top`) is currently viewing from.
   */
  private rebuildActivePlaneFramingEdge(): void {
    const metrics = this.lastWorkbenchMetrics;
    if (!metrics) return;

    const { minX, maxX, minZ, maxZ, cornerR, perim2D } = metrics;
    const nextKey = `${minX}|${maxX}|${minZ}|${maxZ}|${this.activePlane}`;
    if (nextKey === this.planeFrameKey && this.planeFrameMeshes.length > 0) {
      return;
    }
    this.planeFrameKey = nextKey;

    for (const m of this.planeFrameMeshes) {
      m.dispose(false, true);
    }
    this.planeFrameMeshes = [];

    const accent = Color3.FromHexString(ACTIVE_PLANE_ACCENT_HEX);
    const ribbonY = 0.05;
    const lineY = 0.09;
    const cx = (minX + maxX) * 0.5;
    const cz = (minZ + maxZ) * 0.5;

    const ribbon = new Mesh(
      `helper-active-plane-ribbon-${this.activePlane}`,
      this.scene
    );
    const rPos: number[] = [];
    const rNorm: number[] = [];
    const rInd: number[] = [];
    let linePoints: Vector3[] = [];

    if (this.activePlane === 'front') {
      const x0 = minX + cornerR;
      const x1 = maxX - cornerR;
      const z0 = minZ + 1.2;
      const z1 = minZ + 7.6;
      rPos.push(
        x0, ribbonY, z0,
        x1, ribbonY, z0,
        x1, ribbonY, z1,
        x0, ribbonY, z1,
        cx - 6.5, ribbonY, z1,
        cx + 6.5, ribbonY, z1,
        cx, ribbonY, z1 + 6.0
      );
      for (let i = 0; i < 7; i++) rNorm.push(0, 1, 0);
      rInd.push(0, 2, 1, 0, 3, 2, 4, 6, 5);
      linePoints = [new Vector3(x0, lineY, z0), new Vector3(x1, lineY, z0)];
    } else if (this.activePlane === 'side') {
      const z0 = minZ + cornerR;
      const z1 = maxZ - cornerR;
      const x1 = maxX - 1.2;
      const x0 = maxX - 7.6;
      rPos.push(
        x0, ribbonY, z0,
        x1, ribbonY, z0,
        x1, ribbonY, z1,
        x0, ribbonY, z1,
        x0, ribbonY, cz - 6.5,
        x0, ribbonY, cz + 6.5,
        x0 - 6.0, ribbonY, cz
      );
      for (let i = 0; i < 7; i++) rNorm.push(0, 1, 0);
      rInd.push(0, 2, 1, 0, 3, 2, 4, 5, 6);
      linePoints = [new Vector3(x1, lineY, z0), new Vector3(x1, lineY, z1)];
    } else {
      // 'top': thin translucent inner perimeter framing ring around the workbench mat
      const n = perim2D.length;
      for (let i = 0; i < n; i++) {
        const p = perim2D[i];
        const vx = cx - p.x;
        const vz = cz - p.z;
        const len = Math.hypot(vx, vz) || 1;
        const ux = vx / len;
        const uz = vz / len;
        const ox = p.x + ux * 1.2;
        const oz = p.z + uz * 1.2;
        const ix = p.x + ux * 6.0;
        const iz = p.z + uz * 6.0;
        rPos.push(ox, ribbonY, oz, ix, ribbonY, iz);
        rNorm.push(0, 1, 0, 0, 1, 0);
        linePoints.push(new Vector3(ox, lineY, oz));
      }
      if (linePoints.length > 0) {
        linePoints.push(linePoints[0].clone());
      }
      for (let i = 0; i < n; i++) {
        const next = (i + 1) % n;
        const o0 = i * 2;
        const i0 = i * 2 + 1;
        const o1 = next * 2;
        const i1 = next * 2 + 1;
        rInd.push(o0, i0, o1, i0, i1, o1);
      }
    }

    const vd = new VertexData();
    vd.positions = rPos;
    vd.normals = rNorm;
    vd.indices = rInd;
    vd.applyToMesh(ribbon, false);

    const ribbonMat = new StandardMaterial(
      `helper-active-plane-mat-${this.activePlane}`,
      this.scene
    );
    ribbonMat.disableLighting = true;
    ribbonMat.emissiveColor = accent;
    ribbonMat.diffuseColor = accent;
    ribbonMat.specularColor = Color3.Black();
    ribbonMat.alpha = this.activePlane === 'top' ? 0.2 : 0.3;
    ribbonMat.backFaceCulling = false;
    ribbon.material = ribbonMat;
    this.planeFrameMeshes.push(
      this.markHelperMesh(ribbon, `active-plane-frame-${this.activePlane}`)
    );

    if (linePoints.length >= 2) {
      const edgeLine = MeshBuilder.CreateLines(
        `helper-active-plane-edge-${this.activePlane}`,
        { points: linePoints },
        this.scene
      );
      edgeLine.color = accent;
      edgeLine.alpha = this.activePlane === 'top' ? 0.55 : 0.74;
      this.planeFrameMeshes.push(
        this.markHelperMesh(edgeLine, `active-plane-edge-${this.activePlane}`)
      );
    }
  }

  private pickPartIdAtScreen(x: number, y: number): string | null {
    const pick = this.scene.pick(x, y, (mesh) =>
      Boolean(
        mesh.isPickable &&
          mesh.isEnabled() &&
          mesh.isVisible &&
          mesh.metadata?.kind === 'part'
      )
    );
    if (pick?.hit && pick.pickedMesh?.metadata?.partId) {
      return String(pick.pickedMesh.metadata.partId);
    }
    return null;
  }

  private setupPicking(): void {
    this.scene.onPointerObservable.add((pointerInfo) => {
      const evt = pointerInfo.event as PointerEvent | MouseEvent | undefined;
      if (pointerInfo.type === PointerEventTypes.POINTERDOWN) {
        this.pointerDownX = this.scene.pointerX;
        this.pointerDownY = this.scene.pointerY;
        this.pointerDownButton =
          typeof evt?.button === 'number' ? evt.button : 0;
      } else if (pointerInfo.type === PointerEventTypes.POINTERMOVE) {
        const buttons = typeof evt?.buttons === 'number' ? evt.buttons : 0;
        if (buttons === 0 && this.pointerDownButton === -1) {
          const pickedId = this.pickPartIdAtScreen(
            this.scene.pointerX,
            this.scene.pointerY
          );
          if (pickedId !== this.lastEmittedHoverId) {
            this.lastEmittedHoverId = pickedId;
            this.onHoverPartCallback?.(pickedId);
          }
        }
      } else if (pointerInfo.type === PointerEventTypes.POINTERUP) {
        if (this.pointerDownButton !== 0) {
          this.pointerDownButton = -1;
          return;
        }
        this.pointerDownButton = -1;

        const movedPx = Math.hypot(
          this.scene.pointerX - this.pointerDownX,
          this.scene.pointerY - this.pointerDownY
        );
        if (movedPx > 5) {
          return;
        }

        const pickedId = this.pickPartIdAtScreen(
          this.scene.pointerX,
          this.scene.pointerY
        );
        if (pickedId) {
          this.onSelectPartCallback(pickedId, Boolean(evt?.shiftKey));
        } else {
          this.onSelectPartCallback(null, false);
        }
      }
    });
  }

  private resolvePartVisualState(
    partId: string,
    isSelected: boolean
  ): PartVisualState {
    if (isSelected) return 'selected';
    if (this.hoveredPartId === partId) return 'hovered';
    return 'default';
  }

  private getPartMaterial(
    textureId: TextureId,
    visualState: PartVisualState
  ): StandardMaterial {
    const key = `${textureId}|${visualState}`;
    const cached = this.materialCache.get(key);
    if (cached) {
      return cached;
    }

    const mat = new StandardMaterial(`woodagram-mat-${key}`, this.scene);
    const tex = getProceduralTexture(this.scene, textureId);
    if (!this.isNullEngine && tex.getContext()) {
      mat.diffuseTexture = tex;
      mat.diffuseColor = new Color3(1, 1, 1);
    } else {
      mat.diffuseColor = Color3.FromHexString(
        PRESET_BASE_HEX[textureId] ?? '#CE904E'
      );
    }
    mat.ambientColor = new Color3(0.08, 0.08, 0.08);
    // Crisp matte-satin craft maquette sheen
    mat.specularColor = new Color3(0.09, 0.085, 0.075);
    mat.specularPower = 64;
    mat.emissiveColor =
      visualState === 'selected'
        ? EMISSIVE_SELECTED.clone()
        : visualState === 'hovered'
          ? EMISSIVE_HOVERED.clone()
          : Color3.Black();
    mat.backFaceCulling = true;

    this.materialCache.set(key, mat);
    return mat;
  }

  private getGhostMaterial(): StandardMaterial {
    if (this.ghostMaterial) {
      return this.ghostMaterial;
    }
    const mat = new StandardMaterial('woodagram-mat-ghost', this.scene);
    mat.diffuseColor = new Color3(0.52, 0.65, 0.78);
    mat.emissiveColor = new Color3(0.16, 0.22, 0.28);
    mat.specularColor = Color3.Black();
    mat.alpha = 0.15;
    mat.backFaceCulling = true;
    this.ghostMaterial = mat;
    return mat;
  }

  private getOutlineEpsilon(part: WoodPart): number {
    if (part.shape === 'cylinder') {
      return 0.9;
    }
    if (partHasSmoothCurvedWalls(part)) {
      return SMOOTH_CURVE_COS_THRESHOLD; // ~0.9063 (cos 25°): crisp 90° hole rims without inner barrel stripes
    }
    return 0.985;
  }

  private applyCartoonOutline(
    mesh: Mesh,
    part: WoodPart,
    visualState: PartVisualState
  ): void {
    const epsilon = this.getOutlineEpsilon(part);
    mesh.enableEdgesRendering(epsilon);
    if (visualState === 'selected') {
      mesh.edgesWidth = 8.2;
      mesh.edgesColor = INK_OUTLINE_SELECTED.clone();
    } else if (visualState === 'hovered') {
      mesh.edgesWidth = 6.8;
      mesh.edgesColor = INK_OUTLINE_HOVERED.clone();
    } else {
      mesh.edgesWidth = 5.4;
      mesh.edgesColor = INK_OUTLINE_DEFAULT.clone();
    }
  }

  public setOnSelectPart(
    cb: (id: string | null, additive: boolean) => void
  ): void {
    this.onSelectPartCallback = cb;
  }

  public setOnHoverPart(cb?: (id: string | null) => void): void {
    this.onHoverPartCallback = cb;
  }

  public setHoveredPartId(id: string | null): void {
    if (this.disposed) return;
    const nextId = id ?? null;
    if (this.hoveredPartId === nextId) return;
    const prevId = this.hoveredPartId;
    this.hoveredPartId = nextId;

    for (const targetId of [prevId, nextId]) {
      if (!targetId) continue;
      const entry = this.partEntries.get(targetId);
      if (!entry) continue;
      const isSelected = entry.visualState === 'selected';
      const nextState = this.resolvePartVisualState(targetId, isSelected);
      if (entry.visualState !== nextState) {
        entry.visualState = nextState;
        entry.mesh.material = this.getPartMaterial(entry.texture, nextState);
        this.applyCartoonOutline(entry.mesh, entry.part, nextState);
      }
    }
  }

  public getHoveredPartId(): string | null {
    return this.hoveredPartId;
  }

  public setExplodeFactor(factor: number): void {
    if (this.disposed) return;
    const clamped = Math.max(
      0,
      Math.min(1, Number.isFinite(factor) ? factor : 0)
    );
    if (this.explodeFactor === clamped) return;
    this.explodeFactor = clamped;
    this.applyExplodeOffsets();
    this.updateShadowLightFraming();
  }

  public getExplodeFactor(): number {
    return this.explodeFactor;
  }

  private applyExplodeOffsets(): void {
    if (this.explodeFactor <= 0 || this.partEntries.size < 2) {
      for (const { mesh } of this.partEntries.values()) {
        mesh.position.set(0, 0, 0);
        mesh.computeWorldMatrix(true);
      }
      return;
    }

    let minX = Infinity;
    let minY = Infinity;
    let minZ = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    let maxZ = -Infinity;

    for (const { part } of this.partEntries.values()) {
      minX = Math.min(minX, part.x);
      minY = Math.min(minY, part.y);
      minZ = Math.min(minZ, part.z);
      maxX = Math.max(maxX, part.x + part.width);
      maxY = Math.max(maxY, part.y + part.height);
      maxZ = Math.max(maxZ, part.z + part.depth);
    }

    const cx = (minX + maxX) * 0.5;
    const cy = (minY + maxY) * 0.5;
    const cz = (minZ + maxZ) * 0.5;
    const f = this.explodeFactor * 0.85;

    for (const { mesh, part } of this.partEntries.values()) {
      const px = part.x + part.width * 0.5;
      const py = part.y + part.height * 0.5;
      const pz = part.z + part.depth * 0.5;
      const dx = px - cx;
      const dy = py - cy;
      const dz = pz - cz;

      mesh.position.set(
        dx * f,
        Math.max(-part.y * 0.25, dy * f + f * 18),
        dz * f
      );
      mesh.computeWorldMatrix(true);
    }
  }

  public setActivePlane(plane: PlaneId): void {
    if (this.activePlane === plane && this.planeFrameMeshes.length > 0) {
      return;
    }
    this.activePlane = plane;
    if (!this.disposed) {
      this.rebuildActivePlaneFramingEdge();
    }
  }

  public getActivePlane(): PlaneId {
    return this.activePlane;
  }

  private updateShadowLightFraming(): void {
    if (!this.keyLight) return;
    const { min, max } = this.computePartsBounds();
    const center = min.add(max).scale(0.5);
    const radius = Math.max(
      350,
      0.5 *
        Math.hypot(
          max.x - min.x,
          Math.max(100, max.y - min.y),
          max.z - min.z
        )
    );
    this.keyLight.position = center.subtract(
      this.keyLight.direction.scale(radius * 2.8)
    );
  }

  public setParts(parts: WoodPart[], selectedIds: string[]): void {
    if (this.disposed) return;

    const selectedSet = new Set(selectedIds);
    const visibleParts = parts.filter((p) => p.visible !== false);
    const nextIds = new Set(visibleParts.map((p) => p.id));

    // Remove deleted or hidden parts
    for (const [id, entry] of this.partEntries.entries()) {
      if (!nextIds.has(id)) {
        if (this.shadowGenerator) {
          this.shadowGenerator.removeShadowCaster(entry.mesh, false);
        }
        entry.mesh.dispose(false, false);
        this.partEntries.delete(id);
      }
    }

    let minPartX = 0;
    let maxPartX = 400;
    let minPartZ = 0;
    let maxPartZ = 300;
    if (visibleParts.length > 0) {
      minPartX = Infinity;
      maxPartX = -Infinity;
      minPartZ = Infinity;
      maxPartZ = -Infinity;
    }

    for (const part of visibleParts) {
      const isSelected = selectedSet.has(part.id);
      const visualState = this.resolvePartVisualState(part.id, isSelected);
      const geomSig = getPartGeometrySignature(part);
      const existing = this.partEntries.get(part.id);

      minPartX = Math.min(minPartX, part.x);
      maxPartX = Math.max(maxPartX, part.x + part.width);
      minPartZ = Math.min(minPartZ, part.z);
      maxPartZ = Math.max(maxPartZ, part.z + part.depth);

      if (!existing) {
        const mesh = createWoodPartMesh(
          this.scene,
          part,
          `part-${part.name || part.id}`
        );
        mesh.isPickable = true;
        mesh.receiveShadows = !this.isNullEngine;
        mesh.metadata = {
          kind: 'part',
          partId: part.id,
          partName: part.name,
        };
        mesh.material = this.getPartMaterial(part.texture, visualState);
        this.applyCartoonOutline(mesh, part, visualState);
        if (this.shadowGenerator) {
          this.shadowGenerator.addShadowCaster(mesh, false);
        }

        this.partEntries.set(part.id, {
          mesh,
          part,
          geometrySig: geomSig,
          texture: part.texture,
          visualState,
        });
      } else {
        existing.part = part;
        existing.mesh.name = `part-${part.name || part.id}`;
        existing.mesh.metadata = {
          kind: 'part',
          partId: part.id,
          partName: part.name,
        };

        if (existing.geometrySig !== geomSig) {
          const vd = buildWoodPartVertexData(part);
          vd.applyToMesh(existing.mesh, false);
          existing.mesh.refreshBoundingInfo();
          existing.geometrySig = geomSig;
          this.applyCartoonOutline(existing.mesh, part, visualState);
        } else if (existing.visualState !== visualState) {
          this.applyCartoonOutline(existing.mesh, part, visualState);
        }

        if (
          existing.texture !== part.texture ||
          existing.visualState !== visualState
        ) {
          existing.mesh.material = this.getPartMaterial(
            part.texture,
            visualState
          );
          existing.texture = part.texture;
        }
        existing.visualState = visualState;
      }
    }

    this.assemblyFrontLeft = {
      x: visibleParts.length > 0 ? minPartX : 0,
      z: visibleParts.length > 0 ? minPartZ : 0,
    };
    this.applyExplodeOffsets();

    // Keep the pale-stone workbench mat cleanly framing the assembly with generous margin
    const padX = Math.max(180, (maxPartX - minPartX) * 0.35);
    const padZ = Math.max(160, (maxPartZ - minPartZ) * 0.35);
    this.rebuildWorkbenchHelpers(
      Math.min(-140, minPartX - padX),
      Math.max(660, maxPartX + padX),
      Math.min(-120, minPartZ - padZ),
      Math.max(520, maxPartZ + padZ)
    );
    this.updateShadowLightFraming();

    if (!this.hasAutoFramedInitialParts && visibleParts.length > 0) {
      this.hasAutoFramedInitialParts = true;
      this.zoomToFit();
    }
  }

  public setGhostParts(ghostParts: WoodPart[] = []): void {
    if (this.disposed) return;

    const visibleGhosts = ghostParts.filter((p) => p.visible !== false);
    const nextIds = new Set(visibleGhosts.map((p) => p.id));

    for (const [id, entry] of this.ghostEntries.entries()) {
      if (!nextIds.has(id)) {
        entry.mesh.dispose(false, false);
        this.ghostEntries.delete(id);
      }
    }

    const ghostMat = this.getGhostMaterial();

    for (const part of visibleGhosts) {
      const geomSig = getPartGeometrySignature(part);
      const existing = this.ghostEntries.get(part.id);
      const eps = this.getOutlineEpsilon(part);

      if (!existing) {
        const mesh = createWoodPartMesh(
          this.scene,
          part,
          `helper-ghost-${part.id}`
        );
        this.markHelperMesh(mesh, 'ghost');
        mesh.material = ghostMat;
        mesh.enableEdgesRendering(eps);
        mesh.edgesWidth = 1.6;
        mesh.edgesColor = INK_OUTLINE_GHOST.clone();

        this.ghostEntries.set(part.id, { mesh, geometrySig: geomSig });
      } else if (existing.geometrySig !== geomSig) {
        const vd = buildWoodPartVertexData(part);
        vd.applyToMesh(existing.mesh, false);
        existing.mesh.refreshBoundingInfo();
        existing.geometrySig = geomSig;
        existing.mesh.enableEdgesRendering(eps);
        existing.mesh.edgesWidth = 1.6;
        existing.mesh.edgesColor = INK_OUTLINE_GHOST.clone();
      }
    }
  }

  private computePartsBounds(): {
    min: Vector3;
    max: Vector3;
  } {
    if (this.partEntries.size === 0) {
      return {
        min: new Vector3(0, 0, 0),
        max: new Vector3(400, 300, 300),
      };
    }

    let minX = Infinity;
    let minY = Infinity;
    let minZ = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    let maxZ = -Infinity;

    for (const { part } of this.partEntries.values()) {
      minX = Math.min(minX, part.x);
      minY = Math.min(minY, part.y);
      minZ = Math.min(minZ, part.z);
      maxX = Math.max(maxX, part.x + part.width);
      maxY = Math.max(maxY, part.y + part.height);
      maxZ = Math.max(maxZ, part.z + part.depth);
    }

    if (!Number.isFinite(minX)) {
      return {
        min: new Vector3(0, 0, 0),
        max: new Vector3(400, 300, 300),
      };
    }

    return {
      min: new Vector3(minX, minY, minZ),
      max: new Vector3(maxX, maxY, maxZ),
    };
  }

  public zoomToFit(): void {
    if (this.disposed) return;

    const { min, max } = this.computePartsBounds();
    const center = min.add(max).scale(0.5);
    const dx = Math.max(40, max.x - min.x);
    const dy = Math.max(40, max.y - min.y);
    const dz = Math.max(40, max.z - min.z);
    const sphereRadius = Math.max(60, 0.5 * Math.hypot(dx, dy, dz));

    const w = this.canvas.clientWidth || this.canvas.width || 300;
    const h = this.canvas.clientHeight || this.canvas.height || 215;
    const aspect = Math.max(0.35, w / Math.max(1, h));

    const halfVertFov = this.camera.fov * 0.5;
    const halfHorizFov = Math.atan(Math.tan(halfVertFov) * aspect);
    const limitingHalfFov = Math.max(0.18, Math.min(halfVertFov, halfHorizFov));

    const idealRadius = (sphereRadius / Math.sin(limitingHalfFov)) * 1.22;

    this.camera.setTarget(center);
    this.camera.radius = Math.min(
      this.camera.upperRadiusLimit ?? 30000,
      Math.max(this.camera.lowerRadiusLimit ?? 25, idealRadius)
    );
    this.updateShadowLightFraming();
  }

  public setCameraPreset(preset: CameraPreset): void {
    if (this.disposed) return;

    switch (preset) {
      case 'iso':
        this.camera.alpha = -Math.PI * 0.35;
        this.camera.beta = Math.PI * 0.36;
        break;
      case 'front':
        this.camera.alpha = -Math.PI / 2;
        this.camera.beta = Math.PI / 2;
        break;
      case 'side':
        this.camera.alpha = 0;
        this.camera.beta = Math.PI / 2;
        break;
      case 'top':
        this.camera.alpha = -Math.PI / 2;
        this.camera.beta = 0.001;
        break;
    }

    this.zoomToFit();
  }

  /**
   * Returns ONLY actual visible WoodPart meshes (strictly excluding workbench mat, grids, shadows, and ghost parts).
   */
  public getExportablePartMeshes(): Mesh[] {
    const meshes: Mesh[] = [];
    for (const entry of this.partEntries.values()) {
      if (entry.mesh && !entry.mesh.isDisposed()) {
        meshes.push(entry.mesh);
      }
    }
    return meshes;
  }

  private createBakedExportClones(): Mesh[] {
    const clones: Mesh[] = [];
    for (const entry of this.partEntries.values()) {
      if (entry.mesh && !entry.mesh.isDisposed()) {
        const exportMesh = createWoodPartMesh(
          this.scene,
          entry.part,
          `export-${entry.mesh.name}`
        );
        exportMesh.computeWorldMatrix(true);
        clones.push(exportMesh);
      }
    }
    return clones;
  }

  public async exportGLB(_fileNamePrefix: string = 'woodagram'): Promise<Blob> {
    const activeParts: WoodPart[] = [];
    for (const entry of this.partEntries.values()) {
      if (entry.mesh && !entry.mesh.isDisposed()) {
        activeParts.push(entry.part);
      }
    }
    return buildPartsGlbBlob(activeParts);
  }

  public exportSTL(): Blob {
    const bakedClones = this.createBakedExportClones();
    try {
      if (bakedClones.length === 0) {
        return new Blob(['solid woodagram\nendsolid woodagram\n'], {
          type: 'model/stl',
        });
      }
      const stlData = STLExport.CreateSTL(
        bakedClones,
        false,
        'woodagram',
        false,
        false
      );
      return new Blob([stlData], { type: 'model/stl' });
    } finally {
      for (const c of bakedClones) {
        c.dispose(false, false);
      }
    }
  }

  public exportOBJ(): Blob {
    const bakedClones = this.createBakedExportClones();
    try {
      if (bakedClones.length === 0) {
        return new Blob(['# Woodagram OBJ export\n'], {
          type: 'model/obj',
        });
      }
      const objText = OBJExport.OBJ(bakedClones, false, undefined, true);
      return new Blob([objText], { type: 'model/obj' });
    } finally {
      for (const c of bakedClones) {
        c.dispose(false, false);
      }
    }
  }

  public async captureScreenshotPng(): Promise<string> {
    if (this.disposed || this.isNullEngine) {
      return FALLBACK_PNG_DATA_URL;
    }

    try {
      this.scene.render();

      if (
        typeof this.canvas.toDataURL === 'function' &&
        this.canvas.width > 0 &&
        this.canvas.height > 0
      ) {
        const directDataUrl = this.canvas.toDataURL('image/png');
        if (
          typeof directDataUrl === 'string' &&
          directDataUrl.startsWith('data:image/png') &&
          directDataUrl.length > 64
        ) {
          return directDataUrl;
        }
      }

      const width = Math.max(300, this.canvas.width || 600);
      const height = Math.max(215, this.canvas.height || 430);
      const rtDataUrl = await Tools.CreateScreenshotUsingRenderTargetAsync(
        this.engine,
        this.camera,
        { width, height },
        'image/png',
        4,
        true
      );
      if (rtDataUrl && rtDataUrl.startsWith('data:image/png')) {
        return rtDataUrl;
      }
    } catch {
      // Fallback safely if WebGL screenshot readback is unavailable
    }

    return FALLBACK_PNG_DATA_URL;
  }

  public resize(): void {
    if (this.disposed) return;
    this.engine.resize();
  }

  public getScene(): Scene {
    return this.scene;
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    this.engine.stopRenderLoop();
    if (this.shadowGenerator) {
      this.shadowGenerator.dispose();
      this.shadowGenerator = null;
    }
    this.keyLight = null;
    this.partEntries.clear();
    this.ghostEntries.clear();
    this.materialCache.clear();
    this.ghostMaterial = null;
    this.helperMeshes = [];

    clearSceneTextureCache(this.scene);
    this.scene.dispose();
    this.engine.dispose();
  }
}
