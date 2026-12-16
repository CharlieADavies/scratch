import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Lock, Maximize2, Minus, Plus, Scissors } from 'lucide-react';
import {
  PLANE_META,
  type EditorTool,
  type PlaneId,
  type Point2D,
  type WoodPart,
  type WorldPoint2D,
} from '../../types/project';
import type { Canvas2DProps } from '../../types/handles';
import {
  computeAssemblyBounds,
  createPresetShapePart,
  formatLength,
  getPartBounds2D,
  getPartWorldOutline2D,
  hitTestPart2D,
  normalizeWorldPolygonToPart,
  parseLengthInput,
  setPartBounds2D,
  snapValue,
  splitPartByLine2D,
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
  getCursorClassForHandle,
  getPartBox2D,
  getResizeHandlePlacements,
  mergeBoxes2D,
  prepareNormalizedPolygon,
  screenToWorld,
  segmentIntersectsBox2D,
  sortPartsByDepth,
  worldToScreen,
  type AlignmentGuide,
  type Box2D,
  type ResizeHandleId,
} from './canvasHelpers';
import './Canvas2D.css';

type PresetDragShape = 'box' | 'wedge' | 'trapezoid' | 'cylinder';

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
    case 'draw-trapezoid':
      return 'trapezoid';
    case 'draw-cylinder':
      return 'cylinder';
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
  if (shapeKind === 'trapezoid') {
    return [
      { u, v },
      { u: u + uSpan, v },
      { u: u + 0.82 * uSpan, v: v + vSpan },
      { u: u + 0.18 * uSpan, v: v + vSpan },
    ];
  }
  // cylinder ellipse
  const segs = 32;
  const cx = u + uSpan / 2;
  const cy = v + vSpan / 2;
  const rx = uSpan / 2;
  const ry = vSpan / 2;
  const pts: WorldPoint2D[] = [];
  for (let i = 0; i < segs; i++) {
    const theta = (i / segs) * Math.PI * 2;
    pts.push({
      u: cx + Math.cos(theta) * rx,
      v: cy + Math.sin(theta) * ry,
    });
  }
  return pts;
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
     interactive?: boolean;
    onPointerDown?: (e: React.PointerEvent<SVGGElement>) => void;
    title?: string;
  }
) {
  const fontSize = options?.fontSize ?? 11;
  const approxWidth = Math.max(46, text.length * (fontSize * 0.62) + 18);
  const height = fontSize + 11;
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
        strokeWidth={1.35}
        filter="url(#wdg-pill-shadow)"
      />
      <text
        x={0}
        y={0.5}
        textAnchor="middle"
        dominantBaseline="central"
        fill={color}
        fontFamily="'JetBrains Mono', monospace"
        fontSize={fontSize}
        fontWeight={600}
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
    sawKerfMm = 0,
    fitKey,
    onSelectIds,
    onAddPart,
    onUpdateParts,
    onReplacePartWithParts,
    onToolChange,
  } = props;

  const containerRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const dimInputRef = useRef<HTMLInputElement | null>(null);

  const [viewport, setViewport] = useState<{ width: number; height: number }>({
    width: 840,
    height: 580,
  });
  const [panX, setPanX] = useState<number>(200);
  const [panY, setPanY] = useState<number>(430);
  const [zoom, setZoom] = useState<number>(0.65);

  const [cursorWorld, setCursorWorld] = useState<WorldPoint2D | null>(null);
  const [hoveredHandle, setHoveredHandle] = useState<ResizeHandleId | null>(
    null
  );
  const [hoveredPartId, setHoveredPartId] = useState<string | null>(null);
  const [spacePressed, setSpacePressed] = useState<boolean>(false);
  const [altPressed, setAltPressed] = useState<boolean>(false);

  const [dragState, setDragState] = useState<DragState | null>(null);
  const [activeGuides, setActiveGuides] = useState<AlignmentGuide[]>([]);
  const [polyPoints, setPolyPoints] = useState<WorldPoint2D[]>([]);
  const [inlineEdit, setInlineEdit] = useState<InlineDimEdit | null>(null);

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

  // Compute target 2D assembly bounds in a given plane for Fit All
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
    (targetPlane: PlaneId = plane, customVp?: { width: number; height: number }) => {
      const vp = customVp ?? viewport;
      if (vp.width <= RULER_LEFT + 40 || vp.height <= RULER_TOP + 40) return;

      const box = computePlaneFitBox(targetPlane);
      const padLeft = 64;
      const padRight =
        vp.width >= 680 ? Math.min(330, Math.round(vp.width * 0.36)) : 68;
      const padTop = 64;
      const padBottom = 70;

      const usableLeft = RULER_LEFT + padLeft;
      const usableRight = Math.max(usableLeft + 120, vp.width - padRight);
      const usableTop = RULER_TOP + padTop;
      const usableBottom = Math.max(usableTop + 100, vp.height - padBottom);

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
    [computePlaneFitBox, plane, viewport]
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

    const safeLeft = RULER_LEFT + 16;
    const safeRight = viewport.width - 16;
    const safeTop = RULER_TOP + 16;
    const safeBottom = viewport.height - 16;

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
  }, [computePlaneFitBox, fitAll, panX, panY, plane, viewport, zoom]);

  // Clear draft polygon or inline edit when tool changes
  useEffect(() => {
    setPolyPoints([]);
    setActiveGuides([]);
    setInlineEdit(null);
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

  // Global keyboard shortcuts for Space-pan, Alt-angle, Enter/Esc polygon & drag cancel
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
      if (isTypingTarget(e.target)) return;

      if (e.code === 'Space') {
        setSpacePressed(true);
      } else if (e.key === 'Enter') {
        if (tool === 'draw-polygon' && polyPoints.length >= 3) {
          e.preventDefault();
          finishPolygonDraft(polyPoints);
        }
      } else if (e.key === 'Escape') {
        if (tool === 'draw-polygon') {
          if (polyPoints.length > 0) {
            e.preventDefault();
            setPolyPoints([]);
            setActiveGuides([]);
          } else {
            onToolChange?.('select');
          }
        } else if (dragState) {
          setDragState(null);
          setActiveGuides([]);
        }
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (!e.altKey) setAltPressed(false);
      if (e.code === 'Space') {
        setSpacePressed(false);
      }
    };

    const onBlur = () => {
      setSpacePressed(false);
      setAltPressed(false);
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [dragState, finishPolygonDraft, onToolChange, polyPoints, tool]);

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

  // Hit-test topmost visible part at world point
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

  // PointerDown handler
  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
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

      // Check if clicking near start vertex to close polygon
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

      // Double-click finishes polygon if >= 3 points exist
      if (e.detail >= 2 && polyPoints.length >= 3) {
        finishPolygonDraft(polyPoints);
        return;
      }

      setPolyPoints((prev) => [...prev, snappedPt]);
      setActiveGuides(aligned.guides);
      return;
    }

    // 2) Preset Shape Rubberband Drawing (box, wedge, trapezoid, cylinder)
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

    // 4) Select Tool: Check Polygon Vertex Handles first, then 8 Resize Handles, then Part body, else Marquee
    if (tool === 'select') {
      if (singleSelectedPart && !singleSelectedPart.locked) {
        // Check polygon vertex handles (radius 9px hit area)
        if (singlePolygonVertices.length >= 3) {
          for (let idx = 0; idx < singlePolygonVertices.length; idx++) {
            const vp = singlePolygonVertices[idx];
            const vs = worldToScreen(vp.u, vp.v, panX, panY, zoom);
            if (Math.hypot(screen.x - vs.x, screen.y - vs.y) <= 9.5) {
              e.currentTarget.setPointerCapture(e.pointerId);
              const otherBoxes = sortedVisibleParts
                .filter((p) => p.id !== singleSelectedPart.id)
                .map((p) => getPartBox2D(p, plane));
              setDragState({
                kind: 'vertex',
                vertexIndex: idx,
                origPart: singleSelectedPart,
                origWorldPts: singlePolygonVertices,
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

        // Check 8 Draw.io bounding-box resize handles (radius 9px hit area)
        if (singleSelectedBox && singleResizeHandles.length > 0) {
          for (const h of singleResizeHandles) {
            const hs = worldToScreen(h.u, h.v, panX, panY, zoom);
            if (Math.hypot(screen.x - hs.x, screen.y - hs.y) <= 9.5) {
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

      // Check part body hit-test (topmost first)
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
    const { screen, world } = getPointerCoords(e);
    const snapThresholdMm = 6 / zoom;

    if (tool === 'draw-polygon') {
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

    setCursorWorld(world);

    if (!dragState) {
      // Hover detection for cursor feedback in select mode
      if (tool === 'select') {
        let foundHandle: ResizeHandleId | null = null;
        if (singleSelectedPart && !singleSelectedPart.locked) {
          for (const h of singleResizeHandles) {
            const hs = worldToScreen(h.u, h.v, panX, panY, zoom);
            if (Math.hypot(screen.x - hs.x, screen.y - hs.y) <= 9.5) {
              foundHandle = h.id;
              break;
            }
          }
        }
        setHoveredHandle(foundHandle);
        if (!foundHandle) {
          const hit = findTopmostPartAt(world);
          setHoveredPartId(hit ? hit.id : null);
        } else {
          setHoveredPartId(null);
        }
      } else {
        setHoveredHandle(null);
        setHoveredPartId(null);
      }
      return;
    }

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
      if (!dragState.hasMoved && distPx < 3) {
        return;
      }
      if (!dragState.origMovableBox || dragState.movableOrigParts.length === 0) {
        return;
      }

      const rawDu = world.u - dragState.startWorld.u;
      const rawDv = world.v - dragState.startWorld.v;

      const { du, dv, guides } = computeMoveAlignment(
        dragState.origMovableBox,
        rawDu,
        rawDv,
        dragState.otherBoxes,
        snapMm,
        snapThresholdMm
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
        snapThresholdMm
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
      const aligned = computePointAlignment(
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
        // Keep polygon shape during active vertex drag so handles stay live until release
        const livePart: WoodPart =
          normalized.shape === 'box'
            ? {
                ...normalized,
                shape: 'polygon',
                extrudePlane: plane,
                points: prepareNormalizedPolygon(nextWorldPts)?.points ?? [
                  { u: 0, v: 0 },
                  { u: 1, v: 0 },
                  { u: 1, v: 1 },
                  { u: 0, v: 1 },
                ],
              }
            : normalized;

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

    if (dragState.kind === 'draw-shape') {
      const aligned = computePointAlignment(
        world,
        dragState.otherBoxes,
        snapMm,
        snapThresholdMm
      );
      setActiveGuides(aligned.guides);
      setDragState({
        ...dragState,
        currentWorld: { u: aligned.u, v: aligned.v },
        cursorScreen: screen,
      });
      return;
    }

    if (dragState.kind === 'saw') {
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
  };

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
        // Single click without drag on one part of a multi-selection narrows to that part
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
        const committed =
          normalizeWorldPolygonToPart(
            dragState.origPart,
            plane,
            finalWorldPts
          ) ?? dragState.latestPart;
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

      // Friendly default 120 x 80 mm board if accidental tiny click without drag!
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
      const startPt = dragState.startWorld;
      const endPt = dragState.currentWorld;
      const cutLength = Math.hypot(endPt.u - startPt.u, endPt.v - startPt.v);

      if (cutLength >= 2) {
        const unlockedParts = sortedVisibleParts.filter((p) => !p.locked);
        for (const part of unlockedParts) {
          const box = getPartBox2D(part, plane);
          if (!segmentIntersectsBox2D(startPt, endPt, box)) continue;
          const splitResult = splitPartByLine2D(
            part,
            plane,
            startPt,
            endPt,
            sawKerfMm
          );
          if (splitResult.length >= 2) {
            onReplacePartWithParts(part.id, splitResult, 'Saw split part');
          }
        }
      }

      setDragState(null);
      setActiveGuides([]);
      return;
    }
  };

  // Inline dimension commit / cancel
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

  // Live saw intersection preview calculations
  const sawPreviewHits = useMemo(() => {
    if (dragState?.kind !== 'saw') return [];
    const { startWorld, currentWorld } = dragState;
    if (
      Math.hypot(currentWorld.u - startWorld.u, currentWorld.v - startWorld.v) <
      2
    ) {
      return [];
    }
    const hits: Array<{ part: WoodPart; pieces: WoodPart[] }> = [];
    for (const part of sortedVisibleParts) {
      if (part.locked) continue;
      const box = getPartBox2D(part, plane);
      if (!segmentIntersectsBox2D(startWorld, currentWorld, box)) continue;
      const pieces = splitPartByLine2D(
        part,
        plane,
        startWorld,
        currentWorld,
        sawKerfMm
      );
      if (pieces.length >= 2) {
        hits.push({ part, pieces });
      }
    }
    return hits;
  }, [dragState, plane, sawKerfMm, sortedVisibleParts]);

  const sawPreviewIds = useMemo(
    () => new Set(sawPreviewHits.map((h) => h.part.id)),
    [sawPreviewHits]
  );

  // Ghost outline bounding box & hover check
  const ghostSummary = useMemo(() => {
    if (visibleGhostParts.length === 0) return null;
    const boxes = visibleGhostParts.map((p) => getPartBox2D(p, plane));
    const merged = mergeBoxes2D(boxes);
    if (!merged) return null;
    const isHovered =
      cursorWorld !== null &&
      visibleGhostParts.some((gp) => hitTestPart2D(gp, plane, cursorWorld));
    return { box: merged, isHovered };
  }, [cursorWorld, plane, visibleGhostParts]);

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

  // Floor / Datum screen coordinates
  const originScreen = worldToScreen(0, 0, panX, panY, zoom);

  // Helper to convert WorldPoint2D[] into SVG polygon points attribute
  const toSvgPoints = useCallback(
    (pts: WorldPoint2D[]): string =>
      pts
        .map((p) => {
          const s = worldToScreen(p.u, p.v, panX, panY, zoom);
          return `${s.x.toFixed(2)},${s.y.toFixed(2)}`;
        })
        .join(' '),
    [panX, panY, zoom]
  );

  // 3rd axis human-readable short label for thickness badge
  const wShortLabel =
    planeMeta.wDimKey === 'depth'
      ? 'Depth'
      : planeMeta.wDimKey === 'width'
        ? 'Width'
        : 'Height';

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

      {/* Friendly Directional Edge Pills at 4 Sides of Viewport */}
      <div className="wdg-edge-pill wdg-edge-pill-left">
        ← {planeMeta.leftEdgeLabel}
      </div>
      <div className="wdg-edge-pill wdg-edge-pill-right">
        {planeMeta.rightEdgeLabel} →
      </div>
      {tool === 'select' && (
        <div className="wdg-edge-pill wdg-edge-pill-top">
          ↑ {planeMeta.topEdgeLabel}
        </div>
      )}
      <div className="wdg-edge-pill wdg-edge-pill-bottom">
        ↓ {planeMeta.bottomEdgeLabel}
      </div>

      {/* Contextual Top Instruction Banners */}
      {tool === 'draw-polygon' && (
        <div className="wdg-tool-banner">
          <span className="wdg-tool-banner-dot" />
          <span>
            Click corners to draw custom shape • Click start point, double-click,
            or press Enter to finish • Esc to cancel
          </span>
          {polyPoints.length >= 3 && (
            <button
              type="button"
              className="wdg-banner-btn primary"
              onClick={() => finishPolygonDraft(polyPoints)}
            >
              Finish ({polyPoints.length} pts)
            </button>
          )}
          {polyPoints.length > 0 && (
            <button
              type="button"
              className="wdg-banner-btn"
              onClick={() => setPolyPoints([])}
            >
              Reset
            </button>
          )}
        </div>
      )}

      {tool === 'split-saw' && (
        <div className="wdg-tool-banner saw-mode">
          <Scissors size={14} strokeWidth={2.3} />
          <span>
            Saw Tool: Drag a cut line across any piece to slice it into parts
            (snaps to straight/45° cuts; hold Alt for free angle)
          </span>
        </div>
      )}

      {toolToPresetShape(tool) !== null && (
        <div className="wdg-tool-banner draw-mode">
          <span className="wdg-tool-banner-dot" />
          <span>
            Click and drag to sketch a {tool.replace('draw-', '')} in{' '}
            {planeMeta.shortLabel} view (or click once for a 120 × 80 mm piece)
          </span>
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
            setHoveredPartId(null);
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

        {/* Datum Lines & Workbench Floor */}
        {plane === 'front' || plane === 'side' ? (
          <g style={{ pointerEvents: 'none' }}>
            {/* Subtle vertical u = 0 origin reference */}
            {originScreen.x >= RULER_LEFT && originScreen.x <= viewport.width && (
              <line
                x1={originScreen.x}
                y1={RULER_TOP}
                x2={originScreen.x}
                y2={viewport.height}
                stroke="#D4C9B5"
                strokeWidth={1}
                strokeDasharray="4 4"
              />
            )}

            {/* Workbench Floor (v = 0) with warm wood-hatch ticks underneath */}
            {originScreen.y >= RULER_TOP - 20 &&
              originScreen.y <= viewport.height + 20 && (
                <g>
                  <rect
                    x={RULER_LEFT}
                    y={originScreen.y}
                    width={Math.max(0, viewport.width - RULER_LEFT)}
                    height={14}
                    fill="url(#wdg-floor-hatch)"
                  />
                  <line
                    x1={RULER_LEFT}
                    y1={originScreen.y}
                    x2={viewport.width}
                    y2={originScreen.y}
                    stroke="#8C6239"
                    strokeWidth={2}
                  />
                  {/* Friendly Workbench Floor (0) pill badge */}
                  {(() => {
                    const badgeX = Math.max(
                      RULER_LEFT + 88,
                      Math.min(viewport.width - 100, originScreen.x + 78)
                    );
                    return (
                      <g transform={`translate(${badgeX}, ${originScreen.y + 16})`}>
                        <rect
                          x={-68}
                          y={-10}
                          width={136}
                          height={20}
                          rx={10}
                          fill="#F3EADF"
                          stroke="#A67C52"
                          strokeWidth={1.2}
                        />
                        <text
                          x={0}
                          y={0.5}
                          textAnchor="middle"
                          dominantBaseline="central"
                          fill="#5C3D1E"
                          fontSize={10.5}
                          fontWeight={700}
                        >
                          Workbench Floor (0)
                        </text>
                      </g>
                    );
                  })()}
                </g>
              )}
          </g>
        ) : (
          /* Top Plan View Datum Axes: Front Edge (v = 0) & Left Edge (u = 0) */
          <g style={{ pointerEvents: 'none' }}>
            {originScreen.x >= RULER_LEFT && originScreen.x <= viewport.width && (
              <g>
                <line
                  x1={originScreen.x}
                  y1={RULER_TOP}
                  x2={originScreen.x}
                  y2={viewport.height}
                  stroke="#B8AA92"
                  strokeWidth={1.4}
                  strokeDasharray="6 4"
                />
                <g
                  transform={`translate(${originScreen.x + 48}, ${Math.max(
                    RULER_TOP + 54,
                    Math.min(viewport.height - 64, originScreen.y - 26)
                  )})`}
                >
                  <rect
                    x={-44}
                    y={-9.5}
                    width={88}
                    height={19}
                    rx={9.5}
                    fill="#F3EFE6"
                    stroke="#C4B69E"
                    strokeWidth={1}
                  />
                  <text
                    x={0}
                    y={0.5}
                    textAnchor="middle"
                    dominantBaseline="central"
                    fill="#5F5445"
                    fontSize={10}
                    fontWeight={600}
                  >
                    Left Edge (0)
                  </text>
                </g>
              </g>
            )}
            {originScreen.y >= RULER_TOP && originScreen.y <= viewport.height && (
              <g>
                <line
                  x1={RULER_LEFT}
                  y1={originScreen.y}
                  x2={viewport.width}
                  y2={originScreen.y}
                  stroke="#B8AA92"
                  strokeWidth={1.4}
                  strokeDasharray="6 4"
                />
                <g
                  transform={`translate(${Math.max(
                    RULER_LEFT + 76,
                    Math.min(viewport.width - 96, originScreen.x + 66)
                  )}, ${originScreen.y + 15})`}
                >
                  <rect
                    x={-48}
                    y={-9.5}
                    width={96}
                    height={19}
                    rx={9.5}
                    fill="#F3EFE6"
                    stroke="#C4B69E"
                    strokeWidth={1}
                  />
                  <text
                    x={0}
                    y={0.5}
                    textAnchor="middle"
                    dominantBaseline="central"
                    fill="#5F5445"
                    fontSize={10}
                    fontWeight={600}
                  >
                    Front Edge (0)
                  </text>
                </g>
              </g>
            )}
          </g>
        )}

        {/* Ghost Parts (Previous Stage / Reference Outlines) */}
        {visibleGhostParts.length > 0 && (
          <g style={{ pointerEvents: 'none' }}>
            <g opacity={0.35}>
              {visibleGhostParts.map((gp) => {
                const outline = getPartWorldOutline2D(gp, plane, 32);
                return (
                  <polygon
                    key={`ghost-${gp.id}`}
                    points={toSvgPoints(outline)}
                    fill="rgba(100, 116, 139, 0.08)"
                    stroke="#475569"
                    strokeWidth={1.6}
                    strokeDasharray="5 4"
                    strokeLinejoin="round"
                  />
                );
              })}
            </g>
            {ghostSummary &&
              (() => {
                const labelPos = worldToScreen(
                  ghostSummary.box.minU,
                  ghostSummary.box.maxV,
                  panX,
                  panY,
                  zoom
                );
                return (
                  <g
                    transform={`translate(${labelPos.x + 62}, ${labelPos.y - 12})`}
                    opacity={ghostSummary.isHovered ? 0.92 : 0.55}
                  >
                    <rect
                      x={-62}
                      y={-9}
                      width={124}
                      height={18}
                      rx={9}
                      fill="#F1F5F9"
                      stroke="#94A3B8"
                      strokeWidth={1}
                    />
                    <text
                      x={0}
                      y={0.5}
                      textAnchor="middle"
                      dominantBaseline="central"
                      fill="#475569"
                      fontSize={9.5}
                      fontWeight={600}
                    >
                      Previous view outline
                    </text>
                  </g>
                );
              })()}
          </g>
        )}

        {/* Active Visible Parts (Depth-Sorted Back-to-Front) */}
        {sortedVisibleParts.map((part) => {
          const outline = getPartWorldOutline2D(part, plane, 36);
          const svgPts = toSvgPoints(outline);
          const preset = getTexturePreset(part.texture);
          const isSelected = selectedSet.has(part.id);
          const isHovered = hoveredPartId === part.id && !isSelected;
          const isSawTarget = sawPreviewIds.has(part.id);

          const b = getPartBounds2D(part, plane);
          const screenW = b.uSpan * zoom;
          const screenH = b.vSpan * zoom;
          // Compute signed/unsigned shoelace area to detect thin diagonal strips (e.g. sloped roof boards)
          let polyArea2 = 0;
          for (let i = 0; i < outline.length; i++) {
            const p1 = outline[i];
            const p2 = outline[(i + 1) % outline.length];
            polyArea2 += p1.u * p2.v - p2.u * p1.v;
          }
          const fillRatio =
            Math.abs(polyArea2) * 0.5 / Math.max(1, b.uSpan * b.vSpan);
          const showLabel =
            fillRatio >= 0.46 && screenW > 64 && screenH > 30;
          const showDimsInPart =
            fillRatio >= 0.55 && screenW > 84 && screenH > 46;
          const clipPathId = `wdg-part-clip-${part.id}`;

          const centroidWorld = computePolygonCentroid(outline);
          const centroidScreen = worldToScreen(
            centroidWorld.u,
            centroidWorld.v,
            panX,
            panY,
            zoom
          );

          const isDarkFill =
            part.texture === 'dark-wood' || part.texture === 'streaky-black';
          const textPrimary = isDarkFill ? '#FAF7F0' : '#1E1B18';
          const textSecondary = isDarkFill
            ? 'rgba(250, 247, 240, 0.86)'
            : 'rgba(30, 27, 24, 0.78)';
          const textHalo = isDarkFill
            ? 'rgba(24, 18, 12, 0.72)'
            : 'rgba(255, 252, 246, 0.82)';

          const effectiveTextWidth = screenW * Math.min(1, fillRatio + 0.2);
          const maxChars = Math.max(
            4,
            Math.floor((effectiveTextWidth - 16) / 6.8)
          );
          const displayName =
            part.name.length > maxChars
              ? `${part.name.slice(0, Math.max(3, maxChars - 1))}…`
              : part.name;
          const dimText = `${formatLength(b.uSpan, unit, false)} × ${formatLength(
            b.vSpan,
            unit
          )}`;

          const topRightScreen = worldToScreen(
            b.u + b.uSpan,
            b.v + b.vSpan,
            panX,
            panY,
            zoom
          );

          return (
            <g key={part.id} data-part-id={part.id}>
              {showLabel && (
                <clipPath id={clipPathId}>
                  <polygon points={svgPts} />
                </clipPath>
              )}

              {/* Craft Textured Shape Polygon */}
              <polygon
                points={svgPts}
                fill={`url(#${getTexturePatternId(part.texture)})`}
                stroke={preset.borderHex}
                strokeWidth={1.75}
                strokeLinejoin="round"
              />

              {/* Hover highlight */}
              {isHovered && (
                <polygon
                  points={svgPts}
                  fill="none"
                  stroke="#3B82F6"
                  strokeWidth={2}
                  strokeOpacity={0.65}
                  strokeLinejoin="round"
                  style={{ pointerEvents: 'none' }}
                />
              )}

              {/* Saw Target Highlight */}
              {isSawTarget && (
                <polygon
                  points={svgPts}
                  fill="rgba(220, 38, 38, 0.12)"
                  stroke="#DC2626"
                  strokeWidth={2.5}
                  strokeDasharray="5 3"
                  strokeLinejoin="round"
                  style={{ pointerEvents: 'none' }}
                />
              )}

              {/* Selected Draw.io Halo */}
              {isSelected && (
                <>
                  <polygon
                    points={svgPts}
                    fill="none"
                    stroke="rgba(255, 255, 255, 0.88)"
                    strokeWidth={4.2}
                    strokeLinejoin="round"
                    style={{ pointerEvents: 'none' }}
                  />
                  <polygon
                    points={svgPts}
                    fill="none"
                    stroke={part.locked ? '#64748B' : '#1D4ED8'}
                    strokeWidth={2.2}
                    strokeDasharray={part.locked ? '5 3' : undefined}
                    strokeLinejoin="round"
                    style={{ pointerEvents: 'none' }}
                  />
                </>
              )}

              {/* Part Name & uSpan × vSpan clipped strictly inside part */}
              {showLabel && (
                <g
                  clipPath={`url(#${clipPathId})`}
                  style={{ pointerEvents: 'none' }}
                >
                  <g
                    transform={`translate(${centroidScreen.x}, ${centroidScreen.y})`}
                  >
                    <text
                      x={0}
                      y={showDimsInPart ? -6 : 0.5}
                      textAnchor="middle"
                      dominantBaseline="central"
                      fill={textPrimary}
                      stroke={textHalo}
                      strokeWidth={3}
                      paintOrder="stroke"
                      fontSize={11}
                      fontWeight={700}
                    >
                      {displayName}
                    </text>
                    {showDimsInPart && (
                      <text
                        x={0}
                        y={8.5}
                        textAnchor="middle"
                        dominantBaseline="central"
                        fill={textSecondary}
                        stroke={textHalo}
                        strokeWidth={2.6}
                        paintOrder="stroke"
                        fontFamily="'JetBrains Mono', monospace"
                        fontSize={9.5}
                        fontWeight={600}
                      >
                        {dimText}
                      </text>
                    )}
                  </g>
                </g>
              )}

              {/* Subtle Lock Badge if locked and selected/hovered */}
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

        {/* Smart Draw.io Terracotta Alignment Guides */}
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
                  strokeWidth={1.5}
                  strokeDasharray="5 3"
                />
                <circle cx={p1.x} cy={p1.y} r={2.5} fill="#C85A32" />
                <circle cx={p2.x} cy={p2.y} r={2.5} fill="#C85A32" />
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
                strokeWidth={1.5}
                strokeDasharray="5 3"
              />
              <circle cx={p1.x} cy={p1.y} r={2.5} fill="#C85A32" />
              <circle cx={p2.x} cy={p2.y} r={2.5} fill="#C85A32" />
            </g>
          );
        })}

        {/* Single-Selected Part Controls: Bounding Box, 8 Resize Handles, Vertex Handles & 3 Clickable Dimension Badges */}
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

            const flipHorizBelow = topY - 30 < RULER_TOP + 22;
            const horizDimY = flipHorizBelow ? bottomY + 26 : topY - 26;

            const flipVertLeft = rightX + 86 > viewport.width - 12;
            const vertDimX = flipVertLeft
              ? Math.max(RULER_LEFT + 44, leftX - 38)
              : rightX + 38;

            const wTagX = Math.max(
              RULER_LEFT + 62,
              Math.min(viewport.width - 80, leftX + 46)
            );
            const wTagY = Math.min(
              viewport.height - 52,
              flipHorizBelow ? bottomY + 54 : bottomY + 25
            );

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
                {/* Dashed bounding-box frame for non-rectangular shapes */}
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
                    strokeOpacity={0.7}
                    style={{ pointerEvents: 'none' }}
                  />
                )}

                {/* Clickable On-Canvas Dimension Badges (shown when not actively dragging) */}
                {!dragState && (
                  <g>
                    {/* 1. Horizontal uSpan Dimension Line + Clickable Pill */}
                    <g>
                      <line
                        x1={leftX}
                        y1={flipHorizBelow ? bottomY + 5 : topY - 5}
                        x2={leftX}
                        y2={horizDimY + (flipHorizBelow ? 5 : -5)}
                        stroke="#64748B"
                        strokeWidth={1}
                        style={{ pointerEvents: 'none' }}
                      />
                      <line
                        x1={rightX}
                        y1={flipHorizBelow ? bottomY + 5 : topY - 5}
                        x2={rightX}
                        y2={horizDimY + (flipHorizBelow ? 5 : -5)}
                        stroke="#64748B"
                        strokeWidth={1}
                        style={{ pointerEvents: 'none' }}
                      />
                      <line
                        x1={leftX}
                        y1={horizDimY}
                        x2={rightX}
                        y2={horizDimY}
                        stroke="#475569"
                        strokeWidth={1.2}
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
                            ? 'Part is locked'
                            : `Click to edit ${planeMeta.uDimKey}`,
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

                    {/* 2. Vertical vSpan Dimension Line + Clickable Pill */}
                    <g>
                      <line
                        x1={flipVertLeft ? leftX - 5 : rightX + 5}
                        y1={topY}
                        x2={vertDimX + (flipVertLeft ? -5 : 5)}
                        y2={topY}
                        stroke="#64748B"
                        strokeWidth={1}
                        style={{ pointerEvents: 'none' }}
                      />
                      <line
                        x1={flipVertLeft ? leftX - 5 : rightX + 5}
                        y1={bottomY}
                        x2={vertDimX + (flipVertLeft ? -5 : 5)}
                        y2={bottomY}
                        stroke="#64748B"
                        strokeWidth={1}
                        style={{ pointerEvents: 'none' }}
                      />
                      <line
                        x1={vertDimX}
                        y1={topY}
                        x2={vertDimX}
                        y2={bottomY}
                        stroke="#475569"
                        strokeWidth={1.2}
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
                            ? 'Part is locked'
                            : `Click to edit ${planeMeta.vDimKey}`,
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

                    {/* 3. 3rd-Dimension Thickness Tag at Bottom-Left Corner */}
                    {renderSvgPill(
                      wTagX,
                      wTagY,
                      `${wShortLabel}: ${formatLength(b.wSpan, unit)}`,
                      {
                        bg: '#F8F4EC',
                        border: '#B8A890',
                        color: '#3F352A',
                        fontSize: 10.5,
                        interactive: !singleSelectedPart.locked,
                        title: singleSelectedPart.locked
                          ? 'Part is locked'
                          : `Click to edit ${wShortLabel.toLowerCase()}`,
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
                )}

                {/* 8 Draw.io Square Resize Handles */}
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

                {/* Polygon Vertex Handles (amber diamonds/circles) */}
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
                fill="rgba(29, 78, 216, 0.09)"
                stroke="#1D4ED8"
                strokeWidth={1.4}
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
                <polygon
                  points={toSvgPoints(previewPts)}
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
            {/* Closed preview fill if >= 2 placed vertices + cursor */}
            {polyPoints.length >= 2 && cursorWorld && (
              <polygon
                points={toSvgPoints([...polyPoints, cursorWorld])}
                fill={getTexturePreset(defaultTexture).baseHex}
                fillOpacity={0.35}
                stroke="none"
              />
            )}

            {/* Placed edges */}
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

            {/* Live rubberband segment from last placed vertex to cursor */}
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

            {/* Placed vertex markers (start point highlighted to close shape!) */}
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
                {/* Resulting split halves preview outlines & live width/height pills */}
                {sawPreviewHits.map(({ part, pieces }) => (
                  <g key={`saw-hit-${part.id}`}>
                    {pieces.map((piece, pIdx) => {
                      const pb = getPartBounds2D(piece, plane);
                      const outline = getPartWorldOutline2D(piece, plane, 24);
                      const c = computePolygonCentroid(outline);
                      const cs = worldToScreen(c.u, c.v, panX, panY, zoom);
                      return (
                        <g key={`saw-piece-${part.id}-${pIdx}`}>
                          <polygon
                            points={toSvgPoints(outline)}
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

                {/* Vivid Saw Cut Line */}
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
                  strokeWidth={2.4}
                  strokeDasharray="8 5"
                  strokeLinecap="round"
                />
                <circle
                  cx={s1.x}
                  cy={s1.y}
                  r={4.5}
                  fill="#FFFFFF"
                  stroke="#DC2626"
                  strokeWidth={2}
                />
                <circle
                  cx={s2.x}
                  cy={s2.y}
                  r={4.5}
                  fill="#DC2626"
                  stroke="#FFFFFF"
                  strokeWidth={1.5}
                />

                {/* Saw Status Badge near cursor */}
                {renderSvgPill(
                  dragState.cursorScreen.x + 14,
                  Math.max(RULER_TOP + 20, dragState.cursorScreen.y - 24),
                  sawPreviewHits.length > 0
                    ? `Slice ${sawPreviewHits.length} ${
                        sawPreviewHits.length === 1 ? 'part' : 'parts'
                      } • ${angleDeg}°`
                    : `Saw line • ${angleDeg}°`,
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

      {/* Floating Bottom-Left Zoom Controls */}
      <div className="wdg-zoom-bar" role="toolbar" aria-label="Canvas zoom controls">
        <button
          id="canvas-zoom-out"
          type="button"
          className="wdg-zoom-btn"
          title="Zoom out"
          onClick={() => zoomAroundCenter(zoom / 1.25)}
        >
          <Minus size={14} strokeWidth={2.3} />
        </button>
        <button
          id="canvas-zoom-reset"
          type="button"
          className="wdg-zoom-btn mono"
          title="Reset zoom to 100%"
          onClick={() => zoomAroundCenter(1)}
        >
          {Math.round(zoom * 100)}%
        </button>
        <button
          id="canvas-zoom-in"
          type="button"
          className="wdg-zoom-btn"
          title="Zoom in"
          onClick={() => zoomAroundCenter(zoom * 1.25)}
        >
          <Plus size={14} strokeWidth={2.3} />
        </button>
        <div className="wdg-zoom-divider" />
        <button
          id="canvas-zoom-fit"
          type="button"
          className="wdg-zoom-btn"
          title="Fit all parts in view"
          onClick={() => fitAll(plane)}
        >
          <Maximize2 size={13} strokeWidth={2.2} />
          <span>Fit All</span>
        </button>
      </div>

      {/* Live Bottom-Right Cursor World Coordinate Readout */}
      <div className="wdg-coords-pill">
        <span>{planeMeta.shortLabel}</span>
        {cursorWorld ? (
          <span>
            {formatLength(snapValue(cursorWorld.u, snapMm), unit, false)},{' '}
            {formatLength(snapValue(cursorWorld.v, snapMm), unit)}
          </span>
        ) : (
          <span>Snap: {formatLength(snapMm, unit)}</span>
        )}
      </div>
    </div>
  );
}
