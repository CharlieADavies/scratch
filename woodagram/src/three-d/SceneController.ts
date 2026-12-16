import {
  AbstractEngine,
  ArcRotateCamera,
  Color3,
  Color4,
  DirectionalLight,
  Engine,
  HemisphericLight,
  LinesMesh,
  Mesh,
  MeshBuilder,
  Node,
  NullEngine,
  PointerEventTypes,
  Scene,
  StandardMaterial,
  Tools,
  Vector3,
} from '@babylonjs/core';
import '@babylonjs/core/Culling/ray';
import '@babylonjs/core/Rendering/edgesRenderer';
import { GLTF2Export, OBJExport, STLExport } from '@babylonjs/serializers';
import type { CameraPreset } from '../types/handles';
import {
  TEXTURE_PRESETS,
  type PlaneId,
  type TextureId,
  type WoodPart,
} from '../types/project';
import {
  buildWoodPartVertexData,
  createWoodPartMesh,
  getPartGeometrySignature,
} from './geometry';
import { clearSceneTextureCache, getProceduralTexture } from './textures';

/** Transparent 1x1 warm-vellum PNG fallback for headless NullEngine test environments */
const FALLBACK_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==';

const INK_OUTLINE_DEFAULT = new Color4(0.15, 0.12, 0.1, 0.92);
const INK_OUTLINE_SELECTED = new Color4(0.86, 0.36, 0.14, 1.0);
const INK_OUTLINE_GHOST = new Color4(0.3, 0.42, 0.56, 0.36);

const EMISSIVE_SELECTED = new Color3(0.14, 0.07, 0.03);

const PRESET_BASE_HEX: Record<TextureId, string> = TEXTURE_PRESETS.reduce(
  (acc, item) => {
    acc[item.id] = item.baseHex;
    return acc;
  },
  {} as Record<TextureId, string>
);

interface ManagedPartEntry {
  mesh: Mesh;
  part: WoodPart;
  geometrySig: string;
  texture: TextureId;
  selected: boolean;
}

interface ManagedGhostEntry {
  mesh: Mesh;
  geometrySig: string;
}

export interface SceneControllerOptions {
  canvas: HTMLCanvasElement;
  onSelectPart: (id: string | null, additive: boolean) => void;
}

export class SceneController {
  private readonly canvas: HTMLCanvasElement;
  private readonly engine: AbstractEngine;
  private readonly isNullEngine: boolean;
  private readonly scene: Scene;
  private readonly camera: ArcRotateCamera;
  private onSelectPartCallback: (id: string | null, additive: boolean) => void;

  private readonly partEntries = new Map<string, ManagedPartEntry>();
  private readonly ghostEntries = new Map<string, ManagedGhostEntry>();
  private readonly materialCache = new Map<string, StandardMaterial>();
  private ghostMaterial: StandardMaterial | null = null;

  private helperMeshes: Mesh[] = [];
  private activePlaneFrame: LinesMesh | null = null;
  private activePlane: PlaneId = 'front';
  private workbenchSpanMm = 1200;
  private hasAutoFramedInitialParts = false;
  private disposed = false;

  private pointerDownX = 0;
  private pointerDownY = 0;
  private pointerDownButton = -1;

  constructor(options: SceneControllerOptions) {
    this.canvas = options.canvas;
    this.onSelectPartCallback = options.onSelectPart;

    const { engine, isNull } = SceneController.createEngineWithFallback(
      this.canvas
    );
    this.engine = engine;
    this.isNullEngine = isNull;

    this.scene = new Scene(this.engine);
    // Warm drafting-vellum studio background (#F4EFE6)
    this.scene.clearColor = new Color4(
      0xf4 / 255,
      0xef / 255,
      0xe6 / 255,
      1.0
    );

    // 1 Babylon unit = 1 mm
    this.camera = new ArcRotateCamera(
      'woodagram-camera',
      -Math.PI * 0.35,
      Math.PI * 0.36,
      950,
      new Vector3(220, 140, 140),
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

    this.setupStudioLighting();
    this.rebuildWorkbenchHelpers(1200);
    this.rebuildActivePlaneIndicator();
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
    // Soft studio dome light with warm workbench bounce
    const hemi = new HemisphericLight(
      'studio-hemi',
      new Vector3(0.25, 1.0, -0.25),
      this.scene
    );
    hemi.intensity = 0.8;
    hemi.diffuse = new Color3(1.0, 0.98, 0.94);
    hemi.groundColor = new Color3(0.58, 0.52, 0.45);
    hemi.specular = new Color3(0.1, 0.09, 0.08);

    // Angled key light for crisp cel-like planar face value separation
    const key = new DirectionalLight(
      'studio-key',
      new Vector3(-0.55, -0.82, 0.62).normalize(),
      this.scene
    );
    key.intensity = 0.52;
    key.diffuse = new Color3(1.0, 0.97, 0.91);
    key.specular = new Color3(0.18, 0.16, 0.14);

    // Subtle cool-warm back rim fill so rear faces stay readable
    const rim = new DirectionalLight(
      'studio-rim',
      new Vector3(0.65, -0.35, -0.65).normalize(),
      this.scene
    );
    rim.intensity = 0.18;
    rim.diffuse = new Color3(0.92, 0.95, 1.0);
    rim.specular = Color3.Black();
  }

  private markHelperMesh<T extends Mesh>(mesh: T, role: string): T {
    mesh.isPickable = false;
    mesh.metadata = { kind: 'helper', role };
    return mesh;
  }

  private rebuildWorkbenchHelpers(spanMm: number): void {
    for (const m of this.helperMeshes) {
      m.dispose(false, true);
    }
    this.helperMeshes = [];

    const half = Math.max(600, Math.ceil(spanMm / 200) * 100);
    const minX = -200;
    const maxX = Math.max(800, half * 1.4);
    const minZ = -150;
    const maxZ = Math.max(650, half * 1.2);
    const floorW = maxX - minX;
    const floorD = maxZ - minZ;

    // 1. Subtle workbench surface mat slightly below y = 0 to prevent z-fighting
    const floor = MeshBuilder.CreateGround(
      'helper-workbench-floor',
      { width: floorW, height: floorD, subdivisions: 1 },
      this.scene
    );
    floor.position.set((minX + maxX) * 0.5, -0.35, (minZ + maxZ) * 0.5);
    const floorMat = new StandardMaterial('helper-workbench-mat', this.scene);
    floorMat.diffuseColor = new Color3(0.91, 0.87, 0.8);
    floorMat.emissiveColor = new Color3(0.12, 0.11, 0.09);
    floorMat.specularColor = Color3.Black();
    floorMat.alpha = 0.55;
    floorMat.backFaceCulling = false;
    floorMat.zOffset = 2;
    floor.material = floorMat;
    this.helperMeshes.push(this.markHelperMesh(floor, 'workbench-floor'));

    // 2. Drafting grid lines (50mm minor, 100mm major) on y = -0.12
    const minorLines: Vector3[][] = [];
    const majorLines: Vector3[][] = [];
    const gridY = -0.12;
    const step = 50;

    for (let x = minX; x <= maxX + 0.1; x += step) {
      const line = [new Vector3(x, gridY, minZ), new Vector3(x, gridY, maxZ)];
      if (Math.abs(x % 100) < 0.1) {
        majorLines.push(line);
      } else {
        minorLines.push(line);
      }
    }
    for (let z = minZ; z <= maxZ + 0.1; z += step) {
      if (Math.abs(z) < 0.1) continue; // Front z = 0 gets dedicated accent ruler
      const line = [new Vector3(minX, gridY, z), new Vector3(maxX, gridY, z)];
      if (Math.abs(z % 100) < 0.1) {
        majorLines.push(line);
      } else {
        minorLines.push(line);
      }
    }

    if (minorLines.length > 0) {
      const minorGrid = MeshBuilder.CreateLineSystem(
        'helper-grid-minor',
        { lines: minorLines },
        this.scene
      );
      minorGrid.color = new Color3(0.76, 0.71, 0.64);
      minorGrid.alpha = 0.28;
      this.helperMeshes.push(this.markHelperMesh(minorGrid, 'workbench-grid'));
    }

    if (majorLines.length > 0) {
      const majorGrid = MeshBuilder.CreateLineSystem(
        'helper-grid-major',
        { lines: majorLines },
        this.scene
      );
      majorGrid.color = new Color3(0.62, 0.56, 0.48);
      majorGrid.alpha = 0.45;
      this.helperMeshes.push(this.markHelperMesh(majorGrid, 'workbench-grid'));
    }

    // 3. Front Edge Reference Ruler (z = 0) with 100mm ticks + origin vertical post
    const frontLines: Vector3[][] = [
      [new Vector3(minX, 0.05, 0), new Vector3(maxX, 0.05, 0)],
    ];
    for (let x = 0; x <= maxX; x += 100) {
      const tickLen = x % 200 === 0 ? 16 : 9;
      frontLines.push([
        new Vector3(x, 0.05, 0),
        new Vector3(x, 0.05, -tickLen),
      ]);
    }
    const frontRule = MeshBuilder.CreateLineSystem(
      'helper-front-edge',
      { lines: frontLines },
      this.scene
    );
    frontRule.color = new Color3(0.76, 0.38, 0.18);
    frontRule.alpha = 0.72;
    this.helperMeshes.push(this.markHelperMesh(frontRule, 'front-edge'));

    // Subtle origin triad at (0, 0, 0): +X right, +Y up, +Z depth
    const originAxes = MeshBuilder.CreateLineSystem(
      'helper-origin-axes',
      {
        lines: [
          [new Vector3(0, 0.15, 0), new Vector3(85, 0.15, 0)],
          [new Vector3(0, 0, 0), new Vector3(0, 85, 0)],
          [new Vector3(0, 0.15, 0), new Vector3(0, 0.15, 85)],
        ],
        colors: [
          [new Color4(0.82, 0.34, 0.2, 0.85), new Color4(0.82, 0.34, 0.2, 0.85)],
          [new Color4(0.26, 0.58, 0.34, 0.85), new Color4(0.26, 0.58, 0.34, 0.85)],
          [new Color4(0.24, 0.48, 0.76, 0.85), new Color4(0.24, 0.48, 0.76, 0.85)],
        ],
      },
      this.scene
    );
    this.helperMeshes.push(this.markHelperMesh(originAxes, 'origin-axes'));
  }

  private rebuildActivePlaneIndicator(): void {
    if (this.activePlaneFrame) {
      this.activePlaneFrame.dispose();
      this.activePlaneFrame = null;
    }

    const s = 260;
    let pts: Vector3[];
    let color: Color3;

    if (this.activePlane === 'front') {
      // XY frame at z = 0 (Front plane)
      pts = [
        new Vector3(0, 0, 0),
        new Vector3(s, 0, 0),
        new Vector3(s, s * 0.75, 0),
        new Vector3(0, s * 0.75, 0),
        new Vector3(0, 0, 0),
      ];
      color = new Color3(0.82, 0.4, 0.18);
    } else if (this.activePlane === 'side') {
      // ZY frame at x = 0 (Side plane)
      pts = [
        new Vector3(0, 0, 0),
        new Vector3(0, 0, s),
        new Vector3(0, s * 0.75, s),
        new Vector3(0, s * 0.75, 0),
        new Vector3(0, 0, 0),
      ];
      color = new Color3(0.24, 0.52, 0.76);
    } else {
      // XZ frame at y = 0.2 (Top plan plane)
      pts = [
        new Vector3(0, 0.2, 0),
        new Vector3(s, 0.2, 0),
        new Vector3(s, 0.2, s),
        new Vector3(0, 0.2, s),
        new Vector3(0, 0.2, 0),
      ];
      color = new Color3(0.26, 0.58, 0.36);
    }

    const frame = MeshBuilder.CreateLines(
      'helper-active-plane-frame',
      { points: pts },
      this.scene
    );
    frame.color = color;
    frame.alpha = 0.38;
    this.activePlaneFrame = this.markHelperMesh(frame, 'active-plane');
  }

  private setupPicking(): void {
    this.scene.onPointerObservable.add((pointerInfo) => {
      const evt = pointerInfo.event as PointerEvent | MouseEvent;
      if (pointerInfo.type === PointerEventTypes.POINTERDOWN) {
        this.pointerDownX = this.scene.pointerX;
        this.pointerDownY = this.scene.pointerY;
        this.pointerDownButton = typeof evt.button === 'number' ? evt.button : 0;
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

        const pick = this.scene.pick(
          this.scene.pointerX,
          this.scene.pointerY,
          (mesh) =>
            Boolean(
              mesh.isPickable &&
                mesh.isEnabled() &&
                mesh.isVisible &&
                mesh.metadata?.kind === 'part'
            )
        );

        if (pick?.hit && pick.pickedMesh?.metadata?.partId) {
          this.onSelectPartCallback(
            String(pick.pickedMesh.metadata.partId),
            Boolean(evt.shiftKey)
          );
        } else {
          this.onSelectPartCallback(null, false);
        }
      }
    });
  }

  private getPartMaterial(
    textureId: TextureId,
    selected: boolean
  ): StandardMaterial {
    const key = `${textureId}|${selected ? 'sel' : 'base'}`;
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
        PRESET_BASE_HEX[textureId] ?? '#C9935B'
      );
    }
    mat.ambientColor = new Color3(0.14, 0.13, 0.12);
    // Tight low cartoon/craft satin specular
    mat.specularColor = new Color3(0.14, 0.13, 0.11);
    mat.specularPower = 52;
    mat.emissiveColor = selected ? EMISSIVE_SELECTED.clone() : Color3.Black();
    mat.backFaceCulling = true;

    this.materialCache.set(key, mat);
    return mat;
  }

  private getGhostMaterial(): StandardMaterial {
    if (this.ghostMaterial) {
      return this.ghostMaterial;
    }
    const mat = new StandardMaterial('woodagram-mat-ghost', this.scene);
    mat.diffuseColor = new Color3(0.54, 0.67, 0.8);
    mat.emissiveColor = new Color3(0.18, 0.24, 0.31);
    mat.specularColor = Color3.Black();
    mat.alpha = 0.16;
    mat.backFaceCulling = true;
    this.ghostMaterial = mat;
    return mat;
  }

  private applyCartoonOutline(mesh: Mesh, part: WoodPart, selected: boolean): void {
    const epsilon = part.shape === 'cylinder' ? 0.88 : 0.99;
    mesh.enableEdgesRendering(epsilon);
    mesh.edgesWidth = selected ? 6.5 : 3.5;
    mesh.edgesColor = selected
      ? INK_OUTLINE_SELECTED.clone()
      : INK_OUTLINE_DEFAULT.clone();
  }

  public setOnSelectPart(
    cb: (id: string | null, additive: boolean) => void
  ): void {
    this.onSelectPartCallback = cb;
  }

  public setActivePlane(plane: PlaneId): void {
    if (this.activePlane === plane) return;
    this.activePlane = plane;
    this.rebuildActivePlaneIndicator();
  }

  public setParts(parts: WoodPart[], selectedIds: string[]): void {
    if (this.disposed) return;

    const selectedSet = new Set(selectedIds);
    const visibleParts = parts.filter((p) => p.visible !== false);
    const nextIds = new Set(visibleParts.map((p) => p.id));

    // Remove deleted or hidden parts
    for (const [id, entry] of this.partEntries.entries()) {
      if (!nextIds.has(id)) {
        entry.mesh.dispose(false, false);
        this.partEntries.delete(id);
      }
    }

    let maxCoordSpan = 1200;

    for (const part of visibleParts) {
      const isSelected = selectedSet.has(part.id);
      const geomSig = getPartGeometrySignature(part);
      const existing = this.partEntries.get(part.id);

      maxCoordSpan = Math.max(
        maxCoordSpan,
        Math.abs(part.x + part.width) * 1.4,
        Math.abs(part.z + part.depth) * 1.4
      );

      if (!existing) {
        const mesh = createWoodPartMesh(
          this.scene,
          part,
          `part-${part.name || part.id}`
        );
        mesh.isPickable = true;
        mesh.metadata = {
          kind: 'part',
          partId: part.id,
          partName: part.name,
        };
        mesh.material = this.getPartMaterial(part.texture, isSelected);
        this.applyCartoonOutline(mesh, part, isSelected);

        this.partEntries.set(part.id, {
          mesh,
          part,
          geometrySig: geomSig,
          texture: part.texture,
          selected: isSelected,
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
          this.applyCartoonOutline(existing.mesh, part, isSelected);
        } else if (existing.selected !== isSelected) {
          this.applyCartoonOutline(existing.mesh, part, isSelected);
        }

        if (
          existing.texture !== part.texture ||
          existing.selected !== isSelected
        ) {
          existing.mesh.material = this.getPartMaterial(part.texture, isSelected);
          existing.texture = part.texture;
        }
        existing.selected = isSelected;
      }
    }

    if (maxCoordSpan > this.workbenchSpanMm * 1.25) {
      this.workbenchSpanMm = Math.ceil(maxCoordSpan / 200) * 200;
      this.rebuildWorkbenchHelpers(this.workbenchSpanMm);
    }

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

      if (!existing) {
        const mesh = createWoodPartMesh(
          this.scene,
          part,
          `helper-ghost-${part.id}`
        );
        this.markHelperMesh(mesh, 'ghost');
        mesh.material = ghostMat;
        mesh.enableEdgesRendering(part.shape === 'cylinder' ? 0.88 : 0.99);
        mesh.edgesWidth = 1.6;
        mesh.edgesColor = INK_OUTLINE_GHOST.clone();

        this.ghostEntries.set(part.id, { mesh, geometrySig: geomSig });
      } else if (existing.geometrySig !== geomSig) {
        const vd = buildWoodPartVertexData(part);
        vd.applyToMesh(existing.mesh, false);
        existing.mesh.refreshBoundingInfo();
        existing.geometrySig = geomSig;
        existing.mesh.enableEdgesRendering(
          part.shape === 'cylinder' ? 0.88 : 0.99
        );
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

    const w = this.canvas.clientWidth || this.canvas.width || 350;
    const h = this.canvas.clientHeight || this.canvas.height || 255;
    const aspect = Math.max(0.35, w / Math.max(1, h));

    const halfVertFov = this.camera.fov * 0.5;
    const halfHorizFov = Math.atan(Math.tan(halfVertFov) * aspect);
    const limitingHalfFov = Math.max(0.18, Math.min(halfVertFov, halfHorizFov));

    const idealRadius = (sphereRadius / Math.sin(limitingHalfFov)) * 1.24;

    this.camera.setTarget(center);
    this.camera.radius = Math.min(
      this.camera.upperRadiusLimit ?? 30000,
      Math.max(this.camera.lowerRadiusLimit ?? 25, idealRadius)
    );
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
   * Returns ONLY actual visible WoodPart meshes (strictly excluding workbench floor, grids, axes, and ghost parts).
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
    const sourceMeshes = this.getExportablePartMeshes();
    const clones: Mesh[] = [];
    for (const src of sourceMeshes) {
      src.computeWorldMatrix(true);
      const clone = src.clone(`export-${src.name}`, null);
      if (clone) {
        clone.disableEdgesRendering();
        clone.computeWorldMatrix(true);
        clone.bakeCurrentTransformIntoVertices();
        clones.push(clone);
      }
    }
    return clones;
  }

  public async exportGLB(fileNamePrefix: string = 'woodagram'): Promise<Blob> {
    const cleanPrefix =
      (fileNamePrefix || 'woodagram').trim().replace(/\.glb$/i, '') ||
      'woodagram';

    const partMeshes = this.getExportablePartMeshes();
    const allowedNodes = new Set<Node>(partMeshes);

    const gltfData = await GLTF2Export.GLBAsync(this.scene, cleanPrefix, {
      shouldExportNode: (node) => allowedNodes.has(node),
      exportWithoutWaitingForScene: true,
    });

    const targetKey = `${cleanPrefix}.glb`;
    const directFile = gltfData.files[targetKey];
    if (directFile instanceof Blob) {
      return directFile;
    }

    for (const [name, content] of Object.entries(gltfData.files)) {
      if (name.toLowerCase().endsWith('.glb') && content instanceof Blob) {
        return content;
      }
    }

    return new Blob([], { type: 'model/gltf-binary' });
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

      const width = Math.max(350, this.canvas.width || 700);
      const height = Math.max(255, this.canvas.height || 510);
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
    this.partEntries.clear();
    this.ghostEntries.clear();
    this.materialCache.clear();
    this.ghostMaterial = null;
    this.helperMeshes = [];
    this.activePlaneFrame = null;

    clearSceneTextureCache(this.scene);
    this.scene.dispose();
    this.engine.dispose();
  }
}
