import type {
  PlaneId,
  Point2D,
  TextureId,
  WoodPart,
  WoodagramProject,
} from '../types/project';
import { createId } from './geometry';

export interface StarterTemplate {
  id: string;
  name: string;
  subtitle: string;
  badge: string;
  createProject: () => WoodagramProject;
}

function makeBox(
  name: string,
  x: number,
  y: number,
  z: number,
  width: number,
  height: number,
  depth: number,
  texture: TextureId
): WoodPart {
  return {
    id: createId('part'),
    name,
    x,
    y,
    z,
    width,
    height,
    depth,
    texture,
    shape: 'box',
    extrudePlane: 'front',
    visible: true,
    locked: false,
  };
}

function makePolygon(
  name: string,
  x: number,
  y: number,
  z: number,
  width: number,
  height: number,
  depth: number,
  texture: TextureId,
  extrudePlane: PlaneId,
  points: Point2D[]
): WoodPart {
  return {
    id: createId('part'),
    name,
    x,
    y,
    z,
    width,
    height,
    depth,
    texture,
    shape: 'polygon',
    extrudePlane,
    points,
    visible: true,
    locked: false,
  };
}

function makeCylinder(
  name: string,
  x: number,
  y: number,
  z: number,
  width: number,
  height: number,
  depth: number,
  texture: TextureId,
  extrudePlane: PlaneId
): WoodPart {
  return {
    id: createId('part'),
    name,
    x,
    y,
    z,
    width,
    height,
    depth,
    texture,
    shape: 'cylinder',
    extrudePlane,
    visible: true,
    locked: false,
  };
}

function createBirdhouseStagesProject(): WoodagramProject {
  const stage1Id = createId('stage');
  const stage2Id = createId('stage');

  // Exact gable roof slope math:
  // Roof spans X: 0..200 (center ridge X = 100), Z: 25..205 (depth 180).
  // Underside slope line on left: Y_under(X) = 158 + 0.8 * X (158 at X=0, 174 at X=20, 186 at X=35, 238 at X=100).
  // Topside slope line on left:  Y_top(X)   = 175 + 0.8 * X (175 at X=0, 255 at X=100).
  // Roof bounding height: 255 - 158 = 97mm.
  const roofH = 97;

  return {
    version: 1,
    title: 'Birdhouse: Lump -> Parts',
    unit: 'mm',
    snapMm: 5,
    defaultThicknessMm: 15,
    defaultTexture: 'medium-wood',
    activeStageId: stage2Id,
    updatedAt: new Date().toISOString(),
    stages: [
      {
        id: stage1Id,
        name: '1. Solid Lump',
        description: 'Rough outer massing block and solid gable roof volume',
        parts: [
          makeBox('Body Lump', 20, 0, 40, 160, 170, 150, 'medium-wood'),
          makePolygon(
            'Gable Roof Lump',
            0,
            170,
            25,
            200,
            85,
            180,
            'streaky-white',
            'front',
            [
              { u: 0, v: 0 },
              { u: 1, v: 0 },
              { u: 0.5, v: 1 },
            ]
          ),
        ],
      },
      {
        id: stage2Id,
        name: '2. Cut into Boards',
        description: 'Clean 15mm joinery boards, sloped roof eaves, and walnut perch dowel',
        parts: [
          // Floor Base: X 20..180, Y 0..15, Z 40..190
          makeBox('Floor Base', 20, 0, 40, 160, 15, 150, 'dark-wood'),
          // Left Wall: X 20..35, Y 15..174, Z 40..190 (sits cleanly under roof underside Y_under(20)=174)
          makeBox('Left Wall', 20, 15, 40, 15, 159, 150, 'medium-wood'),
          // Right Wall: X 165..180, Y 15..174, Z 40..190
          makeBox('Right Wall', 165, 15, 40, 15, 159, 150, 'medium-wood'),
          // Back Wall: pentagon gable fitting X 35..165, Y 15..238, Z 175..190 flush beneath roof slopes
          makePolygon(
            'Back Wall',
            35,
            15,
            175,
            130,
            223,
            15,
            'medium-wood',
            'front',
            [
              { u: 0, v: 0 },
              { u: 1, v: 0 },
              { u: 1, v: (186 - 15) / 223 },
              { u: 0.5, v: 1 },
              { u: 0, v: (186 - 15) / 223 },
            ]
          ),
          // Front Wall (lower board below bird entrance): X 35..165, Y 15..120, Z 40..55
          makeBox('Front Wall Lower', 35, 15, 40, 130, 105, 15, 'light-wood'),
          // Front Left & Right Entrance Cheeks: Y 120..165, leaving 44mm x 45mm entrance opening X 78..122
          makeBox('Front Wall Left Cheek', 35, 120, 40, 43, 45, 15, 'light-wood'),
          makeBox('Front Wall Right Cheek', 122, 120, 40, 43, 45, 15, 'light-wood'),
          // Front Upper Gable: pentagon X 35..165, Y 165..238, Z 40..55
          makePolygon(
            'Front Wall Gable',
            35,
            165,
            40,
            130,
            73,
            15,
            'light-wood',
            'front',
            [
              { u: 0, v: 0 },
              { u: 1, v: 0 },
              { u: 1, v: (186 - 165) / 73 },
              { u: 0.5, v: 1 },
              { u: 0, v: (186 - 165) / 73 },
            ]
          ),
          // Left Roof Slope: X 0..100, Y 158..255, Z 25..205
          makePolygon(
            'Left Roof Slope',
            0,
            158,
            25,
            100,
            roofH,
            180,
            'streaky-white',
            'front',
            [
              { u: 0, v: 0 },
              { u: 1, v: 80 / roofH },
              { u: 1, v: 1 },
              { u: 0, v: 17 / roofH },
            ]
          ),
          // Right Roof Slope: X 100..200, Y 158..255, Z 25..205
          makePolygon(
            'Right Roof Slope',
            100,
            158,
            25,
            100,
            roofH,
            180,
            'streaky-white',
            'front',
            [
              { u: 0, v: 80 / roofH },
              { u: 1, v: 0 },
              { u: 1, v: 17 / roofH },
              { u: 0, v: 1 },
            ]
          ),
          // Perch Dowel: Z 5..40 protruding cleanly from Front Wall Lower at Z=40
          makeCylinder(
            'Perch Dowel',
            93,
            90,
            5,
            14,
            14,
            35,
            'dark-wood',
            'front'
          ),
        ],
      },
    ],
  };
}

function createBookshelfStagesProject(): WoodagramProject {
  const stage1Id = createId('stage');
  const stage2Id = createId('stage');

  return {
    version: 1,
    title: '3-Tier Oak Bookshelf',
    unit: 'mm',
    snapMm: 5,
    defaultThicknessMm: 18,
    defaultTexture: 'medium-wood',
    activeStageId: stage2Id,
    updatedAt: new Date().toISOString(),
    stages: [
      {
        id: stage1Id,
        name: '1. Solid Massing Lump',
        description: 'Overall 600 x 900 x 280 mm bookcase envelope',
        parts: [
          makeBox('Bookshelf Massing Block', 0, 0, 0, 600, 900, 280, 'medium-wood'),
        ],
      },
      {
        id: stage2Id,
        name: '2. Carcass & Shelves',
        description: '18mm oak sides, top, plinth, two shelves, and inset walnut back panel',
        parts: [
          makeBox('Left Side', 0, 0, 0, 18, 900, 280, 'medium-wood'),
          makeBox('Right Side', 582, 0, 0, 18, 900, 280, 'medium-wood'),
          makeBox('Top Board', 18, 882, 0, 564, 18, 280, 'medium-wood'),
          makeBox('Bottom Plinth Shelf', 18, 54, 0, 564, 18, 268, 'medium-wood'),
          makeBox('Front Plinth Kick', 18, 0, 12, 564, 54, 18, 'dark-wood'),
          makeBox('Lower Middle Shelf', 18, 330, 0, 564, 18, 268, 'light-wood'),
          makeBox('Upper Middle Shelf', 18, 606, 0, 564, 18, 268, 'light-wood'),
          makeBox('Walnut Back Panel', 18, 54, 268, 564, 828, 12, 'dark-wood'),
        ],
      },
    ],
  };
}

function createStepStoolProject(): WoodagramProject {
  const stageId = createId('stage');
  const sideProfilePoints: Point2D[] = [
    { u: 0, v: 0 },
    { u: 1, v: 0 },
    { u: 0.95, v: 1 },
    { u: 0.45, v: 1 },
    { u: 0.42, v: 0.5 },
    { u: 0.04, v: 0.5 },
  ];

  return {
    version: 1,
    title: 'Two-Step Craft Stool',
    unit: 'mm',
    snapMm: 5,
    defaultThicknessMm: 22,
    defaultTexture: 'medium-wood',
    activeStageId: stageId,
    updatedAt: new Date().toISOString(),
    stages: [
      {
        id: stageId,
        name: '1. Assembled Stool',
        description: 'Tapered stepped oak side legs with streaky-black and birch treads',
        parts: [
          makePolygon(
            'Left Tapered Leg',
            0,
            0,
            10,
            22,
            396,
            360,
            'medium-wood',
            'side',
            sideProfilePoints
          ),
          makePolygon(
            'Right Tapered Leg',
            398,
            0,
            10,
            22,
            396,
            360,
            'medium-wood',
            'side',
            sideProfilePoints.map((p) => ({ ...p }))
          ),
          makeBox('Lower Step Tread', 22, 198, 20, 376, 22, 165, 'streaky-black'),
          makeBox('Top Step Tread', 0, 396, 160, 420, 24, 215, 'light-wood'),
          makeBox('Rear Stretcher', 22, 85, 315, 376, 56, 20, 'light-wood'),
          makeBox('Upper Riser Apron', 22, 315, 175, 376, 62, 18, 'streaky-black'),
        ],
      },
    ],
  };
}

function createMonochromeTableProject(): WoodagramProject {
  const stageId = createId('stage');

  return {
    version: 1,
    title: 'Nordic Monochrome Side Table',
    unit: 'mm',
    snapMm: 5,
    defaultThicknessMm: 20,
    defaultTexture: 'streaky-white',
    activeStageId: stageId,
    updatedAt: new Date().toISOString(),
    stages: [
      {
        id: stageId,
        name: '1. Layered Table',
        description: 'Turned walnut legs supporting monochrome streaky white, grey, and black slabs',
        parts: [
          makeCylinder('Front-Left Walnut Leg', 30, 0, 30, 36, 476, 36, 'dark-wood', 'top'),
          makeCylinder('Front-Right Walnut Leg', 394, 0, 30, 36, 476, 36, 'dark-wood', 'top'),
          makeCylinder('Back-Left Walnut Leg', 30, 0, 394, 36, 476, 36, 'dark-wood', 'top'),
          makeCylinder('Back-Right Walnut Leg', 394, 0, 394, 36, 476, 36, 'dark-wood', 'top'),
          makeBox('Slate Grey Lower Shelf', 66, 150, 66, 328, 22, 328, 'streaky-grey'),
          makeBox('Charcoal Sub-Top Layer', 18, 476, 18, 424, 18, 424, 'streaky-black'),
          makeBox('Chalk White Tabletop', 0, 494, 0, 460, 26, 460, 'streaky-white'),
        ],
      },
    ],
  };
}

function createBlankWorkbenchProject(): WoodagramProject {
  const stageId = createId('stage');

  return {
    version: 1,
    title: 'Untitled Woodagram Project',
    unit: 'mm',
    snapMm: 10,
    defaultThicknessMm: 18,
    defaultTexture: 'medium-wood',
    activeStageId: stageId,
    updatedAt: new Date().toISOString(),
    stages: [
      {
        id: stageId,
        name: '1. Main Design',
        description: 'Empty workbench ready to sketch massing blocks or boards',
        parts: [],
      },
    ],
  };
}

export const STARTER_TEMPLATES: StarterTemplate[] = [
  {
    id: 'birdhouse-stages',
    name: 'Birdhouse: Lump -> Parts',
    subtitle: '2-stage workflow from rough massing lump to exact gable joinery & perch dowel',
    badge: '2 Stages',
    createProject: createBirdhouseStagesProject,
  },
  {
    id: 'bookshelf-stages',
    name: '3-Tier Oak Bookshelf',
    subtitle: '600x900x280 massing block broken into 18mm oak carcass, shelves & walnut back',
    badge: '2 Stages',
    createProject: createBookshelfStagesProject,
  },
  {
    id: 'step-stool',
    name: 'Two-Step Craft Stool',
    subtitle: 'Tapered stepped oak polygon legs with streaky-black & birch treads',
    badge: 'Polygon Craft',
    createProject: createStepStoolProject,
  },
  {
    id: 'monochrome-table',
    name: 'Nordic Monochrome Side Table',
    subtitle: 'Walnut cylinder legs with layered streaky-white, grey & black slabs',
    badge: 'Monochrome',
    createProject: createMonochromeTableProject,
  },
  {
    id: 'blank-workbench',
    name: 'Empty Workbench',
    subtitle: 'Clean floor grid ready to sketch from scratch',
    badge: 'Blank',
    createProject: createBlankWorkbenchProject,
  },
];

export function createDefaultProject(): WoodagramProject {
  return createBirdhouseStagesProject();
}
