export type PlaneId = 'front' | 'side' | 'top';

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
  | 'draw-trapezoid'
  | 'draw-cylinder'
  | 'draw-polygon'
  | 'split-saw';

export type DisplayUnit = 'mm' | 'cm' | 'in';

export interface Point2D {
  /** Normalized horizontal coordinate [0..1] in extrudePlane (or world mm when explicitly noted) */
  u: number;
  /** Normalized vertical coordinate [0..1] in extrudePlane (or world mm when explicitly noted) */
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
   * Normalized [0..1] polygon vertices in extrudePlane when shape === 'polygon'.
   * Ordered counter-clockwise in (u, v) where u increases right and v increases up.
   */
  points?: Point2D[];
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
    category: 'wood',
    description: 'Pale blonde maple & birch grain',
    baseHex: '#EAD3AC',
    streakHex: '#D5B584',
    borderHex: '#8E6D3F',
  },
  {
    id: 'medium-wood',
    label: 'Warm Oak',
    category: 'wood',
    description: 'Golden honey oak & pine grain',
    baseHex: '#C9935B',
    streakHex: '#A76F3B',
    borderHex: '#6B4420',
  },
  {
    id: 'dark-wood',
    label: 'Rich Walnut',
    category: 'wood',
    description: 'Deep roasted walnut woodgrain',
    baseHex: '#6F4932',
    streakHex: '#4E301F',
    borderHex: '#2F1B10',
  },
  {
    id: 'streaky-white',
    label: 'Streaky White',
    category: 'monochrome',
    description: 'Chalky brushed white craft paint',
    baseHex: '#F3F1EC',
    streakHex: '#D7D3CA',
    borderHex: '#7A766E',
  },
  {
    id: 'streaky-grey',
    label: 'Streaky Grey',
    category: 'monochrome',
    description: 'Weathered slate & pebble streaks',
    baseHex: '#9FA4AA',
    streakHex: '#777D84',
    borderHex: '#474B50',
  },
  {
    id: 'streaky-black',
    label: 'Streaky Black',
    category: 'monochrome',
    description: 'Brushed charcoal & ebony streaks',
    baseHex: '#35383C',
    streakHex: '#555A60',
    borderHex: '#181A1C',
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
    uDimKey: 'width',
    vDimKey: 'height',
    wDimKey: 'depth',
    leftEdgeLabel: 'Left',
    rightEdgeLabel: 'Right',
    bottomEdgeLabel: 'Workbench Floor (0)',
    topEdgeLabel: 'Up',
    helperText: 'Looking from the front. Draw Width × Height; Depth goes away from you.',
  },
  side: {
    id: 'side',
    label: 'Right Side View',
    shortLabel: 'Side',
    shortcut: '2',
    uAxis: 'z',
    vAxis: 'y',
    wAxis: 'x',
    uLabel: 'Depth (Front ↔ Back)',
    vLabel: 'Height (Floor ↕ Up)',
    wLabel: 'Width (Left ↗ Right)',
    uDimKey: 'depth',
    vDimKey: 'height',
    wDimKey: 'width',
    leftEdgeLabel: 'Front (0)',
    rightEdgeLabel: 'Back',
    bottomEdgeLabel: 'Workbench Floor (0)',
    topEdgeLabel: 'Up',
    helperText: 'Looking from the right side. Draw Depth × Height; Width goes across.',
  },
  top: {
    id: 'top',
    label: 'Top Plan View',
    shortLabel: 'Top',
    shortcut: '3',
    uAxis: 'x',
    vAxis: 'z',
    wAxis: 'y',
    uLabel: 'Width (Left ↔ Right)',
    vLabel: 'Depth (Front ↕ Back)',
    wLabel: 'Height (Floor ↗ Up)',
    uDimKey: 'width',
    vDimKey: 'depth',
    wDimKey: 'height',
    leftEdgeLabel: 'Left',
    rightEdgeLabel: 'Right',
    bottomEdgeLabel: 'Front (Closest to you)',
    topEdgeLabel: 'Back',
    helperText: 'Looking straight down from above. Draw Width × Depth; Height comes toward you.',
  },
};
