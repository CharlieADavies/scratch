export type PlaneId = 'front' | 'side' | 'top';

export type ViewLayout = 'single' | 'quad';

export type TextureId =
  | 'light-wood'
  | 'medium-wood'
  | 'dark-wood'
  | 'streaky-white'
  | 'streaky-grey'
  | 'streaky-black';

export type PartShape = 'box' | 'polygon' | 'cylinder';

export type EditorTool =
  | 'select'
  | 'draw-box'
  | 'draw-wedge'
  | 'draw-gable'
  | 'draw-trapezoid'
  | 'draw-arch'
  | 'draw-cylinder'
  | 'draw-polygon'
  | 'split-saw'
  | 'split-planks'
  | 'bevel-corner'
  | 'cut-rect'
  | 'cut-hole'
  | 'cut-slot'
  | 'fillet-corner'
  | 'measure';

export type DisplayUnit = 'mm' | 'cm' | 'in';

export interface Point2D {
  /** Normalized horizontal coordinate [0..1] in extrudePlane */
  u: number;
  /** Normalized vertical coordinate [0..1] in extrudePlane */
  v: number;
}

export interface WorldPoint2D {
  u: number;
  v: number;
}

export interface WoodPart {
  id: string;
  name: string;
  /** Minimum corner in mm: x = Left->Right, y = Floor(0)->Up, z = Front(0)->Back */
  x: number;
  y: number;
  z: number;
  /** Positive 3D bounding extents in mm */
  width: number;
  height: number;
  depth: number;
  /** 3D cartoon texture preset */
  texture: TextureId;
  /** Geometry kind */
  shape: PartShape;
  /**
   * Which 2D plane defines the profile for 'polygon' or 'cylinder' shapes.
   * - 'front': profile is in (u=X, v=Y), extruded along Z (depth)
   * - 'side':  profile is in (u=Z, v=Y), extruded along X (width)
   * - 'top':   profile is in (u=X, v=Z), extruded along Y (height)
   */
  extrudePlane: PlaneId;
  /**
   * Normalized [0..1] outer polygon vertices in extrudePlane when shape === 'polygon'.
   * Ordered counter-clockwise in (u, v) where u increases right and v increases up.
   */
  points?: Point2D[];
  /**
   * Optional normalized [0..1] interior cutout/hole rings in extrudePlane when shape === 'polygon'.
   * Each ring is a closed loop of >= 3 vertices inside `points`.
   */
  holes?: Point2D[][];
  visible?: boolean;
  locked?: boolean;
}

export interface ProjectStage {
  id: string;
  name: string;
  description?: string;
  parts: WoodPart[];
}

export interface WoodagramProject {
  version: 1;
  title: string;
  unit: DisplayUnit;
  snapMm: number;
  defaultThicknessMm: number;
  defaultTexture: TextureId;
  activeStageId: string;
  stages: ProjectStage[];
  updatedAt: string;
}

export interface TexturePresetMeta {
  id: TextureId;
  label: string;
  shortLabel: string;
  category: 'wood' | 'monochrome';
  description: string;
  /** Representative CSS preview colors for 2D fills and swatches */
  baseHex: string;
  streakHex: string;
  borderHex: string;
}

export const TEXTURE_PRESETS: TexturePresetMeta[] = [
  {
    id: 'light-wood',
    label: 'Light Birch',
    shortLabel: 'Birch',
    category: 'wood',
    description: 'Pale blonde maple & birch grain',
    baseHex: '#ECD6AE',
    streakHex: '#CFA870',
    borderHex: '#6E5027',
  },
  {
    id: 'medium-wood',
    label: 'Warm Oak',
    shortLabel: 'Oak',
    category: 'wood',
    description: 'Golden honey oak & pine grain',
    baseHex: '#CC9255',
    streakHex: '#9E622B',
    borderHex: '#573314',
  },
  {
    id: 'dark-wood',
    label: 'Rich Walnut',
    shortLabel: 'Walnut',
    category: 'wood',
    description: 'Deep roasted walnut woodgrain',
    baseHex: '#6E462E',
    streakHex: '#462817',
    borderHex: '#28150B',
  },
  {
    id: 'streaky-white',
    label: 'Streaky White',
    shortLabel: 'White',
    category: 'monochrome',
    description: 'Chalky brushed white craft paint',
    baseHex: '#F5F3EE',
    streakHex: '#CFCAC0',
    borderHex: '#5F5B53',
  },
  {
    id: 'streaky-grey',
    label: 'Streaky Grey',
    shortLabel: 'Grey',
    category: 'monochrome',
    description: 'Weathered slate & pebble streaks',
    baseHex: '#9CA3AC',
    streakHex: '#6F7782',
    borderHex: '#3B4046',
  },
  {
    id: 'streaky-black',
    label: 'Streaky Black',
    shortLabel: 'Black',
    category: 'monochrome',
    description: 'Brushed charcoal & ebony streaks',
    baseHex: '#33373D',
    streakHex: '#565D67',
    borderHex: '#15171A',
  },
];

export interface PlaneMeta {
  id: PlaneId;
  label: string;
  shortLabel: string;
  shortcut: string;
  uAxis: 'x' | 'z';
  vAxis: 'y' | 'z';
  wAxis: 'z' | 'x' | 'y';
  uLabel: string;
  vLabel: string;
  wLabel: string;
  uShort: string;
  vShort: string;
  wShort: string;
  wNearLabel: string;
  wMidLabel: string;
  wFarLabel: string;
  uDimKey: 'width' | 'depth';
  vDimKey: 'height' | 'depth';
  wDimKey: 'depth' | 'width' | 'height';
  leftEdgeLabel: string;
  rightEdgeLabel: string;
  bottomEdgeLabel: string;
  topEdgeLabel: string;
  helperText: string;
}

export const PLANE_META: Record<PlaneId, PlaneMeta> = {
  front: {
    id: 'front',
    label: 'Front View',
    shortLabel: 'Front',
    shortcut: '1',
    uAxis: 'x',
    vAxis: 'y',
    wAxis: 'z',
    uLabel: 'Width (Left ↔ Right)',
    vLabel: 'Height (Floor ↕ Up)',
    wLabel: 'Depth (Front ↗ Back)',
    uShort: 'Width',
    vShort: 'Height',
    wShort: 'Depth',
    wNearLabel: 'Front',
    wMidLabel: 'Middle',
    wFarLabel: 'Back',
    uDimKey: 'width',
    vDimKey: 'height',
    wDimKey: 'depth',
    leftEdgeLabel: 'Left',
    rightEdgeLabel: 'Right',
    bottomEdgeLabel: 'Floor',
    topEdgeLabel: 'Up',
    helperText: 'Width × Height',
  },
  side: {
    id: 'side',
    label: 'Side View',
    shortLabel: 'Side',
    shortcut: '2',
    uAxis: 'z',
    vAxis: 'y',
    wAxis: 'x',
    uLabel: 'Depth (Front ↔ Back)',
    vLabel: 'Height (Floor ↕ Up)',
    wLabel: 'Width (Left ↗ Right)',
    uShort: 'Depth',
    vShort: 'Height',
    wShort: 'Width',
    wNearLabel: 'Left',
    wMidLabel: 'Center',
    wFarLabel: 'Right',
    uDimKey: 'depth',
    vDimKey: 'height',
    wDimKey: 'width',
    leftEdgeLabel: 'Front',
    rightEdgeLabel: 'Back',
    bottomEdgeLabel: 'Floor',
    topEdgeLabel: 'Up',
    helperText: 'Depth × Height',
  },
  top: {
    id: 'top',
    label: 'Top View',
    shortLabel: 'Top',
    shortcut: '3',
    uAxis: 'x',
    vAxis: 'z',
    wAxis: 'y',
    uLabel: 'Width (Left ↔ Right)',
    vLabel: 'Depth (Front ↕ Back)',
    wLabel: 'Height (Floor ↗ Up)',
    uShort: 'Width',
    vShort: 'Depth',
    wShort: 'Height',
    wNearLabel: 'Floor',
    wMidLabel: 'Middle',
    wFarLabel: 'Top',
    uDimKey: 'width',
    vDimKey: 'depth',
    wDimKey: 'height',
    leftEdgeLabel: 'Left',
    rightEdgeLabel: 'Right',
    bottomEdgeLabel: 'Front',
    topEdgeLabel: 'Back',
    helperText: 'Width × Depth',
  },
};
