import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Lock, Maximize2, Minus, Plus } from 'lucide-react';
import {
  PLANE_META,
  type EditorTool,
  type PlaneId,
  type WoodPart,
  type WorldPoint2D,
} from '../../types/project';
import type {
  Canvas2DProps,
  PartReplacementBatchItem,
} from '../../types/handles';
import {
  computeAssemblyBounds,
  computeNearestNeighborGaps2D,
  createCapsulePolygon2D,
  createCirclePolygon2D,
  createPresetShapePart,
  createRectPolygon2D,
  cutPartWithPolygon2D,
  formatLength,
  getPartBounds2D,
  getPartSvgPath2D,
  getPartWorldHoles2D,
  getPartWorldOutline2D,
  hitTestPart2D,
  modifyAllPartCorners2D,
  modifyPartCorner2D,
  normalizeWorldPolygonToPart,
  parseLengthInput,
  setPartBounds2D,
  snapValue,
  splitPartByLine2D,
  splitPartEqualSlices,
} from '../../engine';
import {
  CanvasPatterns,
  getTexturePatternId,
  getTexturePreset,
} from './CanvasPatterns';
import { CanvasRulers } from './CanvasRulers';
import {
  MAX_ZOOM,
  MIN_ZOOM,
  RULER_LEFT,
  RULER_TOP,
  boxesIntersect,
  computeDotStepMm,
  computeMoveAlignment,
  computePointAlignment,
  computePolygonCentroid,
  computeResizedBounds,
  computeSawEndPoint,
  constrainSquareDrawPoint,
  getCursorClassForHandle,
  getPartBox2D,
  getResizeHandlePlacements,
  mergeBoxes2D,
  prepareNormalizedPolygon,
  preserveHolesOnVertexEdit,
  resolveCutTargets,
  resolveSawTargets,
  ringsToSvgPath,
  screenToWorld,
  sortPartsByDepth,
  worldToScreen,
  type AlignmentGuide,
  type Box2D,
  type ResizeHandleId,
} from './canvasHelpers';
import './Canvas2D.css';

type PresetDragShape =
  | 'box'
  | 'wedge'
  | 'gable'
  | 'trapezoid'
  | 'arch'
  | 'cylinder';

interface TapeMeasurement {
  start: WorldPoint2D;
  end: WorldPoint2D;
}

type DragState =
  | {
      kind: 'pan';
      startScreenX: number;
      startScreenY: number;
      origPanX: number;
      origPanY: number;
    }
  | {
      kind: 'marquee';
      startWorld: WorldPoint2D;
      currentWorld: WorldPoint2D;
      startScreen: { x: number; y: number };
      currentScreen: { x: number; y: number };
      additive: boolean;
    }
  | {
      kind: 'move';
      startWorld: WorldPoint2D;
      startScreen: { x: number; y: number };
      clickedId: string;
      wasAlreadySelected: boolean;
      additive: boolean;
      hasMoved: boolean;
      movableOrigParts: WoodPart[];
      origMovableBox: Box2D | null;
      otherBoxes: Box2D[];
      latestUpdated: WoodPart[];
      liveDelta: { du: number; dv: number };
      lockedAxis?: 'u' | 'v';
      freeSnap?: boolean;
      cursorScreen: { x: number; y: number };
    }
  | {
      kind: 'resize';
      handle: ResizeHandleId;
      origPart: WoodPart;
      origBox: Box2D;
      otherBoxes: Box2D[];
      hasMoved: boolean;
      latestPart: WoodPart;
      liveSpan: { uSpan: number; vSpan: number };
      cursorScreen: { x: number; y: number };
    }
  | {
      kind: 'vertex';
      vertexIndex: number;
      origPart: WoodPart;
      origWorldPts: WorldPoint2D[];
      origWorldHoles: WorldPoint2D[][];
      otherBoxes: Box2D[];
      hasMoved: boolean;
      latestPart: WoodPart;
      livePt: WorldPoint2D;
      cursorScreen: { x: number; y: number };
    }
  | {
      kind: 'draw-shape';
      shapeKind: PresetDragShape;
      startWorld: WorldPoint2D;
      currentWorld: WorldPoint2D;
      otherBoxes: Box2D[];
      cursorScreen: { x: number; y: number };
    }
  | {
      kind: 'saw';
      startWorld: WorldPoint2D;
      currentWorld: WorldPoint2D;
      cursorScreen: { x: number; y: number };
    }
  | {
      kind: 'cut-rect';
      startWorld: WorldPoint2D;
      currentWorld: WorldPoint2D;
      otherBoxes: Box2D[];
      cursorScreen: { x: number; y: number };
    }
  | {
      kind: 'cut-hole';
      centerWorld: WorldPoint2D;
      currentWorld: WorldPoint2D;
      radiusMm: number;
      isClickDefault: boolean;
      cursorScreen: { x: number; y: number };
    }
  | {
      kind: 'cut-slot';
      startWorld: WorldPoint2D;
      currentWorld: WorldPoint2D;
      cursorScreen: { x: number; y: number };
    }
  | {
      kind: 'measure';
      startWorld: WorldPoint2D;
      currentWorld: WorldPoint2D;
      cursorScreen: { x: number; y: number };
    };

interface InlineDimEdit {
  partId: string;
  field: 'uSpan' | 'vSpan' | 'wSpan';
  label: string;
  screenX: number;
  screenY: number;
  value: string;
}

function toolToPresetShape(tool: EditorTool): PresetDragShape | null {
  switch (tool) {
    case 'draw-box':
      return 'box';
    case 'draw-wedge':
      return 'wedge';
    case 'draw-gable':
      return 'gable';
    case 'draw-trapezoid':
      return 'trapezoid';
    case 'draw-arch':
      return 'arch';
    case 'draw-cylinder':
      return 'cylinder';
    default:
      return null;
  }
}

function getToolBannerText(tool: EditorTool): string | null {
  switch (tool) {
    case 'draw-box':
      return 'Board — Drag to sketch a board (or click for 120 × 80)';
    case 'draw-wedge':
      return 'Wedge — Drag to sketch a sloped ramp or bracket';
    case 'draw-gable':
      return 'Gable — Drag to sketch a pitched roof or wall';
    case 'draw-trapezoid':
      return 'Taper — Drag to sketch an angled or mitred board';
    case 'draw-arch':
      return 'Arch — Drag to sketch a dome-top board';
    case 'draw-cylinder':
      return 'Round — Drag to sketch a dowel or disc';
    case 'draw-polygon':
      return 'Polygon — Click corners to trace, Enter to finish';
    case 'split-saw':
      return 'Saw — Drag a line across a piece to slice it (Alt = free angle)';
    case 'split-planks':
      return 'Plank Slicer — Click a block to divide into equal planks (Alt = flip direction)';
    case 'cut-rect':
      return 'Notch — Drag a box to carve an edge notch or window';
    case 'cut-hole':
      return 'Drill — Click for preset Ø or drag from center';
    case 'cut-slot':
      return 'Slot — Drag between two centers to cut a rounded slot';
    case 'fillet-corner':
      return 'Fillet — Click a sharp corner to round it (Shift+click = all)';
    case 'bevel-corner':
      return 'Bevel — Click a corner for a 45° chamfer (Shift+click = all)';
    case 'measure':
      return 'Tape — Drag between any corners or edges to measure';
    default:
      return null;
  }
}

function buildPreviewOutlinePoints(
  shapeKind: PresetDragShape,
  u: number,
  v: number,
  uSpan: number,
  vSpan: number
): WorldPoint2D[] {
  if (shapeKind === 'box') {
    return [
      { u, v },
      { u: u + uSpan, v },
      { u: u + uSpan, v: v + vSpan },
      { u, v: v + vSpan },
    ];
  }
  if (shapeKind === 'wedge') {
    return [
      { u, v },
      { u: u + uSpan, v },
      { u, v: v + vSpan },
    ];
  }
  if (shapeKind === 'gable') {
    return [
      { u, v },
      { u: u + uSpan, v },
      { u: u + uSpan, v: v + 0.62 * vSpan },
      { u: u + 0.5 * uSpan, v: v + vSpan },
      { u, v: v + 0.62 * vSpan },
    ];
  }
  if (shapeKind === 'trapezoid') {
    return [
      { u, v },
      { u: u + uSpan, v },
      { u: u + 0.82 * uSpan, v: v + vSpan },
      { u: u + 0.18 * uSpan, v: v + vSpan },
    ];
  }
  if (shapeKind === 'arch') {
    const pts: WorldPoint2D[] = [
      { u, v },
      { u: u + uSpan, v },
    ];
    const segs = 16;
    for (let i = 0; i <= segs; i++) {
      const theta = (Math.PI * i) / segs;
      pts.push({
        u: u + uSpan * (0.5 + 0.5 * Math.cos(theta)),
        v: v + vSpan * (0.58 + 0.42 * Math.sin(theta)),
      });
    }
    return pts;
  }
  return createCirclePolygon2D(
    u + uSpan * 0.5,
    v + vSpan * 0.5,
    1,
    32
  ).map((pt) => ({
    u: u + uSpan * 0.5 + (pt.u - (u + uSpan * 0.5)) * (uSpan * 0.5),
    v: v + vSpan * 0.5 + (pt.v - (v + vSpan * 0.5)) * (vSpan * 0.5),
  }));
}

function renderSvgPill(
  x: number,
  y: number,
  text: string,
  options?: {
    bg?: string;
    border?: string;
    color?: string;
    fontSize?: number;
    fontFamily?: string;
    fontWeight?: number;
    interactive?: boolean;
    onPointerDown?: (e: React.PointerEvent<SVGGElement>) => void;
    title?: string;
  }
) {
  const fontSize = options?.fontSize ?? 11;
  const fontFamily = options?.fontFamily ?? "'JetBrains Mono', monospace";
  const charFactor = fontFamily.includes('Mono') ? 0.62 : 0.55;
  const approxWidth = Math.max(44, text.length * (fontSize * charFactor) + 18);
  const height = fontSize + 10;
  const bg = options?.bg ?? '#FFFDF8';
  const border = options?.border ?? '#3B6E8C';
  const color = options?.color ?? '#1E293B';

  return (
    <g
      transform={`translate(${x}, ${y})`}
      className={options?.interactive ? 'wdg-dim-pill-group' : undefined}
      onPointerDown={options?.onPointerDown}
      style={{
        pointerEvents: options?.interactive ? 'all' : 'none',
      }}
    >
      {options?.title && <title>{options.title}</title>}
      <rect
        className={options?.interactive ? 'wdg-dim-pill-bg' : undefined}
        x={-approxWidth / 2}
        y={-height / 2}
        width={approxWidth}
        height={height}
        rx={6}
        fill={bg}
        stroke={border}
        strokeWidth={1.25}
        filter="url(#wdg-pill-shadow)"
      />
      <text
        x={0}
        y={0.5}
        textAnchor="middle"
        dominantBaseline="central"
        fill={color}
        fontFamily={fontFamily}
        fontSize={fontSize}
        fontWeight={options?.fontWeight ?? 600}
      >
        {text}
      </text>
    </g>
  );
}

export function Canvas2D(props: Canvas2DProps) {
  const {
    parts,
    ghostParts,
    plane,
    tool,
    unit,
    snapMm,
    defaultThicknessMm,
    defaultTexture,
    selectedIds,
    hoveredPartId: externalHoveredPartId,
    sawKerfMm = 0,
    drillDiameterMm = 32,
    cornerRadiusMm = 15,
    plankCount = 3,
    xrayMode = false,
    showOverallDims = true,
    isQuadPane = false,
    isActivePane = false,
    fitKey,
    onActivatePane,
    onSelectIds,
    onHoverPart,
    onAddPart,
    onUpdateParts,
    onReplacePartWithParts,
    onBatchReplaceParts,
    onToolChange,
    onToggleXray,
    onToggleOverallDims,
  } = props;

  const defaultDrillRadiusMm = Math.max(1, drillDiameterMm * 0.5);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const dimInputRef = useRef<HTMLInputElement | null>(null);

  const [viewport, setViewport] = useState<{ width: number; height: number }>({
    width: 840,
    height: 580,
  });
  const [panX, setPanX] = useState<number>(210);
  const [panY, setPanY] = useState<number>(430);
  const [zoom, setZoom] = useState<number>(0.65);

  const [cursorWorld, setCursorWorld] = useState<WorldPoint2D | null>(null);
  const [hoveredHandle, setHoveredHandle] = useState<ResizeHandleId | null>(
    null
  );
  const [localHoveredPartId, setLocalHoveredPartId] = useState<string | null>(
    null
  );
  const [spacePressed, setSpacePressed] = useState<boolean>(false);
  const [altPressed, setAltPressed] = useState<boolean>(false);
  const [shiftPressed, setShiftPressed] = useState<boolean>(false);

  const [dragState, setDragState] = useState<DragState | null>(null);
  const [activeGuides, setActiveGuides] = useState<AlignmentGuide[]>([]);
  const [polyPoints, setPolyPoints] = useState<WorldPoint2D[]>([]);
  const [pinnedMeasures, setPinnedMeasures] = useState<TapeMeasurement[]>([]);
  const [inlineEdit, setInlineEdit] = useState<InlineDimEdit | null>(null);

  const updateHoveredPart = useCallback(
    (nextId: string | null) => {
      setLocalHoveredPartId(nextId);
      onHoverPart?.(nextId);
    },
    [onHoverPart]
  );

  const hoveredPartId = externalHoveredPartId ?? localHoveredPartId;

  const hasInitialFitRef = useRef<boolean>(false);
  const prevPlaneRef = useRef<PlaneId>(plane);
  const prevFitKeyRef = useRef<string | undefined>(fitKey);

  const planeMeta = PLANE_META[plane];

  // Depth-sorted visible active parts (back-to-front so frontmost paints last)
  const sortedVisibleParts = useMemo(
    () => sortPartsByDepth(parts, plane),
    [parts, plane]
  );

  const visibleGhostParts = useMemo(
    () => (ghostParts ?? []).filter((p) => p.visible !== false),
    [ghostParts]
  );

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);

  const selectedVisibleParts = useMemo(
    () => sortedVisibleParts.filter((p) => selectedSet.has(p.id)),
    [sortedVisibleParts, selectedSet]
  );

  const singleSelectedPart =
    selectedVisibleParts.length === 1 ? selectedVisibleParts[0] : null;

  const hoveredPart = useMemo(
    () =>
      hoveredPartId
        ? sortedVisibleParts.find((p) => p.id === hoveredPartId) ?? null
        : null,
    [hoveredPartId, sortedVisibleParts]
  );

  const commitReplacementBatch = useCallback(
    (batch: PartReplacementBatchItem[], actionLabel: string) => {
      if (batch.length === 0) return;
      if (onBatchReplaceParts) {
        onBatchReplaceParts(batch, actionLabel);
      } else {
        for (const item of batch) {
          onReplacePartWithParts(item.targetId, item.replacements, actionLabel);
        }
      }
    },
    [onBatchReplaceParts, onReplacePartWithParts]
  );

  // Determine default w coordinate for newly drawn shapes
  const getNewPartW = useCallback((): number => {
    if (selectedIds.length === 1) {
      const match = parts.find((p) => p.id === selectedIds[0]);
      if (match) {
        return getPartBounds2D(match, plane).w;
      }
    }
    return 0;
  }, [parts, plane, selectedIds]);

  // Compute target 2D assembly bounds in a given plane for Fit
  const computePlaneFitBox = useCallback(
    (targetPlane: PlaneId): Box2D => {
      const activeVisible = parts.filter((p) => p.visible !== false);
      const sourceParts =
        activeVisible.length > 0 ? activeVisible : visibleGhostParts;
      const ab = computeAssemblyBounds(sourceParts);

      if (!ab) {
        if (targetPlane === 'top') {
          return { minU: -80, maxU: 460, minV: -80, maxV: 360 };
        }
        return { minU: -80, maxU: 520, minV: -45, maxV: 400 };
      }

      if (targetPlane === 'front') {
        const includeFloor =
          ab.minY >= 0 && ab.minY <= Math.max(250, ab.height * 1.5);
        return {
          minU: ab.minX,
          maxU: ab.maxX,
          minV: includeFloor ? Math.min(0, ab.minY) : ab.minY,
          maxV: ab.maxY,
        };
      }
      if (targetPlane === 'side') {
        const includeFloor =
          ab.minY >= 0 && ab.minY <= Math.max(250, ab.height * 1.5);
        return {
          minU: ab.minZ,
          maxU: ab.maxZ,
          minV: includeFloor ? Math.min(0, ab.minY) : ab.minY,
          maxV: ab.maxY,
        };
      }
      return {
        minU: ab.minX,
        maxU: ab.maxX,
        minV: ab.minZ,
        maxV: ab.maxZ,
      };
    },
    [parts, visibleGhostParts]
  );

  const fitAll = useCallback(
    (
      targetPlane: PlaneId = plane,
      customVp?: { width: number; height: number }
    ) => {
      const vp = customVp ?? viewport;
      if (vp.width <= RULER_LEFT + 40 || vp.height <= RULER_TOP + 40) return;

      const box = computePlaneFitBox(targetPlane);
      const padLeft = isQuadPane ? 40 : 96;
      const padRight = isQuadPane
        ? 44
        : vp.width >= 680
        ? Math.min(320, Math.round(vp.width * 0.33))
        : 64;
      const padTop = isQuadPane ? 44 : 56;
      const padBottom = isQuadPane ? 46 : 64;

      const usableLeft = RULER_LEFT + padLeft;
      const usableRight = Math.max(usableLeft + 80, vp.width - padRight);
      const usableTop = RULER_TOP + padTop;
      const usableBottom = Math.max(usableTop + 70, vp.height - padBottom);

      const usableW = usableRight - usableLeft;
      const usableH = usableBottom - usableTop;

      const spanU = Math.max(60, box.maxU - box.minU);
      const spanV = Math.max(60, box.maxV - box.minV);

      const nextZoom = Math.max(
        MIN_ZOOM,
        Math.min(3.2, Math.min(usableW / spanU, usableH / spanV))
      );

      const midU = (box.minU + box.maxU) / 2;
      const midV = (box.minV + box.maxV) / 2;
      const centerScreenX = (usableLeft + usableRight) / 2;
      const centerScreenY = (usableTop + usableBottom) / 2;

      setZoom(nextZoom);
      setPanX(centerScreenX - midU * nextZoom);
      setPanY(centerScreenY + midV * nextZoom);
    },
    [computePlaneFitBox, isQuadPane, plane, viewport]
  );

  // Measure container size via ResizeObserver
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        const nextVp = {
          width: Math.round(rect.width),
          height: Math.round(rect.height),
        };
        setViewport(nextVp);
        if (!hasInitialFitRef.current) {
          hasInitialFitRef.current = true;
          fitAll(plane, nextVp);
        }
      }
    };

    updateSize();
    const ro = new ResizeObserver(() => updateSize());
    ro.observe(el);
    return () => ro.disconnect();
  }, [fitAll, plane]);

  // Auto-fit when switching stages or loading a starter example
  useEffect(() => {
    if (fitKey !== undefined && prevFitKeyRef.current !== fitKey) {
      prevFitKeyRef.current = fitKey;
      setDragState(null);
      setActiveGuides([]);
      setPolyPoints([]);
      setInlineEdit(null);
      fitAll(plane);
    }
  }, [fitAll, fitKey, plane]);

  // Re-fit automatically when switching plane if parts are off-screen
  useEffect(() => {
    if (prevPlaneRef.current === plane) return;
    prevPlaneRef.current = plane;

    setDragState(null);
    setActiveGuides([]);
    setPolyPoints([]);
    setInlineEdit(null);

    const box = computePlaneFitBox(plane);
    const topLeft = worldToScreen(box.minU, box.maxV, panX, panY, zoom);
    const bottomRight = worldToScreen(box.maxU, box.minV, panX, panY, zoom);

    const safeLeft = RULER_LEFT + (isQuadPane ? 36 : 96);
    const safeRight = viewport.width - 24;
    const safeTop = RULER_TOP + 16;
    const safeBottom = viewport.height - 24;

    const boxW = Math.max(1, bottomRight.x - topLeft.x);
    const boxH = Math.max(1, bottomRight.y - topLeft.y);

    const overlapW =
      Math.min(bottomRight.x, safeRight) - Math.max(topLeft.x, safeLeft);
    const overlapH =
      Math.min(bottomRight.y, safeBottom) - Math.max(topLeft.y, safeTop);

    const mostlyOffScreen =
      overlapW <= 20 ||
      overlapH <= 20 ||
      overlapW / boxW < 0.45 ||
      overlapH / boxH < 0.45;

    if (mostlyOffScreen) {
      fitAll(plane);
    }
  }, [computePlaneFitBox, fitAll, isQuadPane, panX, panY, plane, viewport, zoom]);

  // Clear draft polygon, tape measures, or inline edit when tool changes
  useEffect(() => {
    setPolyPoints([]);
    setActiveGuides([]);
    setInlineEdit(null);
    setHoveredHandle(null);
    setLocalHoveredPartId(null);
    if (tool !== 'measure') {
      setPinnedMeasures([]);
    }
  }, [tool]);

  // Focus & select inline dimension input on open
  useEffect(() => {
    if (inlineEdit && dimInputRef.current) {
      dimInputRef.current.focus();
      dimInputRef.current.select();
    }
  }, [inlineEdit?.partId, inlineEdit?.field]);

  // Non-passive wheel zoom centered on cursor
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;

      const delta = -e.deltaY;
      const zoomFactor = Math.exp(delta * 0.0014);
      const nextZoom = Math.max(
        MIN_ZOOM,
        Math.min(MAX_ZOOM, zoom * zoomFactor)
      );

      const uAtCursor = (mx - panX) / zoom;
      const vAtCursor = (panY - my) / zoom;

      setZoom(nextZoom);
      setPanX(mx - uAtCursor * nextZoom);
      setPanY(my + vAtCursor * nextZoom);
      setInlineEdit(null);
    };

    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => el.removeEventListener('wheel', handleWheel);
  }, [panX, panY, zoom]);

  // Complete custom polygon creation
  const finishPolygonDraft = useCallback(
    (pts: WorldPoint2D[]) => {
      const normalized = prepareNormalizedPolygon(pts);
      if (!normalized) {
        setPolyPoints([]);
        return;
      }
      const w = getNewPartW();
      const created = createPresetShapePart({
        shapeKind: 'polygon',
        plane,
        u: normalized.u,
        v: normalized.v,
        uSpan: normalized.uSpan,
        vSpan: normalized.vSpan,
        w,
        wSpan: defaultThicknessMm,
        texture: defaultTexture,
        points: normalized.points,
      });

      setPolyPoints([]);
      setActiveGuides([]);
      onAddPart(created);
      onSelectIds([created.id]);
      onToolChange?.('select');
    },
    [
      defaultTexture,
      defaultThicknessMm,
      getNewPartW,
      onAddPart,
      onSelectIds,
      onToolChange,
      plane,
    ]
  );

  // Global keyboard shortcuts for Space-pan, Alt/Shift modifiers, Enter/Esc polygon & drag cancel
  useEffect(() => {
    const isTypingTarget = (target: EventTarget | null): boolean => {
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName;
      return (
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        target.isContentEditable
      );
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.altKey) setAltPressed(true);
      if (e.shiftKey) setShiftPressed(true);
      if (isTypingTarget(e.target)) return;

      if (e.code === 'Space') {
        setSpacePressed(true);
      } else if (e.key === 'Enter') {
        if (tool === 'draw-polygon' && polyPoints.length >= 3) {
          e.preventDefault();
          finishPolygonDraft(polyPoints);
        }
      } else if (e.key === 'Escape') {
        if (tool === 'draw-polygon' && polyPoints.length > 0) {
          e.preventDefault();
          e.stopPropagation();
          setPolyPoints([]);
          setActiveGuides([]);
        } else if (dragState) {
          e.preventDefault();
          e.stopPropagation();
          if (dragState.kind === 'move' && dragState.hasMoved) {
            onUpdateParts(dragState.movableOrigParts, false);
          } else if (
            (dragState.kind === 'resize' || dragState.kind === 'vertex') &&
            dragState.hasMoved
          ) {
            onUpdateParts([dragState.origPart], false);
          }
          setDragState(null);
          setActiveGuides([]);
        } else if (tool === 'measure' && pinnedMeasures.length > 0) {
          e.preventDefault();
          e.stopPropagation();
          setPinnedMeasures([]);
        } else if (tool !== 'select') {
          onToolChange?.('select');
        }
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (!e.altKey) setAltPressed(false);
      if (!e.shiftKey) setShiftPressed(false);
      if (e.code === 'Space') {
        setSpacePressed(false);
      }
    };

    const onBlur = () => {
      setSpacePressed(false);
      setAltPressed(false);
      setShiftPressed(false);
    };

    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [dragState, finishPolygonDraft, onToolChange, pinnedMeasures.length, polyPoints, tool]);

  // Zoom button handlers
  const zoomAroundCenter = useCallback(
    (nextZoomRaw: number) => {
      const nextZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, nextZoomRaw));
      const cx = (RULER_LEFT + viewport.width) / 2;
      const cy = (RULER_TOP + viewport.height) / 2;
      const uCenter = (cx - panX) / zoom;
      const vCenter = (panY - cy) / zoom;

      setZoom(nextZoom);
      setPanX(cx - uCenter * nextZoom);
      setPanY(cy + vCenter * nextZoom);
      setInlineEdit(null);
    },
    [panX, panY, viewport.height, viewport.width, zoom]
  );

  // Hit-test topmost visible part at world point (respecting transparent interior holes)
  const findTopmostPartAt = useCallback(
    (pt: WorldPoint2D): WoodPart | null => {
      for (let i = sortedVisibleParts.length - 1; i >= 0; i--) {
        const part = sortedVisibleParts[i];
        if (hitTestPart2D(part, plane, pt)) {
          return part;
        }
      }
      return null;
    },
    [plane, sortedVisibleParts]
  );

  // Magnetic vertex, midpoint, & center snapper for Tape Measure tool
  const snapTapePoint = useCallback(
    (
      world: WorldPoint2D,
      snapThresholdMm: number
    ): { pt: WorldPoint2D; guides: AlignmentGuide[]; snappedVertex: boolean } => {
      const magneticRadiusMm = 10 / zoom;
      let bestPt: WorldPoint2D | null = null;
      let bestDist = magneticRadiusMm;

      for (const part of sortedVisibleParts) {
        const outline = getPartWorldOutline2D(part, plane, 24);
        for (let i = 0; i < outline.length; i++) {
          const curr = outline[i];
          const next = outline[(i + 1) % outline.length];
          const dVertex = Math.hypot(curr.u - world.u, curr.v - world.v);
          if (dVertex <= bestDist) {
            bestDist = dVertex;
            bestPt = curr;
          }
          const mid = { u: (curr.u + next.u) * 0.5, v: (curr.v + next.v) * 0.5 };
          const dMid = Math.hypot(mid.u - world.u, mid.v - world.v);
          if (dMid <= bestDist * 0.85) {
            bestDist = dMid;
            bestPt = mid;
          }
        }
        const b = getPartBounds2D(part, plane);
        const center = { u: b.u + b.uSpan * 0.5, v: b.v + b.vSpan * 0.5 };
        const dCenter = Math.hypot(center.u - world.u, center.v - world.v);
        if (dCenter <= bestDist * 0.85) {
          bestDist = dCenter;
          bestPt = center;
        }
      }

      if (bestPt) {
        return {
          pt: {
            u: Math.round(bestPt.u * 100) / 100,
            v: Math.round(bestPt.v * 100) / 100,
          },
          guides: [],
          snappedVertex: true,
        };
      }

      const allBoxes = sortedVisibleParts.map((p) => getPartBox2D(p, plane));
      const aligned = computePointAlignment(
        world,
        allBoxes,
        snapMm,
        snapThresholdMm
      );
      return {
        pt: { u: aligned.u, v: aligned.v },
        guides: aligned.guides,
        snappedVertex: false,
      };
    },
    [plane, snapMm, sortedVisibleParts, zoom]
  );

  // Single-selected part resize & vertex handle geometry
  const singleSelectedBox = useMemo(
    () => (singleSelectedPart ? getPartBox2D(singleSelectedPart, plane) : null),
    [plane, singleSelectedPart]
  );

  const singleResizeHandles = useMemo(() => {
    if (
      tool !== 'select' ||
      !singleSelectedPart ||
      singleSelectedPart.locked ||
      !singleSelectedBox
    ) {
      return [];
    }
    return getResizeHandlePlacements(singleSelectedBox);
  }, [singleSelectedBox, singleSelectedPart, tool]);

  const singlePolygonVertices = useMemo((): WorldPoint2D[] => {
    if (
      tool !== 'select' ||
      !singleSelectedPart ||
      singleSelectedPart.locked ||
      singleSelectedPart.shape !== 'polygon' ||
      singleSelectedPart.extrudePlane !== plane ||
      !singleSelectedPart.points ||
      singleSelectedPart.points.length < 3
    ) {
      return [];
    }
    const b = getPartBounds2D(singleSelectedPart, plane);
    return singleSelectedPart.points.map((p) => ({
      u: b.u + p.u * b.uSpan,
      v: b.v + p.v * b.vSpan,
    }));
  }, [plane, singleSelectedPart, tool]);

  // Live hover preview for Fillet / Bevel Corner tools
  const cornerHoverPreview = useMemo(() => {
    if (
      dragState ||
      !cursorWorld ||
      (tool !== 'fillet-corner' && tool !== 'bevel-corner')
    ) {
      return null;
    }
    const candidates = (
      selectedVisibleParts.length > 0 ? selectedVisibleParts : sortedVisibleParts
    ).filter(
      (p) =>
        !p.locked &&
        (p.shape === 'box' || (p.shape === 'polygon' && p.extrudePlane === plane))
    );
    if (candidates.length === 0) return null;

    const maxCornerDistMm = 34 / zoom;
    let bestPart: WoodPart | null = null;
    let bestCorner: WorldPoint2D | null = null;
    let bestDist = Infinity;

    for (let i = candidates.length - 1; i >= 0; i--) {
      const part = candidates[i];
      const outline = getPartWorldOutline2D(part, plane);
      const inside = hitTestPart2D(part, plane, cursorWorld);
      for (const pt of outline) {
        const d = Math.hypot(pt.u - cursorWorld.u, pt.v - cursorWorld.v);
        if ((d <= maxCornerDistMm || inside) && d < bestDist) {
          bestDist = d;
          bestPart = part;
          bestCorner = pt;
        }
      }
    }

    if (!bestPart || !bestCorner) return null;

    const mode = tool === 'fillet-corner' ? 'fillet' : 'chamfer';
    const modified = shiftPressed
      ? modifyAllPartCorners2D(bestPart, plane, {
          mode,
          radiusMm: cornerRadiusMm,
        })
      : modifyPartCorner2D(bestPart, plane, bestCorner, {
          mode,
          radiusMm: cornerRadiusMm,
        });

    return {
      part: bestPart,
      cornerPt: bestCorner,
      modified,
      allCorners: shiftPressed,
      mode,
    };
  }, [
    cornerRadiusMm,
    cursorWorld,
    dragState,
    plane,
    selectedVisibleParts,
    shiftPressed,
    sortedVisibleParts,
    tool,
    zoom,
  ]);

  // Live hover preview for Plank Slicer tool
  const plankHoverPreview = useMemo(() => {
    if (dragState || !cursorWorld || tool !== 'split-planks') {
      return null;
    }
    const hit = findTopmostPartAt(cursorWorld);
    if (!hit || hit.locked) return null;
    if (selectedSet.size > 0 && !selectedSet.has(hit.id)) {
      return null;
    }
    const b = getPartBounds2D(hit, plane);
    const naturalAxis: 'vertical' | 'horizontal' =
      b.uSpan >= b.vSpan ? 'vertical' : 'horizontal';
    const axis: 'vertical' | 'horizontal' = altPressed
      ? naturalAxis === 'vertical'
        ? 'horizontal'
        : 'vertical'
      : naturalAxis;
    const slices = splitPartEqualSlices(
      hit,
      plane,
      axis,
      plankCount,
      sawKerfMm
    );
    if (slices.length < 2) return null;
    return { part: hit, axis, slices };
  }, [
    altPressed,
    cursorWorld,
    dragState,
    findTopmostPartAt,
    plane,
    plankCount,
    sawKerfMm,
    selectedSet,
    tool,
  ]);

  // Pointer coordinate extractor
  const getPointerCoords = useCallback(
    (e: React.PointerEvent<SVGSVGElement>) => {
      const rect = e.currentTarget.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      const world = screenToWorld(x, y, panX, panY, zoom);
      return { screen: { x, y }, world };
    },
    [panX, panY, zoom]
  );

  // Inline dimension commit
  const commitInlineEdit = useCallback(() => {
    if (!inlineEdit) return;
    const targetPart = parts.find((p) => p.id === inlineEdit.partId);
    if (targetPart && !targetPart.locked) {
      const parsedMm = parseLengthInput(inlineEdit.value, unit);
      if (parsedMm !== null && Number.isFinite(parsedMm) && parsedMm > 0) {
        const clampedMm = Math.max(1, Math.round(parsedMm * 100) / 100);
        const updated = setPartBounds2D(targetPart, plane, {
          [inlineEdit.field]: clampedMm,
        });
        onUpdateParts([updated], true);
      }
    }
    setInlineEdit(null);
  }, [inlineEdit, onUpdateParts, parts, plane, unit]);

  // PointerDown handler
  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (isQuadPane) {
      onActivatePane?.();
    }
    if (inlineEdit) {
      commitInlineEdit();
    }

    const { screen, world } = getPointerCoords(e);
    const snapThresholdMm = 6 / zoom;

    // Middle-click, Right-click, or Space + Left-click -> Pan
    if (e.button === 1 || e.button === 2 || (e.button === 0 && spacePressed)) {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      setDragState({
        kind: 'pan',
        startScreenX: screen.x,
        startScreenY: screen.y,
        origPanX: panX,
        origPanY: panY,
      });
      return;
    }

    if (e.button !== 0) return;

    // 1) Custom Polygon Drawing Tool (click-by-click)
    if (tool === 'draw-polygon') {
      const allBoxes = sortedVisibleParts.map((p) => getPartBox2D(p, plane));
      const aligned = computePointAlignment(
        world,
        allBoxes,
        snapMm,
        snapThresholdMm
      );
      const snappedPt: WorldPoint2D = { u: aligned.u, v: aligned.v };

      if (polyPoints.length >= 3) {
        const startScreen = worldToScreen(
          polyPoints[0].u,
          polyPoints[0].v,
          panX,
          panY,
          zoom
        );
        if (
          Math.hypot(screen.x - startScreen.x, screen.y - startScreen.y) <= 13
        ) {
          finishPolygonDraft(polyPoints);
          return;
        }
      }

      if (e.detail >= 2 && polyPoints.length >= 3) {
        finishPolygonDraft(polyPoints);
        return;
      }

      setPolyPoints((prev) => [...prev, snappedPt]);
      setActiveGuides(aligned.guides);
      return;
    }

    // 2) Preset Shape Rubberband Drawing (box, wedge, gable, trapezoid, arch, cylinder)
    const presetShape = toolToPresetShape(tool);
    if (presetShape) {
      e.currentTarget.setPointerCapture(e.pointerId);
      const otherBoxes = sortedVisibleParts.map((p) => getPartBox2D(p, plane));
      const aligned = computePointAlignment(
        world,
        otherBoxes,
        snapMm,
        snapThresholdMm
      );
      const startWorld = { u: aligned.u, v: aligned.v };
      setActiveGuides(aligned.guides);
      setDragState({
        kind: 'draw-shape',
        shapeKind: presetShape,
        startWorld,
        currentWorld: startWorld,
        otherBoxes,
        cursorScreen: screen,
      });
      return;
    }

    // 3) Interactive Split / Saw Tool
    if (tool === 'split-saw') {
      e.currentTarget.setPointerCapture(e.pointerId);
      const otherBoxes = sortedVisibleParts.map((p) => getPartBox2D(p, plane));
      const aligned = computePointAlignment(
        world,
        otherBoxes,
        snapMm,
        snapThresholdMm
      );
      const startWorld = { u: aligned.u, v: aligned.v };
      setActiveGuides(aligned.guides);
      setDragState({
        kind: 'saw',
        startWorld,
        currentWorld: startWorld,
        cursorScreen: screen,
      });
      return;
    }

    // 3b) Plank Slicer Tool (1-click equal division)
    if (tool === 'split-planks') {
      if (plankHoverPreview) {
        commitReplacementBatch(
          [
            {
              targetId: plankHoverPreview.part.id,
              replacements: plankHoverPreview.slices,
            },
          ],
          'Slice into planks'
        );
      }
      return;
    }

    // 4) Subtractive Rectangular Notch / Window Cutout Tool
    if (tool === 'cut-rect') {
      e.currentTarget.setPointerCapture(e.pointerId);
      const otherBoxes = sortedVisibleParts.map((p) => getPartBox2D(p, plane));
      const aligned = computePointAlignment(
        world,
        otherBoxes,
        snapMm,
        snapThresholdMm
      );
      const startWorld = { u: aligned.u, v: aligned.v };
      setActiveGuides(aligned.guides);
      setDragState({
        kind: 'cut-rect',
        startWorld,
        currentWorld: startWorld,
        otherBoxes,
        cursorScreen: screen,
      });
      return;
    }

    // 5) Subtractive Circular Drill / Hole Cutout Tool
    if (tool === 'cut-hole') {
      e.currentTarget.setPointerCapture(e.pointerId);
      const otherBoxes = sortedVisibleParts.map((p) => getPartBox2D(p, plane));
      const aligned = computePointAlignment(
        world,
        otherBoxes,
        snapMm,
        snapThresholdMm
      );
      const centerWorld = { u: aligned.u, v: aligned.v };
      setActiveGuides(aligned.guides);
      setDragState({
        kind: 'cut-hole',
        centerWorld,
        currentWorld: centerWorld,
        radiusMm: defaultDrillRadiusMm,
        isClickDefault: true,
        cursorScreen: screen,
      });
      return;
    }

    // 5b) Subtractive Rounded Slot / Carry-Handle Cutout Tool
    if (tool === 'cut-slot') {
      e.currentTarget.setPointerCapture(e.pointerId);
      const otherBoxes = sortedVisibleParts.map((p) => getPartBox2D(p, plane));
      const aligned = computePointAlignment(
        world,
        otherBoxes,
        snapMm,
        snapThresholdMm
      );
      const startWorld = { u: aligned.u, v: aligned.v };
      setActiveGuides(aligned.guides);
      setDragState({
        kind: 'cut-slot',
        startWorld,
        currentWorld: startWorld,
        cursorScreen: screen,
      });
      return;
    }

    // 5c) Fillet / Bevel Corner Shaping Tool
    if (tool === 'fillet-corner' || tool === 'bevel-corner') {
      if (cornerHoverPreview) {
        const mode = tool === 'fillet-corner' ? 'fillet' : 'chamfer';
        const committed = e.shiftKey
          ? modifyAllPartCorners2D(cornerHoverPreview.part, plane, {
              mode,
              radiusMm: cornerRadiusMm,
            })
          : cornerHoverPreview.modified;
        commitReplacementBatch(
          [
            {
              targetId: cornerHoverPreview.part.id,
              replacements: [committed],
            },
          ],
          tool === 'fillet-corner' ? 'Fillet corner' : 'Bevel corner'
        );
      }
      return;
    }

    // 5d) Tape Measure Tool
    if (tool === 'measure') {
      e.currentTarget.setPointerCapture(e.pointerId);
      const snapped = snapTapePoint(world, snapThresholdMm);
      setActiveGuides(snapped.guides);
      setDragState({
        kind: 'measure',
        startWorld: snapped.pt,
        currentWorld: snapped.pt,
        cursorScreen: screen,
      });
      return;
    }

    // 6) Select Tool: Vertex Handles -> 8 Resize Handles -> Part Body -> Marquee
    if (tool === 'select') {
      if (singleSelectedPart && !singleSelectedPart.locked) {
        if (singlePolygonVertices.length >= 3) {
          for (let idx = 0; idx < singlePolygonVertices.length; idx++) {
            const vp = singlePolygonVertices[idx];
            const vs = worldToScreen(vp.u, vp.v, panX, panY, zoom);
            if (Math.hypot(screen.x - vs.x, screen.y - vs.y) <= 11.5) {
              e.currentTarget.setPointerCapture(e.pointerId);
              const otherBoxes = sortedVisibleParts
                .filter((p) => p.id !== singleSelectedPart.id)
                .map((p) => getPartBox2D(p, plane));
              setDragState({
                kind: 'vertex',
                vertexIndex: idx,
                origPart: singleSelectedPart,
                origWorldPts: singlePolygonVertices,
                origWorldHoles: getPartWorldHoles2D(singleSelectedPart, plane),
                otherBoxes,
                hasMoved: false,
                latestPart: singleSelectedPart,
                livePt: vp,
                cursorScreen: screen,
              });
              return;
            }
          }
        }

        if (singleSelectedBox && singleResizeHandles.length > 0) {
          for (const h of singleResizeHandles) {
            const hs = worldToScreen(h.u, h.v, panX, panY, zoom);
            if (Math.hypot(screen.x - hs.x, screen.y - hs.y) <= 11.5) {
              e.currentTarget.setPointerCapture(e.pointerId);
              const otherBoxes = sortedVisibleParts
                .filter((p) => p.id !== singleSelectedPart.id)
                .map((p) => getPartBox2D(p, plane));
              const b = getPartBounds2D(singleSelectedPart, plane);
              setDragState({
                kind: 'resize',
                handle: h.id,
                origPart: singleSelectedPart,
                origBox: singleSelectedBox,
                otherBoxes,
                hasMoved: false,
                latestPart: singleSelectedPart,
                liveSpan: { uSpan: b.uSpan, vSpan: b.vSpan },
                cursorScreen: screen,
              });
              return;
            }
          }
        }
      }

      const hitPart = findTopmostPartAt(world);
      if (hitPart) {
        const additive = e.shiftKey;
        const wasAlreadySelected = selectedSet.has(hitPart.id);

        if (additive) {
          const nextIds = wasAlreadySelected
            ? selectedIds.filter((id) => id !== hitPart.id)
            : [...selectedIds, hitPart.id];
          onSelectIds(nextIds);
          return;
        }

        const effectiveSelectedIds = wasAlreadySelected
          ? selectedIds
          : [hitPart.id];
        if (!wasAlreadySelected) {
          onSelectIds([hitPart.id]);
        }

        const effSet = new Set(effectiveSelectedIds);
        const movableOrigParts = sortedVisibleParts.filter(
          (p) => effSet.has(p.id) && !p.locked
        );
        const origMovableBox = mergeBoxes2D(
          movableOrigParts.map((p) => getPartBox2D(p, plane))
        );
        const otherBoxes = sortedVisibleParts
          .filter((p) => !effSet.has(p.id))
          .map((p) => getPartBox2D(p, plane));

        e.currentTarget.setPointerCapture(e.pointerId);
        setDragState({
          kind: 'move',
          startWorld: world,
          startScreen: screen,
          clickedId: hitPart.id,
          wasAlreadySelected,
          additive,
          hasMoved: false,
          movableOrigParts,
          origMovableBox,
          otherBoxes,
          latestUpdated: movableOrigParts,
          liveDelta: { du: 0, dv: 0 },
          cursorScreen: screen,
        });
        return;
      }

      // Empty space -> Marquee selection
      e.currentTarget.setPointerCapture(e.pointerId);
      setDragState({
        kind: 'marquee',
        startWorld: world,
        currentWorld: world,
        startScreen: screen,
        currentScreen: screen,
        additive: e.shiftKey,
      });
    }
  };

  // PointerMove handler
  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.altKey !== altPressed) setAltPressed(e.altKey);
    if (e.shiftKey !== shiftPressed) setShiftPressed(e.shiftKey);

    const { screen, world } = getPointerCoords(e);
    const snapThresholdMm = 7.5 / zoom;
    const bypassSnap = e.metaKey || e.ctrlKey;

    if (!dragState) {
      if (
        tool === 'draw-polygon' ||
        tool === 'cut-hole' ||
        tool === 'cut-rect' ||
        tool === 'cut-slot'
      ) {
        const allBoxes = sortedVisibleParts.map((p) => getPartBox2D(p, plane));
        const aligned = computePointAlignment(
          world,
          allBoxes,
          snapMm,
          snapThresholdMm
        );
        setCursorWorld({ u: aligned.u, v: aligned.v });
        setActiveGuides(aligned.guides);
        return;
      }

      if (tool === 'measure') {
        const snapped = snapTapePoint(world, snapThresholdMm);
        setCursorWorld(snapped.pt);
        setActiveGuides(snapped.guides);
        return;
      }

      setCursorWorld(world);

      if (tool === 'select') {
        let foundHandle: ResizeHandleId | null = null;
        if (singleSelectedPart && !singleSelectedPart.locked) {
          for (const h of singleResizeHandles) {
            const hs = worldToScreen(h.u, h.v, panX, panY, zoom);
            if (Math.hypot(screen.x - hs.x, screen.y - hs.y) <= 11.5) {
              foundHandle = h.id;
              break;
            }
          }
        }
        setHoveredHandle(foundHandle);
        if (!foundHandle) {
          const hit = findTopmostPartAt(world);
          updateHoveredPart(hit ? hit.id : null);
        } else {
          updateHoveredPart(null);
        }
      } else {
        setHoveredHandle(null);
        updateHoveredPart(null);
      }
      return;
    }

    setCursorWorld(world);

    if (dragState.kind === 'pan') {
      const dx = screen.x - dragState.startScreenX;
      const dy = screen.y - dragState.startScreenY;
      setPanX(dragState.origPanX + dx);
      setPanY(dragState.origPanY + dy);
      return;
    }

    if (dragState.kind === 'marquee') {
      setDragState({
        ...dragState,
        currentWorld: world,
        currentScreen: screen,
      });
      return;
    }

    if (dragState.kind === 'move') {
      const distPx = Math.hypot(
        screen.x - dragState.startScreen.x,
        screen.y - dragState.startScreen.y
      );
      if (!dragState.hasMoved && distPx < 4) {
        return;
      }
      if (!dragState.origMovableBox || dragState.movableOrigParts.length === 0) {
        return;
      }

      const rawDu = world.u - dragState.startWorld.u;
      const rawDv = world.v - dragState.startWorld.v;

      const { du, dv, guides, lockedAxis } = computeMoveAlignment(
        dragState.origMovableBox,
        rawDu,
        rawDv,
        dragState.otherBoxes,
        snapMm,
        snapThresholdMm,
        { lockAxis: e.shiftKey, bypassSnap }
      );

      const updatedParts = dragState.movableOrigParts.map((orig) => {
        const b = getPartBounds2D(orig, plane);
        return setPartBounds2D(orig, plane, {
          u: Math.round((b.u + du) * 100) / 100,
          v: Math.round((b.v + dv) * 100) / 100,
        });
      });

      setActiveGuides(guides);
      setDragState({
        ...dragState,
        hasMoved: true,
        latestUpdated: updatedParts,
        liveDelta: { du, dv },
        lockedAxis,
        freeSnap: bypassSnap,
        cursorScreen: screen,
      });
      onUpdateParts(updatedParts, false);
      return;
    }

    if (dragState.kind === 'resize') {
      const res = computeResizedBounds(
        dragState.origBox,
        dragState.handle,
        world,
        dragState.otherBoxes,
        snapMm,
        snapThresholdMm,
        { preserveAspect: e.shiftKey, bypassSnap }
      );

      const updated = setPartBounds2D(dragState.origPart, plane, {
        u: Math.round(res.u * 100) / 100,
        v: Math.round(res.v * 100) / 100,
        uSpan: Math.round(res.uSpan * 100) / 100,
        vSpan: Math.round(res.vSpan * 100) / 100,
      });

      setActiveGuides(res.guides);
      setDragState({
        ...dragState,
        hasMoved: true,
        latestPart: updated,
        liveSpan: { uSpan: res.uSpan, vSpan: res.vSpan },
        cursorScreen: screen,
      });
      onUpdateParts([updated], false);
      return;
    }

    if (dragState.kind === 'vertex') {
      const aligned = bypassSnap
        ? {
            u: Math.round(world.u * 10) / 10,
            v: Math.round(world.v * 10) / 10,
            guides: [] as AlignmentGuide[],
          }
        : computePointAlignment(
            world,
            dragState.otherBoxes,
            snapMm,
            snapThresholdMm
          );
      const nextPt: WorldPoint2D = { u: aligned.u, v: aligned.v };
      const nextWorldPts = dragState.origWorldPts.map((pt, idx) =>
        idx === dragState.vertexIndex ? nextPt : pt
      );

      const normalized = normalizeWorldPolygonToPart(
        dragState.origPart,
        plane,
        nextWorldPts
      );

      if (normalized) {
        const withHoles = preserveHolesOnVertexEdit(
          normalized,
          plane,
          dragState.origWorldHoles
        );
        const livePart: WoodPart =
          withHoles.shape === 'box'
            ? {
                ...withHoles,
                shape: 'polygon',
                extrudePlane: plane,
                points: prepareNormalizedPolygon(nextWorldPts)?.points ?? [
                  { u: 0, v: 0 },
                  { u: 1, v: 0 },
                  { u: 1, v: 1 },
                  { u: 0, v: 1 },
                ],
              }
            : withHoles;

        setActiveGuides(aligned.guides);
        setDragState({
          ...dragState,
          hasMoved: true,
          latestPart: livePart,
          livePt: nextPt,
          cursorScreen: screen,
        });
        onUpdateParts([livePart], false);
      }
      return;
    }

    if (dragState.kind === 'draw-shape' || dragState.kind === 'cut-rect') {
      const targetWorld = e.shiftKey
        ? constrainSquareDrawPoint(dragState.startWorld, world)
        : world;
      const aligned = bypassSnap
        ? {
            u: Math.round(targetWorld.u * 10) / 10,
            v: Math.round(targetWorld.v * 10) / 10,
            guides: [] as AlignmentGuide[],
          }
        : computePointAlignment(
            targetWorld,
            dragState.otherBoxes,
            snapMm,
            snapThresholdMm
          );
      const finalPt = e.shiftKey
        ? constrainSquareDrawPoint(dragState.startWorld, {
            u: aligned.u,
            v: aligned.v,
          })
        : { u: aligned.u, v: aligned.v };
      setActiveGuides(aligned.guides);
      setDragState({
        ...dragState,
        currentWorld: finalPt,
        cursorScreen: screen,
      });
      return;
    }

    if (dragState.kind === 'cut-hole') {
      const rawDist = Math.hypot(
        world.u - dragState.centerWorld.u,
        world.v - dragState.centerWorld.v
      );
      if (rawDist < 3) {
        setDragState({
          ...dragState,
          currentWorld: world,
          radiusMm: defaultDrillRadiusMm,
          isClickDefault: true,
          cursorScreen: screen,
        });
      } else {
        const radiusSnap = snapMm > 0 ? snapMm / 2 : 1;
        const snappedR = Math.max(1, snapValue(rawDist, radiusSnap));
        setDragState({
          ...dragState,
          currentWorld: world,
          radiusMm: snappedR,
          isClickDefault: false,
          cursorScreen: screen,
        });
      }
      return;
    }

    if (dragState.kind === 'saw' || dragState.kind === 'cut-slot') {
      const endPt = computeSawEndPoint(
        dragState.startWorld,
        world,
        e.altKey || altPressed,
        snapMm
      );
      setDragState({
        ...dragState,
        currentWorld: endPt,
        cursorScreen: screen,
      });
      return;
    }

    if (dragState.kind === 'measure') {
      const snapped = snapTapePoint(world, snapThresholdMm);
      const endPt =
        e.shiftKey && !snapped.snappedVertex
          ? computeSawEndPoint(dragState.startWorld, snapped.pt, false, snapMm)
          : snapped.pt;
      setActiveGuides(snapped.guides);
      setDragState({
        ...dragState,
        currentWorld: endPt,
        cursorScreen: screen,
      });
      return;
    }
  };

  // Live saw intersection preview calculations (with smart target rule)
  const sawPreviewHits = useMemo(() => {
    if (dragState?.kind !== 'saw') return [];
    return resolveSawTargets({
      sortedVisibleParts,
      selectedSet,
      plane,
      startWorld: dragState.startWorld,
      endWorld: dragState.currentWorld,
      sawKerfMm,
      getOutline: (p, pl) => getPartWorldOutline2D(p, pl, 36),
      getHoles: getPartWorldHoles2D,
      splitFn: splitPartByLine2D,
    });
  }, [dragState, plane, sawKerfMm, selectedSet, sortedVisibleParts]);

  // Live rectangular notch / window preview calculations (with smart target rule)
  const cutRectPreview = useMemo(() => {
    if (dragState?.kind !== 'cut-rect') return null;
    const u = Math.min(dragState.startWorld.u, dragState.currentWorld.u);
    const v = Math.min(dragState.startWorld.v, dragState.currentWorld.v);
    const uSpan = Math.abs(dragState.currentWorld.u - dragState.startWorld.u);
    const vSpan = Math.abs(dragState.currentWorld.v - dragState.startWorld.v);
    if (uSpan < 2 || vSpan < 2) {
      return { u, v, uSpan, vSpan, cutter: null, hits: [] };
    }
    const cutter = createRectPolygon2D(u, v, uSpan, vSpan);
    const hits = resolveCutTargets({
      sortedVisibleParts,
      selectedSet,
      plane,
      cutterWorld: cutter,
      getOutline: (p, pl) => getPartWorldOutline2D(p, pl, 36),
      getHoles: getPartWorldHoles2D,
      cutFn: cutPartWithPolygon2D,
    });
    return { u, v, uSpan, vSpan, cutter, hits };
  }, [dragState, plane, selectedSet, sortedVisibleParts]);

  // Live circular drill / hole preview calculations (with smart target rule)
  const cutHolePreview = useMemo(() => {
    if (dragState?.kind !== 'cut-hole') return null;
    const radiusMm = dragState.isClickDefault
      ? defaultDrillRadiusMm
      : dragState.radiusMm;
    const cutter = createCirclePolygon2D(
      dragState.centerWorld.u,
      dragState.centerWorld.v,
      radiusMm,
      32
    );
    const hits = resolveCutTargets({
      sortedVisibleParts,
      selectedSet,
      plane,
      cutterWorld: cutter,
      getOutline: (p, pl) => getPartWorldOutline2D(p, pl, 36),
      getHoles: getPartWorldHoles2D,
      cutFn: cutPartWithPolygon2D,
    });
    return { radiusMm, cutter, hits };
  }, [defaultDrillRadiusMm, dragState, plane, selectedSet, sortedVisibleParts]);

  // Live rounded slot / capsule preview calculations
  const cutSlotPreview = useMemo(() => {
    if (dragState?.kind !== 'cut-slot') return null;
    const rawDist = Math.hypot(
      dragState.currentWorld.u - dragState.startWorld.u,
      dragState.currentWorld.v - dragState.startWorld.v
    );
    const p1 =
      rawDist < 3
        ? { u: dragState.startWorld.u - 30, v: dragState.startWorld.v }
        : dragState.startWorld;
    const p2 =
      rawDist < 3
        ? { u: dragState.startWorld.u + 30, v: dragState.startWorld.v }
        : dragState.currentWorld;
    const radiusMm = defaultDrillRadiusMm;
    const cutter = createCapsulePolygon2D(p1, p2, radiusMm, 14);
    const hits = resolveCutTargets({
      sortedVisibleParts,
      selectedSet,
      plane,
      cutterWorld: cutter,
      getOutline: (p, pl) => getPartWorldOutline2D(p, pl, 36),
      getHoles: getPartWorldHoles2D,
      cutFn: cutPartWithPolygon2D,
    });
    return {
      p1,
      p2,
      radiusMm,
      totalLengthMm: Math.hypot(p2.u - p1.u, p2.v - p1.v) + radiusMm * 2,
      cutter,
      hits,
    };
  }, [defaultDrillRadiusMm, dragState, plane, selectedSet, sortedVisibleParts]);

  const cutTargetIds = useMemo(() => {
    const ids = new Set<string>();
    for (const h of sawPreviewHits) ids.add(h.part.id);
    if (cutRectPreview) {
      for (const h of cutRectPreview.hits) ids.add(h.part.id);
    }
    if (cutHolePreview) {
      for (const h of cutHolePreview.hits) ids.add(h.part.id);
    }
    if (cutSlotPreview) {
      for (const h of cutSlotPreview.hits) ids.add(h.part.id);
    }
    if (plankHoverPreview) {
      ids.add(plankHoverPreview.part.id);
    }
    if (cornerHoverPreview) {
      ids.add(cornerHoverPreview.part.id);
    }
    return ids;
  }, [
    cornerHoverPreview,
    cutHolePreview,
    cutRectPreview,
    cutSlotPreview,
    plankHoverPreview,
    sawPreviewHits,
  ]);

  // PointerUp handler
  const handlePointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore if capture was already released
    }

    if (!dragState) return;

    if (dragState.kind === 'pan') {
      setDragState(null);
      return;
    }

    if (dragState.kind === 'marquee') {
      const distPx = Math.hypot(
        dragState.currentScreen.x - dragState.startScreen.x,
        dragState.currentScreen.y - dragState.startScreen.y
      );
      if (distPx < 4) {
        if (!dragState.additive) {
          onSelectIds([]);
        }
      } else {
        const marqueeBox: Box2D = {
          minU: Math.min(dragState.startWorld.u, dragState.currentWorld.u),
          maxU: Math.max(dragState.startWorld.u, dragState.currentWorld.u),
          minV: Math.min(dragState.startWorld.v, dragState.currentWorld.v),
          maxV: Math.max(dragState.startWorld.v, dragState.currentWorld.v),
        };
        const hitIds = sortedVisibleParts
          .filter((p) => boxesIntersect(getPartBox2D(p, plane), marqueeBox))
          .map((p) => p.id);

        if (dragState.additive) {
          const merged = Array.from(new Set([...selectedIds, ...hitIds]));
          onSelectIds(merged);
        } else {
          onSelectIds(hitIds);
        }
      }
      setDragState(null);
      setActiveGuides([]);
      return;
    }

    if (dragState.kind === 'move') {
      if (dragState.hasMoved && dragState.latestUpdated.length > 0) {
        onUpdateParts(dragState.latestUpdated, true);
      } else if (
        !dragState.hasMoved &&
        dragState.wasAlreadySelected &&
        selectedIds.length > 1
      ) {
        onSelectIds([dragState.clickedId]);
      }
      setDragState(null);
      setActiveGuides([]);
      return;
    }

    if (dragState.kind === 'resize') {
      if (dragState.hasMoved) {
        onUpdateParts([dragState.latestPart], true);
      }
      setDragState(null);
      setActiveGuides([]);
      return;
    }

    if (dragState.kind === 'vertex') {
      if (dragState.hasMoved) {
        const finalWorldPts = dragState.origWorldPts.map((pt, idx) =>
          idx === dragState.vertexIndex ? dragState.livePt : pt
        );
        const normalized = normalizeWorldPolygonToPart(
          dragState.origPart,
          plane,
          finalWorldPts
        );
        const committed = normalized
          ? preserveHolesOnVertexEdit(
              normalized,
              plane,
              dragState.origWorldHoles
            )
          : dragState.latestPart;
        onUpdateParts([committed], true);
      }
      setDragState(null);
      setActiveGuides([]);
      return;
    }

    if (dragState.kind === 'draw-shape') {
      const rawMinU = Math.min(
        dragState.startWorld.u,
        dragState.currentWorld.u
      );
      const rawMaxU = Math.max(
        dragState.startWorld.u,
        dragState.currentWorld.u
      );
      const rawMinV = Math.min(
        dragState.startWorld.v,
        dragState.currentWorld.v
      );
      const rawMaxV = Math.max(
        dragState.startWorld.v,
        dragState.currentWorld.v
      );

      let u = rawMinU;
      let v = rawMinV;
      let uSpan = rawMaxU - rawMinU;
      let vSpan = rawMaxV - rawMinV;

      if (uSpan <= 4 || vSpan <= 4) {
        u = snapValue(dragState.startWorld.u, snapMm);
        v = snapValue(dragState.startWorld.v, snapMm);
        uSpan = 120;
        vSpan = 80;
      }

      const w = getNewPartW();
      const newPart = createPresetShapePart({
        shapeKind: dragState.shapeKind,
        plane,
        u,
        v,
        uSpan,
        vSpan,
        w,
        wSpan: defaultThicknessMm,
        texture: defaultTexture,
      });

      setDragState(null);
      setActiveGuides([]);
      onAddPart(newPart);
      onSelectIds([newPart.id]);
      onToolChange?.('select');
      return;
    }

    if (dragState.kind === 'saw') {
      if (sawPreviewHits.length > 0) {
        commitReplacementBatch(
          sawPreviewHits.map((h) => ({
            targetId: h.part.id,
            replacements: h.pieces,
          })),
          'Saw split part'
        );
      }
      setDragState(null);
      setActiveGuides([]);
      return;
    }

    if (dragState.kind === 'cut-rect') {
      if (cutRectPreview && cutRectPreview.hits.length > 0) {
        commitReplacementBatch(
          cutRectPreview.hits.map((h) => ({
            targetId: h.part.id,
            replacements: h.replacements,
          })),
          'Cut notch'
        );
      }
      setDragState(null);
      setActiveGuides([]);
      return;
    }

    if (dragState.kind === 'cut-hole') {
      if (cutHolePreview && cutHolePreview.hits.length > 0) {
        commitReplacementBatch(
          cutHolePreview.hits.map((h) => ({
            targetId: h.part.id,
            replacements: h.replacements,
          })),
          'Drill hole'
        );
      }
      setDragState(null);
      setActiveGuides([]);
      return;
    }

    if (dragState.kind === 'cut-slot') {
      if (cutSlotPreview && cutSlotPreview.hits.length > 0) {
        commitReplacementBatch(
          cutSlotPreview.hits.map((h) => ({
            targetId: h.part.id,
            replacements: h.replacements,
          })),
          'Cut slot'
        );
      }
      setDragState(null);
      setActiveGuides([]);
      return;
    }

    if (dragState.kind === 'measure') {
      const dist = Math.hypot(
        dragState.currentWorld.u - dragState.startWorld.u,
        dragState.currentWorld.v - dragState.startWorld.v
      );
      if (dist >= 1) {
        setPinnedMeasures((prev) => [
          ...prev.slice(-2),
          { start: dragState.startWorld, end: dragState.currentWorld },
        ]);
      }
      setDragState(null);
      setActiveGuides([]);
      return;
    }
  };

  // Cursor CSS class
  const cursorClass = useMemo(() => {
    if (dragState?.kind === 'pan') return 'cursor-grabbing';
    if (spacePressed) return 'cursor-grab';
    if (dragState?.kind === 'resize') {
      return getCursorClassForHandle(dragState.handle);
    }
    if (dragState?.kind === 'move') return 'cursor-move';
    if (tool !== 'select') return 'cursor-crosshair';
    if (hoveredHandle) return getCursorClassForHandle(hoveredHandle);
    if (hoveredPartId) {
      const hp = parts.find((p) => p.id === hoveredPartId);
      return hp?.locked ? 'cursor-default' : 'cursor-move';
    }
    return 'cursor-default';
  }, [dragState, hoveredHandle, hoveredPartId, parts, spacePressed, tool]);

  const dotStepMm = useMemo(
    () => computeDotStepMm(snapMm, zoom),
    [snapMm, zoom]
  );
  const dotStepPx = dotStepMm * zoom;

  const originScreen = worldToScreen(0, 0, panX, panY, zoom);

  const mapWorldToScreen = useCallback(
    (u: number, v: number) => worldToScreen(u, v, panX, panY, zoom),
    [panX, panY, zoom]
  );

  // Live neighbor & floor clearance gap measurements (shown on drag/resize, Alt-inspect, or hover while selected)
  const liveNeighborGaps = useMemo(() => {
    const isDraggingSelection =
      dragState?.kind === 'move' || dragState?.kind === 'resize';
    const isInspectingSelection =
      tool === 'select' &&
      !dragState &&
      selectedVisibleParts.length > 0 &&
      (altPressed || (hoveredPart !== null && !selectedSet.has(hoveredPart.id)));

    if (!isDraggingSelection && !isInspectingSelection) {
      return [];
    }
    const selBox = mergeBoxes2D(
      selectedVisibleParts.map((p) => getPartBox2D(p, plane))
    );
    if (!selBox) return [];
    const unselected = sortedVisibleParts.filter((p) => !selectedSet.has(p.id));
    return computeNearestNeighborGaps2D(selBox, unselected, plane);
  }, [
    altPressed,
    dragState,
    hoveredPart,
    plane,
    selectedSet,
    selectedVisibleParts,
    sortedVisibleParts,
    tool,
  ]);

  const bannerText = getToolBannerText(tool);
  const showBanner = bannerText && (!isQuadPane || isActivePane);
  const isCutTool =
    tool === 'split-saw' ||
    tool === 'split-planks' ||
    tool === 'cut-rect' ||
    tool === 'cut-hole' ||
    tool === 'cut-slot' ||
    tool === 'fillet-corner' ||
    tool === 'bevel-corner';

  return (
    <div
      ref={containerRef}
      className={`wdg-canvas-root ${cursorClass}`}
      tabIndex={0}
      onContextMenu={(e) => e.preventDefault()}
      data-plane={plane}
      data-tool={tool}
    >
      {/* Top & Left Drafting Rulers */}
      <CanvasRulers
        width={viewport.width}
        height={viewport.height}
        panX={panX}
        panY={panY}
        zoom={zoom}
        unit={unit}
        cursorWorld={cursorWorld}
      />

      {/* Quad Split-View Pane Header Badge */}
      {isQuadPane && (
        <div className={`wdg-quad-badge ${isActivePane ? 'is-active' : ''}`}>
          {isActivePane && <span className="wdg-quad-dot" />}
          <span>
            {planeMeta.shortLabel} · {planeMeta.uShort[0]}×{planeMeta.vShort[0]}
          </span>
        </div>
      )}

      {/* Ultra-concise 1-sentence tool instruction pill */}
      {showBanner && (
        <div
          className={`wdg-tool-banner ${
            isCutTool
              ? 'cut-mode'
              : tool === 'draw-polygon' || tool === 'measure'
              ? ''
              : 'draw-mode'
          }`}
        >
          <span className="wdg-tool-banner-dot" />
          <span>{bannerText}</span>
          {tool === 'draw-polygon' && polyPoints.length >= 3 && (
            <button
              type="button"
              className="wdg-banner-btn primary"
              onClick={() => finishPolygonDraft(polyPoints)}
            >
              Finish ({polyPoints.length})
            </button>
          )}
          {tool === 'draw-polygon' && polyPoints.length > 0 && (
            <button
              type="button"
              className="wdg-banner-btn"
              onClick={() => setPolyPoints([])}
            >
              Reset
            </button>
          )}
          {tool === 'measure' && pinnedMeasures.length > 0 && (
            <button
              type="button"
              className="wdg-banner-btn"
              onClick={() => setPinnedMeasures([])}
            >
              Clear ({pinnedMeasures.length})
            </button>
          )}
        </div>
      )}

      {/* Main Interactive Drafting SVG */}
      <svg
        ref={svgRef}
        className="wdg-canvas-svg"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onPointerLeave={() => {
          if (!dragState) {
            setCursorWorld(null);
            setHoveredHandle(null);
            updateHoveredPart(null);
            if (polyPoints.length === 0) {
              setActiveGuides([]);
            }
          }
        }}
      >
        <CanvasPatterns panX={panX} panY={panY} dotStepPx={dotStepPx} />

        {/* Warm Drafting Paper Background + Subtle Dot-Matrix Snap Grid */}
        <rect
          x={0}
          y={0}
          width={viewport.width}
          height={viewport.height}
          fill="#FAF7F0"
        />
        <rect
          x={0}
          y={0}
          width={viewport.width}
          height={viewport.height}
          fill="url(#wdg-dot-grid)"
        />

        {/* Calm Datum Lines & Workbench Floor (Zero Bulky Pills) */}
        {plane === 'front' || plane === 'side' ? (
          <g style={{ pointerEvents: 'none' }}>
            {originScreen.x >= RULER_LEFT &&
              originScreen.x <= viewport.width && (
                <line
                  x1={originScreen.x}
                  y1={RULER_TOP}
                  x2={originScreen.x}
                  y2={viewport.height}
                  stroke="#DDD3C2"
                  strokeWidth={1}
                  strokeDasharray="4 4"
                />
              )}

            {originScreen.y >= RULER_TOP - 16 &&
              originScreen.y <= viewport.height + 16 && (
                <g>
                  <rect
                    x={RULER_LEFT}
                    y={originScreen.y}
                    width={Math.max(0, viewport.width - RULER_LEFT)}
                    height={10}
                    fill="url(#wdg-floor-hatch)"
                  />
                  <line
                    x1={RULER_LEFT}
                    y1={originScreen.y}
                    x2={viewport.width}
                    y2={originScreen.y}
                    stroke="#9A7B56"
                    strokeWidth={1.5}
                  />
                  <text
                    x={RULER_LEFT + 10}
                    y={originScreen.y - 5}
                    fill="#8A7B68"
                    fontSize={10}
                    fontWeight={500}
                  >
                    Floor 0
                  </text>
                </g>
              )}
          </g>
        ) : (
          <g style={{ pointerEvents: 'none' }}>
            {originScreen.x >= RULER_LEFT &&
              originScreen.x <= viewport.width && (
                <g>
                  <line
                    x1={originScreen.x}
                    y1={RULER_TOP}
                    x2={originScreen.x}
                    y2={viewport.height}
                    stroke="#CEC3B0"
                    strokeWidth={1.15}
                    strokeDasharray="5 4"
                  />
                  <text
                    x={originScreen.x + 5}
                    y={RULER_TOP + 13}
                    fill="#8A7B68"
                    fontSize={10}
                    fontWeight={500}
                  >
                    Left 0
                  </text>
                </g>
              )}
            {originScreen.y >= RULER_TOP &&
              originScreen.y <= viewport.height && (
                <g>
                  <line
                    x1={RULER_LEFT}
                    y1={originScreen.y}
                    x2={viewport.width}
                    y2={originScreen.y}
                    stroke="#CEC3B0"
                    strokeWidth={1.15}
                    strokeDasharray="5 4"
                  />
                  <text
                    x={RULER_LEFT + 10}
                    y={originScreen.y - 5}
                    fill="#8A7B68"
                    fontSize={10}
                    fontWeight={500}
                  >
                    Front 0
                  </text>
                </g>
              )}
          </g>
        )}

        {/* Ghost Parts (Previous Stage Reference Outlines, supporting transparent holes) */}
        {visibleGhostParts.length > 0 && (
          <g opacity={0.34} style={{ pointerEvents: 'none' }}>
            {visibleGhostParts.map((gp) => (
              <path
                key={`ghost-${gp.id}`}
                d={getPartSvgPath2D(gp, plane, mapWorldToScreen)}
                fillRule="evenodd"
                fill="rgba(100, 116, 139, 0.08)"
                stroke="#475569"
                strokeWidth={1.5}
                strokeDasharray="5 4"
                strokeLinejoin="round"
              />
            ))}
          </g>
        )}

        {/* Active Visible Craft Wood & Painted Parts (Depth-Sorted, Compound Paths with Holes) */}
        {sortedVisibleParts.map((part) => {
          const partPath = getPartSvgPath2D(part, plane, mapWorldToScreen);
          const preset = getTexturePreset(part.texture);
          const isSelected = selectedSet.has(part.id);
          const isHovered = hoveredPartId === part.id && !isSelected;
          const isCutTarget = cutTargetIds.has(part.id);
          const b = getPartBounds2D(part, plane);

          const topRightScreen = worldToScreen(
            b.u + b.uSpan,
            b.v + b.vSpan,
            panX,
            panY,
            zoom
          );

          return (
            <g key={part.id} data-part-id={part.id}>
              {/* Clean Wood / Paint Textured Piece with Transparent Interior Holes & X-Ray Peel */}
              <path
                d={partPath}
                fillRule="evenodd"
                fill={`url(#${getTexturePatternId(part.texture)})`}
                fillOpacity={xrayMode ? 0.34 : 1}
                stroke={preset.borderHex}
                strokeWidth={xrayMode ? 1.85 : 1.65}
                strokeLinejoin="round"
              />

              {/* Hover Halo */}
              {isHovered && (
                <path
                  d={partPath}
                  fill="none"
                  stroke="#3B82F6"
                  strokeWidth={2}
                  strokeOpacity={0.72}
                  strokeLinejoin="round"
                  style={{ pointerEvents: 'none' }}
                />
              )}

              {/* Cut / Saw / Corner Target Highlight */}
              {isCutTarget && (
                <path
                  d={partPath}
                  fillRule="evenodd"
                  fill={
                    tool === 'fillet-corner' || tool === 'bevel-corner'
                      ? 'rgba(217, 119, 6, 0.08)'
                      : 'rgba(220, 38, 38, 0.12)'
                  }
                  stroke={
                    tool === 'fillet-corner' || tool === 'bevel-corner'
                      ? '#D97706'
                      : '#DC2626'
                  }
                  strokeWidth={2.2}
                  strokeDasharray="5 3"
                  strokeLinejoin="round"
                  style={{ pointerEvents: 'none' }}
                />
              )}

              {/* Selected Crisp Halo */}
              {isSelected && (
                <>
                  <path
                    d={partPath}
                    fill="none"
                    stroke="rgba(255, 255, 255, 0.9)"
                    strokeWidth={4}
                    strokeLinejoin="round"
                    style={{ pointerEvents: 'none' }}
                  />
                  <path
                    d={partPath}
                    fill="none"
                    stroke={part.locked ? '#64748B' : '#1D4ED8'}
                    strokeWidth={2.1}
                    strokeDasharray={part.locked ? '5 3' : undefined}
                    strokeLinejoin="round"
                    style={{ pointerEvents: 'none' }}
                  />
                </>
              )}

              {/* Subtle Lock Badge only when locked and hovered/selected */}
              {part.locked && (isSelected || isHovered) && (
                <g
                  transform={`translate(${topRightScreen.x - 11}, ${
                    topRightScreen.y + 11
                  })`}
                  style={{ pointerEvents: 'none' }}
                >
                  <circle
                    cx={0}
                    cy={0}
                    r={8.5}
                    fill="#F8FAFC"
                    stroke="#64748B"
                    strokeWidth={1.2}
                  />
                  <foreignObject x={-6} y={-6} width={12} height={12}>
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        color: '#475569',
                      }}
                    >
                      <Lock size={10} strokeWidth={2.4} />
                    </div>
                  </foreignObject>
                </g>
              )}
            </g>
          );
        })}

        {/* Level 0: Overall Assembly Envelope (only when idle, no piece selected, & showOverallDims enabled) */}
        {showOverallDims &&
          tool === 'select' &&
          !dragState &&
          selectedIds.length === 0 &&
          sortedVisibleParts.length > 0 &&
          (() => {
            const envBox = mergeBoxes2D(
              sortedVisibleParts.map((p) => getPartBox2D(p, plane))
            );
            if (!envBox) return null;
            const uSpan = envBox.maxU - envBox.minU;
            const vSpan = envBox.maxV - envBox.minV;
            if (uSpan < 1 || vSpan < 1) return null;

            const topLeft = worldToScreen(
              envBox.minU,
              envBox.maxV,
              panX,
              panY,
              zoom
            );
            const bottomRight = worldToScreen(
              envBox.maxU,
              envBox.minV,
              panX,
              panY,
              zoom
            );
            const leftX = topLeft.x;
            const rightX = bottomRight.x;
            const topY = topLeft.y;
            const bottomY = bottomRight.y;
            const midX = (leftX + rightX) * 0.5;
            const midY = (topY + bottomY) * 0.5;

            const flipTop = topY - 26 < RULER_TOP + (isQuadPane ? 34 : 18);
            const horizY = flipTop ? bottomY + 22 : topY - 22;
            const flipRight = rightX + 76 > viewport.width - 12;
            const vertX = flipRight
              ? Math.max(RULER_LEFT + (isQuadPane ? 44 : 84), leftX - 32)
              : rightX + 32;

            const uPrefix = planeMeta.uDimKey === 'width' ? 'W' : 'D';
            const vPrefix = planeMeta.vDimKey === 'height' ? 'H' : 'D';

            return (
              <g
                className="wdg-overall-envelope"
                style={{ pointerEvents: 'none' }}
                opacity={0.86}
              >
                {/* Horizontal Overall Span */}
                <line
                  x1={leftX}
                  y1={horizY - 4}
                  x2={leftX}
                  y2={horizY + 4}
                  stroke="#B8AC97"
                  strokeWidth={1.1}
                />
                <line
                  x1={rightX}
                  y1={horizY - 4}
                  x2={rightX}
                  y2={horizY + 4}
                  stroke="#B8AC97"
                  strokeWidth={1.1}
                />
                <line
                  x1={leftX}
                  y1={horizY}
                  x2={rightX}
                  y2={horizY}
                  stroke="#C5B9A4"
                  strokeWidth={1}
                  strokeDasharray="3 3"
                />
                {renderSvgPill(
                  midX,
                  horizY,
                  `${uPrefix} ${formatLength(uSpan, unit)}`,
                  {
                    bg: 'rgba(250, 246, 238, 0.95)',
                    border: '#CFC3AE',
                    color: '#5C5142',
                    fontSize: 10,
                    fontWeight: 600,
                  }
                )}

                {/* Vertical Overall Span */}
                <line
                  x1={vertX - 4}
                  y1={topY}
                  x2={vertX + 4}
                  y2={topY}
                  stroke="#B8AC97"
                  strokeWidth={1.1}
                />
                <line
                  x1={vertX - 4}
                  y1={bottomY}
                  x2={vertX + 4}
                  y2={bottomY}
                  stroke="#B8AC97"
                  strokeWidth={1.1}
                />
                <line
                  x1={vertX}
                  y1={topY}
                  x2={vertX}
                  y2={bottomY}
                  stroke="#C5B9A4"
                  strokeWidth={1}
                  strokeDasharray="3 3"
                />
                {renderSvgPill(
                  vertX,
                  midY,
                  `${vPrefix} ${formatLength(vSpan, unit)}`,
                  {
                    bg: 'rgba(250, 246, 238, 0.95)',
                    border: '#CFC3AE',
                    color: '#5C5142',
                    fontSize: 10,
                    fontWeight: 600,
                  }
                )}
              </g>
            );
          })()}

        {/* Subtle Floating Tag for Currently Hovered Unselected Piece */}
        {tool === 'select' &&
          !dragState &&
          hoveredPart &&
          !selectedSet.has(hoveredPart.id) &&
          (() => {
            const hb = getPartBounds2D(hoveredPart, plane);
            const topLeft = worldToScreen(
              hb.u,
              hb.v + hb.vSpan,
              panX,
              panY,
              zoom
            );
            const label = `${hoveredPart.name} · ${formatLength(
              hb.uSpan,
              unit,
              false
            )} × ${formatLength(hb.vSpan, unit)}`;
            const approxHalfW = Math.max(40, label.length * 3.1 + 10);
            const tagX = Math.max(
              RULER_LEFT + (isQuadPane ? 24 : 76) + approxHalfW,
              Math.min(viewport.width - approxHalfW - 14, topLeft.x + approxHalfW)
            );
            const tagY =
              topLeft.y - 16 >= RULER_TOP + 14
                ? topLeft.y - 14
                : Math.min(viewport.height - 54, topLeft.y + 16);

            return renderSvgPill(tagX, tagY, label, {
              bg: 'rgba(255, 253, 248, 0.96)',
              border: '#D5CCB8',
              color: '#2B241D',
              fontSize: 10.5,
              fontFamily: "'Plus Jakarta Sans', sans-serif",
              fontWeight: 600,
            });
          })()}

        {/* Smart Terracotta Alignment Guides */}
        {activeGuides.map((g, idx) => {
          if (g.axis === 'u') {
            const p1 = worldToScreen(g.pos, g.from, panX, panY, zoom);
            const p2 = worldToScreen(g.pos, g.to, panX, panY, zoom);
            return (
              <g key={`guide-u-${idx}`} style={{ pointerEvents: 'none' }}>
                <line
                  x1={p1.x}
                  y1={p1.y}
                  x2={p2.x}
                  y2={p2.y}
                  stroke="#C85A32"
                  strokeWidth={1.35}
                  strokeDasharray="5 3"
                />
                <circle cx={p1.x} cy={p1.y} r={2.2} fill="#C85A32" />
                <circle cx={p2.x} cy={p2.y} r={2.2} fill="#C85A32" />
              </g>
            );
          }
          const p1 = worldToScreen(g.from, g.pos, panX, panY, zoom);
          const p2 = worldToScreen(g.to, g.pos, panX, panY, zoom);
          return (
            <g key={`guide-v-${idx}`} style={{ pointerEvents: 'none' }}>
              <line
                x1={p1.x}
                y1={p1.y}
                x2={p2.x}
                y2={p2.y}
                stroke="#C85A32"
                strokeWidth={1.35}
                strokeDasharray="5 3"
              />
              <circle cx={p1.x} cy={p1.y} r={2.2} fill="#C85A32" />
              <circle cx={p2.x} cy={p2.y} r={2.2} fill="#C85A32" />
            </g>
          );
        })}

        {/* Level 2: Live Neighbor & Floor Clearance Gap Callouts */}
        {liveNeighborGaps.length > 0 && (
          <g className="wdg-neighbor-gaps" style={{ pointerEvents: 'none' }}>
            {liveNeighborGaps.map((gap) => {
              const s1 = worldToScreen(gap.fromU, gap.fromV, panX, panY, zoom);
              const s2 = worldToScreen(gap.toU, gap.toV, panX, panY, zoom);
              const isHoriz =
                gap.direction === 'left' || gap.direction === 'right';
              const midX = (s1.x + s2.x) * 0.5;
              const midY = (s1.y + s2.y) * 0.5;
              const spanPx = Math.hypot(s2.x - s1.x, s2.y - s1.y);
              const pillX = isHoriz ? midX : midX + (spanPx < 28 ? 34 : 0);
              const pillY = isHoriz ? midY - (spanPx < 44 ? 14 : 0) : midY;

              return (
                <g key={`gap-${gap.direction}`}>
                  <line
                    x1={s1.x}
                    y1={s1.y}
                    x2={s2.x}
                    y2={s2.y}
                    stroke="#C85A28"
                    strokeWidth={1.35}
                  />
                  {isHoriz ? (
                    <>
                      <line
                        x1={s1.x}
                        y1={s1.y - 4.5}
                        x2={s1.x}
                        y2={s1.y + 4.5}
                        stroke="#C85A28"
                        strokeWidth={1.5}
                      />
                      <line
                        x1={s2.x}
                        y1={s2.y - 4.5}
                        x2={s2.x}
                        y2={s2.y + 4.5}
                        stroke="#C85A28"
                        strokeWidth={1.5}
                      />
                    </>
                  ) : (
                    <>
                      <line
                        x1={s1.x - 4.5}
                        y1={s1.y}
                        x2={s1.x + 4.5}
                        y2={s1.y}
                        stroke="#C85A28"
                        strokeWidth={1.5}
                      />
                      <line
                        x1={s2.x - 4.5}
                        y1={s2.y}
                        x2={s2.x + 4.5}
                        y2={s2.y}
                        stroke="#C85A28"
                        strokeWidth={1.5}
                      />
                    </>
                  )}
                  {renderSvgPill(
                    pillX,
                    pillY,
                    formatLength(gap.gapMm, unit),
                    {
                      bg: '#FFF4EE',
                      border: '#C85A28',
                      color: '#9A3B12',
                      fontSize: 10,
                      fontWeight: 700,
                    }
                  )}
                </g>
              );
            })}
          </g>
        )}

        {/* Single-Selected Part: Level 1 Architectural Callouts + Oblique 3rd-Axis Leader + Resize & Vertex Handles */}
        {tool === 'select' &&
          singleSelectedPart &&
          singleSelectedBox &&
          (() => {
            const b = getPartBounds2D(singleSelectedPart, plane);
            const topLeft = worldToScreen(
              singleSelectedBox.minU,
              singleSelectedBox.maxV,
              panX,
              panY,
              zoom
            );
            const bottomRight = worldToScreen(
              singleSelectedBox.maxU,
              singleSelectedBox.minV,
              panX,
              panY,
              zoom
            );
            const leftX = topLeft.x;
            const rightX = bottomRight.x;
            const topY = topLeft.y;
            const bottomY = bottomRight.y;
            const midX = (leftX + rightX) / 2;
            const midY = (topY + bottomY) / 2;

            const flipHorizBelow = topY - 28 < RULER_TOP + 18;
            const horizDimY = flipHorizBelow ? bottomY + 24 : topY - 24;

            const flipVertLeft = rightX + 82 > viewport.width - 12;
            const vertDimX = flipVertLeft
              ? Math.max(RULER_LEFT + (isQuadPane ? 44 : 82), leftX - 36)
              : rightX + 36;

            const wShortLabel = planeMeta.wShort;
            const wAccent =
              planeMeta.wDimKey === 'width'
                ? '#A63D2F'
                : planeMeta.wDimKey === 'height'
                ? '#2F6F4E'
                : '#2B5B84';

            // Oblique 45° isometric 3rd-dimension leader anchored cleanly without colliding with uSpan/vSpan pills
            const isNarrowHoriz = rightX - leftX < 130;
            const isShortVert = bottomY - topY < 64;
            const obliqueAnchorX = flipVertLeft ? leftX : rightX;
            const obliqueUp =
              isNarrowHoriz && !isShortVert
                ? flipHorizBelow && topY - 34 >= RULER_TOP + 14
                : !flipHorizBelow && topY - 34 >= RULER_TOP + 14;
            const obliqueAnchorY = obliqueUp ? topY : bottomY;
            let obliqueTipX = Math.max(
              RULER_LEFT + (isQuadPane ? 48 : 88),
              Math.min(
                viewport.width - 66,
                obliqueAnchorX + (flipVertLeft ? -22 : 22)
              )
            );
            let obliqueTipY = Math.max(
              RULER_TOP + 18,
              Math.min(
                viewport.height - 48,
                obliqueAnchorY + (obliqueUp ? -24 : 24)
              )
            );
            let wTagX = Math.max(
              RULER_LEFT + (isQuadPane ? 54 : 88),
              Math.min(
                viewport.width - 58,
                obliqueTipX + (flipVertLeft ? -28 : 28)
              )
            );
            let wTagY = obliqueTipY;

            // De-conflict against horizontal uSpan pill (at midX, horizDimY)
            if (Math.abs(wTagY - horizDimY) < 22 && Math.abs(wTagX - midX) < 92) {
              wTagX = flipVertLeft
                ? Math.max(RULER_LEFT + 54, midX - 94)
                : Math.min(viewport.width - 58, midX + 94);
              obliqueTipX = wTagX + (flipVertLeft ? 26 : -26);
            }
            // De-conflict against vertical vSpan pill (at vertDimX, midY)
            if (Math.abs(wTagY - midY) < 22 && Math.abs(wTagX - vertDimX) < 88) {
              wTagY = obliqueUp
                ? Math.max(RULER_TOP + 18, midY - 25)
                : Math.min(viewport.height - 48, midY + 25);
              obliqueTipY = wTagY;
            }

            const openEditor = (
              e: React.PointerEvent<SVGGElement>,
              field: 'uSpan' | 'vSpan' | 'wSpan',
              label: string,
              currentMm: number,
              sx: number,
              sy: number
            ) => {
              e.stopPropagation();
              e.preventDefault();
              if (singleSelectedPart.locked) return;
              setInlineEdit({
                partId: singleSelectedPart.id,
                field,
                label,
                screenX: sx,
                screenY: sy,
                value: formatLength(currentMm, unit, false),
              });
            };

            return (
              <g>
                {/* Subtle dashed AABB frame for non-rectangular shapes */}
                {singleSelectedPart.shape !== 'box' && (
                  <rect
                    x={leftX}
                    y={topY}
                    width={Math.max(1, rightX - leftX)}
                    height={Math.max(1, bottomY - topY)}
                    fill="none"
                    stroke="#3B82F6"
                    strokeWidth={1}
                    strokeDasharray="3 3"
                    strokeOpacity={0.65}
                    style={{ pointerEvents: 'none' }}
                  />
                )}

                {/* Crisp Architectural Dimension Callouts (only when 1 piece selected & idle) */}
                {!dragState && (
                  <g>
                    {/* 1. Horizontal (uSpan) Architectural Callout */}
                    <g>
                      <line
                        x1={leftX}
                        y1={flipHorizBelow ? bottomY + 4 : topY - 4}
                        x2={leftX}
                        y2={horizDimY + (flipHorizBelow ? 5 : -5)}
                        stroke="#94A3B8"
                        strokeWidth={1}
                        style={{ pointerEvents: 'none' }}
                      />
                      <line
                        x1={rightX}
                        y1={flipHorizBelow ? bottomY + 4 : topY - 4}
                        x2={rightX}
                        y2={horizDimY + (flipHorizBelow ? 5 : -5)}
                        stroke="#94A3B8"
                        strokeWidth={1}
                        style={{ pointerEvents: 'none' }}
                      />
                      <line
                        x1={leftX}
                        y1={horizDimY}
                        x2={rightX}
                        y2={horizDimY}
                        stroke="#64748B"
                        strokeWidth={1.15}
                        style={{ pointerEvents: 'none' }}
                      />
                      {renderSvgPill(
                        midX,
                        horizDimY,
                        formatLength(b.uSpan, unit),
                        {
                          bg: '#FFFFFF',
                          border: '#94A3B8',
                          color: '#0F172A',
                          interactive: !singleSelectedPart.locked,
                          title: singleSelectedPart.locked
                            ? 'Piece is locked'
                            : `Click to edit ${planeMeta.uShort.toLowerCase()}`,
                          onPointerDown: (ev) =>
                            openEditor(
                              ev,
                              'uSpan',
                              planeMeta.uDimKey === 'width' ? 'W' : 'D',
                              b.uSpan,
                              midX,
                              horizDimY
                            ),
                        }
                      )}
                    </g>

                    {/* 2. Vertical (vSpan) Architectural Callout */}
                    <g>
                      <line
                        x1={flipVertLeft ? leftX - 4 : rightX + 4}
                        y1={topY}
                        x2={vertDimX + (flipVertLeft ? -5 : 5)}
                        y2={topY}
                        stroke="#94A3B8"
                        strokeWidth={1}
                        style={{ pointerEvents: 'none' }}
                      />
                      <line
                        x1={flipVertLeft ? leftX - 4 : rightX + 4}
                        y1={bottomY}
                        x2={vertDimX + (flipVertLeft ? -5 : 5)}
                        y2={bottomY}
                        stroke="#94A3B8"
                        strokeWidth={1}
                        style={{ pointerEvents: 'none' }}
                      />
                      <line
                        x1={vertDimX}
                        y1={topY}
                        x2={vertDimX}
                        y2={bottomY}
                        stroke="#64748B"
                        strokeWidth={1.15}
                        style={{ pointerEvents: 'none' }}
                      />
                      {renderSvgPill(
                        vertDimX,
                        midY,
                        formatLength(b.vSpan, unit),
                        {
                          bg: '#FFFFFF',
                          border: '#94A3B8',
                          color: '#0F172A',
                          interactive: !singleSelectedPart.locked,
                          title: singleSelectedPart.locked
                            ? 'Piece is locked'
                            : `Click to edit ${planeMeta.vShort.toLowerCase()}`,
                          onPointerDown: (ev) =>
                            openEditor(
                              ev,
                              'vSpan',
                              planeMeta.vDimKey === 'height' ? 'H' : 'D',
                              b.vSpan,
                              vertDimX,
                              midY
                            ),
                        }
                      )}
                    </g>

                    {/* 3. Oblique 45° Isometric 3rd-Dimension Leader & Clickable Pill */}
                    <g>
                      <line
                        x1={obliqueAnchorX}
                        y1={obliqueAnchorY}
                        x2={obliqueTipX}
                        y2={obliqueTipY}
                        stroke={wAccent}
                        strokeWidth={1.3}
                        strokeDasharray="3 2"
                        strokeOpacity={0.78}
                        style={{ pointerEvents: 'none' }}
                      />
                      <circle
                        cx={obliqueAnchorX}
                        cy={obliqueAnchorY}
                        r={2.2}
                        fill={wAccent}
                        style={{ pointerEvents: 'none' }}
                      />
                      {renderSvgPill(
                        wTagX,
                        wTagY,
                        `↗ ${wShortLabel[0]} ${formatLength(b.wSpan, unit)}`,
                        {
                          bg: '#FAF6EE',
                          border: wAccent,
                          color: wAccent,
                          fontSize: 10.5,
                          interactive: !singleSelectedPart.locked,
                          title: singleSelectedPart.locked
                            ? 'Piece is locked'
                            : `Click to edit ${wShortLabel.toLowerCase()} (3rd axis into/out of screen)`,
                          onPointerDown: (ev) =>
                            openEditor(
                              ev,
                              'wSpan',
                              wShortLabel,
                              b.wSpan,
                              wTagX,
                              wTagY
                            ),
                        }
                      )}
                    </g>
                  </g>
                )}

                {/* 8 Square Resize Handles */}
                {singleResizeHandles.map((h) => {
                  const hs = worldToScreen(h.u, h.v, panX, panY, zoom);
                  const isActive =
                    hoveredHandle === h.id ||
                    (dragState?.kind === 'resize' && dragState.handle === h.id);
                  const size = isActive ? 9 : 7.5;
                  return (
                    <rect
                      key={`handle-${h.id}`}
                      data-handle={h.id}
                      className="wdg-resize-handle"
                      x={hs.x - size / 2}
                      y={hs.y - size / 2}
                      width={size}
                      height={size}
                      rx={1.5}
                      fill={isActive ? '#1D4ED8' : '#FFFFFF'}
                      stroke="#1D4ED8"
                      strokeWidth={1.75}
                    />
                  );
                })}

                {/* Outer Polygon Vertex Handles */}
                {singlePolygonVertices.map((vp, idx) => {
                  const vs = worldToScreen(vp.u, vp.v, panX, panY, zoom);
                  const isActive =
                    dragState?.kind === 'vertex' &&
                    dragState.vertexIndex === idx;
                  return (
                    <g key={`vertex-${idx}`} data-vertex-index={idx}>
                      <circle
                        cx={vs.x}
                        cy={vs.y}
                        r={isActive ? 6 : 5}
                        fill={isActive ? '#D97706' : '#FFFBEB'}
                        stroke="#C85A32"
                        strokeWidth={2}
                      />
                    </g>
                  );
                })}
              </g>
            );
          })()}

        {/* Ghost Origin Footprint + Live Delta Pill While Moving */}
        {dragState?.kind === 'move' &&
          dragState.hasMoved &&
          dragState.origMovableBox &&
          (() => {
            const origTopLeft = worldToScreen(
              dragState.origMovableBox.minU,
              dragState.origMovableBox.maxV,
              panX,
              panY,
              zoom
            );
            const origBottomRight = worldToScreen(
              dragState.origMovableBox.maxU,
              dragState.origMovableBox.minV,
              panX,
              panY,
              zoom
            );
            const signU = dragState.liveDelta.du > 0.05 ? '+' : '';
            const signV = dragState.liveDelta.dv > 0.05 ? '+' : '';
            const lockTag =
              dragState.lockedAxis === 'u'
                ? ' · ↔'
                : dragState.lockedAxis === 'v'
                ? ' · ↕'
                : dragState.freeSnap
                ? ' · Free'
                : '';
            const deltaText = `Δ ${signU}${formatLength(
              dragState.liveDelta.du,
              unit,
              false
            )}, ${signV}${formatLength(dragState.liveDelta.dv, unit)}${lockTag}`;

            return (
              <g style={{ pointerEvents: 'none' }}>
                <rect
                  x={origTopLeft.x}
                  y={origTopLeft.y}
                  width={Math.max(1, origBottomRight.x - origTopLeft.x)}
                  height={Math.max(1, origBottomRight.y - origTopLeft.y)}
                  fill="rgba(148, 163, 184, 0.09)"
                  stroke="#94A3B8"
                  strokeWidth={1.25}
                  strokeDasharray="4 3"
                />
                {renderSvgPill(
                  dragState.cursorScreen.x + 16,
                  Math.max(RULER_TOP + 18, dragState.cursorScreen.y - 24),
                  deltaText,
                  {
                    bg: '#1E293B',
                    border: '#0F172A',
                    color: '#F8FAFC',
                    fontSize: 10.5,
                  }
                )}
              </g>
            );
          })()}

        {/* Live Floating Pill While Resizing */}
        {dragState?.kind === 'resize' &&
          renderSvgPill(
            dragState.cursorScreen.x,
            Math.max(RULER_TOP + 18, dragState.cursorScreen.y - 24),
            `${formatLength(
              dragState.liveSpan.uSpan,
              unit,
              false
            )} × ${formatLength(dragState.liveSpan.vSpan, unit)}`,
            {
              bg: '#1E293B',
              border: '#0F172A',
              color: '#F8FAFC',
            }
          )}

        {/* Live Floating Pill While Dragging Polygon Vertex */}
        {dragState?.kind === 'vertex' &&
          renderSvgPill(
            dragState.cursorScreen.x,
            Math.max(RULER_TOP + 18, dragState.cursorScreen.y - 24),
            `${formatLength(dragState.livePt.u, unit, false)}, ${formatLength(
              dragState.livePt.v,
              unit
            )}`,
            {
              bg: '#7C2D12',
              border: '#431407',
              color: '#FFF7ED',
            }
          )}

        {/* Marquee Box Selection Preview */}
        {dragState?.kind === 'marquee' &&
          (() => {
            const x = Math.min(
              dragState.startScreen.x,
              dragState.currentScreen.x
            );
            const y = Math.min(
              dragState.startScreen.y,
              dragState.currentScreen.y
            );
            const w = Math.abs(
              dragState.currentScreen.x - dragState.startScreen.x
            );
            const h = Math.abs(
              dragState.currentScreen.y - dragState.startScreen.y
            );
            return (
              <rect
                x={x}
                y={y}
                width={w}
                height={h}
                fill="rgba(29, 78, 216, 0.08)"
                stroke="#1D4ED8"
                strokeWidth={1.35}
                strokeDasharray="5 3"
                style={{ pointerEvents: 'none' }}
              />
            );
          })()}

        {/* Rubberband Preview for Drawing Preset Shapes */}
        {dragState?.kind === 'draw-shape' &&
          (() => {
            const u = Math.min(
              dragState.startWorld.u,
              dragState.currentWorld.u
            );
            const v = Math.min(
              dragState.startWorld.v,
              dragState.currentWorld.v
            );
            const uSpan = Math.abs(
              dragState.currentWorld.u - dragState.startWorld.u
            );
            const vSpan = Math.abs(
              dragState.currentWorld.v - dragState.startWorld.v
            );
            const preset = getTexturePreset(defaultTexture);
            const previewPts = buildPreviewOutlinePoints(
              dragState.shapeKind,
              u,
              v,
              Math.max(1, uSpan),
              Math.max(1, vSpan)
            );
            return (
              <g style={{ pointerEvents: 'none' }}>
                <path
                  d={ringsToSvgPath([previewPts], panX, panY, zoom)}
                  fill={preset.baseHex}
                  fillOpacity={0.58}
                  stroke="#1D4ED8"
                  strokeWidth={2}
                  strokeDasharray="5 3"
                  strokeLinejoin="round"
                />
                {renderSvgPill(
                  dragState.cursorScreen.x + 12,
                  Math.max(RULER_TOP + 20, dragState.cursorScreen.y - 22),
                  uSpan <= 4 && vSpan <= 4
                    ? `Click: ${formatLength(120, unit, false)} × ${formatLength(
                        80,
                        unit
                      )}`
                    : `${formatLength(uSpan, unit, false)} × ${formatLength(
                        vSpan,
                        unit
                      )}`,
                  {
                    bg: '#1E3A8A',
                    border: '#1D4ED8',
                    color: '#FFFFFF',
                  }
                )}
              </g>
            );
          })()}

        {/* Custom Polygon Draft Vertices & Rubberband Segment */}
        {tool === 'draw-polygon' && polyPoints.length > 0 && (
          <g style={{ pointerEvents: 'none' }}>
            {polyPoints.length >= 2 && cursorWorld && (
              <path
                d={ringsToSvgPath(
                  [[...polyPoints, cursorWorld]],
                  panX,
                  panY,
                  zoom
                )}
                fill={getTexturePreset(defaultTexture).baseHex}
                fillOpacity={0.35}
                stroke="none"
              />
            )}

            {polyPoints.slice(0, -1).map((pt, idx) => {
              const next = polyPoints[idx + 1];
              const s1 = worldToScreen(pt.u, pt.v, panX, panY, zoom);
              const s2 = worldToScreen(next.u, next.v, panX, panY, zoom);
              return (
                <line
                  key={`poly-edge-${idx}`}
                  x1={s1.x}
                  y1={s1.y}
                  x2={s2.x}
                  y2={s2.y}
                  stroke="#C85A32"
                  strokeWidth={2}
                />
              );
            })}

            {cursorWorld &&
              (() => {
                const last = polyPoints[polyPoints.length - 1];
                const sLast = worldToScreen(last.u, last.v, panX, panY, zoom);
                const sCur = worldToScreen(
                  cursorWorld.u,
                  cursorWorld.v,
                  panX,
                  panY,
                  zoom
                );
                const segLen = Math.hypot(
                  cursorWorld.u - last.u,
                  cursorWorld.v - last.v
                );
                return (
                  <>
                    <line
                      x1={sLast.x}
                      y1={sLast.y}
                      x2={sCur.x}
                      y2={sCur.y}
                      stroke="#1D4ED8"
                      strokeWidth={1.8}
                      strokeDasharray="5 3"
                    />
                    {segLen > 1 &&
                      renderSvgPill(
                        (sLast.x + sCur.x) / 2,
                        (sLast.y + sCur.y) / 2 - 14,
                        formatLength(segLen, unit),
                        {
                          bg: '#FFFDF8',
                          border: '#1D4ED8',
                          color: '#1E3A8A',
                          fontSize: 10,
                        }
                      )}
                  </>
                );
              })()}

            {polyPoints.map((pt, idx) => {
              const s = worldToScreen(pt.u, pt.v, panX, panY, zoom);
              const isStart = idx === 0;
              const canClose =
                isStart &&
                polyPoints.length >= 3 &&
                cursorWorld !== null &&
                (() => {
                  const cs = worldToScreen(
                    cursorWorld.u,
                    cursorWorld.v,
                    panX,
                    panY,
                    zoom
                  );
                  return Math.hypot(cs.x - s.x, cs.y - s.y) <= 13;
                })();
              return (
                <g key={`poly-pt-${idx}`}>
                  {canClose && (
                    <circle
                      cx={s.x}
                      cy={s.y}
                      r={11}
                      fill="rgba(22, 163, 74, 0.22)"
                      stroke="#16A34A"
                      strokeWidth={1.8}
                    />
                  )}
                  <circle
                    cx={s.x}
                    cy={s.y}
                    r={isStart ? 5.5 : 4}
                    fill={isStart ? '#16A34A' : '#FFFFFF'}
                    stroke={isStart ? '#14532D' : '#C85A32'}
                    strokeWidth={2}
                  />
                </g>
              );
            })}
          </g>
        )}

        {/* Subtractive Rectangular Cutout / Notch Live Preview */}
        {dragState?.kind === 'cut-rect' &&
          cutRectPreview &&
          (() => {
            const topLeft = worldToScreen(
              cutRectPreview.u,
              cutRectPreview.v + cutRectPreview.vSpan,
              panX,
              panY,
              zoom
            );
            const bottomRight = worldToScreen(
              cutRectPreview.u + cutRectPreview.uSpan,
              cutRectPreview.v,
              panX,
              panY,
              zoom
            );
            const rectW = Math.max(1, bottomRight.x - topLeft.x);
            const rectH = Math.max(1, bottomRight.y - topLeft.y);
            const hasTargets = cutRectPreview.hits.length > 0;

            return (
              <g style={{ pointerEvents: 'none' }}>
                <rect
                  x={topLeft.x}
                  y={topLeft.y}
                  width={rectW}
                  height={rectH}
                  fill="rgba(220, 38, 38, 0.12)"
                  stroke="#DC2626"
                  strokeWidth={2}
                  strokeDasharray="5 3"
                />
                {renderSvgPill(
                  dragState.cursorScreen.x + 14,
                  Math.max(RULER_TOP + 20, dragState.cursorScreen.y - 22),
                  `Cut ${formatLength(
                    cutRectPreview.uSpan,
                    unit,
                    false
                  )} × ${formatLength(cutRectPreview.vSpan, unit)}`,
                  {
                    bg: hasTargets ? '#DC2626' : '#334155',
                    border: hasTargets ? '#991B1B' : '#1E293B',
                    color: '#FFFFFF',
                    fontSize: 10.5,
                  }
                )}
              </g>
            );
          })()}

        {/* Subtractive Drill / Circular Hole Hover Sight (before click) */}
        {(tool === 'cut-hole' || tool === 'cut-slot') &&
          !dragState &&
          cursorWorld &&
          (() => {
            const cs = worldToScreen(
              cursorWorld.u,
              cursorWorld.v,
              panX,
              panY,
              zoom
            );
            const defaultPx = defaultDrillRadiusMm * zoom;
            return (
              <g style={{ pointerEvents: 'none' }} opacity={0.55}>
                <circle
                  cx={cs.x}
                  cy={cs.y}
                  r={Math.max(3, defaultPx)}
                  fill="none"
                  stroke="#DC2626"
                  strokeWidth={1.3}
                  strokeDasharray="4 4"
                />
                <line
                  x1={cs.x - 5}
                  y1={cs.y}
                  x2={cs.x + 5}
                  y2={cs.y}
                  stroke="#DC2626"
                  strokeWidth={1.3}
                />
                <line
                  x1={cs.x}
                  y1={cs.y - 5}
                  x2={cs.x}
                  y2={cs.y + 5}
                  stroke="#DC2626"
                  strokeWidth={1.3}
                />
              </g>
            );
          })()}

        {/* Subtractive Drill / Circular Hole Live Drag Preview */}
        {dragState?.kind === 'cut-hole' &&
          cutHolePreview &&
          (() => {
            const centerScreen = worldToScreen(
              dragState.centerWorld.u,
              dragState.centerWorld.v,
              panX,
              panY,
              zoom
            );
            const rPx = Math.max(2, cutHolePreview.radiusMm * zoom);
            const hasTargets = cutHolePreview.hits.length > 0;

            return (
              <g style={{ pointerEvents: 'none' }}>
                <circle
                  cx={centerScreen.x}
                  cy={centerScreen.y}
                  r={rPx}
                  fill="rgba(220, 38, 38, 0.12)"
                  stroke="#DC2626"
                  strokeWidth={2}
                  strokeDasharray="5 3"
                />
                {/* Center Crosshair */}
                <line
                  x1={centerScreen.x - 6}
                  y1={centerScreen.y}
                  x2={centerScreen.x + 6}
                  y2={centerScreen.y}
                  stroke="#DC2626"
                  strokeWidth={1.6}
                  strokeLinecap="round"
                />
                <line
                  x1={centerScreen.x}
                  y1={centerScreen.y - 6}
                  x2={centerScreen.x}
                  y2={centerScreen.y + 6}
                  stroke="#DC2626"
                  strokeWidth={1.6}
                  strokeLinecap="round"
                />
                {!dragState.isClickDefault && (
                  <line
                    x1={centerScreen.x}
                    y1={centerScreen.y}
                    x2={dragState.cursorScreen.x}
                    y2={dragState.cursorScreen.y}
                    stroke="#DC2626"
                    strokeWidth={1.2}
                    strokeDasharray="3 3"
                  />
                )}
                {renderSvgPill(
                  dragState.cursorScreen.x + 14,
                  Math.max(RULER_TOP + 20, dragState.cursorScreen.y - 22),
                  `Drill Ø ${formatLength(cutHolePreview.radiusMm * 2, unit)}`,
                  {
                    bg: hasTargets ? '#DC2626' : '#334155',
                    border: hasTargets ? '#991B1B' : '#1E293B',
                    color: '#FFFFFF',
                    fontSize: 10.5,
                  }
                )}
              </g>
            );
          })()}

        {/* Subtractive Rounded Slot / Capsule Live Drag Preview */}
        {dragState?.kind === 'cut-slot' &&
          cutSlotPreview &&
          (() => {
            const s1 = worldToScreen(
              cutSlotPreview.p1.u,
              cutSlotPreview.p1.v,
              panX,
              panY,
              zoom
            );
            const s2 = worldToScreen(
              cutSlotPreview.p2.u,
              cutSlotPreview.p2.v,
              panX,
              panY,
              zoom
            );
            const hasTargets = cutSlotPreview.hits.length > 0;

            return (
              <g style={{ pointerEvents: 'none' }}>
                <path
                  d={ringsToSvgPath([cutSlotPreview.cutter], panX, panY, zoom)}
                  fill="rgba(220, 38, 38, 0.14)"
                  stroke="#DC2626"
                  strokeWidth={2}
                  strokeDasharray="5 3"
                  strokeLinejoin="round"
                />
                <line
                  x1={s1.x}
                  y1={s1.y}
                  x2={s2.x}
                  y2={s2.y}
                  stroke="#DC2626"
                  strokeWidth={1.2}
                  strokeDasharray="3 3"
                />
                <circle cx={s1.x} cy={s1.y} r={3} fill="#DC2626" />
                <circle cx={s2.x} cy={s2.y} r={3} fill="#DC2626" />
                {renderSvgPill(
                  dragState.cursorScreen.x + 14,
                  Math.max(RULER_TOP + 20, dragState.cursorScreen.y - 22),
                  `Slot ${formatLength(
                    cutSlotPreview.totalLengthMm,
                    unit,
                    false
                  )} × Ø${formatLength(cutSlotPreview.radiusMm * 2, unit)}`,
                  {
                    bg: hasTargets ? '#DC2626' : '#334155',
                    border: hasTargets ? '#991B1B' : '#1E293B',
                    color: '#FFFFFF',
                    fontSize: 10.5,
                  }
                )}
              </g>
            );
          })()}

        {/* Plank Slicer Live Hover Preview */}
        {plankHoverPreview &&
          (() => {
            const first = plankHoverPreview.slices[0];
            const firstB = getPartBounds2D(first, plane);
            const centerBox = getPartBox2D(plankHoverPreview.part, plane);
            const centerScreen = worldToScreen(
              (centerBox.minU + centerBox.maxU) * 0.5,
              (centerBox.minV + centerBox.maxV) * 0.5,
              panX,
              panY,
              zoom
            );

            return (
              <g style={{ pointerEvents: 'none' }}>
                {plankHoverPreview.slices.map((slice, idx) => (
                  <path
                    key={`plank-preview-${idx}`}
                    d={getPartSvgPath2D(slice, plane, mapWorldToScreen)}
                    fillRule="evenodd"
                    fill="none"
                    stroke="#DC2626"
                    strokeWidth={1.6}
                    strokeDasharray="4 3"
                  />
                ))}
                {renderSvgPill(
                  centerScreen.x,
                  centerScreen.y,
                  `${plankHoverPreview.slices.length} planks · ${formatLength(
                    firstB.uSpan,
                    unit,
                    false
                  )} × ${formatLength(firstB.vSpan, unit)} each`,
                  {
                    bg: '#DC2626',
                    border: '#991B1B',
                    color: '#FFFFFF',
                    fontSize: 10.5,
                  }
                )}
              </g>
            );
          })()}

        {/* Fillet / Bevel Corner Live Hover Preview */}
        {cornerHoverPreview &&
          (() => {
            const cs = worldToScreen(
              cornerHoverPreview.cornerPt.u,
              cornerHoverPreview.cornerPt.v,
              panX,
              panY,
              zoom
            );
            const label =
              cornerHoverPreview.mode === 'fillet'
                ? `Fillet R ${formatLength(cornerRadiusMm, unit)}${
                    cornerHoverPreview.allCorners ? ' · All' : ''
                  }`
                : `Bevel ${formatLength(cornerRadiusMm, unit)}${
                    cornerHoverPreview.allCorners ? ' · All' : ''
                  }`;

            return (
              <g style={{ pointerEvents: 'none' }}>
                <path
                  d={getPartSvgPath2D(
                    cornerHoverPreview.modified,
                    plane,
                    mapWorldToScreen
                  )}
                  fillRule="evenodd"
                  fill="rgba(245, 158, 11, 0.14)"
                  stroke="#D97706"
                  strokeWidth={2.2}
                />
                {!cornerHoverPreview.allCorners && (
                  <circle
                    cx={cs.x}
                    cy={cs.y}
                    r={6.5}
                    fill="rgba(217, 119, 6, 0.2)"
                    stroke="#B45309"
                    strokeWidth={1.8}
                  />
                )}
                {renderSvgPill(cs.x, Math.max(RULER_TOP + 18, cs.y - 22), label, {
                  bg: '#B45309',
                  border: '#78350F',
                  color: '#FFFBEB',
                  fontSize: 10.5,
                })}
              </g>
            );
          })()}

        {/* Tape Measure Sight & Pinned + Active Measurements */}
        {tool === 'measure' &&
          !dragState &&
          cursorWorld &&
          (() => {
            const cs = worldToScreen(
              cursorWorld.u,
              cursorWorld.v,
              panX,
              panY,
              zoom
            );
            return (
              <g style={{ pointerEvents: 'none' }}>
                <circle
                  cx={cs.x}
                  cy={cs.y}
                  r={5.5}
                  fill="rgba(15, 118, 110, 0.18)"
                  stroke="#0F766E"
                  strokeWidth={1.8}
                />
                <circle cx={cs.x} cy={cs.y} r={1.8} fill="#0F766E" />
              </g>
            );
          })()}

        {(pinnedMeasures.length > 0 || dragState?.kind === 'measure') &&
          (() => {
            const items: Array<TapeMeasurement & { isLive: boolean }> = [
              ...pinnedMeasures.map((m) => ({ ...m, isLive: false })),
              ...(dragState?.kind === 'measure'
                ? [
                    {
                      start: dragState.startWorld,
                      end: dragState.currentWorld,
                      isLive: true,
                    },
                  ]
                : []),
            ];

            return (
              <g className="wdg-tape-layer" style={{ pointerEvents: 'none' }}>
                {items.map((item, idx) => {
                  const s1 = worldToScreen(
                    item.start.u,
                    item.start.v,
                    panX,
                    panY,
                    zoom
                  );
                  const s2 = worldToScreen(
                    item.end.u,
                    item.end.v,
                    panX,
                    panY,
                    zoom
                  );
                  const du = item.end.u - item.start.u;
                  const dv = item.end.v - item.start.v;
                  const dist = Math.hypot(du, dv);
                  if (dist < 0.5) return null;

                  const isDiagonal = Math.abs(du) >= 1.5 && Math.abs(dv) >= 1.5;
                  const angleDeg = Math.round(
                    ((Math.atan2(dv, du) * 180) / Math.PI + 360) % 360
                  );
                  const cornerScreen = worldToScreen(
                    item.end.u,
                    item.start.v,
                    panX,
                    panY,
                    zoom
                  );
                  const midX = (s1.x + s2.x) * 0.5;
                  const midY = (s1.y + s2.y) * 0.5;
                  const label = isDiagonal
                    ? `${formatLength(dist, unit)} (${formatLength(
                        Math.abs(du),
                        unit,
                        false
                      )}×${formatLength(Math.abs(dv), unit, false)} · ${angleDeg}°)`
                    : formatLength(dist, unit);

                  return (
                    <g key={`tape-${idx}`}>
                      {isDiagonal && item.isLive && (
                        <>
                          <line
                            x1={s1.x}
                            y1={s1.y}
                            x2={cornerScreen.x}
                            y2={cornerScreen.y}
                            stroke="#0F766E"
                            strokeWidth={1.1}
                            strokeDasharray="3 3"
                            strokeOpacity={0.55}
                          />
                          <line
                            x1={cornerScreen.x}
                            y1={cornerScreen.y}
                            x2={s2.x}
                            y2={s2.y}
                            stroke="#0F766E"
                            strokeWidth={1.1}
                            strokeDasharray="3 3"
                            strokeOpacity={0.55}
                          />
                        </>
                      )}
                      <line
                        x1={s1.x}
                        y1={s1.y}
                        x2={s2.x}
                        y2={s2.y}
                        stroke="#FFFFFF"
                        strokeWidth={3.8}
                        strokeLinecap="round"
                      />
                      <line
                        x1={s1.x}
                        y1={s1.y}
                        x2={s2.x}
                        y2={s2.y}
                        stroke="#0F766E"
                        strokeWidth={1.9}
                        strokeDasharray={item.isLive ? undefined : '5 3'}
                        strokeLinecap="round"
                      />
                      <circle
                        cx={s1.x}
                        cy={s1.y}
                        r={3.8}
                        fill="#FFFFFF"
                        stroke="#0F766E"
                        strokeWidth={2}
                      />
                      <circle
                        cx={s2.x}
                        cy={s2.y}
                        r={3.8}
                        fill="#0F766E"
                        stroke="#FFFFFF"
                        strokeWidth={1.4}
                      />
                      {renderSvgPill(midX, midY - 14, label, {
                        bg: item.isLive ? '#0F766E' : '#F0FDFA',
                        border: '#0F766E',
                        color: item.isLive ? '#FFFFFF' : '#115E59',
                        fontSize: 10.5,
                        fontWeight: 700,
                      })}
                    </g>
                  );
                })}
              </g>
            );
          })()}

        {/* Interactive Saw / Split Tool Live Cut Line & Resulting Piece Measurements */}
        {dragState?.kind === 'saw' &&
          (() => {
            const s1 = worldToScreen(
              dragState.startWorld.u,
              dragState.startWorld.v,
              panX,
              panY,
              zoom
            );
            const s2 = worldToScreen(
              dragState.currentWorld.u,
              dragState.currentWorld.v,
              panX,
              panY,
              zoom
            );
            const du = dragState.currentWorld.u - dragState.startWorld.u;
            const dv = dragState.currentWorld.v - dragState.startWorld.v;
            const angleDeg = Math.round(
              ((Math.atan2(dv, du) * 180) / Math.PI + 360) % 180
            );

            return (
              <g style={{ pointerEvents: 'none' }}>
                {sawPreviewHits.map(({ part, pieces }) => (
                  <g key={`saw-hit-${part.id}`}>
                    {pieces.map((piece, pIdx) => {
                      const pb = getPartBounds2D(piece, plane);
                      const outline = getPartWorldOutline2D(piece, plane, 24);
                      const c = computePolygonCentroid(outline);
                      const cs = worldToScreen(c.u, c.v, panX, panY, zoom);
                      return (
                        <g key={`saw-piece-${part.id}-${pIdx}`}>
                          <path
                            d={getPartSvgPath2D(
                              piece,
                              plane,
                              mapWorldToScreen
                            )}
                            fillRule="evenodd"
                            fill="none"
                            stroke="#DC2626"
                            strokeWidth={1.6}
                            strokeDasharray="3 3"
                          />
                          {renderSvgPill(
                            cs.x,
                            cs.y,
                            `${formatLength(
                              pb.uSpan,
                              unit,
                              false
                            )} × ${formatLength(pb.vSpan, unit)}`,
                            {
                              bg: '#FEF2F2',
                              border: '#DC2626',
                              color: '#991B1B',
                              fontSize: 10,
                            }
                          )}
                        </g>
                      );
                    })}
                  </g>
                ))}

                <line
                  x1={s1.x}
                  y1={s1.y}
                  x2={s2.x}
                  y2={s2.y}
                  stroke="#FFFFFF"
                  strokeWidth={4.5}
                  strokeLinecap="round"
                />
                <line
                  x1={s1.x}
                  y1={s1.y}
                  x2={s2.x}
                  y2={s2.y}
                  stroke="#DC2626"
                  strokeWidth={2.3}
                  strokeDasharray="8 5"
                  strokeLinecap="round"
                />
                <circle
                  cx={s1.x}
                  cy={s1.y}
                  r={4.2}
                  fill="#FFFFFF"
                  stroke="#DC2626"
                  strokeWidth={2}
                />
                <circle
                  cx={s2.x}
                  cy={s2.y}
                  r={4.2}
                  fill="#DC2626"
                  stroke="#FFFFFF"
                  strokeWidth={1.5}
                />

                {renderSvgPill(
                  dragState.cursorScreen.x + 14,
                  Math.max(RULER_TOP + 20, dragState.cursorScreen.y - 24),
                  sawPreviewHits.length > 0
                    ? `Slice ${sawPreviewHits.length} ${
                        sawPreviewHits.length === 1 ? 'piece' : 'pieces'
                      } · ${angleDeg}°`
                    : `Saw · ${angleDeg}°`,
                  {
                    bg: sawPreviewHits.length > 0 ? '#DC2626' : '#334155',
                    border: sawPreviewHits.length > 0 ? '#991B1B' : '#1E293B',
                    color: '#FFFFFF',
                    fontSize: 10.5,
                  }
                )}
              </g>
            );
          })()}
      </svg>

      {/* Inline On-Canvas Dimension Input Overlay */}
      {inlineEdit && (
        <div
          className="wdg-dim-editor-wrap"
          style={{
            left: `${inlineEdit.screenX}px`,
            top: `${inlineEdit.screenY}px`,
          }}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <span className="wdg-dim-editor-label">{inlineEdit.label}:</span>
          <input
            ref={dimInputRef}
            type="text"
            className="wdg-dim-editor-input"
            value={inlineEdit.value}
            autoFocus
            aria-label={`Edit ${inlineEdit.label}`}
            onChange={(e) =>
              setInlineEdit((prev) =>
                prev ? { ...prev, value: e.target.value } : null
              )
            }
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Enter') {
                e.preventDefault();
                commitInlineEdit();
              } else if (e.key === 'Escape') {
                e.preventDefault();
                setInlineEdit(null);
              }
            }}
            onBlur={() => commitInlineEdit()}
          />
          <span className="wdg-dim-editor-unit">{unit}</span>
        </div>
      )}

      {/* Minimal Bottom-Left HUD: Zoom Pill + X-Ray / Dims Toggles + 2-Axis Micro-Legend */}
      <div className={`wdg-bottom-hud ${isQuadPane ? 'is-quad' : ''}`}>
        <div
          className="wdg-zoom-bar"
          role="toolbar"
          aria-label="Canvas zoom and view controls"
        >
          <button
            id={isQuadPane ? undefined : 'canvas-zoom-out'}
            type="button"
            className="wdg-zoom-btn"
            title="Zoom out"
            onClick={() => zoomAroundCenter(zoom / 1.25)}
          >
            <Minus size={13} strokeWidth={2.3} />
          </button>
          <button
            id={isQuadPane ? undefined : 'canvas-zoom-reset'}
            type="button"
            className="wdg-zoom-btn mono"
            title="Reset zoom to 100%"
            onClick={() => zoomAroundCenter(1)}
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            id={isQuadPane ? undefined : 'canvas-zoom-in'}
            type="button"
            className="wdg-zoom-btn"
            title="Zoom in"
            onClick={() => zoomAroundCenter(zoom * 1.25)}
          >
            <Plus size={13} strokeWidth={2.3} />
          </button>
          <div className="wdg-zoom-divider" />
          <button
            id={isQuadPane ? undefined : 'canvas-zoom-fit'}
            type="button"
            className="wdg-zoom-btn"
            title="Fit parts in view"
            onClick={() => fitAll(plane)}
          >
            <Maximize2 size={12} strokeWidth={2.2} />
            {!isQuadPane && <span>Fit</span>}
          </button>
          {(!isQuadPane || isActivePane) && onToggleXray && (
            <>
              <div className="wdg-zoom-divider" />
              <button
                id="canvas-toggle-xray"
                type="button"
                className={`wdg-zoom-btn ${xrayMode ? 'is-on' : ''}`}
                title="Toggle X-Ray transparency to inspect hidden overlapping joints (X)"
                onClick={onToggleXray}
              >
                <span>X-Ray</span>
              </button>
            </>
          )}
          {!isQuadPane && onToggleOverallDims && (
            <button
              id="canvas-toggle-dims"
              type="button"
              className={`wdg-zoom-btn ${showOverallDims ? 'is-on' : ''}`}
              title="Toggle overall assembly dimensions when no piece is selected"
              onClick={onToggleOverallDims}
            >
              <span>Dims</span>
            </button>
          )}
        </div>

        {!isQuadPane && (
          <div
            className="wdg-axis-legend"
            aria-label={`Horizontal axis ${planeMeta.uShort}, vertical axis ${planeMeta.vShort}`}
          >
            <span>↔ {planeMeta.uShort}</span>
            <span className="wdg-axis-legend-sep">·</span>
            <span>↕ {planeMeta.vShort}</span>
          </div>
        )}
      </div>
    </div>
  );
}
