import type {
  DisplayUnit,
  EditorTool,
  PlaneId,
  ProjectStage,
  TextureId,
  WoodPart,
  WoodagramProject,
} from './project';

export type CameraPreset = 'iso' | 'front' | 'side' | 'top';

export interface Preview3DHandle {
  setCameraPreset: (preset: CameraPreset) => void;
  zoomToFit: () => void;
  captureScreenshotPng: () => Promise<string>;
  exportGLB: (fileNamePrefix?: string) => Promise<Blob>;
  exportSTL: () => Blob;
  exportOBJ: () => Blob;
}

export interface Preview3DProps {
  parts: WoodPart[];
  ghostParts?: WoodPart[];
  selectedIds: string[];
  hoveredPartId?: string | null;
  activePlane: PlaneId;
  expanded: boolean;
  inQuadPane?: boolean;
  fitKey?: string;
  onToggleExpand: () => void;
  onSelectPart: (id: string | null, additive: boolean) => void;
  onHoverPart?: (id: string | null) => void;
}

export interface PartReplacementBatchItem {
  targetId: string;
  replacements: WoodPart[];
}

export interface Canvas2DProps {
  parts: WoodPart[];
  ghostParts?: WoodPart[];
  plane: PlaneId;
  tool: EditorTool;
  unit: DisplayUnit;
  snapMm: number;
  defaultThicknessMm: number;
  defaultTexture: TextureId;
  selectedIds: string[];
  hoveredPartId?: string | null;
  sawKerfMm?: number;
  drillDiameterMm?: number;
  cornerRadiusMm?: number;
  plankCount?: number;
  xrayMode?: boolean;
  showOverallDims?: boolean;
  isQuadPane?: boolean;
  isActivePane?: boolean;
  fitKey?: string;
  onActivatePane?: () => void;
  onSelectIds: (ids: string[]) => void;
  onHoverPart?: (id: string | null) => void;
  onAddPart: (part: WoodPart) => void;
  onUpdateParts: (updated: WoodPart[], commitHistory?: boolean) => void;
  onReplacePartWithParts: (
    targetId: string,
    replacements: WoodPart[],
    actionLabel?: string
  ) => void;
  onBatchReplaceParts?: (
    batch: PartReplacementBatchItem[],
    actionLabel?: string
  ) => void;
  onToolChange?: (tool: EditorTool) => void;
  onToggleXray?: () => void;
  onToggleOverallDims?: () => void;
}

export interface ExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  project: WoodagramProject;
  activeStage: ProjectStage;
  activePlane: PlaneId;
  preview3DRef: React.RefObject<Preview3DHandle | null>;
  onImportProject: (project: WoodagramProject) => void;
}
